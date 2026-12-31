import type { LyricLine, LyricsSource, LyricsStatus, Track } from '../types/soniq';
import {
  classifyTrackProvenance,
  type TrackProvenance,
} from './trackPrivacy';

const LRCLIB_API_BASE = 'https://lrclib.net/api';
const CLASHGRAM_LYRICS_API = 'https://clashgram.org/v1/lyrics';
const POSITIVE_CACHE_TTL_MS = 30 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_LYRICS_CACHE_ENTRIES = 120;

interface LrcLibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

interface ClashgramLineItem {
  time?: number;
  startTimeMs?: number;
  text?: string;
  words?: string;
}

interface ClashgramResponse {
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

interface CachedEntry {
  result: LyricsLookupResult;
  cachedAt: number;
}

const lyricsCache = new Map<string, CachedEntry>();
const inFlightLookups = new Map<string, Promise<LyricsLookupResult>>();

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

function pruneLyricsCache(): void {
  const now = Date.now();
  for (const [k, entry] of lyricsCache.entries()) {
    const ttl =
      entry.result.status === 'empty'
        ? NEGATIVE_CACHE_TTL_MS
        : POSITIVE_CACHE_TTL_MS;
    if (now - entry.cachedAt >= ttl) {
      lyricsCache.delete(k);
    }
  }
  while (lyricsCache.size > MAX_LYRICS_CACHE_ENTRIES) {
    const oldestKey = lyricsCache.keys().next().value;
    if (!oldestKey) break;
    lyricsCache.delete(oldestKey);
  }
}

export function clearLyricsCacheForTrack(cacheKey: string): void {
  lyricsCache.delete(cacheKey);
}

export function clearAllLyricsCache(): void {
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
    maxEntries: MAX_LYRICS_CACHE_ENTRIES,
  };
}

/**
 * Strips noisy release labels like `(Official Video)`, `(Audio)`, `(Remastered)`,
 * preserving meaningful words and non-Latin Unicode scripts.
 */
export function sanitizeTrackTitle(rawTitle: string): string {
  return rawTitle
    .normalize('NFKC')
    .replace(
      /\s*[(\[]\s*(?:official\b[^)\]]*|audio\b[^)\]]*|video\b[^)\]]*|lyric(?:s)?\b[^)\]]*|visualizer\b[^)\]]*|remaster(?:ed)?\b[^)\]]*|feat\.?[^)\]]*|ft\.?[^)\]]*|explicit\b[^)\]]*|clean\b[^)\]]*|deluxe\b[^)\]]*|radio\s*edit\b[^)\]]*|bonus\s*track\b[^)\]]*)[)\]]/gi,
      ''
    )
    .replace(
      /\s*[-–—]\s*(?:remaster(?:ed)?|official\s*(?:audio|video)|radio\s*edit|single\s*version)\b.*$/i,
      ''
    )
    .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function extractArtistTokens(rawArtist: string): string[] {
  const cleaned = rawArtist
    .normalize('NFKC')
    .replace(/\s+(?:feat\.?|ft\.?|&|x|,)\s+/gi, ',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return cleaned;
}

function normalizeMatch(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const LRC_OFFSET_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const LRC_META_TAG_RE = /^\[(?:ar|ti|al|au|by|re|ve|length):.*\]$/i;

/**
 * Parses `[mm:ss.xx]` / `[mm:ss.xxx]` LRC timestamps, multiple timestamps per line,
 * metadata tags, and `[offset:+/-ms]` adjustments.
 */
export function parseLrcTimestamps(lrcText: string): LyricLine[] {
  const parsed: LyricLine[] = [];
  const rawLines = lrcText.split(/\r?\n/);
  let offsetSec = 0;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const offsetMatch = trimmed.match(LRC_OFFSET_RE);
    if (offsetMatch) {
      const ms = Number(offsetMatch[1]);
      if (Number.isFinite(ms)) {
        offsetSec = ms / 1000;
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
      if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) continue;
      const fracRaw = match[3] ?? '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      if (!Number.isFinite(frac)) continue;
      timestamps.push(Math.max(0, mins * 60 + secs + frac + offsetSec));
    }

    if (timestamps.length === 0) continue;

    const text = rawLine.replace(LRC_TIMESTAMP_RE, '').trim();
    if (!text) continue;

    for (const time of timestamps) {
      parsed.push({ time, text });
    }
  }

  return parsed.sort((a, b) => a.time - b.time);
}

function mapPlainLines(plainLyrics: string): LyricLine[] {
  return plainLyrics
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((text) => ({ time: -1, text }));
}

function scoreLrcCandidate(
  record: LrcLibRecord,
  cleanTitle: string,
  artistTokens: string[],
  albumName: string,
  durationSec: number
): number {
  const rTitle = normalizeMatch(sanitizeTrackTitle(record.trackName ?? ''));
  const tTitle = normalizeMatch(cleanTitle);
  const rArtist = normalizeMatch(record.artistName ?? '');

  if (!rTitle || !tTitle) return -999;

  let score = 0;
  if (rTitle === tTitle) score += 200;
  else if (rTitle.startsWith(tTitle) || tTitle.startsWith(rTitle)) score += 120;
  else if (rTitle.includes(tTitle) || tTitle.includes(rTitle)) score += 70;
  else return -500;

  if (artistTokens.length > 0 && rArtist) {
    let matchedArtist = false;
    for (const artistPart of artistTokens) {
      const partNorm = normalizeMatch(artistPart);
      if (!partNorm) continue;
      if (
        rArtist === partNorm ||
        rArtist.includes(partNorm) ||
        partNorm.includes(rArtist)
      ) {
        matchedArtist = true;
        score += 150;
        break;
      }
      const subTokens = partNorm.split(' ').filter((w) => w.length > 2);
      if (subTokens.some((tok) => rArtist.includes(tok))) {
        matchedArtist = true;
        score += 80;
        break;
      }
    }
    if (!matchedArtist) return -400;
  }

  if (albumName && record.albumName) {
    const rAlbum = normalizeMatch(record.albumName);
    const tAlbum = normalizeMatch(albumName);
    if (rAlbum && tAlbum && (rAlbum === tAlbum || rAlbum.includes(tAlbum))) {
      score += 40;
    }
  }

  if (
    durationSec > 10 &&
    typeof record.duration === 'number' &&
    record.duration > 10
  ) {
    const diff = Math.abs(record.duration - durationSec);
    if (diff <= 3) score += 90;
    else if (diff <= 8) score += 45;
    else if (diff <= 15) score += 10;
    else return -300;
  }

  if (record.syncedLyrics) score += 25;
  return score;
}

function extractClashgramLyrics(
  data: ClashgramResponse
): { lines: LyricLine[]; isSynced: boolean; instrumental: boolean } {
  if (data.instrumental) {
    return { lines: [], isSynced: false, instrumental: true };
  }

  const hasTimestamp =
    typeof data.lyrics === 'string' &&
    /\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/.test(data.lyrics);

  const lrcCandidate =
    data.syncedLyrics ||
    data.lrc ||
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
    const mapped: LyricLine[] = [];
    for (const entry of arrayCandidate) {
      const text = (entry.text ?? entry.words ?? '').trim();
      if (!text) continue;
      const time =
        typeof entry.time === 'number'
          ? entry.time
          : typeof entry.startTimeMs === 'number'
          ? entry.startTimeMs / 1000
          : -1;
      if (time >= 0) {
        mapped.push({ time, text });
      }
    }
    if (mapped.length > 0) {
      return {
        lines: mapped.sort((a, b) => a.time - b.time),
        isSynced: true,
        instrumental: false,
      };
    }
  }

  const plainCandidate =
    data.plainLyrics ||
    (typeof data.lyrics === 'string' ? data.lyrics : null);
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
  source?: Track['source'];
  audioUrl?: string;
  isDemo?: boolean;
  provenance?: TrackProvenance;
  bypassCache?: boolean;
  signal?: AbortSignal;
}

export function buildLyricsCacheKey(params: {
  trackId: string;
  title: string;
  artist: string;
}): string {
  return `${params.trackId}::${sanitizeTrackTitle(params.title).toLowerCase()}::${params.artist.toLowerCase()}`;
}

/**
 * 3-step verified lyrics pipeline:
 * 1. LRCLIB exact `/api/get` with `track_name`, `artist_name`, `album_name`, `duration` (seconds)
 * 2. LRCLIB `/api/search` with duration & artist/title scoring validation
 * 3. Clashgram `/v1/lyrics` (with X-Client-ID) secondary fallback
 */
export async function fetchSyncedLyrics({
  trackId,
  title,
  artist,
  album = '',
  durationSec = 0,
  provider,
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
  // (checked before cache lookup, URL construction, or fetch calls).
  if (effectiveProvenance !== 'remote-eligible') {
    return {
      lines: [],
      source: 'none',
      status: 'empty',
    };
  }

  const cleanTitle = sanitizeTrackTitle(title) || title.trim();
  const artistTokens = extractArtistTokens(artist);
  const primaryArtist = artistTokens[0] || artist.trim();
  const cleanAlbum =
    album && !/open audio|local device library|single/i.test(album) ? album.trim() : '';

  const cacheKey = buildLyricsCacheKey({ trackId, title, artist });

  if (!bypassCache) {
    const entry = lyricsCache.get(cacheKey);
    if (entry) {
      const ttl =
        entry.result.status === 'empty'
          ? NEGATIVE_CACHE_TTL_MS
          : POSITIVE_CACHE_TTL_MS;
      if (Date.now() - entry.cachedAt < ttl) {
        // Refresh LRU ordering
        lyricsCache.delete(cacheKey);
        lyricsCache.set(cacheKey, entry);
        return entry.result;
      }
      lyricsCache.delete(cacheKey);
    }

    // F21: Deduplicate concurrent identical lookups when no caller-specific abort signal
    // risks cancelling a sibling subscriber.
    if (!signal) {
      const existing = inFlightLookups.get(cacheKey);
      if (existing) {
        return existing;
      }
    }
  }

  let plainBackup: LyricsLookupResult | null = null;
  let instrumentalMatch = false;
  let hadProviderFailure = false;

  const commitCache = (res: LyricsLookupResult): LyricsLookupResult => {
    if (res.status !== 'error') {
      lyricsCache.delete(cacheKey);
      lyricsCache.set(cacheKey, { result: res, cachedAt: Date.now() });
      pruneLyricsCache();
    }
    return res;
  };

  const runLookup = async (): Promise<LyricsLookupResult> => {
    try {
    // Step 1: LRCLIB Exact Match (`duration` in whole seconds per lrclib.net/docs)
    const exactParams = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    if (cleanAlbum) exactParams.set('album_name', cleanAlbum);
    if (durationSec > 10) exactParams.set('duration', String(Math.round(durationSec)));

    const exactRes = await fetch(`${LRCLIB_API_BASE}/get?${exactParams.toString()}`, {
      signal,
    });

    if (exactRes.ok) {
      const record = (await exactRes.json()) as LrcLibRecord;
      if (record.instrumental) {
        return commitCache({
          lines: [],
          source: 'instrumental',
          status: 'instrumental',
        });
      }
      if (record.syncedLyrics) {
        const lines = parseLrcTimestamps(record.syncedLyrics);
        if (lines.length > 0) {
          return commitCache({
            lines,
            source: 'lrclib-synced',
            status: 'ready',
          });
        }
      }
      if (record.plainLyrics) {
        const lines = mapPlainLines(record.plainLyrics);
        if (lines.length > 0) {
          plainBackup = {
            lines,
            source: 'lrclib-plain',
            status: 'ready',
          };
        }
      }
    } else if (exactRes.status >= 500 || exactRes.status === 429) {
      hadProviderFailure = true;
    }

    // Step 2: LRCLIB Search fallback scored by title, artist, album, and closest duration
    const searchParams = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    let searchRes = await fetch(
      `${LRCLIB_API_BASE}/search?${searchParams.toString()}`,
      { signal }
    );
    let records: LrcLibRecord[] = searchRes.ok
      ? ((await searchRes.json()) as LrcLibRecord[])
      : [];

    if (!searchRes.ok && (searchRes.status >= 500 || searchRes.status === 429)) {
      hadProviderFailure = true;
    }

    if (Array.isArray(records) && records.length === 0) {
      const broadRes = await fetch(
        `${LRCLIB_API_BASE}/search?q=${encodeURIComponent(
          `${cleanTitle} ${primaryArtist}`
        )}`,
        { signal }
      );
      if (broadRes.ok) {
        records = (await broadRes.json()) as LrcLibRecord[];
      } else if (broadRes.status >= 500 || broadRes.status === 429) {
        hadProviderFailure = true;
      }
    }

    if (Array.isArray(records) && records.length > 0) {
      const scored = records
        .map((rec) => ({
          rec,
          score: scoreLrcCandidate(
            rec,
            cleanTitle,
            artistTokens,
            cleanAlbum,
            durationSec
          ),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);

      for (const { rec } of scored) {
        if (rec.instrumental) {
          instrumentalMatch = true;
          continue;
        }
        if (rec.syncedLyrics) {
          const lines = parseLrcTimestamps(rec.syncedLyrics);
          if (lines.length > 0) {
            return commitCache({
              lines,
              source: 'lrclib-synced',
              status: 'ready',
            });
          }
        }
        if (!plainBackup && rec.plainLyrics) {
          const lines = mapPlainLines(rec.plainLyrics);
          if (lines.length > 0) {
            plainBackup = {
              lines,
              source: 'lrclib-plain',
              status: 'ready',
            };
          }
        }
      }
    }

    // Step 3: Clashgram fallback only if still empty (sending required X-Client-ID header)
    if (!plainBackup && !instrumentalMatch) {
      try {
        const clashRes = await fetch(
          `${CLASHGRAM_LYRICS_API}?title=${encodeURIComponent(
            cleanTitle
          )}&artist=${encodeURIComponent(primaryArtist)}`,
          {
            signal,
            headers: { 'X-Client-ID': 'soniq-web-player' },
          }
        );
        if (clashRes.ok) {
          const clashJson = (await clashRes.json()) as ClashgramResponse;
          const extracted = extractClashgramLyrics(clashJson);
          if (extracted.instrumental) {
            instrumentalMatch = true;
          } else if (extracted.lines.length > 0) {
            if (extracted.isSynced) {
              return commitCache({
                lines: extracted.lines,
                source: 'clashgram-synced',
                status: 'ready',
              });
            }
            plainBackup = {
              lines: extracted.lines,
              source: 'clashgram-plain',
              status: 'ready',
            };
          }
        }
      } catch (clashErr) {
        if (isAbortError(clashErr)) {
          throw clashErr;
        }
      }
    }
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    hadProviderFailure = true;
  }

  if (plainBackup) {
    return commitCache(plainBackup);
  }

  if (instrumentalMatch) {
    return commitCache({
      lines: [],
      source: 'instrumental',
      status: 'instrumental',
    });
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

  const promise = runLookup();
  if (!bypassCache && !signal) {
    inFlightLookups.set(cacheKey, promise);
    void promise
      .finally(() => {
        if (inFlightLookups.get(cacheKey) === promise) {
          inFlightLookups.delete(cacheKey);
        }
      })
      .catch(() => {
        // Prevent unhandled rejection from the cleanup branch; caller receives original promise
      });
  }
  return promise;
}
