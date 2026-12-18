import type { LyricLine, LyricsSource } from '../types/soniq';

const LRCLIB_API_BASE = 'https://lrclib.net/api';
const CLASHGRAM_LYRICS_API = 'https://clashgram.org/v1/lyrics';

interface LrcLibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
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
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  lrc?: string | null;
  lyrics?: string | ClashgramLineItem[] | null;
  lines?: ClashgramLineItem[] | null;
}

export interface LyricsLookupResult {
  lines: LyricLine[];
  source: LyricsSource;
}

const lyricsCache = new Map<string, LyricsLookupResult>();

/**
 * Strips bracketed/parenthetical suffixes like `(Official Video)`, `(Audio)`,
 * `(Remastered)`, `(feat. ...)`, and trailing `- Remastered` tags before lookup.
 */
export function sanitizeTrackTitle(rawTitle: string): string {
  return rawTitle
    .replace(
      /\s*[(\[]\s*(?:official\b[^)\]]*|audio\b[^)\]]*|video\b[^)\]]*|lyric(?:s)?\b[^)\]]*|visualizer\b[^)\]]*|remaster(?:ed)?\b[^)\]]*|feat\.?[^)\]]*|ft\.?[^)\]]*|explicit\b[^)\]]*|clean\b[^)\]]*|deluxe\b[^)\]]*|radio\s*edit\b[^)\]]*|live\b[^)\]]*|mono\b[^)\]]*|stereo\b[^)\]]*|bonus\s*track\b[^)\]]*)[)\]]/gi,
      ''
    )
    .replace(
      /\s*[-–—]\s*(?:remaster(?:ed)?|official\s*(?:audio|video)|radio\s*edit|single\s*version|live\b).*$/i,
      ''
    )
    .replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function sanitizeArtistName(rawArtist: string): string {
  return rawArtist
    .replace(/\s+(?:feat\.?|ft\.?|&|x)\s+.*$/i, '')
    .split(',')[0]
    .trim();
}

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

/**
 * Parses standard `[mm:ss.xx]` or `[mm:ss.xxx]` LRC timestamps into `{ time, text }[]`.
 */
export function parseLrcTimestamps(lrcText: string): LyricLine[] {
  const parsed: LyricLine[] = [];
  const rawLines = lrcText.split(/\r?\n/);

  for (const rawLine of rawLines) {
    LRC_TIMESTAMP_RE.lastIndex = 0;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;

    while ((match = LRC_TIMESTAMP_RE.exec(rawLine)) !== null) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac = Number(fracRaw) / Math.pow(10, fracRaw.length);
      timestamps.push(mins * 60 + secs + frac);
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

function mapPlainLyricsToTimed(
  plainLyrics: string,
  durationSec: number
): LyricLine[] {
  const lines = plainLyrics
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const totalSpan = Math.max(30, durationSec * 0.88);
  const step = totalSpan / lines.length;
  return lines.map((text, idx) => ({
    time: Number((idx * step).toFixed(2)),
    text,
  }));
}

function extractClashgramLyrics(
  data: ClashgramResponse,
  durationSec: number
): { lines: LyricLine[]; isSynced: boolean } {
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
      return { lines: parsed, isSynced: true };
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
      };
    }
  }

  const plainCandidate =
    data.plainLyrics ||
    (typeof data.lyrics === 'string' ? data.lyrics : null);
  if (plainCandidate) {
    const plainLines = mapPlainLyricsToTimed(plainCandidate, durationSec);
    if (plainLines.length > 0) {
      return { lines: plainLines, isSynced: false };
    }
  }

  return { lines: [], isSynced: false };
}

function normalizeMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMatchingLrcRecord(
  record: LrcLibRecord,
  cleanTitle: string,
  cleanArtist: string,
  durationSec: number
): boolean {
  const rTitle = normalizeMatch(sanitizeTrackTitle(record.trackName ?? ''));
  const tTitle = normalizeMatch(cleanTitle);
  const rArtist = normalizeMatch(record.artistName ?? '');
  const tArtist = normalizeMatch(cleanArtist);

  if (!rTitle || !tTitle) return false;
  const titleMatches =
    rTitle === tTitle || rTitle.includes(tTitle) || tTitle.includes(rTitle);
  if (!titleMatches) return false;

  if (tArtist && rArtist) {
    const artistTokens = tArtist.split(' ').filter((w) => w.length > 2);
    const artistMatches =
      rArtist === tArtist ||
      rArtist.includes(tArtist) ||
      tArtist.includes(rArtist) ||
      artistTokens.some((token) => rArtist.includes(token));
    if (!artistMatches) return false;
  }

  if (
    durationSec > 45 &&
    typeof record.duration === 'number' &&
    record.duration > 15 &&
    Math.abs(record.duration - durationSec) > 35
  ) {
    return false;
  }

  return true;
}

/**
 * 3-step real lyrics pipeline:
 * 1. Exact LRCLIB `/api/get`
 * 2. LastWave / Clashgram `/v1/lyrics` fallback
 * 3. LRCLIB `/api/search` fuzzy fallback
 */
export async function fetchSyncedLyrics(
  title: string,
  artist: string,
  durationSec = 210,
  signal?: AbortSignal
): Promise<LyricsLookupResult> {
  const cleanTitle = sanitizeTrackTitle(title) || title.trim();
  const cleanArtist = sanitizeArtistName(artist) || artist.trim();
  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;

  const cached = lyricsCache.get(cacheKey);
  if (cached) return cached;

  let plainBackup: LyricsLookupResult | null = null;

  try {
    // Step 1: Exact Synced Match via LRCLIB /api/get
    const exactUrl = `${LRCLIB_API_BASE}/get?track_name=${encodeURIComponent(
      cleanTitle
    )}&artist_name=${encodeURIComponent(cleanArtist)}`;
    const exactRes = await fetch(exactUrl, { signal });

    if (exactRes.ok) {
      const record = (await exactRes.json()) as LrcLibRecord;
      if (record.syncedLyrics) {
        const lines = parseLrcTimestamps(record.syncedLyrics);
        if (lines.length > 0) {
          const result: LyricsLookupResult = { lines, source: 'lrclib-synced' };
          lyricsCache.set(cacheKey, result);
          return result;
        }
      }
      if (record.plainLyrics) {
        const lines = mapPlainLyricsToTimed(record.plainLyrics, durationSec);
        if (lines.length > 0) {
          plainBackup = { lines, source: 'lrclib-plain' };
        }
      }
    }

    // Step 2: LastWave Lyrics API Fallback via clashgram.org/v1/lyrics
    try {
      const clashUrl = `${CLASHGRAM_LYRICS_API}?title=${encodeURIComponent(
        cleanTitle
      )}&artist=${encodeURIComponent(cleanArtist)}`;
      const clashRes = await fetch(clashUrl, { signal });
      if (clashRes.ok) {
        const clashJson = (await clashRes.json()) as ClashgramResponse;
        const extracted = extractClashgramLyrics(clashJson, durationSec);
        if (extracted.lines.length > 0) {
          if (extracted.isSynced) {
            const result: LyricsLookupResult = {
              lines: extracted.lines,
              source: 'clashgram-synced',
            };
            lyricsCache.set(cacheKey, result);
            return result;
          }
          if (!plainBackup) {
            plainBackup = {
              lines: extracted.lines,
              source: 'clashgram-plain',
            };
          }
        }
      }
    } catch (clashErr) {
      if (clashErr instanceof DOMException && clashErr.name === 'AbortError') {
        throw clashErr;
      }
      // Proceed to Step 3 on Clashgram failure
    }

    // Step 3: Fuzzy Search Fallback via LRCLIB /api/search (strict artist/title verified)
    const searchUrl = `${LRCLIB_API_BASE}/search?q=${encodeURIComponent(
      `${cleanTitle} ${cleanArtist}`
    )}`;
    const searchRes = await fetch(searchUrl, { signal });
    if (searchRes.ok) {
      const records = (await searchRes.json()) as LrcLibRecord[];
      if (Array.isArray(records) && records.length > 0) {
        const verifiedRecords = records.filter((r) =>
          isMatchingLrcRecord(r, cleanTitle, cleanArtist, durationSec)
        );
        const syncedCandidate = verifiedRecords.find((r) =>
          Boolean(r.syncedLyrics)
        );
        if (syncedCandidate?.syncedLyrics) {
          const lines = parseLrcTimestamps(syncedCandidate.syncedLyrics);
          if (lines.length > 0) {
            const result: LyricsLookupResult = {
              lines,
              source: 'lrclib-synced',
            };
            lyricsCache.set(cacheKey, result);
            return result;
          }
        }

        if (!plainBackup) {
          const plainCandidate = verifiedRecords.find((r) =>
            Boolean(r.plainLyrics)
          );
          if (plainCandidate?.plainLyrics) {
            const lines = mapPlainLyricsToTimed(
              plainCandidate.plainLyrics,
              durationSec
            );
            if (lines.length > 0) {
              plainBackup = { lines, source: 'lrclib-plain' };
            }
          }
        }
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
  }

  if (plainBackup) {
    lyricsCache.set(cacheKey, plainBackup);
    return plainBackup;
  }

  const emptyResult: LyricsLookupResult = { lines: [], source: 'none' };
  return emptyResult;
}
