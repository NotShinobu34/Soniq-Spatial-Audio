import type { MoodPromptId, PlaylistId, Track } from '../types/soniq';

const AUDIUS_API_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP_NAME = 'SONIQ';
const SAAVN_API_BASE = 'https://saavn.sumit.co/api';
const ITUNES_API_BASE = 'https://itunes.apple.com/search';

const NON_ORIGINAL_PATTERNS = [
  'karaoke',
  'tribute',
  'made famous',
  'cover',
  'instrumental',
  'sped up',
  'slowed',
  'nightcore',
  '8d audio',
  'piano version',
  'lofi version',
  'ringtone',
  'soundalike',
];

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
  artwork?: AudiusArtwork;
  user?: {
    name?: string;
    handle?: string;
  };
}

interface AudiusResponse {
  data?: AudiusTrackItem[];
}

interface SaavnDownloadItem {
  quality?: string;
  url?: string;
}

interface SaavnImageItem {
  quality?: string;
  url?: string;
}

interface SaavnArtistItem {
  name?: string;
}

interface SaavnSongItem {
  id?: string;
  name?: string;
  duration?: number | string;
  language?: string;
  album?: {
    name?: string;
  };
  artists?: {
    primary?: SaavnArtistItem[];
  };
  image?: SaavnImageItem[];
  downloadUrl?: SaavnDownloadItem[];
}

interface SaavnSearchResponse {
  success?: boolean;
  data?: {
    results?: SaavnSongItem[];
  };
}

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

const resolvedFullStreamCache = new Map<
  string,
  { streamUrl: string; durationSec?: number; bitrate?: string }
>();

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
  const jitter = (hashIndex(seed, 17) - 8);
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
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim();
}

function stripTrackNoise(title: string): string {
  return title
    .replace(
      /\s*[\[(][^)\]]*(?:official|audio|video|lyric|remaster|feat\.?|ft\.?|version|edit|radio|explicit|clean)[^)\]]*[\])]/gi,
      ''
    )
    .replace(/\s+(?:feat\.?|ft\.?)\s+.+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreMatch(
  candidateTitle: string,
  candidateArtist: string,
  targetTitle: string,
  targetArtist: string
): number {
  const cTitle = normalizeText(stripTrackNoise(candidateTitle));
  const tTitle = normalizeText(stripTrackNoise(targetTitle));
  const cArtist = normalizeText(candidateArtist);
  const tArtist = normalizeText(targetArtist);

  if (!cTitle || !tTitle) return -999;

  let score = 0;
  if (cTitle === tTitle) score += 160;
  else if (cTitle.startsWith(tTitle) || tTitle.startsWith(cTitle)) score += 95;
  else if (cTitle.includes(tTitle)) score += 55;
  else return -200;

  if (tArtist) {
    if (cArtist === tArtist || cArtist.includes(tArtist) || tArtist.includes(cArtist)) {
      score += 120;
    } else {
      const artistWords = tArtist.split(' ').filter((w) => w.length > 2);
      const matched = artistWords.some((w) => cArtist.includes(w));
      score += matched ? 60 : -110;
    }
  }

  for (const word of NON_ORIGINAL_PATTERNS) {
    if (cTitle.includes(word) && !tTitle.includes(word)) {
      score -= 130;
    }
  }

  return score;
}

function mapAudiusItem(item: AudiusTrackItem): Track | null {
  if (!item.id || !item.title) return null;
  const durationSec = typeof item.duration === 'number' ? Math.round(item.duration) : 0;
  if (durationSec < 45) return null;

  const title = item.title.trim();
  const artist = (item.user?.name || item.user?.handle || 'Independent Artist').trim();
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
    moodLabel: item.mood ? `${item.mood} · Full Track` : `${genre} · Full Track`,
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

function mapSaavnItem(item: SaavnSongItem): Track | null {
  if (!item.id || !item.name) return null;
  const title = decodeHtmlEntities(item.name);
  const artistsList = (item.artists?.primary ?? [])
    .map((a) => decodeHtmlEntities(a.name ?? ''))
    .filter(Boolean);
  const artist = artistsList.join(', ') || 'Official Artist';
  const album = decodeHtmlEntities(item.album?.name ?? 'Single');
  const durationSec = Number(item.duration) || 0;
  if (durationSec < 45) return null;

  const downloads = [...(item.downloadUrl ?? [])].filter((d) => Boolean(d.url));
  if (downloads.length === 0) return null;

  const bestStream =
    downloads.find((d) => d.quality === '320kbps') ??
    downloads.find((d) => d.quality === '160kbps') ??
    downloads[downloads.length - 1];
  if (!bestStream?.url) return null;

  const images = [...(item.image ?? [])].filter((img) => Boolean(img.url));
  const artworkUrl =
    images.find((img) => img.quality === '500x500')?.url ??
    images[images.length - 1]?.url;

  const genre =
    item.language && item.language.toLowerCase() !== 'english'
      ? `${item.language[0].toUpperCase()}${item.language.slice(1)} Pop`
      : 'Pop';
  const palette = COVER_PALETTES[hashIndex(item.id, COVER_PALETTES.length)];
  const bitrateLabel = bestStream.quality
    ? `FULL STREAM · ${bestStream.quality.toUpperCase()}`
    : 'FULL STREAM · 320 KBPS';

  return {
    id: `saavn-${item.id}`,
    title,
    artist,
    album,
    genre,
    moodLabel: `${genre} · Full Length`,
    bpm: estimateBpm(genre, `${item.id}${title}`),
    durationSec,
    bitrate: bitrateLabel,
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    artworkUrl,
    source: 'saavn',
    keySignature: pickKeySignature(item.id),
    audioUrl: bestStream.url,
    moodAffinity: inferMoodAffinity(genre),
    lyrics: [],
  };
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

  const metaBlob = `${title} ${artist} ${album}`;
  for (const penaltyWord of NON_ORIGINAL_PATTERNS) {
    if (metaBlob.includes(penaltyWord) && !q.includes(penaltyWord)) {
      score -= 120;
    }
  }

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
  const durationSec = item.previewUrl ? 30 : 0;
  if (!item.previewUrl) return null;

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
    moodLabel: `${genre} · Official Catalog`,
    bpm: estimateBpm(genre, `${idStr}${title}`),
    durationSec,
    bitrate: 'OFFICIAL 30S PREVIEW',
    spatialProfile: 'HRTF 360° Spatial Bus',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    artworkUrl,
    previewUrl: item.previewUrl,
    source: 'itunes',
    keySignature: pickKeySignature(idStr),
    audioUrl: item.previewUrl,
    moodAffinity: inferMoodAffinity(genre),
    lyrics: [],
  };
}

async function querySaavnTracks(
  query: string,
  limit = 6,
  signal?: AbortSignal
): Promise<Track[]> {
  try {
    const res = await fetch(
      `${SAAVN_API_BASE}/search/songs?query=${encodeURIComponent(query)}&limit=${limit}`,
      { signal }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as SaavnSearchResponse;
    const raw = Array.isArray(json.data?.results) ? json.data.results : [];
    return raw.map(mapSaavnItem).filter((t): t is Track => Boolean(t));
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

async function queryAudiusSearch(
  query: string,
  limit = 6,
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
    return raw.map(mapAudiusItem).filter((t): t is Track => Boolean(t));
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

/**
 * Queries full-track catalog (JioSaavn 320kbps + Audius Open Audio) alongside Apple iTunes
 * so instant autocomplete returns both official studio songs and full-length streams.
 */
export async function searchOfficialSongs(
  query: string,
  limit = 10,
  signal?: AbortSignal
): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const [saavnRes, itunesRes, audiusRes] = await Promise.allSettled([
    querySaavnTracks(trimmed, 8, signal),
    (async () => {
      const url = `${ITUNES_API_BASE}?term=${encodeURIComponent(
        trimmed
      )}&entity=song&limit=14`;
      const res = await fetch(url, { signal });
      if (!res.ok) return [] as Track[];
      const json = (await res.json()) as ItunesSearchResponse;
      const rawItems = Array.isArray(json.results) ? json.results : [];
      return [...rawItems]
        .sort((a, b) => scoreItunesSong(b, trimmed) - scoreItunesSong(a, trimmed))
        .map(mapItunesItem)
        .filter((t): t is Track => Boolean(t));
    })(),
    queryAudiusSearch(trimmed, 5, signal),
  ]);

  if (signal?.aborted) return [];

  const saavnTracks = saavnRes.status === 'fulfilled' ? saavnRes.value : [];
  const itunesTracks = itunesRes.status === 'fulfilled' ? itunesRes.value : [];
  const audiusTracks = audiusRes.status === 'fulfilled' ? audiusRes.value : [];

  // Upgrade iTunes items directly if a matching Saavn or Audius full-length track is present
  const upgradedItunes = itunesTracks.map((itunesTrack) => {
    const saavnMatch = saavnTracks.find(
      (s) => scoreMatch(s.title, s.artist, itunesTrack.title, itunesTrack.artist) >= 140
    );
    if (saavnMatch?.audioUrl) {
      return {
        ...itunesTrack,
        audioUrl: saavnMatch.audioUrl,
        durationSec: saavnMatch.durationSec,
        bitrate: saavnMatch.bitrate,
        source: 'saavn' as const,
      };
    }
    return itunesTrack;
  });

  const combinedPool = [...saavnTracks, ...upgradedItunes, ...audiusTracks];
  const seen = new Set<string>();
  const deduped: Track[] = [];

  for (const track of combinedPool) {
    const key = `${normalizeText(stripTrackNoise(track.title))}::${normalizeText(
      track.artist.split(',')[0] ?? track.artist
    )}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(track);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * Fetches real full-length trending tracks from Audius Open Audio (with genre-matched
 * playlist seeds) so Home & Curated Playlists immediately play full 3-6 min songs.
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
    if (res.ok) {
      const json = (await res.json()) as AudiusResponse;
      const items = Array.isArray(json.data) ? json.data : [];
      const tracks = items.map(mapAudiusItem).filter((t): t is Track => Boolean(t));
      if (tracks.length > 0) return tracks;
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
  }

  return querySaavnTracks('top hits', limit, signal);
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
 * Resolves a full-length audio stream cleanly from full-track open catalogs (Audius / JioSaavn)
 * with zero broken third-party CORS scrapers, falling back to official 30s iTunes preview only if needed.
 */
export async function resolveOfficialAudioStream(
  track: Track,
  timeoutMs = 2500
): Promise<{
  streamUrl: string;
  isFullStream: boolean;
  durationSec?: number;
  bitrate?: string;
}> {
  if (
    track.audioUrl &&
    (track.source === 'local' || track.source === 'audius' || track.source === 'saavn')
  ) {
    return {
      streamUrl: track.audioUrl,
      isFullStream: true,
      durationSec: track.durationSec,
      bitrate: track.bitrate,
    };
  }

  const fallbackPreview = track.previewUrl ?? track.audioUrl ?? '';
  const cleanTitle = stripTrackNoise(track.title);
  const cacheKey = `${cleanTitle.toLowerCase()}::${track.artist.toLowerCase()}`;
  const cached = resolvedFullStreamCache.get(cacheKey);
  if (cached) {
    return {
      streamUrl: cached.streamUrl,
      isFullStream: true,
      durationSec: cached.durationSec,
      bitrate: cached.bitrate,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { streamUrl: fallbackPreview, isFullStream: false };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const query = `${cleanTitle} ${track.artist}`;

  try {
    const [saavnCandidates, audiusCandidates] = await Promise.all([
      querySaavnTracks(query, 5, controller.signal).catch(() => [] as Track[]),
      queryAudiusSearch(query, 5, controller.signal).catch(() => [] as Track[]),
    ]);

    const bestSaavn = [...saavnCandidates]
      .map((candidate) => ({
        candidate,
        score: scoreMatch(candidate.title, candidate.artist, track.title, track.artist),
      }))
      .filter((entry) => entry.score >= 135 && Boolean(entry.candidate.audioUrl))
      .sort((a, b) => b.score - a.score)[0]?.candidate;

    if (bestSaavn?.audioUrl) {
      resolvedFullStreamCache.set(cacheKey, {
        streamUrl: bestSaavn.audioUrl,
        durationSec: bestSaavn.durationSec,
        bitrate: bestSaavn.bitrate,
      });
      return {
        streamUrl: bestSaavn.audioUrl,
        isFullStream: true,
        durationSec: bestSaavn.durationSec,
        bitrate: bestSaavn.bitrate,
      };
    }

    const bestAudius = [...audiusCandidates]
      .map((candidate) => ({
        candidate,
        score: scoreMatch(candidate.title, candidate.artist, track.title, track.artist),
      }))
      .filter((entry) => entry.score >= 165 && Boolean(entry.candidate.audioUrl))
      .sort((a, b) => b.score - a.score)[0]?.candidate;

    if (bestAudius?.audioUrl) {
      resolvedFullStreamCache.set(cacheKey, {
        streamUrl: bestAudius.audioUrl,
        durationSec: bestAudius.durationSec,
        bitrate: bestAudius.bitrate,
      });
      return {
        streamUrl: bestAudius.audioUrl,
        isFullStream: true,
        durationSec: bestAudius.durationSec,
        bitrate: bestAudius.bitrate,
      };
    }
  } catch {
    // Fall back to official 30s preview
  } finally {
    window.clearTimeout(timeoutId);
  }

  return { streamUrl: fallbackPreview, isFullStream: false };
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
