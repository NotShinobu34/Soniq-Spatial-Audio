import type { LyricLine, MoodPromptId, Track } from '../types/soniq';

const ITUNES_API_BASE = 'https://itunes.apple.com/search';
const LRCLIB_API_BASE = 'https://lrclib.net/api';

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

const NON_ORIGINAL_PATTERNS = [
  'karaoke',
  'tribute',
  'made famous',
  'cover',
  'instrumental',
  'remix',
  'sped up',
  'slowed',
  'nightcore',
  '8d audio',
  'piano version',
  'lofi version',
  'ringtone',
  'soundalike',
];

interface ItunesSongItem {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  trackNumber?: number;
}

interface ItunesSearchResponse {
  results?: ItunesSongItem[];
}

interface PipedSearchItem {
  url?: string;
  title?: string;
  uploaderName?: string;
}

interface PipedAudioStream {
  url?: string;
  mimeType?: string;
  bitrate?: number;
}

interface PipedStreamsResponse {
  audioStreams?: PipedAudioStream[];
}

interface InvidiousSearchItem {
  videoId?: string;
  title?: string;
}

interface InvidiousAdaptiveFormat {
  url?: string;
  type?: string;
  bitrate?: string;
}

interface InvidiousVideoResponse {
  adaptiveFormats?: InvidiousAdaptiveFormat[];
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
const resolvedStreamCache = new Map<string, string>();

function hashIndex(input: string, mod: number): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % mod;
}

function inferMoodAffinity(genre: string): Record<MoodPromptId, number> {
  const g = genre.toLowerCase();
  if (
    g.includes('electronic') ||
    g.includes('dance') ||
    g.includes('hip-hop') ||
    g.includes('pop') ||
    g.includes('rock')
  ) {
    return {
      'kinetic-drive': 94,
      'spatial-drift': 85,
      'deep-focus': 66,
      'analog-warmth': 52,
    };
  }
  if (
    g.includes('ambient') ||
    g.includes('classical') ||
    g.includes('jazz') ||
    g.includes('acoustic') ||
    g.includes('folk')
  ) {
    return {
      'analog-warmth': 95,
      'spatial-drift': 92,
      'deep-focus': 88,
      'kinetic-drive': 40,
    };
  }
  return {
    'deep-focus': 90,
    'analog-warmth': 84,
    'spatial-drift': 86,
    'kinetic-drive': 72,
  };
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreItunesSong(item: ItunesSongItem, rawQuery: string): number {
  const q = normalizeText(rawQuery);
  const title = normalizeText(item.trackName ?? '');
  const artist = normalizeText(item.artistName ?? '');
  const album = normalizeText(item.collectionName ?? '');
  const combined = `${title} ${artist}`;

  let score = 0;

  if (q) {
    if (title === q) score += 160;
    else if (title.startsWith(q)) score += 110;
    else if (title.includes(` ${q}`)) score += 65;
    else if (title.includes(q)) score += 45;

    if (artist === q) score += 70;
    else if (artist.startsWith(q)) score += 45;

    const words = q.split(' ').filter(Boolean);
    let matchedWords = 0;
    for (const w of words) {
      if (combined.includes(w)) matchedWords += 1;
    }
    if (words.length > 0 && matchedWords === words.length) {
      score += 40;
    }
  }

  // Penalize karaoke / cover / tribute / remix unless user asked for them
  const metaBlob = `${title} ${artist} ${album}`;
  for (const penaltyWord of NON_ORIGINAL_PATTERNS) {
    if (metaBlob.includes(penaltyWord) && !q.includes(penaltyWord)) {
      score -= 120;
    }
  }

  // Subtle boost for official track number 1-14 studio album releases
  if (typeof item.trackNumber === 'number' && item.trackNumber > 0 && item.trackNumber <= 15) {
    score += 8;
  }
  if (item.previewUrl) {
    score += 10;
  }

  return score;
}

function mapItunesItem(item: ItunesSongItem): Track | null {
  if (!item.trackId || !item.trackName) return null;

  const idStr = String(item.trackId);
  const title = item.trackName.trim();
  const artist = (item.artistName ?? 'Official Artist').trim();
  const album = (item.collectionName ?? 'Single').trim();
  const genre = (item.primaryGenreName ?? 'Pop').trim();
  const durationSec =
    typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 1000
      ? Math.round(item.trackTimeMillis / 1000)
      : 210;

  const rawArtwork = item.artworkUrl100 || item.artworkUrl60 || '';
  const artworkUrl = rawArtwork
    ? rawArtwork.replace('100x100bb', '600x600bb').replace('60x60bb', '600x600bb')
    : undefined;

  const palette = COVER_PALETTES[hashIndex(idStr, COVER_PALETTES.length)];

  return {
    id: `itunes-${idStr}`,
    title,
    artist,
    album,
    genre,
    moodLabel: `${genre} · Official Master`,
    bpm: 112,
    durationSec,
    bitrate: 'OFFICIAL STREAM · AAC/FLAC',
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    artworkUrl,
    previewUrl: item.previewUrl,
    source: 'itunes',
    lyricsSource: 'studio',
    keySignature: 'Studio Master',
    audioUrl: item.previewUrl,
    moodAffinity: inferMoodAffinity(genre),
    lyrics: [
      { time: 0, text: `${title} — ${artist}` },
      { time: 8, text: 'Syncing official timestamps via LRCLIB...' },
    ],
  };
}

/**
 * Queries Apple's official iTunes Song catalog and ranks exact/original studio matches first.
 */
export async function searchOfficialSongs(
  query: string,
  limit = 8,
  signal?: AbortSignal
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  try {
    // Request a slightly wider pool when ranking out karaoke/covers, then slice to limit
    const fetchLimit = Math.max(limit, 16);
    const url = `${ITUNES_API_BASE}?term=${encodeURIComponent(
      trimmed
    )}&entity=song&limit=${fetchLimit}`;
    const res = await fetch(url, { signal });
    if (!res.ok) return [];

    const json = (await res.json()) as ItunesSearchResponse;
    const rawItems = Array.isArray(json.results) ? json.results : [];

    const ranked = [...rawItems].sort(
      (a, b) => scoreItunesSong(b, trimmed) - scoreItunesSong(a, trimmed)
    );

    const seen = new Set<string>();
    const tracks: Track[] = [];
    for (const item of ranked) {
      const mapped = mapItunesItem(item);
      if (!mapped) continue;
      const dedupeKey = `${normalizeText(mapped.title)}::${normalizeText(
        mapped.artist
      )}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      tracks.push(mapped);
      if (tracks.length >= limit) break;
    }
    return tracks;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

/**
 * Fetches official featured catalog songs for the Home & Playlist views on load.
 */
export async function fetchTrendingTracks(
  limit = 20,
  signal?: AbortSignal
): Promise<Track[]> {
  try {
    const url = `${ITUNES_API_BASE}?term=${encodeURIComponent(
      'top hits'
    )}&entity=song&limit=${limit}`;
    const res = await fetch(url, { signal });
    if (!res.ok) return [];
    const json = (await res.json()) as ItunesSearchResponse;
    const items = Array.isArray(json.results) ? json.results : [];

    const seen = new Set<string>();
    const tracks: Track[] = [];
    for (const item of items) {
      const mapped = mapItunesItem(item);
      if (!mapped || !mapped.previewUrl) continue;
      const key = `${normalizeText(mapped.title)}::${normalizeText(
        mapped.artist
      )}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tracks.push(mapped);
    }
    return tracks;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}

async function queryPipedInstance(
  baseUrl: string,
  searchQuery: string,
  signal: AbortSignal
): Promise<string> {
  const searchRes = await fetch(
    `${baseUrl}/search?q=${encodeURIComponent(searchQuery)}&filter=music_songs`,
    { signal }
  );
  if (!searchRes.ok) throw new Error('Piped search failed');
  const searchJson = (await searchRes.json()) as { items?: PipedSearchItem[] };
  const firstItem = searchJson.items?.[0];
  const watchUrl = firstItem?.url ?? '';
  const match = watchUrl.match(/[?&]v=([^&]+)/);
  const videoId = match?.[1] ?? watchUrl.split('/').pop();
  if (!videoId) throw new Error('No Piped videoId');

  const streamRes = await fetch(`${baseUrl}/streams/${videoId}`, { signal });
  if (!streamRes.ok) throw new Error('Piped stream lookup failed');
  const streamJson = (await streamRes.json()) as PipedStreamsResponse;
  const audioStreams = (streamJson.audioStreams ?? []).filter((s) =>
    Boolean(s.url)
  );
  if (audioStreams.length === 0) throw new Error('No Piped audio streams');

  const preferred = audioStreams
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
    .find((s) => s.mimeType?.includes('mp4')) ?? audioStreams[0];

  if (!preferred?.url) throw new Error('Empty Piped audio URL');
  return preferred.url;
}

async function queryInvidiousInstance(
  baseUrl: string,
  searchQuery: string,
  signal: AbortSignal
): Promise<string> {
  const searchRes = await fetch(
    `${baseUrl}/api/v1/search?q=${encodeURIComponent(searchQuery)}&type=video`,
    { signal }
  );
  if (!searchRes.ok) throw new Error('Invidious search failed');
  const items = (await searchRes.json()) as InvidiousSearchItem[];
  const videoId = Array.isArray(items) ? items[0]?.videoId : undefined;
  if (!videoId) throw new Error('No Invidious videoId');

  const videoRes = await fetch(`${baseUrl}/api/v1/videos/${videoId}`, {
    signal,
  });
  if (!videoRes.ok) throw new Error('Invidious video lookup failed');
  const videoJson = (await videoRes.json()) as InvidiousVideoResponse;
  const formats = (videoJson.adaptiveFormats ?? []).filter(
    (f) => f.url && f.type?.startsWith('audio/')
  );
  if (formats.length === 0) throw new Error('No Invidious audio formats');

  const preferred =
    formats.find((f) => f.type?.includes('audio/mp4')) ?? formats[0];
  if (!preferred?.url) throw new Error('Empty Invidious audio URL');
  return preferred.url;
}

/**
 * Resolves a full-length audio stream via public Piped/Invidious instances
 * (`${title} ${artist} official audio`), falling back immediately to the track's
 * official iTunes `previewUrl` if resolution times out after `timeoutMs` (2.5s).
 */
export async function resolveOfficialAudioStream(
  track: Track,
  timeoutMs = 2500
): Promise<{ streamUrl: string; isFullStream: boolean }> {
  if (track.source === 'local' && track.audioUrl) {
    return { streamUrl: track.audioUrl, isFullStream: true };
  }

  const fallbackPreview = track.previewUrl ?? track.audioUrl ?? '';
  const cacheKey = `${track.title.toLowerCase()}::${track.artist.toLowerCase()}`;
  const cached = resolvedStreamCache.get(cacheKey);
  if (cached) {
    return { streamUrl: cached, isFullStream: true };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { streamUrl: fallbackPreview, isFullStream: false };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const query = `${track.title} ${track.artist} official audio`;

  try {
    const candidates = [
      ...PIPED_INSTANCES.map((inst) =>
        queryPipedInstance(inst, query, controller.signal)
      ),
      ...INVIDIOUS_INSTANCES.map((inst) =>
        queryInvidiousInstance(inst, query, controller.signal)
      ),
    ];

    const resolvedUrl = await Promise.any(candidates);
    window.clearTimeout(timeoutId);
    controller.abort();

    if (resolvedUrl) {
      resolvedStreamCache.set(cacheKey, resolvedUrl);
      return { streamUrl: resolvedUrl, isFullStream: true };
    }
  } catch {
    // Timed out at 2.5s or all instances failed -> fall back to official iTunes previewUrl
  } finally {
    window.clearTimeout(timeoutId);
  }

  return { streamUrl: fallbackPreview, isFullStream: false };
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
    lyrics: [
      { time: 0, text: `${title} — ${artist}` },
      { time: 8, text: 'Searching LRCLIB for millisecond-synced lyrics...' },
    ],
  };
}
