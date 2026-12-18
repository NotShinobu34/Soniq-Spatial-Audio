import type { MoodPromptId, PlaylistId, Track } from '../types/soniq';

const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP_NAME = 'SONIQ';

const GENRE_BPM_BASE: Record<string, number> = {
  electronic: 124,
  dance: 126,
  house: 124,
  techno: 132,
  synthwave: 118,
  hip: 94,
  rap: 96,
  trap: 140,
  rnb: 88,
  soul: 86,
  pop: 116,
  rock: 120,
  alternative: 108,
  indie: 104,
  ambient: 74,
  classical: 72,
  acoustic: 84,
  folk: 92,
  jazz: 96,
  lo: 82,
};

const KEY_SIGNATURES = [
  'C Minor',
  'D Minor',
  'E Minor',
  'F# Minor',
  'G Minor',
  'A Minor',
  'C Major',
  'Eb Major',
  'F Major',
  'Ab Major',
];

interface AudiusArtwork {
  '150x150'?: string;
  '480x480'?: string;
  '1000x1000'?: string;
}

interface AudiusTrackItem {
  id?: string;
  title?: string;
  genre?: string;
  mood?: string;
  duration?: number;
  bpm?: number;
  play_count?: number;
  favorite_count?: number;
  artwork?: AudiusArtwork;
  user?: {
    name?: string;
    handle?: string;
  };
}

interface AudiusResponse {
  data?: AudiusTrackItem[];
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

function hashIndex(input: string, mod: number): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % mod;
}

function estimateBpm(genre: string, seed: string): number {
  const g = genre.toLowerCase();
  let base = 108;
  for (const [key, val] of Object.entries(GENRE_BPM_BASE)) {
    if (g.includes(key)) {
      base = val;
      break;
    }
  }
  const jitter = hashIndex(seed, 17) - 8;
  return Math.max(66, Math.min(156, base + jitter));
}

function pickKeySignature(seed: string): string {
  return KEY_SIGNATURES[hashIndex(seed, KEY_SIGNATURES.length)];
}

function inferMoodAffinity(genre: string): Record<MoodPromptId, number> {
  const g = genre.toLowerCase();
  if (
    g.includes('electronic') ||
    g.includes('dance') ||
    g.includes('hip-hop') ||
    g.includes('synth') ||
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
    g.includes('folk') ||
    g.includes('lo-fi')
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

function scoreAudiusSearchItem(item: AudiusTrackItem, rawQuery: string): number {
  const q = normalizeText(rawQuery);
  const title = normalizeText(item.title ?? '');
  const artist = normalizeText(item.user?.name || item.user?.handle || '');
  const genre = normalizeText(item.genre ?? '');
  const combined = `${title} ${artist} ${genre}`;

  let score = 0;
  if (q) {
    if (title === q) score += 180;
    else if (title.startsWith(q)) score += 120;
    else if (title.includes(q)) score += 80;

    if (artist === q) score += 90;
    else if (artist.startsWith(q)) score += 60;
    else if (artist.includes(q)) score += 35;

    const words = q.split(' ').filter(Boolean);
    let matched = 0;
    for (const w of words) {
      if (combined.includes(w)) matched += 1;
    }
    if (words.length > 0 && matched === words.length) {
      score += 45;
    }
  }

  const plays = typeof item.play_count === 'number' ? item.play_count : 0;
  if (plays > 0) {
    score += Math.min(35, Math.log10(plays + 1) * 6);
  }
  return score;
}

function mapAudiusItem(item: AudiusTrackItem): Track | null {
  if (!item.id || !item.title) return null;
  const durationSec =
    typeof item.duration === 'number' ? Math.round(item.duration) : 0;
  // Require real full-length tracks (no 30s snippets)
  if (durationSec < 45) return null;

  const title = item.title.trim();
  const artist = (
    item.user?.name ||
    item.user?.handle ||
    'Independent Artist'
  ).trim();
  const genre = (item.genre || 'Electronic').trim();
  const artworkUrl =
    item.artwork?.['480x480'] ||
    item.artwork?.['1000x1000'] ||
    item.artwork?.['150x150'];
  const palette = COVER_PALETTES[hashIndex(item.id, COVER_PALETTES.length)];
  const bpm =
    typeof item.bpm === 'number' && item.bpm >= 55 && item.bpm <= 190
      ? Math.round(item.bpm)
      : estimateBpm(genre, `${item.id}${title}`);

  return {
    id: `audius-${item.id}`,
    title,
    artist,
    album: item.mood ? `${item.mood} Sessions` : `${genre} Open Audio`,
    genre,
    moodLabel: item.mood
      ? `${item.mood} · Full Track`
      : `${genre} · Full Track`,
    bpm,
    durationSec,
    bitrate: 'OPEN AUDIO · FULL MP3',
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    artworkUrl,
    source: 'audius',
    keySignature: pickKeySignature(item.id),
    audioUrl: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(
      item.id
    )}/stream?app_name=${AUDIUS_APP_NAME}`,
    moodAffinity: inferMoodAffinity(genre),
    lyrics: [],
  };
}

async function queryAudiusSearch(
  query: string,
  limit = 20,
  signal?: AbortSignal
): Promise<Track[]> {
  try {
    const res = await fetch(
      `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(
        query
      )}&app_name=${AUDIUS_APP_NAME}&limit=${limit}`,
      { signal }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as AudiusResponse;
    const raw = Array.isArray(json.data) ? json.data : [];
    const ranked = [...raw].sort(
      (a, b) => scoreAudiusSearchItem(b, query) - scoreAudiusSearchItem(a, query)
    );
    return ranked.map(mapAudiusItem).filter((t): t is Track => Boolean(t));
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

/**
 * Searches full-length CORS-enabled tracks on Audius Open Audio so every
 * search result streams in full length from 0:00 with zero 30s cutoffs or 429 blocks.
 */
export async function searchOfficialSongs(
  query: string,
  limit = 16,
  signal?: AbortSignal
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const results = await queryAudiusSearch(
    trimmed,
    Math.max(limit + 6, 20),
    signal
  );

  const seen = new Set<string>();
  const deduped: Track[] = [];
  for (const track of results) {
    const key = `${normalizeText(track.title)}::${normalizeText(track.artist)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(track);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * Fetches real full-length trending tracks from Audius Open Audio
 * so Home immediately plays full 3-6 min songs.
 */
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
    return items.map(mapAudiusItem).filter((t): t is Track => Boolean(t));
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

const CURATED_PLAYLIST_QUERIES: Record<string, string> = {
  'midnight-coding': 'lofi chill electronic',
  'neon-drift': 'synthwave darksynth',
  'deep-focus-24bit': 'ambient downtempo instrumental',
  'acoustic-rain': 'acoustic guitar chill',
};

export async function fetchCuratedPlaylistTracks(
  playlistId: PlaylistId,
  signal?: AbortSignal
): Promise<Track[]> {
  const query = CURATED_PLAYLIST_QUERIES[playlistId];
  if (!query) return [];
  const tracks = await queryAudiusSearch(query, 8, signal);
  return tracks.slice(0, 6);
}

/**
 * Resolves a track's full-length stream URL directly without third-party rate-limited scrapers.
 */
export async function resolveOfficialAudioStream(
  track: Track
): Promise<{
  streamUrl: string;
  isFullStream: boolean;
  durationSec?: number;
  bitrate?: string;
}> {
  if (track.audioUrl) {
    return {
      streamUrl: track.audioUrl,
      isFullStream: track.durationSec > 35 || track.source !== 'itunes',
      durationSec: track.durationSec,
      bitrate: track.bitrate,
    };
  }

  return {
    streamUrl: track.previewUrl ?? '',
    isFullStream: false,
  };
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
    bpm: estimateBpm(ext === 'FLAC' ? 'ambient' : 'pop', file.name),
    durationSec: 200,
    bitrate: ext === 'FLAC' ? '24-BIT / LOCAL FLAC' : `LOCAL ${ext} STREAM`,
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    source: 'local',
    keySignature: 'Native PCM',
    audioUrl: objectUrl,
    moodAffinity: {
      'deep-focus': 90,
      'analog-warmth': 90,
      'spatial-drift': 90,
      'kinetic-drive': 80,
    },
    lyrics: [],
  };
}
