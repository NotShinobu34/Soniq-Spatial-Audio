import type { LyricLine, MoodPromptId, Track } from '../types/soniq';

const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP_NAME = 'SONIQ';
const LRCLIB_API_BASE = 'https://lrclib.net/api';

interface AudiusArtwork {
  '150x150'?: string;
  '480x480'?: string;
  '1000x1000'?: string;
}

interface AudiusUser {
  name?: string;
  handle?: string;
}

interface AudiusTrackItem {
  id?: string | number;
  title?: string;
  genre?: string;
  mood?: string;
  duration?: number;
  bpm?: number;
  artwork?: AudiusArtwork | null;
  user?: AudiusUser | null;
}

interface AudiusResponse {
  data?: AudiusTrackItem[];
}

interface LrcLibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface LyricsLookupResult {
  lines: LyricLine[];
  source: 'lrclib-synced' | 'lrclib-plain' | 'none';
}

const COVER_PALETTES = [
  {
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    gradient: 'linear-gradient(135deg, #064e3b 0%, #10b981 48%, #312e81 100%)',
  },
  {
    accentHex: '#8B5CF6',
    secondaryHex: '#06B6D4',
    gradient: 'linear-gradient(135deg, #4c1d95 0%, #8b5cf6 52%, #06b6d4 100%)',
  },
  {
    accentHex: '#06B6D4',
    secondaryHex: '#10B981',
    gradient: 'linear-gradient(135deg, #0e7490 0%, #2dd4bf 45%, #312e81 100%)',
  },
  {
    accentHex: '#F59E0B',
    secondaryHex: '#10B981',
    gradient: 'linear-gradient(135deg, #78350f 0%, #d97706 48%, #059669 100%)',
  },
  {
    accentHex: '#EC4899',
    secondaryHex: '#8B5CF6',
    gradient: 'linear-gradient(135deg, #831843 0%, #db2777 52%, #6d28d9 100%)',
  },
];

const lyricsCache = new Map<string, LyricsLookupResult>();

function hashIndex(input: string, mod: number): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % mod;
}

function inferSynthProfile(
  genre: string,
  bpm: number
): {
  synthConfig: Track['synthConfig'];
  moodAffinity: Record<MoodPromptId, number>;
} {
  const g = genre.toLowerCase();
  if (
    g.includes('electronic') ||
    g.includes('techno') ||
    g.includes('house') ||
    g.includes('dubstep') ||
    g.includes('drum') ||
    g.includes('trap') ||
    bpm >= 115
  ) {
    return {
      synthConfig: {
        baseFreq: 138.59,
        chordOffsets: [0, 3, 7, 11, 15],
        pulseDivisor: 4,
        filterCutoff: 1750,
        waveform: 'sawtooth',
        subWaveform: 'triangle',
        textureType: 'arp',
      },
      moodAffinity: {
        'kinetic-drive': 95,
        'spatial-drift': 84,
        'deep-focus': 62,
        'analog-warmth': 44,
      },
    };
  }

  if (
    g.includes('ambient') ||
    g.includes('classical') ||
    g.includes('acoustic') ||
    g.includes('folk') ||
    g.includes('jazz')
  ) {
    return {
      synthConfig: {
        baseFreq: 146.83,
        chordOffsets: [0, 4, 7, 11, 14],
        pulseDivisor: 2,
        filterCutoff: 1120,
        waveform: 'sine',
        subWaveform: 'sine',
        textureType: 'rain',
      },
      moodAffinity: {
        'analog-warmth': 94,
        'spatial-drift': 92,
        'deep-focus': 88,
        'kinetic-drive': 38,
      },
    };
  }

  return {
    synthConfig: {
      baseFreq: 174.61,
      chordOffsets: [0, 3, 7, 10, 14],
      pulseDivisor: 2,
      filterCutoff: 960,
      waveform: 'triangle',
      subWaveform: 'sine',
      textureType: 'vinyl',
    },
    moodAffinity: {
      'deep-focus': 92,
      'analog-warmth': 86,
      'spatial-drift': 84,
      'kinetic-drive': 64,
    },
  };
}

function mapAudiusTrack(item: AudiusTrackItem): Track | null {
  if (item.id === undefined || item.id === null) return null;
  const rawId = String(item.id);
  const title = (item.title ?? 'Untitled Stream').trim();
  const artist = (item.user?.name || item.user?.handle || 'Audius Artist').trim();
  const genre = (item.genre || 'Electronic').trim();
  const bpm =
    typeof item.bpm === 'number' && item.bpm > 40 && item.bpm < 220
      ? Math.round(item.bpm)
      : 108;
  const durationSec =
    typeof item.duration === 'number' && item.duration > 10
      ? Math.round(item.duration)
      : 210;

  const palette = COVER_PALETTES[hashIndex(rawId, COVER_PALETTES.length)];
  const artworkUrl =
    item.artwork?.['480x480'] ||
    item.artwork?.['1000x1000'] ||
    item.artwork?.['150x150'] ||
    undefined;

  const { synthConfig, moodAffinity } = inferSynthProfile(genre, bpm);

  return {
    id: `audius-${rawId}`,
    title,
    artist,
    album: item.mood ? `${item.mood} · Audius` : 'Audius Open Audio',
    genre,
    moodLabel: item.mood || `${genre} Stream`,
    bpm,
    durationSec,
    bitrate: 'AUDIUS STREAM · 320/FLAC',
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    artworkUrl,
    source: 'audius',
    lyricsSource: 'studio',
    keySignature: 'Dynamic Key',
    audioUrl: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(
      rawId
    )}/stream?app_name=${AUDIUS_APP_NAME}`,
    moodAffinity,
    synthConfig,
    lyrics: [
      { time: 0, text: `${title} — ${artist}` },
      { time: 10, text: 'Streaming live via Audius Open Audio...' },
    ],
  };
}

export async function fetchTrendingTracks(
  limit = 20,
  signal?: AbortSignal
): Promise<Track[]> {
  try {
    const res = await fetch(
      `${AUDIUS_API_BASE}/tracks/trending?app_name=${AUDIUS_APP_NAME}&limit=${limit}`,
      { signal }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as AudiusResponse;
    const items = Array.isArray(json.data) ? json.data : [];
    return items
      .map(mapAudiusTrack)
      .filter((t): t is Track => t !== null);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

export async function searchAudiusTracks(
  query: string,
  limit = 24,
  signal?: AbortSignal
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const res = await fetch(
      `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(
        trimmed
      )}&app_name=${AUDIUS_APP_NAME}&limit=${limit}`,
      { signal }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as AudiusResponse;
    const items = Array.isArray(json.data) ? json.data : [];
    return items
      .map(mapAudiusTrack)
      .filter((t): t is Track => t !== null);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

const LRC_TIMESTAMP_RE = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

/**
 * Parses standard LRC `[mm:ss.xx]` or `[mm:ss.xxx]` lines into sorted `{ time, text }[]`.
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

export async function fetchSyncedLyrics(
  title: string,
  artist: string,
  durationSec = 210,
  signal?: AbortSignal
): Promise<LyricsLookupResult> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;

  const cached = lyricsCache.get(cacheKey);
  if (cached) return cached;

  try {
    // 1. Exact lookup via /api/get
    const getUrl = `${LRCLIB_API_BASE}/get?track_name=${encodeURIComponent(
      cleanTitle
    )}&artist_name=${encodeURIComponent(cleanArtist)}`;
    const getRes = await fetch(getUrl, { signal });

    if (getRes.ok) {
      const record = (await getRes.json()) as LrcLibRecord;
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
          const result: LyricsLookupResult = { lines, source: 'lrclib-plain' };
          lyricsCache.set(cacheKey, result);
          return result;
        }
      }
    }

    // 2. Fallback fuzzy lookup via /api/search
    const searchUrl = `${LRCLIB_API_BASE}/search?q=${encodeURIComponent(
      `${cleanTitle} ${cleanArtist}`
    )}`;
    const searchRes = await fetch(searchUrl, { signal });
    if (searchRes.ok) {
      const records = (await searchRes.json()) as LrcLibRecord[];
      if (Array.isArray(records) && records.length > 0) {
        const syncedCandidate = records.find((r) => Boolean(r.syncedLyrics));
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
        const plainCandidate = records.find((r) => Boolean(r.plainLyrics));
        if (plainCandidate?.plainLyrics) {
          const lines = mapPlainLyricsToTimed(
            plainCandidate.plainLyrics,
            durationSec
          );
          if (lines.length > 0) {
            const result: LyricsLookupResult = {
              lines,
              source: 'lrclib-plain',
            };
            lyricsCache.set(cacheKey, result);
            return result;
          }
        }
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
  }

  return { lines: [], source: 'none' };
}

export function createTrackFromLocalFile(file: File): Track {
  const objectUrl = URL.createObjectURL(file);
  const baseName = file.name.replace(/\.[^.]+$/, '').trim() || 'Local Track';
  const extMatch = file.name.match(/\.([^.]+)$/);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';

  let artist = 'Local Studio File';
  let title = baseName;
  const separatorIdx = baseName.indexOf(' - ');
  if (separatorIdx > 0) {
    artist = baseName.slice(0, separatorIdx).trim() || artist;
    title = baseName.slice(separatorIdx + 3).trim() || title;
  }

  const palette = COVER_PALETTES[hashIndex(file.name, COVER_PALETTES.length)];
  const uniqueId = `local-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;

  return {
    id: uniqueId,
    title,
    artist,
    album: 'Local Device Library',
    genre: ext === 'FLAC' || ext === 'WAV' ? 'Lossless Import' : 'Local MP3',
    moodLabel: `Local ${ext} Master`,
    bpm: 110,
    durationSec: 200,
    bitrate: ext === 'FLAC' ? '24-BIT / LOCAL FLAC' : `LOCAL ${ext} STREAM`,
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    source: 'local',
    lyricsSource: 'studio',
    keySignature: 'Native PCM',
    audioUrl: objectUrl,
    moodAffinity: {
      'deep-focus': 90,
      'analog-warmth': 90,
      'spatial-drift': 90,
      'kinetic-drive': 80,
    },
    synthConfig: {
      baseFreq: 164.81,
      chordOffsets: [0, 3, 7, 10, 14],
      pulseDivisor: 2,
      filterCutoff: 1200,
      waveform: 'triangle',
      subWaveform: 'sine',
      textureType: 'vinyl',
    },
    lyrics: [
      { time: 0, text: `${title} — ${artist}` },
      { time: 8, text: 'Searching LRCLIB for millisecond-synced lyrics...' },
    ],
  };
}
