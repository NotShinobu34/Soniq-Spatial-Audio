import type { LyricLine, LyricsSource, LyricsStatus, Track } from '../types/soniq';
import {
  buildLyricsRecordingIdentity,
  sanitizeLyricsTextField,
  sanitizeTrackTitle,
  type LyricsRecordingIdentity,
  type LyricsVersionKind,
} from './lyricsIdentity';
import {
  canSyncedSupersedePlain,
  compareLyricsEvaluations,
  evaluateLyricsCandidate,
  type LyricsMatchEvaluation,
} from './lyricsMatcher';
import {
  buildVersionedLyricsCacheKey,
  LyricsCache,
  MAX_LYRICS_CACHE_ENTRIES,
  NEGATIVE_CACHE_TTL_MS,
  POSITIVE_CACHE_TTL_MS,
} from './lyricsCache';
import {
  classifyTrackProvenance,
  type TrackProvenance,
} from './trackPrivacy';

export { sanitizeTrackTitle };
export type { LyricsRecordingIdentity, LyricsVersionKind };

const LRCLIB_API_BASE = 'https://lrclib.net/api';
const CLASHGRAM_LYRICS_API = 'https://clashgram.org/v1/lyrics';
const MAX_LYRICS_PAYLOAD_CHARS = 200_000;
const MAX_LYRICS_LINES = 2_000;
const MAX_LYRICS_LINE_CHARS = 1_000;
const MAX_SEARCH_CANDIDATES = 50;
const MAX_OFFSET_MS = 60_000;
const MAX_LRC_MINUTES = 600;

interface LrcLibRecord {
  id?: number | string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number | null;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  recordingId?: string;
}

interface ClashgramLineItem {
  time?: number;
  startTimeMs?: number;
  text?: string;
  words?: string;
}

interface ClashgramResponse {
  title?: string;
  trackName?: string;
  artist?: string;
  artistName?: string;
  album?: string;
  albumName?: string;
  duration?: number | null;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  lrc?: string | null;
  lyrics?: string | ClashgramLineItem[] | null;
  lines?: ClashgramLineItem[] | null;
}

export interface LyricsLookupResult {
  lines: LyricLine[];
  source: LyricsSource;
  status: Exclude<LyricsStatus, 'idle' | 'loading'>;
  errorMessage?: string;
}

interface InFlightEntry {
  controller: AbortController;
  promise: Promise<LyricsLookupResult>;
  subscribers: number;
  generation: number;
  globalGeneration: number;
  settled: boolean;
}

const lyricsCache = new LyricsCache({
  maxEntries: MAX_LYRICS_CACHE_ENTRIES,
  positiveTtlMs: POSITIVE_CACHE_TTL_MS,
  negativeTtlMs: NEGATIVE_CACHE_TTL_MS,
});

const inFlightLookups = new Map<string, InFlightEntry>();
const keyGenerations = new Map<string, number>();
let globalCacheGeneration = 0;

function nextKeyGeneration(key: string): number {
  const next = (keyGenerations.get(key) ?? 0) + 1;
  keyGenerations.set(key, next);
  // Prevent unbounded growth of generation counters
  if (keyGenerations.size > 500) {
    const oldest = keyGenerations.keys().next().value;
    if (oldest) keyGenerations.delete(oldest);
  }
  return next;
}

function getKeyGeneration(key: string): number {
  return keyGenerations.get(key) ?? 0;
}

function createAbortError(message = 'The operation was aborted.'): Error {
  if (typeof DOMException === 'function') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' &&
      err instanceof DOMException &&
      err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export function clearLyricsCacheForTrack(cacheKeyOrIdentity: string | LyricsRecordingIdentity): void {
  const key =
    typeof cacheKeyOrIdentity === 'string'
      ? cacheKeyOrIdentity
      : buildVersionedLyricsCacheKey(cacheKeyOrIdentity);
  nextKeyGeneration(key);
  lyricsCache.delete(cacheKeyOrIdentity);
}

export function clearAllLyricsCache(): void {
  globalCacheGeneration += 1;
  keyGenerations.clear();
  lyricsCache.clear();
  inFlightLookups.clear();
}

export function getLyricsCacheStats(): {
  cacheSize: number;
  inFlightSize: number;
  maxEntries: number;
} {
  return {
    cacheSize: lyricsCache.size,
    inFlightSize: inFlightLookups.size,
    maxEntries: lyricsCache.max,
  };
}

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const LRC_OFFSET_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const LRC_META_TAG_RE = /^\[(?:ar|ti|al|au|by|re|ve|length):.*\]$/i;

function sanitizeLyricLineText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '').trim().slice(0, MAX_LYRICS_LINE_CHARS);
}

/**
 * Parses `[mm:ss]`, `[mm:ss.xx]`, and `[mm:ss.xxx]` LRC timestamps, multiple
 * timestamps per line, metadata tags, duplicate timestamps (preserving order),
 * and bounded `[offset:+/-ms]` adjustments.
 *
 * Rejects non-string, oversized, non-finite, negative, or invalid payloads
 * without fabricating timestamps.
 */
export function parseLrcTimestamps(lrcText: string): LyricLine[] {
  if (typeof lrcText !== 'string' || !lrcText || lrcText.length > MAX_LYRICS_PAYLOAD_CHARS) {
    return [];
  }

  const parsed: Array<{ time: number; text: string; order: number }> = [];
  const rawLines = lrcText.split(/\r?\n/);
  let offsetSec = 0;
  let orderCounter = 0;

  for (const rawLine of rawLines) {
    if (parsed.length >= MAX_LYRICS_LINES) break;
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(LRC_OFFSET_RE);
    if (offsetMatch) {
      const ms = Number(offsetMatch[1]);
      if (Number.isFinite(ms)) {
        const clampedMs = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, ms));
        offsetSec = clampedMs / 1000;
      }
      continue;
    }

    if (LRC_META_TAG_RE.test(trimmed)) continue;

    LRC_TIMESTAMP_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;

    while ((match = LRC_TIMESTAMP_RE.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      if (
        !Number.isFinite(mins) ||
        !Number.isFinite(secs) ||
        mins < 0 ||
        mins >= MAX_LRC_MINUTES ||
        secs < 0 ||
        secs >= 60
      ) {
        continue;
      }
      const fracRaw = match[3] ?? '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      if (!Number.isFinite(frac)) continue;
      const computed = mins * 60 + secs + frac + offsetSec;
      if (!Number.isFinite(computed)) continue;
      timestamps.push(Math.max(0, computed));
    }

    if (timestamps.length === 0) continue;

    const text = sanitizeLyricLineText(rawLine.replace(LRC_TIMESTAMP_RE, ''));
    if (!text) continue;

    for (const time of timestamps) {
      if (parsed.length >= MAX_LYRICS_LINES) break;
      parsed.push({ time, text, order: orderCounter++ });
    }
  }

  return parsed
    .sort((a, b) => (a.time !== b.time ? a.time - b.time : a.order - b.order))
    .map(({ time, text }) => ({ time, text }));
}

function mapPlainLines(plainLyrics: unknown): LyricLine[] {
  if (typeof plainLyrics !== 'string' || !plainLyrics || plainLyrics.length > MAX_LYRICS_PAYLOAD_CHARS) {
    return [];
  }
  const result: LyricLine[] = [];
  for (const raw of plainLyrics.split(/\r?\n/)) {
    if (result.length >= MAX_LYRICS_LINES) break;
    const text = sanitizeLyricLineText(raw);
    if (text) result.push({ time: -1, text });
  }
  return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readSafeJson(res: Response): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    const text = await res.text();
    if (text.length > MAX_LYRICS_PAYLOAD_CHARS * 2) {
      return { ok: false };
    }
    if (!text.trim()) {
      return { ok: false };
    }
    const parsed: unknown = JSON.parse(text);
    return { ok: true, value: parsed };
  } catch {
    return { ok: false };
  }
}

function extractClashgramLyrics(
  data: ClashgramResponse
): { lines: LyricLine[]; isSynced: boolean; instrumental: boolean } {
  if (data.instrumental === true) {
    return { lines: [], isSynced: false, instrumental: true };
  }

  const hasTimestamp =
    typeof data.lyrics === 'string' &&
    data.lyrics.length <= MAX_LYRICS_PAYLOAD_CHARS &&
    /\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/.test(data.lyrics);

  const lrcCandidate =
    (typeof data.syncedLyrics === 'string' ? data.syncedLyrics : null) ||
    (typeof data.lrc === 'string' ? data.lrc : null) ||
    (hasTimestamp && typeof data.lyrics === 'string' ? data.lyrics : null);

  if (lrcCandidate) {
    const parsed = parseLrcTimestamps(lrcCandidate);
    if (parsed.length > 0) {
      return { lines: parsed, isSynced: true, instrumental: false };
    }
  }

  const arrayCandidate = Array.isArray(data.lines)
    ? data.lines
    : Array.isArray(data.lyrics)
    ? data.lyrics
    : null;

  if (arrayCandidate && arrayCandidate.length > 0) {
    const mapped: Array<{ time: number; text: string; order: number }> = [];
    let order = 0;
    for (const entry of arrayCandidate) {
      if (mapped.length >= MAX_LYRICS_LINES) break;
      if (!isPlainObject(entry)) continue;
      const rawText =
        typeof entry.text === 'string'
          ? entry.text
          : typeof entry.words === 'string'
          ? entry.words
          : '';
      const text = sanitizeLyricLineText(rawText);
      if (!text) continue;
      const time =
        typeof entry.time === 'number' && Number.isFinite(entry.time)
          ? entry.time
          : typeof entry.startTimeMs === 'number' && Number.isFinite(entry.startTimeMs)
          ? entry.startTimeMs / 1000
          : -1;
      if (time >= 0 && time <= MAX_LRC_MINUTES * 60) {
        mapped.push({ time, text, order: order++ });
      }
    }
    if (mapped.length > 0) {
      return {
        lines: mapped
          .sort((a, b) => (a.time !== b.time ? a.time - b.time : a.order - b.order))
          .map(({ time, text }) => ({ time, text })),
        isSynced: true,
        instrumental: false,
      };
    }
  }

  const plainCandidate =
    (typeof data.plainLyrics === 'string' ? data.plainLyrics : null) ||
    (typeof data.lyrics === 'string' && !hasTimestamp ? data.lyrics : null);
  if (plainCandidate) {
    const plainLines = mapPlainLines(plainCandidate);
    if (plainLines.length > 0) {
      return { lines: plainLines, isSynced: false, instrumental: false };
    }
  }

  return { lines: [], isSynced: false, instrumental: false };
}

export interface LyricsLookupParams {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number;
  provider?: Track['provider'];
  providerTrackId?: string;
  recordingId?: string;
  versionKind?: Track['versionKind'] | LyricsVersionKind;
  source?: Track['source'];
  audioUrl?: string;
  isDemo?: boolean;
  provenance?: TrackProvenance;
  bypassCache?: boolean;
  signal?: AbortSignal;
}

/**
 * Versioned JSON-tuple cache key capturing complete recording identity.
 * Remains backward-compatible for callers passing only `{ trackId, title, artist }`.
 */
export function buildLyricsCacheKey(params: {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number | null;
  provider?: string;
  providerTrackId?: string;
  recordingId?: string;
  versionKind?: Track['versionKind'] | LyricsVersionKind | string;
}): string {
  return buildVersionedLyricsCacheKey(params);
}

/**
 * Attaches an individual consumer's AbortSignal to a shared in-flight request
 * without allowing one consumer's cancellation to abort unrelated siblings.
 * When the LAST remaining subscriber aborts, the underlying shared fetch is aborted.
 */
function attachSubscriber(
  cacheKey: string,
  entry: InFlightEntry,
  signal?: AbortSignal
): Promise<LyricsLookupResult> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  entry.subscribers += 1;
  let released = false;

  const release = (wasAborted: boolean) => {
    if (released) return;
    released = true;
    entry.subscribers = Math.max(0, entry.subscribers - 1);
    if (wasAborted && !entry.settled && entry.subscribers === 0) {
      if (inFlightLookups.get(cacheKey) === entry) {
        inFlightLookups.delete(cacheKey);
      }
      entry.controller.abort();
    }
  };

  if (!signal) {
    return entry.promise.finally(() => release(false));
  }

  return new Promise<LyricsLookupResult>((resolve, reject) => {
    const onAbort = () => {
      release(true);
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });

    entry.promise.then(
      (result) => {
        signal.removeEventListener('abort', onAbort);
        release(false);
        resolve(result);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        release(false);
        reject(err);
      }
    );
  });
}

function isValidLrcRecord(value: unknown): value is LrcLibRecord {
  if (!isPlainObject(value)) return false;
  if (value.trackName !== undefined && typeof value.trackName !== 'string') return false;
  if (value.artistName !== undefined && typeof value.artistName !== 'string') return false;
  if (value.duration !== undefined && value.duration !== null && typeof value.duration !== 'number') {
    return false;
  }
  return true;
}

/**
 * Recording-aware verified lyrics pipeline:
 * 1. Strict F04 privacy classification (before cache, in-flight, URL, or fetch).
 * 2. LRCLIB exact `/api/get` validated via Stage-A/B identity matcher.
 * 3. LRCLIB `/api/search` scored & deterministically ranked via Stage-A/B matcher.
 *    (Synced lyrics NEVER overwrite a stronger/exact plain match or wrong artist/version.)
 * 4. Clashgram `/v1/lyrics` secondary fallback (only when still unresolved).
 */
export async function fetchSyncedLyrics({
  trackId,
  title,
  artist,
  album = '',
  durationSec = 0,
  provider,
  providerTrackId,
  recordingId,
  versionKind,
  source,
  audioUrl,
  isDemo,
  provenance,
  bypassCache = false,
  signal,
}: LyricsLookupParams): Promise<LyricsLookupResult> {
  const effectiveProvenance =
    provenance === 'local' || provenance === 'unclassified'
      ? provenance
      : classifyTrackProvenance({ id: trackId, provider, source, audioUrl, isDemo });

  // F04 Privacy Guard: never leak local or unclassified track metadata remotely
  // (checked before cache lookup, in-flight join, URL construction, or fetch calls).
  if (effectiveProvenance !== 'remote-eligible') {
    return {
      lines: [],
      source: 'none',
      status: 'empty',
    };
  }

  if (signal?.aborted) {
    throw createAbortError();
  }

  const effectiveProvider = provider ?? (source && source !== 'studio' ? source : undefined);
  const identity = buildLyricsRecordingIdentity({
    trackId,
    title,
    artist,
    album,
    durationSec,
    provider: effectiveProvider,
    providerTrackId,
    recordingId,
    versionKind,
  });

  const cleanTitle = sanitizeTrackTitle(identity.displayTitle || title) || identity.rawTitle;
  const primaryArtist = identity.primaryArtist || sanitizeLyricsTextField(artist);
  const cleanAlbum = identity.normalizedAlbum ? sanitizeLyricsTextField(album) : '';
  const cacheKey = buildVersionedLyricsCacheKey(identity);

  if (!bypassCache) {
    const cached = lyricsCache.get(identity);
    if (cached) {
      return cached;
    }

    const existing = inFlightLookups.get(cacheKey);
    if (existing && !existing.settled) {
      return attachSubscriber(cacheKey, existing, signal);
    }
  } else {
    // Explicit retry advances generation so older in-flight lookups cannot overwrite fresh data
    nextKeyGeneration(cacheKey);
  }

  const myGlobalGen = globalCacheGeneration;
  const myKeyGen = getKeyGeneration(cacheKey);
  const sharedController = new AbortController();

  const commitCache = (res: LyricsLookupResult): LyricsLookupResult => {
    if (
      res.status !== 'error' &&
      !sharedController.signal.aborted &&
      globalCacheGeneration === myGlobalGen &&
      getKeyGeneration(cacheKey) === myKeyGen
    ) {
      lyricsCache.set(identity, res);
    }
    return res;
  };

  interface MatchSelection {
    eval: LyricsMatchEvaluation;
    lines: LyricLine[];
    source: LyricsSource;
  }

  const runLookup = async (): Promise<LyricsLookupResult> => {
    let bestSynced: MatchSelection | null = null;
    let bestPlain: MatchSelection | null = null;
    let bestInstrumental: { eval: LyricsMatchEvaluation } | null = null;
    let hadProviderFailure = false;

    const considerSynced = (selection: MatchSelection) => {
      if (
        !bestSynced ||
        compareLyricsEvaluations(
          { eval: selection.eval, hasSynced: true, hasPlain: false },
          { eval: bestSynced.eval, hasSynced: true, hasPlain: false }
        ) < 0
      ) {
        bestSynced = selection;
      }
    };

    const considerPlain = (selection: MatchSelection) => {
      if (
        !bestPlain ||
        compareLyricsEvaluations(
          { eval: selection.eval, hasSynced: false, hasPlain: true },
          { eval: bestPlain.eval, hasSynced: false, hasPlain: true }
        ) < 0
      ) {
        bestPlain = selection;
      }
    };

    const considerInstrumental = (evalRes: LyricsMatchEvaluation) => {
      if (
        !bestInstrumental ||
        compareLyricsEvaluations(
          { eval: evalRes, hasSynced: false, hasPlain: false },
          { eval: bestInstrumental.eval, hasSynced: false, hasPlain: false }
        ) < 0
      ) {
        bestInstrumental = { eval: evalRes };
      }
    };

    try {
      // Step 1: LRCLIB Exact Match (`duration` in whole seconds per lrclib.net/docs)
      const exactParams = new URLSearchParams({
        track_name: cleanTitle,
        artist_name: primaryArtist,
      });
      if (cleanAlbum) exactParams.set('album_name', cleanAlbum);
      if (identity.durationSec !== null && identity.durationSec > 10) {
        exactParams.set('duration', String(Math.round(identity.durationSec)));
      }

      const exactRes = await fetch(`${LRCLIB_API_BASE}/get?${exactParams.toString()}`, {
        signal: sharedController.signal,
      });

      if (exactRes.ok) {
        const parsedExact = await readSafeJson(exactRes);
        if (!parsedExact.ok || !isValidLrcRecord(parsedExact.value)) {
          hadProviderFailure = true;
        } else {
          const record = parsedExact.value;
          const exactSyncedLines =
            typeof record.syncedLyrics === 'string' ? parseLrcTimestamps(record.syncedLyrics) : [];
          const exactPlainLines =
            typeof record.plainLyrics === 'string' ? mapPlainLines(record.plainLyrics) : [];

          // Backward-compatible exact-get handling when upstream omits metadata fields on an exact lookup
          const hasAnyRecordMeta = Boolean(record.trackName || record.artistName);
          const candidateEval = evaluateLyricsCandidate(identity, {
            id: record.id,
            provider: identity.provider,
            recordingId: record.recordingId,
            trackName: record.trackName ?? (hasAnyRecordMeta ? '' : identity.rawTitle),
            artistName: record.artistName ?? (hasAnyRecordMeta ? '' : identity.primaryArtist),
            albumName: record.albumName ?? (hasAnyRecordMeta ? '' : cleanAlbum),
            duration: record.duration ?? (hasAnyRecordMeta ? null : identity.durationSec),
            instrumental: Boolean(record.instrumental),
            hasSyncedLyrics: exactSyncedLines.length > 0,
            hasPlainLyrics: exactPlainLines.length > 0,
            sourceKind: 'exact-get',
          });

          if (candidateEval.eligible) {
            if (record.instrumental === true) {
              considerInstrumental(candidateEval);
              // Early return only when identity is strongly verified
              if (candidateEval.score >= 85 && candidateEval.exactVersionMatch) {
                return commitCache({
                  lines: [],
                  source: 'instrumental',
                  status: 'instrumental',
                });
              }
            } else if (exactSyncedLines.length > 0) {
              const sel: MatchSelection = {
                eval: candidateEval,
                lines: exactSyncedLines,
                source: 'lrclib-synced',
              };
              considerSynced(sel);
              if (
                candidateEval.artistMatchTier === 'exact-primary' &&
                candidateEval.exactVersionMatch &&
                (candidateEval.durationTier === 'strong' || candidateEval.durationTier === 'unknown')
              ) {
                return commitCache({
                  lines: exactSyncedLines,
                  source: 'lrclib-synced',
                  status: 'ready',
                });
              }
            } else if (exactPlainLines.length > 0) {
              considerPlain({
                eval: candidateEval,
                lines: exactPlainLines,
                source: 'lrclib-plain',
              });
            }
          }
        }
      } else if (exactRes.status >= 500 || exactRes.status === 429) {
        hadProviderFailure = true;
      }

      // Step 2: LRCLIB Search fallback (strict two-stage identity validation)
      const searchParams = new URLSearchParams({
        track_name: cleanTitle,
        artist_name: primaryArtist,
      });
      const searchRes = await fetch(
        `${LRCLIB_API_BASE}/search?${searchParams.toString()}`,
        { signal: sharedController.signal }
      );

      let records: LrcLibRecord[] = [];
      let searchReturnedValidArray = false;

      if (searchRes.ok) {
        const parsedSearch = await readSafeJson(searchRes);
        if (parsedSearch.ok && Array.isArray(parsedSearch.value)) {
          searchReturnedValidArray = true;
          records = parsedSearch.value.filter(isValidLrcRecord).slice(0, MAX_SEARCH_CANDIDATES);
        } else {
          hadProviderFailure = true;
        }
      } else if (searchRes.status >= 500 || searchRes.status === 429) {
        hadProviderFailure = true;
      }

      if (searchReturnedValidArray && records.length === 0 && !bestPlain && !bestSynced && !bestInstrumental) {
        const broadRes = await fetch(
          `${LRCLIB_API_BASE}/search?q=${encodeURIComponent(`${cleanTitle} ${primaryArtist}`)}`,
          { signal: sharedController.signal }
        );
        if (broadRes.ok) {
          const parsedBroad = await readSafeJson(broadRes);
          if (parsedBroad.ok && Array.isArray(parsedBroad.value)) {
            records = parsedBroad.value.filter(isValidLrcRecord).slice(0, MAX_SEARCH_CANDIDATES);
          } else {
            hadProviderFailure = true;
          }
        } else if (broadRes.status >= 500 || broadRes.status === 429) {
          hadProviderFailure = true;
        }
      }

      if (records.length > 0) {
        const evaluated = records
          .map((rec) => {
            const syncedLines =
              typeof rec.syncedLyrics === 'string' ? parseLrcTimestamps(rec.syncedLyrics) : [];
            const plainLines =
              typeof rec.plainLyrics === 'string' ? mapPlainLines(rec.plainLyrics) : [];
            const evalRes = evaluateLyricsCandidate(identity, {
              id: rec.id,
              provider: identity.provider,
              recordingId: rec.recordingId,
              trackName: rec.trackName,
              artistName: rec.artistName,
              albumName: rec.albumName,
              duration: rec.duration,
              instrumental: Boolean(rec.instrumental),
              hasSyncedLyrics: syncedLines.length > 0,
              hasPlainLyrics: plainLines.length > 0,
              sourceKind: 'search',
            });
            return { rec, eval: evalRes, syncedLines, plainLines };
          })
          .filter((item) => item.eval.eligible)
          .sort((a, b) =>
            compareLyricsEvaluations(
              {
                eval: a.eval,
                hasSynced: a.syncedLines.length > 0,
                hasPlain: a.plainLines.length > 0,
              },
              {
                eval: b.eval,
                hasSynced: b.syncedLines.length > 0,
                hasPlain: b.plainLines.length > 0,
              }
            )
          );

        for (const item of evaluated) {
          if (item.rec.instrumental === true) {
            considerInstrumental(item.eval);
            continue;
          }
          if (item.syncedLines.length > 0) {
            considerSynced({
              eval: item.eval,
              lines: item.syncedLines,
              source: 'lrclib-synced',
            });
          } else if (item.plainLines.length > 0) {
            considerPlain({
              eval: item.eval,
              lines: item.plainLines,
              source: 'lrclib-plain',
            });
          }
        }
      }

      // Resolve Step 1 + Step 2 winner using core identity-over-sync rule
      const finalSynced = bestSynced as MatchSelection | null;
      const finalPlain = bestPlain as MatchSelection | null;
      const finalInstrumental = bestInstrumental as { eval: LyricsMatchEvaluation } | null;

      if (finalSynced && (!finalPlain || canSyncedSupersedePlain(finalSynced.eval, finalPlain.eval))) {
        if (!finalInstrumental || finalSynced.eval.score >= finalInstrumental.eval.score) {
          return commitCache({
            lines: finalSynced.lines,
            source: finalSynced.source,
            status: 'ready',
          });
        }
      }

      if (finalPlain) {
        if (!finalInstrumental || finalPlain.eval.score >= finalInstrumental.eval.score) {
          return commitCache({
            lines: finalPlain.lines,
            source: finalPlain.source,
            status: 'ready',
          });
        }
      }

      if (finalInstrumental) {
        return commitCache({
          lines: [],
          source: 'instrumental',
          status: 'instrumental',
        });
      }

      // Step 3: Clashgram fallback ONLY if still empty (never overrides verified plain/instrumental)
      try {
        const clashRes = await fetch(
          `${CLASHGRAM_LYRICS_API}?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(primaryArtist)}`,
          {
            signal: sharedController.signal,
            headers: { 'X-Client-ID': 'soniq-web-player' },
          }
        );
        if (clashRes.ok) {
          const parsedClash = await readSafeJson(clashRes);
          if (parsedClash.ok && isPlainObject(parsedClash.value)) {
            const clashJson = parsedClash.value as ClashgramResponse;
            const hasClashMeta = Boolean(
              clashJson.title || clashJson.trackName || clashJson.artist || clashJson.artistName
            );
            let clashEligible = true;
            if (hasClashMeta) {
              const clashEval = evaluateLyricsCandidate(identity, {
                provider: identity.provider,
                trackName: clashJson.trackName ?? clashJson.title ?? '',
                artistName: clashJson.artistName ?? clashJson.artist ?? '',
                albumName: clashJson.albumName ?? clashJson.album ?? '',
                duration: clashJson.duration ?? null,
                instrumental: Boolean(clashJson.instrumental),
                hasSyncedLyrics: Boolean(clashJson.syncedLyrics || clashJson.lrc),
                hasPlainLyrics: Boolean(clashJson.plainLyrics || clashJson.lyrics),
                sourceKind: 'secondary',
              });
              clashEligible = clashEval.eligible;
            }
            if (clashEligible) {
              const extracted = extractClashgramLyrics(clashJson);
              if (extracted.instrumental) {
                return commitCache({
                  lines: [],
                  source: 'instrumental',
                  status: 'instrumental',
                });
              }
              if (extracted.lines.length > 0) {
                return commitCache({
                  lines: extracted.lines,
                  source: extracted.isSynced ? 'clashgram-synced' : 'clashgram-plain',
                  status: 'ready',
                });
              }
            }
          } else {
            hadProviderFailure = true;
          }
        } else if (clashRes.status >= 500 || clashRes.status === 429) {
          hadProviderFailure = true;
        }
      } catch (clashErr) {
        if (isAbortError(clashErr)) {
          throw clashErr;
        }
        hadProviderFailure = true;
      }
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      hadProviderFailure = true;
    }

    if (hadProviderFailure) {
      return {
        lines: [],
        source: 'none',
        status: 'error',
        errorMessage: 'Lyrics service temporarily unavailable.',
      };
    }

    return commitCache({
      lines: [],
      source: 'none',
      status: 'empty',
    });
  };

  const entry: InFlightEntry = {
    controller: sharedController,
    promise: null as unknown as Promise<LyricsLookupResult>,
    subscribers: 0,
    generation: myKeyGen,
    globalGeneration: myGlobalGen,
    settled: false,
  };

  entry.promise = runLookup();

  const shouldTrackShared = !bypassCache;
  if (shouldTrackShared) {
    inFlightLookups.set(cacheKey, entry);
  }

  void entry.promise
    .finally(() => {
      entry.settled = true;
      if (shouldTrackShared && inFlightLookups.get(cacheKey) === entry) {
        inFlightLookups.delete(cacheKey);
      }
    })
    .catch(() => {
      // Prevent unhandled rejection on internal cleanup branch; subscribers receive original error
    });

  return attachSubscriber(cacheKey, entry, signal);
}
