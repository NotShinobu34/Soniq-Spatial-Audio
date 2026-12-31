import type {
  CatalogAlbum,
  CatalogArtist,
  CatalogEntityDetailsResponse,
  CatalogPlaylist,
  MoodPromptId,
  PlaylistId,
  Track,
} from '../types/soniq';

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

export interface ProviderCapabilities {
  provider: 'audius';
  supportsSearch: boolean;
  supportsTrending: boolean;
  supportsRangeRequests: boolean;
  deliveredFormat: string;
  isLossless: boolean;
  coverageNote: string;
}

export interface SearchTracksOptions {
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
}

export interface AudiusPaginatedResult<T> {
  items: T[];
  rawCount: number;
  offset: number;
  nextOffset: number | null;
  hasMore: boolean;
  error: string | null;
}

export interface StreamResolutionResult {
  streamUrl: string;
  isFullStream: boolean;
  durationSec?: number;
  bitrate?: string;
  codecLabel?: string;
  supportsRanges: boolean;
}

export interface MusicProviderAdapter {
  searchTracks(
    query: string,
    options?: SearchTracksOptions
  ): Promise<{ tracks: Track[]; error: string | null }>;
  getTrending(
    limit?: number,
    signal?: AbortSignal
  ): Promise<{ tracks: Track[]; error: string | null }>;
  getTrack(providerTrackId: string, signal?: AbortSignal): Promise<Track | null>;
  resolveStream(
    track: Track,
    signal?: AbortSignal
  ): Promise<StreamResolutionResult>;
  getArtwork(track: Track): string | undefined;
  getProviderCapabilities(): ProviderCapabilities;
}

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
  tags?: string;
  permalink?: string;
  duration?: number;
  bpm?: number;
  play_count?: number;
  is_streamable?: boolean;
  artwork?: AudiusArtwork;
  user?: {
    name?: string;
    handle?: string;
  };
}

interface AudiusUserItem {
  id?: string;
  name?: string;
  handle?: string;
  bio?: string;
  follower_count?: number;
  track_count?: number;
  profile_picture?: AudiusArtwork;
}

interface AudiusPlaylistItem {
  id?: string;
  playlist_name?: string;
  description?: string;
  is_album?: boolean;
  track_count?: number;
  permalink?: string;
  artwork?: AudiusArtwork;
  user?: {
    name?: string;
    handle?: string;
  };
  tracks?: AudiusTrackItem[];
}

interface AudiusListResponse {
  data?: AudiusTrackItem[];
}

interface AudiusUserListResponse {
  data?: AudiusUserItem[];
}

interface AudiusPlaylistListResponse {
  data?: AudiusPlaylistItem[];
}

interface AudiusSingleResponse {
  data?: AudiusTrackItem;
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

/**
 * Unicode-safe normalization (NFKC) preserving Tamil, Hindi, Japanese, and Latin scripts.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildAudiusStreamUrl(trackId: string): string {
  return `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(
    trackId
  )}/stream?app_name=${AUDIUS_APP_NAME}`;
}

/**
 * Strict search relevance hierarchy:
 * 1. Exact title match
 * 2. Title prefix / phrase match
 * 3. High title token overlap
 * 4. Artist match
 * 5. Album / genre / tag metadata match
 * 6. Popularity only as tie-breaker (max 12 pts)
 */
export function scoreSearchTrack(track: Track, rawQuery: string, tags = ''): number {
  const q = normalizeSearchText(rawQuery);
  if (!q) return 0;

  const title = normalizeSearchText(track.title);
  const artist = normalizeSearchText(track.artist);
  const meta = normalizeSearchText(`${track.album} ${track.genre} ${tags}`);
  const qTokens = q.split(' ').filter(Boolean);

  let score = 0;

  // 1. Exact normalized title match
  if (title === q) {
    score += 1000;
  } else if (title.startsWith(q)) {
    // 2. Strong title prefix match
    score += 650;
  } else if (title.includes(` ${q}`) || title.includes(q)) {
    // Phrase containment inside title
    score += 420;
  }

  // 3. Token overlap inside title
  if (qTokens.length > 0) {
    let titleMatched = 0;
    for (const token of qTokens) {
      if (title.includes(token)) titleMatched += 1;
    }
    const overlapRatio = titleMatched / qTokens.length;
    score += Math.round(overlapRatio * 260);
  }

  // 4. Exact or strong artist match
  if (artist === q) {
    score += 220;
  } else if (artist.startsWith(q) || artist.includes(q)) {
    score += 130;
  } else if (qTokens.length > 0) {
    const artistMatched = qTokens.filter((t) => artist.includes(t)).length;
    score += Math.round((artistMatched / qTokens.length) * 90);
  }

  // 5. Album / genre / tag metadata match
  if (qTokens.length > 0) {
    const metaMatched = qTokens.filter((t) => meta.includes(t)).length;
    score += Math.round((metaMatched / qTokens.length) * 60);
  }

  return score;
}

function mapAudiusItem(item: AudiusTrackItem): { track: Track; tags: string; plays: number } | null {
  if (!item.id || !item.title) return null;
  if (item.is_streamable === false) return null;

  const durationSec =
    typeof item.duration === 'number' ? Math.round(item.duration) : 0;
  if (durationSec < 15) return null;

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

  const track: Track = {
    id: `audius-${item.id}`,
    provider: 'audius',
    providerTrackId: item.id,
    title,
    artist,
    album: item.mood ? `${item.mood} Sessions` : `${genre} Open Audio`,
    genre,
    moodLabel: item.mood
      ? `${item.mood} · Open Audio`
      : `${genre} · Open Audio`,
    bpm,
    durationSec,
    bitrate: 'MP3 STREAM',
    qualityKind: 'mp3-stream',
    codecLabel: 'MP3 (Audius Open Audio)',
    isPreview: false,
    isDemo: false,
    availability: 'full-playable',
    spatialProfile: 'Stereo / Optional Spatial',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    artworkUrl,
    permalinkUrl: item.permalink
      ? `https://audius.co${item.permalink}`
      : undefined,
    source: 'audius',
    keySignature: pickKeySignature(item.id),
    audioUrl: buildAudiusStreamUrl(item.id),
    moodAffinity: inferMoodAffinity(genre),
    lyrics: [],
  };

  return {
    track,
    tags: item.tags ?? '',
    plays: typeof item.play_count === 'number' ? item.play_count : 0,
  };
}

async function fetchAudiusSearchRaw(
  query: string,
  limit = 20,
  offset = 0,
  signal?: AbortSignal
): Promise<{
  entries: { track: Track; tags: string; plays: number }[];
  rawCount: number;
  error: string | null;
}> {
  try {
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const res = await fetch(
      `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(
        query
      )}&app_name=${AUDIUS_APP_NAME}&limit=${safeLimit}&offset=${safeOffset}`,
      { signal }
    );
    if (res.status === 429) {
      return {
        entries: [],
        rawCount: 0,
        error: 'Audius search rate limit reached. Please retry in a moment.',
      };
    }
    if (!res.ok) {
      return {
        entries: [],
        rawCount: 0,
        error: `Audius catalog returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as AudiusListResponse;
    const raw = Array.isArray(json.data) ? json.data : [];
    const entries = raw
      .map(mapAudiusItem)
      .filter((x): x is { track: Track; tags: string; plays: number } =>
        Boolean(x)
      );
    return { entries, rawCount: raw.length, error: null };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return {
      entries: [],
      rawCount: 0,
      error: 'Unable to reach the Audius music catalog (network error).',
    };
  }
}

/**
 * F34: Genuine offset-paginated Audius track search.
 * Tracks raw offset independently of filtered items so pagination position
 * never drifts or silently truncates at 16 entries.
 */
export async function searchAudiusTracksPaginated(
  query: string,
  options?: SearchTracksOptions
): Promise<AudiusPaginatedResult<Track>> {
  const trimmed = query.trim();
  const limit = Math.max(1, Math.min(50, Math.floor(options?.limit ?? 20)));
  const offset = Math.max(0, Math.floor(options?.offset ?? 0));
  const signal = options?.signal;
  if (!trimmed) {
    return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: null };
  }

  const page = await fetchAudiusSearchRaw(trimmed, limit, offset, signal);
  if (page.error && page.entries.length === 0) {
    return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: page.error };
  }

  const deduped = new Map<string, { track: Track; score: number; plays: number }>();
  for (const entry of page.entries) {
    const score = scoreSearchTrack(entry.track, trimmed, entry.tags);
    const existing = deduped.get(entry.track.id);
    if (!existing || score > existing.score) {
      deduped.set(entry.track.id, {
        track: entry.track,
        score,
        plays: entry.plays,
      });
    }
  }

  // Keep provider pagination order intact for offset continuity while ranking inside each page
  const items = Array.from(deduped.values())
    .sort((a, b) => {
      const totalA = a.score + Math.min(12, Math.log10(a.plays + 1) * 2);
      const totalB = b.score + Math.min(12, Math.log10(b.plays + 1) * 2);
      return totalB - totalA;
    })
    .map((item) => item.track);

  // Use RAW count (pre-filter) so filtered short/non-streamable tracks don't hide later pages
  const hasMore = page.rawCount >= limit;
  const nextOffset = hasMore ? offset + page.rawCount : null;

  return {
    items,
    rawCount: page.rawCount,
    offset,
    nextOffset,
    hasMore,
    error: items.length > 0 ? null : page.error,
  };
}

function mapAudiusUser(item: AudiusUserItem): CatalogArtist | null {
  if (!item.id || (!item.name && !item.handle)) return null;
  const name = (item.name || item.handle || '').trim();
  const trackCountLabel =
    typeof item.track_count === 'number' && item.track_count >= 0
      ? `${item.track_count} tracks`
      : '';
  const artworkUrl =
    item.profile_picture?.['480x480'] ||
    item.profile_picture?.['1000x1000'] ||
    item.profile_picture?.['150x150'];
  return {
    id: `audius-artist-${item.id}`,
    kind: 'artist',
    provider: 'audius',
    browseId: `audius:artist:${item.id}`,
    name,
    subtitle: [item.handle ? `@${item.handle}` : '', trackCountLabel].filter(Boolean).join(' · ') || 'Audius Artist',
    artworkUrl,
    permalinkUrl: item.handle ? `https://audius.co/${encodeURIComponent(item.handle)}` : undefined,
  };
}

function mapAudiusCollection(
  item: AudiusPlaylistItem,
  expectedKind: 'album' | 'playlist'
): CatalogAlbum | CatalogPlaylist | null {
  if (!item.id || !item.playlist_name) return null;
  const isAlbum = item.is_album === true;
  if (expectedKind === 'album' && !isAlbum) return null;
  if (expectedKind === 'playlist' && isAlbum) return null;

  const creator = (item.user?.name || item.user?.handle || 'Audius Creator').trim();
  const trackCountText =
    typeof item.track_count === 'number' && item.track_count >= 0
      ? `${item.track_count} tracks`
      : undefined;
  const artworkUrl =
    item.artwork?.['480x480'] ||
    item.artwork?.['1000x1000'] ||
    item.artwork?.['150x150'];
  const permalinkUrl = item.permalink ? `https://audius.co${item.permalink}` : undefined;

  if (expectedKind === 'album') {
    return {
      id: `audius-album-${item.id}`,
      kind: 'album',
      provider: 'audius',
      browseId: `audius:album:${item.id}`,
      title: item.playlist_name.trim(),
      artist: creator,
      subtitle: ['Album', creator, trackCountText].filter(Boolean).join(' · '),
      artworkUrl,
      permalinkUrl,
    };
  }
  return {
    id: `audius-playlist-${item.id}`,
    kind: 'playlist',
    provider: 'audius',
    browseId: `audius:playlist:${item.id}`,
    title: item.playlist_name.trim(),
    author: creator,
    trackCountText,
    subtitle: ['Playlist', creator, trackCountText].filter(Boolean).join(' · '),
    artworkUrl,
    permalinkUrl,
  };
}

export async function searchAudiusArtists(
  query: string,
  options?: SearchTracksOptions
): Promise<AudiusPaginatedResult<CatalogArtist>> {
  const trimmed = query.trim();
  const limit = Math.max(1, Math.min(50, Math.floor(options?.limit ?? 16)));
  const offset = Math.max(0, Math.floor(options?.offset ?? 0));
  if (!trimmed) {
    return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: null };
  }
  try {
    const res = await fetch(
      `${AUDIUS_API_BASE}/users/search?query=${encodeURIComponent(trimmed)}&app_name=${AUDIUS_APP_NAME}&limit=${limit}&offset=${offset}`,
      { signal: options?.signal }
    );
    if (!res.ok) {
      return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: `Audius artists HTTP ${res.status}.` };
    }
    const json = (await res.json()) as AudiusUserListResponse;
    const raw = Array.isArray(json.data) ? json.data : [];
    const items = raw.map(mapAudiusUser).filter((x): x is CatalogArtist => Boolean(x));
    const hasMore = raw.length >= limit;
    return {
      items,
      rawCount: raw.length,
      offset,
      nextOffset: hasMore ? offset + raw.length : null,
      hasMore,
      error: null,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: 'Unable to reach Audius artist search.' };
  }
}

export async function searchAudiusCollections(
  query: string,
  expectedKind: 'album' | 'playlist',
  options?: SearchTracksOptions
): Promise<AudiusPaginatedResult<CatalogAlbum | CatalogPlaylist>> {
  const trimmed = query.trim();
  const limit = Math.max(1, Math.min(50, Math.floor(options?.limit ?? 20)));
  const offset = Math.max(0, Math.floor(options?.offset ?? 0));
  if (!trimmed) {
    return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: null };
  }
  try {
    const res = await fetch(
      `${AUDIUS_API_BASE}/playlists/search?query=${encodeURIComponent(trimmed)}&app_name=${AUDIUS_APP_NAME}&limit=${limit}&offset=${offset}`,
      { signal: options?.signal }
    );
    if (!res.ok) {
      return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: `Audius ${expectedKind}s HTTP ${res.status}.` };
    }
    const json = (await res.json()) as AudiusPlaylistListResponse;
    const raw = Array.isArray(json.data) ? json.data : [];
    // Strictly distinguish `is_album === true` from regular playlists (never label every playlist as an album)
    const items = raw
      .map((item) => mapAudiusCollection(item, expectedKind))
      .filter((x): x is CatalogAlbum | CatalogPlaylist => Boolean(x));
    const hasMore = raw.length >= limit;
    return {
      items,
      rawCount: raw.length,
      offset,
      nextOffset: hasMore ? offset + raw.length : null,
      hasMore,
      error: null,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return { items: [], rawCount: 0, offset, nextOffset: null, hasMore: false, error: `Unable to reach Audius ${expectedKind} search.` };
  }
}

export async function browseAudiusEntity(
  kind: 'artist' | 'album' | 'playlist',
  rawId: string,
  signal?: AbortSignal
): Promise<CatalogEntityDetailsResponse> {
  const cleanId = rawId
    .replace(/^audius:(?:artist|album|playlist):/i, '')
    .replace(/^audius-(?:artist|album|playlist)-/i, '')
    .trim();
  if (!cleanId) {
    return { kind, id: rawId, title: '', subtitle: '', tracks: [], error: 'Invalid Audius entity ID.' };
  }

  try {
    if (kind === 'artist') {
      const [userRes, tracksRes] = await Promise.all([
        fetch(`${AUDIUS_API_BASE}/users/${encodeURIComponent(cleanId)}?app_name=${AUDIUS_APP_NAME}`, { signal }),
        fetch(`${AUDIUS_API_BASE}/users/${encodeURIComponent(cleanId)}/tracks?app_name=${AUDIUS_APP_NAME}&limit=25`, { signal }),
      ]);
      if (!userRes.ok) {
        return { kind, id: rawId, title: cleanId, subtitle: '', tracks: [], error: `Audius artist HTTP ${userRes.status}.` };
      }
      const userJson = (await userRes.json()) as { data?: AudiusUserItem };
      const u = userJson.data;
      const tracksJson = tracksRes.ok ? ((await tracksRes.json()) as AudiusListResponse) : { data: [] };
      const tracks = (Array.isArray(tracksJson.data) ? tracksJson.data : [])
        .map(mapAudiusItem)
        .filter((x): x is { track: Track; tags: string; plays: number } => Boolean(x))
        .map((x) => x.track);
      return {
        kind: 'artist',
        id: `audius:artist:${cleanId}`,
        title: (u?.name || u?.handle || cleanId).trim(),
        subtitle: [u?.handle ? `@${u.handle}` : '', `${tracks.length} playable tracks`].filter(Boolean).join(' · '),
        artworkUrl: u?.profile_picture?.['480x480'] || u?.profile_picture?.['1000x1000'],
        tracks,
        error: null,
      };
    }

    const res = await fetch(
      `${AUDIUS_API_BASE}/playlists/${encodeURIComponent(cleanId)}?app_name=${AUDIUS_APP_NAME}`,
      { signal }
    );
    if (!res.ok) {
      return { kind, id: rawId, title: cleanId, subtitle: '', tracks: [], error: `Audius ${kind} HTTP ${res.status}.` };
    }
    const json = (await res.json()) as { data?: AudiusPlaylistItem[] | AudiusPlaylistItem };
    const pl = Array.isArray(json.data) ? json.data[0] : json.data;
    if (!pl) {
      return { kind, id: rawId, title: cleanId, subtitle: '', tracks: [], error: `Audius ${kind} not found.` };
    }
    const rawTracks = Array.isArray(pl.tracks) ? pl.tracks : [];
    const tracks = rawTracks
      .map(mapAudiusItem)
      .filter((x): x is { track: Track; tags: string; plays: number } => Boolean(x))
      .map((x) => x.track);
    return {
      kind: pl.is_album ? 'album' : 'playlist',
      id: `audius:${pl.is_album ? 'album' : 'playlist'}:${cleanId}`,
      title: (pl.playlist_name || cleanId).trim(),
      subtitle: [(pl.user?.name || pl.user?.handle || 'Audius').trim(), `${tracks.length} tracks`].join(' · '),
      artworkUrl: pl.artwork?.['480x480'] || pl.artwork?.['1000x1000'],
      tracks,
      error: null,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return { kind, id: rawId, title: cleanId, subtitle: '', tracks: [], error: `Unable to load Audius ${kind}.` };
  }
}

export const audiusProviderAdapter: MusicProviderAdapter = {
  async searchTracks(
    query: string,
    options?: SearchTracksOptions
  ): Promise<{ tracks: Track[]; error: string | null }> {
    const trimmed = query.trim();
    const limit = options?.limit ?? 18;
    const offset = options?.offset ?? 0;
    const signal = options?.signal;
    if (!trimmed) return { tracks: [], error: null };

    // Always search the user's exact full query first
    const primary = await fetchAudiusSearchRaw(
      trimmed,
      Math.max(limit + 6, 22),
      offset,
      signal
    );

    const pool = [...primary.entries];
    let error = primary.error;

    // Additive expansion for multi-word queries (e.g. "Monica Tamil") without replacing original query
    const words = normalizeSearchText(trimmed).split(' ').filter(Boolean);
    if (!error && pool.length < 4 && words.length >= 2) {
      const leadTerm = words[0];
      if (leadTerm.length >= 3) {
        const additive = await fetchAudiusSearchRaw(leadTerm, 10, 0, signal);
        if (!additive.error) {
          pool.push(...additive.entries);
        }
      }
    }

    const deduped = new Map<
      string,
      { track: Track; score: number; plays: number }
    >();
    for (const entry of pool) {
      const score = scoreSearchTrack(entry.track, trimmed, entry.tags);
      // Reject zero-overlap noise when additive fallback contributed unrelated items
      if (score <= 0) continue;
      const existing = deduped.get(entry.track.id);
      if (!existing || score > existing.score) {
        deduped.set(entry.track.id, {
          track: entry.track,
          score,
          plays: entry.plays,
        });
      }
    }

    const ranked = Array.from(deduped.values())
      .sort((a, b) => {
        const totalA = a.score + Math.min(12, Math.log10(a.plays + 1) * 2);
        const totalB = b.score + Math.min(12, Math.log10(b.plays + 1) * 2);
        return totalB - totalA;
      })
      .slice(0, limit)
      .map((item) => item.track);

    return { tracks: ranked, error: ranked.length > 0 ? null : error };
  },

  async getTrending(
    limit = 20,
    signal?: AbortSignal
  ): Promise<{ tracks: Track[]; error: string | null }> {
    try {
      const res = await fetch(
        `${AUDIUS_API_BASE}/tracks/trending?app_name=${AUDIUS_APP_NAME}&limit=${limit}`,
        { signal }
      );
      if (!res.ok) {
        return { tracks: [], error: `Catalog unavailable (HTTP ${res.status}).` };
      }
      const json = (await res.json()) as AudiusListResponse;
      const raw = Array.isArray(json.data) ? json.data : [];
      const tracks = raw
        .map(mapAudiusItem)
        .filter((x): x is { track: Track; tags: string; plays: number } =>
          Boolean(x)
        )
        .map((x) => x.track);
      return { tracks, error: null };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      return { tracks: [], error: 'Unable to load trending tracks offline.' };
    }
  },

  async getTrack(providerTrackId: string, signal?: AbortSignal): Promise<Track | null> {
    try {
      const res = await fetch(
        `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(
          providerTrackId
        )}?app_name=${AUDIUS_APP_NAME}`,
        { signal }
      );
      if (!res.ok) return null;
      const json = (await res.json()) as AudiusSingleResponse;
      if (!json.data) return null;
      return mapAudiusItem(json.data)?.track ?? null;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      return null;
    }
  },

  async resolveStream(track: Track): Promise<StreamResolutionResult> {
    if (track.source === 'local' || track.provider === 'local') {
      return {
        streamUrl: track.audioUrl ?? '',
        isFullStream: true,
        durationSec: track.durationSec,
        bitrate: track.bitrate,
        codecLabel: track.codecLabel,
        supportsRanges: true,
      };
    }

    const audiusId =
      track.provider === 'audius' && track.providerTrackId
        ? track.providerTrackId
        : track.id.startsWith('audius-')
        ? track.id.slice('audius-'.length)
        : null;

    if (audiusId) {
      const freshUrl = buildAudiusStreamUrl(audiusId);
      return {
        streamUrl: freshUrl,
        isFullStream: true,
        durationSec: track.durationSec,
        bitrate: 'MP3 STREAM',
        codecLabel: 'MP3 (Audius Open Audio)',
        supportsRanges: true,
      };
    }

    if (track.audioUrl) {
      return {
        streamUrl: track.audioUrl,
        isFullStream: !track.isPreview && track.durationSec > 35,
        durationSec: track.durationSec,
        bitrate: track.bitrate,
        codecLabel: track.codecLabel,
        supportsRanges: true,
      };
    }

    return {
      streamUrl: '',
      isFullStream: false,
      supportsRanges: false,
    };
  },

  getArtwork(track: Track): string | undefined {
    return track.artworkUrl;
  },

  getProviderCapabilities(): ProviderCapabilities {
    return {
      provider: 'audius',
      supportsSearch: true,
      supportsTrending: true,
      supportsRangeRequests: true,
      deliveredFormat: 'MP3 (variable/320kbps open stream)',
      isLossless: false,
      coverageNote:
        'Audius is an open artist catalog; major-label commercial recordings may not appear here unless imported locally.',
    };
  },
};

export async function searchCatalogWithStatus(
  query: string,
  limit = 18,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; error: string | null }> {
  return audiusProviderAdapter.searchTracks(query, { limit, signal });
}

export async function fetchTrendingTracks(
  limit = 20,
  signal?: AbortSignal
): Promise<Track[]> {
  const res = await audiusProviderAdapter.getTrending(limit, signal);
  return res.tracks;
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
  const { tracks } = await audiusProviderAdapter.searchTracks(query, {
    limit: 8,
    signal,
  });
  return tracks.slice(0, 6);
}

export async function resolveOfficialAudioStream(
  track: Track
): Promise<StreamResolutionResult> {
  return audiusProviderAdapter.resolveStream(track);
}

const EXT_TO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
};

let probeAudioEl: HTMLAudioElement | null = null;
function canBrowserDecodeAudio(mime: string, ext: string): boolean {
  if (typeof document === 'undefined') return true;
  if (!probeAudioEl) {
    probeAudioEl = document.createElement('audio');
  }
  const candidateMime = mime || EXT_TO_MIME[ext.toLowerCase()] || '';
  if (!candidateMime) return false;
  const support = probeAudioEl.canPlayType(candidateMime);
  return support === 'probably' || support === 'maybe';
}

export interface LocalImportResult {
  tracks: Track[];
  unsupportedFiles: string[];
}

export function importLocalAudioFiles(files: FileList | File[]): LocalImportResult {
  const fileArray = Array.from(files);
  const tracks: Track[] = [];
  const unsupportedFiles: string[] = [];

  for (const file of fileArray) {
    const extMatch = file.name.match(/\.([^.]+)$/);
    const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';
    const isAudioExt = /\.(mp3|wav|flac|ogg|m4a|aac)$/i.test(file.name);

    if (!file.type.startsWith('audio/') && !isAudioExt) {
      unsupportedFiles.push(file.name);
      continue;
    }

    if (!canBrowserDecodeAudio(file.type, ext)) {
      unsupportedFiles.push(`${file.name} (${ext} unsupported in this browser)`);
      continue;
    }

    tracks.push(createTrackFromLocalFile(file));
  }

  return { tracks, unsupportedFiles };
}

export function createTrackFromLocalFile(file: File): Track {
  const objectUrl = URL.createObjectURL(file);
  const baseName = file.name.replace(/\.[^.]+$/, '').trim() || 'Local Track';
  const extMatch = file.name.match(/\.([^.]+)$/);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';

  let artist = 'Local File';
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

  // F25: Do not claim unverified duration (200s), BPM, key, or lossless provenance
  // purely from file extension before decoded metadata arrives.
  return {
    id: uniqueId,
    provider: 'local',
    providerTrackId: uniqueId,
    title,
    artist,
    album: 'Local Device Library',
    genre: `Local ${ext}`,
    moodLabel: `${ext} · Local Audio`,
    bpm: 0,
    durationSec: 0,
    bitrate: `LOCAL · ${ext}`,
    qualityKind: 'unknown',
    codecLabel: `${ext} (unverified container)`,
    isPreview: false,
    isDemo: false,
    spatialProfile: 'Stereo / Local File',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    source: 'local',
    keySignature: 'Unknown',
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
