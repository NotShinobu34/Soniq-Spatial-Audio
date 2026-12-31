import { Innertube, UniversalCache } from 'youtubei.js';
import {
  buildEntityCacheKey,
  MAX_CONCURRENT_SERVER_REQUESTS,
  normalizeLocaleCode,
  validateCursor,
  validateCursorBinding,
  validateEntityId,
  validateEntityKind,
  validateSearchQuery,
  validateSearchType,
} from '../src/lib/searchContracts';

export type ServerSearchType =
  | 'all'
  | 'song'
  | 'video'
  | 'album'
  | 'artist'
  | 'playlist';

export type TrackVersionKind =
  | 'original'
  | 'remix'
  | 'cover'
  | 'live'
  | 'lyric-video';

type MoodId = 'deep-focus' | 'kinetic-drive' | 'analog-warmth' | 'spatial-drift';

export interface ServerTrackResult {
  id: string;
  provider: 'ytmusic';
  providerTrackId: string;
  videoId: string;
  artistId?: string;
  albumId?: string;
  versionKind: TrackVersionKind;
  isOfficialMusic: boolean;
  title: string;
  artist: string;
  album: string;
  genre: string;
  moodLabel: string;
  bpm: number;
  durationSec: number;
  bitrate: string;
  qualityKind: 'yt-embed';
  codecLabel: string;
  isPreview: false;
  isDemo: false;
  spatialProfile: string;
  accentHex: string;
  secondaryHex: string;
  coverGradient: string;
  artworkUrl?: string;
  permalinkUrl: string;
  source: 'ytmusic';
  keySignature: string;
  moodAffinity: Record<MoodId, number>;
  lyrics: [];
}

export interface ServerArtistResult {
  id: string;
  kind: 'artist';
  provider: 'ytmusic';
  browseId: string;
  name: string;
  subtitle: string;
  artworkUrl?: string;
  permalinkUrl: string;
}

export interface ServerAlbumResult {
  id: string;
  kind: 'album';
  provider: 'ytmusic';
  browseId: string;
  title: string;
  artist: string;
  year?: string;
  subtitle: string;
  artworkUrl?: string;
  permalinkUrl: string;
}

export interface ServerPlaylistResult {
  id: string;
  kind: 'playlist';
  provider: 'ytmusic';
  browseId: string;
  title: string;
  author: string;
  trackCountText?: string;
  subtitle: string;
  artworkUrl?: string;
  permalinkUrl: string;
}

export interface ServerAutocompleteEntity {
  id: string;
  kind: 'song' | 'video' | 'artist' | 'album' | 'playlist';
  provider: 'ytmusic';
  title: string;
  subtitle: string;
  artworkUrl?: string;
  videoId?: string;
  browseId?: string;
  track?: ServerTrackResult;
}

export interface ServerSuggestionsPayload {
  query: string;
  queries: string[];
  entities: ServerAutocompleteEntity[];
  provider: 'ytmusic';
  cached: boolean;
  error?: string | null;
}

export interface ServerSearchPayload {
  query: string;
  type: ServerSearchType;
  songs: ServerTrackResult[];
  videos: ServerTrackResult[];
  artists: ServerArtistResult[];
  albums: ServerAlbumResult[];
  playlists: ServerPlaylistResult[];
  topResult: {
    kind: 'track' | 'artist' | 'album' | 'playlist';
    track?: ServerTrackResult;
    entity?: ServerArtistResult | ServerAlbumResult | ServerPlaylistResult;
  } | null;
  hasMore: boolean;
  nextCursor: string | null;
  providerStatus: {
    ytmusic: 'ok' | 'error' | 'timeout';
    ytmusicError?: string | null;
  };
  cached: boolean;
}

export interface ServerEntityDetailsPayload {
  kind: 'artist' | 'album' | 'playlist';
  id: string;
  title: string;
  subtitle: string;
  artworkUrl?: string;
  tracks: ServerTrackResult[];
  albums?: ServerAlbumResult[];
  error?: string | null;
}

type AnyRecord = Record<string, unknown>;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface ContinuationEntry {
  provider: 'ytmusic';
  feed: unknown;
  query: string;
  type: ServerSearchType;
  region: string;
  locale: string;
  expiresAt: number;
}

let activeServerRequests = 0;

const ACCENT_PALETTES: Array<{ a: string; b: string; grad: string }> = [
  {
    a: '#10B981',
    b: '#6366F1',
    grad: 'linear-gradient(135deg, #064e3b 0%, #0f172a 58%, #4338ca 100%)',
  },
  {
    a: '#8B5CF6',
    b: '#06B6D4',
    grad: 'linear-gradient(135deg, #312e81 0%, #581c87 52%, #0e7490 100%)',
  },
  {
    a: '#F59E0B',
    b: '#EC4899',
    grad: 'linear-gradient(135deg, #78350f 0%, #9d174d 54%, #1e1b4b 100%)',
  },
  {
    a: '#EC4899',
    b: '#6366F1',
    grad: 'linear-gradient(135deg, #831843 0%, #3730a3 60%, #0f172a 100%)',
  },
  {
    a: '#06B6D4',
    b: '#10B981',
    grad: 'linear-gradient(135deg, #164e63 0%, #065f46 56%, #0f172a 100%)',
  },
];

const clientPool = new Map<string, Promise<Innertube>>();
const suggestionsCache = new Map<string, CacheEntry<ServerSuggestionsPayload>>();
const searchCache = new Map<string, CacheEntry<ServerSearchPayload>>();
const entityCache = new Map<string, CacheEntry<ServerEntityDetailsPayload>>();
const continuationCache = new Map<string, ContinuationEntry>();

function pruneMap<T extends { expiresAt: number }>(
  map: Map<string, T>,
  maxSize: number
): void {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) {
      map.delete(k);
    }
  }
  while (map.size > maxSize) {
    const firstKey = map.keys().next().value;
    if (!firstKey) break;
    map.delete(firstKey);
  }
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function paletteForId(id: string) {
  return ACCENT_PALETTES[hashSeed(id) % ACCENT_PALETTES.length];
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function resolveRegion(query: string, explicitGl?: string | null): string {
  if (explicitGl && /^[A-Z]{2}$/i.test(explicitGl.trim())) {
    return explicitGl.trim().toUpperCase();
  }
  const hasIndianScript =
    /[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/.test(
      query
    );
  const hasIndianKeyword =
    /\b(tamil|hindi|telugu|malayalam|kannada|punjabi|kollywood|bollywood|tollywood|anirudh|rahman|yuvan|ilayaraja|arijit|shreya|sid\s*sriram|monica|coolie)\b/i.test(
      query
    );
  return hasIndianScript || hasIndianKeyword ? 'IN' : 'US';
}

async function getInnertubeClient(location: string): Promise<Innertube> {
  const key = `en:${location}`;
  let existing = clientPool.get(key);
  if (!existing) {
    existing = withTimeout(
      Innertube.create({
        lang: 'en',
        location,
        retrieve_player: false,
        generate_session_locally: true,
        cache: new UniversalCache(false),
      }),
      6000,
      'Innertube init'
    ).catch((err) => {
      clientPool.delete(key);
      throw err;
    });
    clientPool.set(key, existing);
  }
  return existing;
}

function asRecord(val: unknown): AnyRecord | null {
  return val && typeof val === 'object' ? (val as AnyRecord) : null;
}

function readText(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  const rec = asRecord(val);
  if (!rec) return '';
  if (typeof rec.text === 'string') return rec.text.trim();
  if (typeof rec.name === 'string') return rec.name.trim();
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) => (asRecord(r)?.text ? String(asRecord(r)?.text) : ''))
      .join('')
      .trim();
  }
  if (typeof rec.toString === 'function') {
    const str = rec.toString();
    if (str && str !== '[object Object]') return str.trim();
  }
  return '';
}

function parseDurationSec(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.round(val));
  }
  const rec = asRecord(val);
  if (rec && typeof rec.seconds === 'number' && Number.isFinite(rec.seconds)) {
    return Math.max(0, Math.round(rec.seconds));
  }
  const text = readText(val);
  const match = text.match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);
  if (!match) return 0;
  const hrs = match[1] ? Number(match[1]) : 0;
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  return hrs * 3600 + mins * 60 + secs;
}

function upgradeArtworkUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  let url = raw.trim();
  if (url.startsWith('//')) url = `https:${url}`;
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return undefined;
  }
  url = url.replace(/^http:\/\//i, 'https://');
  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    url = url.replace(/=w\d+-h\d+[^&\s]*/i, '=w544-h544-l90-rj');
  }
  return url;
}

function pickBestThumbnail(rawThumbnails: unknown): string | undefined {
  const list = Array.isArray(rawThumbnails)
    ? rawThumbnails
    : Array.isArray(asRecord(rawThumbnails)?.contents)
      ? (asRecord(rawThumbnails)?.contents as unknown[])
      : [];

  let bestUrl: string | undefined;
  let bestScore = -1;
  for (const entry of list) {
    const rec = asRecord(entry);
    if (!rec || typeof rec.url !== 'string') continue;
    const width = typeof rec.width === 'number' ? rec.width : 0;
    const height = typeof rec.height === 'number' ? rec.height : 0;
    const score = width * Math.max(1, height);
    if (score >= bestScore) {
      bestScore = score;
      bestUrl = rec.url;
    }
  }
  return upgradeArtworkUrl(bestUrl);
}

export function classifyTrackVersion(
  title: string,
  subtitle = ''
): TrackVersionKind {
  const combined = `${title} ${subtitle}`.normalize('NFKC');
  if (
    /\b(remix|rework|sped\s*up|slowed(?:\s*(?:&|\+|and)\s*reverb)?|mashup|8d|dj\s*mix|bootleg|club\s*mix|lofi\s*flip|lo-?fi\s*mix|trap\s*mix)\b/i.test(
      combined
    )
  ) {
    return 'remix';
  }
  if (
    /\b(cover|karaoke|tribute|instrumental\s*cover|piano\s*cover|violin\s*cover|guitar\s*cover)\b/i.test(
      combined
    )
  ) {
    return 'cover';
  }
  if (
    /\b(live(?:\s+(?:at|in|from|on|performance|version|session))?|unplugged|in\s+concert)\b/i.test(
      combined
    )
  ) {
    return 'live';
  }
  if (
    /\b(lyric(?:s|al)?\s*(?:video|audio)?|full\s*song\s*with\s*lyrics)\b/i.test(
      combined
    )
  ) {
    return 'lyric-video';
  }
  return 'original';
}

function readEndpointIds(node: AnyRecord): {
  videoId?: string;
  browseId?: string;
  playlistId?: string;
} {
  const endpoints = [
    asRecord(node.endpoint),
    asRecord(node.navigation_endpoint),
    asRecord(asRecord(node.overlay)?.content && asRecord(asRecord(node.overlay)?.content)?.endpoint),
    asRecord(node.on_tap),
  ];

  let videoId = typeof node.video_id === 'string' ? node.video_id : undefined;
  let browseId: string | undefined;
  let playlistId: string | undefined;

  if (!videoId && typeof node.id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(node.id)) {
    videoId = node.id;
  }
  if (typeof node.id === 'string' && /^(UC|MPRE|OLAK|VL|PL|RD)/i.test(node.id)) {
    browseId = node.id;
  }

  for (const ep of endpoints) {
    if (!ep) continue;
    const payload = asRecord(ep.payload);
    if (!payload) continue;
    if (!videoId && typeof payload.videoId === 'string') {
      videoId = payload.videoId;
    }
    if (!browseId && typeof payload.browseId === 'string') {
      browseId = payload.browseId;
    }
    if (!playlistId && typeof payload.playlistId === 'string') {
      playlistId = payload.playlistId;
    }
  }

  return { videoId, browseId, playlistId };
}

function extractFlexColumnsText(node: AnyRecord): string[] {
  const cols = Array.isArray(node.flex_columns) ? node.flex_columns : [];
  const lines: string[] = [];
  for (const col of cols) {
    const rec = asRecord(col);
    const titleObj = rec?.title ?? rec?.text;
    const txt = readText(titleObj);
    if (txt) lines.push(txt);
  }
  return lines;
}

function splitArtistAlbumFromSubtitle(subtitle: string): {
  artist: string;
  album: string;
  durationSec: number;
} {
  const parts = subtitle
    .split('•')
    .map((s) => s.trim())
    .filter(Boolean);

  let durationSec = 0;
  const textParts: string[] = [];
  for (const part of parts) {
    if (/^(?:song|video|single|ep|album|artist|playlist)$/i.test(part)) {
      continue;
    }
    if (/^\d+(?:\.\d+)?[KMB]?\s*(?:plays|views|listeners|subscribers)/i.test(part)) {
      continue;
    }
    const parsedDur = parseDurationSec(part);
    if (parsedDur > 0 && /^(?:\d+:)?\d{1,2}:\d{2}$/.test(part)) {
      durationSec = parsedDur;
      continue;
    }
    textParts.push(part);
  }

  return {
    artist: textParts[0] || 'Unknown Artist',
    album: textParts[1] || 'Single',
    durationSec,
  };
}

function normalizeTrackNode(
  rawNode: unknown,
  hintKind: 'song' | 'video' = 'song',
  fallbackAlbum?: string,
  fallbackArtist?: string,
  fallbackArtwork?: string
): ServerTrackResult | null {
  const node = asRecord(rawNode);
  if (!node) return null;

  const { videoId } = readEndpointIds(node);
  if (!videoId) return null;

  const flexCols = extractFlexColumnsText(node);
  const title = readText(node.title) || flexCols[0] || 'Untitled Track';
  const subtitle = readText(node.subtitle) || flexCols.slice(1).join(' • ');

  const artistsArr = Array.isArray(node.artists) ? node.artists : [];
  const parsedArtists = artistsArr
    .map((a) => readText(asRecord(a)?.name ?? a))
    .filter(Boolean);

  const firstArtistObj = asRecord(artistsArr[0]);
  const artistId =
    typeof firstArtistObj?.channel_id === 'string'
      ? firstArtistObj.channel_id
      : typeof firstArtistObj?.browse_id === 'string'
        ? firstArtistObj.browse_id
        : undefined;

  const subtitleSplit = splitArtistAlbumFromSubtitle(subtitle);
  const artist =
    parsedArtists.length > 0
      ? parsedArtists.join(', ')
      : fallbackArtist || subtitleSplit.artist;

  const albumRec = asRecord(node.album);
  const albumName =
    readText(albumRec?.name ?? node.album) ||
    fallbackAlbum ||
    subtitleSplit.album ||
    'YouTube Music';
  const albumId =
    typeof albumRec?.id === 'string'
      ? albumRec.id
      : typeof albumRec?.browse_id === 'string'
        ? albumRec.browse_id
        : undefined;

  const durationSec =
    parseDurationSec(node.duration) || subtitleSplit.durationSec || 0;
  const artworkUrl =
    pickBestThumbnail(node.thumbnails ?? node.thumbnail) ||
    upgradeArtworkUrl(fallbackArtwork) ||
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const rawItemType = String(node.item_type ?? hintKind).toLowerCase();
  const isVideo = rawItemType === 'video' || hintKind === 'video';
  const versionKind = classifyTrackVersion(title, subtitle);
  const isOfficialMusic =
    !isVideo ||
    /\b(official|music video|audio|provided to youtube|topic)\b/i.test(
      `${title} ${subtitle} ${artist}`
    );

  const id = `ytmusic-${videoId}`;
  const palette = paletteForId(id);

  return {
    id,
    provider: 'ytmusic',
    providerTrackId: videoId,
    videoId,
    artistId,
    albumId,
    versionKind,
    isOfficialMusic,
    title,
    artist,
    album: albumName,
    genre: isVideo ? 'Music Video' : 'YouTube Music',
    moodLabel: isVideo ? 'Official Video' : 'Catalog Track',
    bpm: 108,
    durationSec,
    bitrate: 'YT MUSIC',
    qualityKind: 'yt-embed',
    codecLabel: isVideo ? 'YouTube Video' : 'YouTube Music',
    isPreview: false,
    isDemo: false,
    spatialProfile: 'YouTube Official Player',
    accentHex: palette.a,
    secondaryHex: palette.b,
    coverGradient: palette.grad,
    artworkUrl,
    permalinkUrl: `https://music.youtube.com/watch?v=${videoId}`,
    source: 'ytmusic',
    keySignature: 'Catalog',
    moodAffinity: {
      'deep-focus': 0.72,
      'kinetic-drive': 0.78,
      'analog-warmth': 0.74,
      'spatial-drift': 0.76,
    },
    lyrics: [],
  };
}

function normalizeEntityNode(
  rawNode: unknown,
  shelfTitle = ''
): ServerArtistResult | ServerAlbumResult | ServerPlaylistResult | null {
  const node = asRecord(rawNode);
  if (!node) return null;

  const { browseId, playlistId } = readEndpointIds(node);
  const rawType = String(node.item_type ?? '').toLowerCase();
  const shelfLower = shelfTitle.toLowerCase();
  const flexCols = extractFlexColumnsText(node);
  const title = readText(node.title) || readText(node.name) || flexCols[0];
  if (!title) return null;

  const subtitle = readText(node.subtitle) || flexCols.slice(1).join(' • ');
  const artworkUrl = pickBestThumbnail(node.thumbnails ?? node.thumbnail);

  const resolvedBrowse =
    browseId || (playlistId ? `VL${playlistId}` : typeof node.id === 'string' ? node.id : '');
  if (!resolvedBrowse) return null;

  const isArtist =
    rawType === 'artist' ||
    shelfLower.includes('artist') ||
    resolvedBrowse.startsWith('UC');

  if (isArtist) {
    return {
      id: `ytmusic-artist-${resolvedBrowse}`,
      kind: 'artist',
      provider: 'ytmusic',
      browseId: resolvedBrowse,
      name: title,
      subtitle: subtitle || 'Artist',
      artworkUrl,
      permalinkUrl: `https://music.youtube.com/channel/${resolvedBrowse}`,
    };
  }

  const isAlbum =
    rawType === 'album' ||
    rawType === 'single' ||
    rawType === 'ep' ||
    shelfLower.includes('album') ||
    resolvedBrowse.startsWith('MPRE');

  if (isAlbum) {
    const authors = Array.isArray(node.artists)
      ? node.artists.map((a) => readText(asRecord(a)?.name ?? a)).filter(Boolean).join(', ')
      : '';
    const subParts = splitArtistAlbumFromSubtitle(subtitle);
    const yearMatch = `${subtitle} ${readText(node.year)}`.match(/\b(19|20)\d{2}\b/);
    return {
      id: `ytmusic-album-${resolvedBrowse}`,
      kind: 'album',
      provider: 'ytmusic',
      browseId: resolvedBrowse,
      title,
      artist: authors || readText(node.author) || subParts.artist,
      year: yearMatch?.[0],
      subtitle: subtitle || 'Album',
      artworkUrl,
      permalinkUrl: `https://music.youtube.com/browse/${resolvedBrowse}`,
    };
  }

  const isPlaylist =
    rawType === 'playlist' ||
    shelfLower.includes('playlist') ||
    resolvedBrowse.startsWith('VL') ||
    resolvedBrowse.startsWith('PL') ||
    Boolean(playlistId);

  if (isPlaylist) {
    const subParts = splitArtistAlbumFromSubtitle(subtitle);
    return {
      id: `ytmusic-playlist-${resolvedBrowse}`,
      kind: 'playlist',
      provider: 'ytmusic',
      browseId: resolvedBrowse,
      title,
      author: readText(node.author) || subParts.artist || 'YouTube Music',
      trackCountText: subtitle,
      subtitle: subtitle || 'Playlist',
      artworkUrl,
      permalinkUrl: `https://music.youtube.com/playlist?list=${resolvedBrowse.replace(/^VL/, '')}`,
    };
  }

  return null;
}

function collectSearchBuckets(
  searchResult: unknown,
  explicitType: ServerSearchType
): {
  songs: ServerTrackResult[];
  videos: ServerTrackResult[];
  artists: ServerArtistResult[];
  albums: ServerAlbumResult[];
  playlists: ServerPlaylistResult[];
  topResult: ServerSearchPayload['topResult'];
} {
  const root = asRecord(searchResult);
  const songs: ServerTrackResult[] = [];
  const videos: ServerTrackResult[] = [];
  const artists: ServerArtistResult[] = [];
  const albums: ServerAlbumResult[] = [];
  const playlists: ServerPlaylistResult[] = [];
  let topResult: ServerSearchPayload['topResult'] = null;

  const seenTrackIds = new Set<string>();
  const seenEntityIds = new Set<string>();

  const pushTrack = (t: ServerTrackResult | null, kind: 'song' | 'video') => {
    if (!t || seenTrackIds.has(t.videoId)) return;
    seenTrackIds.add(t.videoId);
    if (kind === 'video') videos.push(t);
    else songs.push(t);
  };

  const pushEntity = (
    e: ServerArtistResult | ServerAlbumResult | ServerPlaylistResult | null
  ) => {
    if (!e || seenEntityIds.has(e.browseId)) return;
    seenEntityIds.add(e.browseId);
    if (e.kind === 'artist') artists.push(e);
    else if (e.kind === 'album') albums.push(e);
    else playlists.push(e);
  };

  const processItem = (item: unknown, shelfTitle = '') => {
    const rec = asRecord(item);
    if (!rec) return;

    const shelfLower = shelfTitle.toLowerCase();
    const itemType = String(rec.item_type ?? '').toLowerCase();
    const nodeType = String(rec.type ?? '');

    if (nodeType === 'MusicCardShelf' || shelfLower.includes('top result')) {
      const cardIds = readEndpointIds(rec);
      const cardTitle = readText(rec.title);
      const cardSubtitle = readText(rec.subtitle);
      if (cardIds.videoId && cardTitle) {
        const track = normalizeTrackNode(rec, 'song');
        if (track) {
          pushTrack(track, 'song');
          if (!topResult) topResult = { kind: 'track', track };
        }
      } else if (cardIds.browseId && cardTitle) {
        const entity = normalizeEntityNode(
          { ...rec, subtitle: cardSubtitle },
          cardSubtitle
        );
        if (entity) {
          pushEntity(entity);
          if (!topResult) topResult = { kind: entity.kind, entity };
        }
      }
      if (Array.isArray(rec.contents)) {
        for (const sub of rec.contents) {
          processItem(sub, shelfTitle);
        }
      }
      return;
    }

    if (
      explicitType === 'artist' ||
      explicitType === 'album' ||
      explicitType === 'playlist'
    ) {
      pushEntity(normalizeEntityNode(rec, explicitType));
      return;
    }

    if (
      itemType === 'artist' ||
      itemType === 'album' ||
      itemType === 'single' ||
      itemType === 'ep' ||
      itemType === 'playlist' ||
      shelfLower.includes('artist') ||
      shelfLower.includes('album') ||
      shelfLower.includes('playlist')
    ) {
      const entity = normalizeEntityNode(rec, shelfTitle);
      if (entity) {
        pushEntity(entity);
        return;
      }
    }

    const kind: 'song' | 'video' =
      explicitType === 'video' || itemType === 'video' || shelfLower.includes('video')
        ? 'video'
        : 'song';
    pushTrack(normalizeTrackNode(rec, kind), kind);
  };

  if (!root) {
    return { songs, videos, artists, albums, playlists, topResult };
  }

  // Handle top-level direct buckets if youtubei.js exposes them on Music Search
  for (const key of ['songs', 'videos', 'albums', 'artists', 'playlists'] as const) {
    const bucket = asRecord(root[key]);
    const list = Array.isArray(bucket?.contents) ? bucket.contents : [];
    for (const item of list) {
      processItem(item, key);
    }
  }

  // Handle root.contents (shelves or direct list items from continuations)
  const rootContents = Array.isArray(root.contents) ? root.contents : [];
  for (const entry of rootContents) {
    const rec = asRecord(entry);
    if (!rec) continue;
    const shelfContents = Array.isArray(rec.contents) ? rec.contents : null;
    if (shelfContents) {
      const shelfHeaderTitle =
        readText(asRecord(rec.header)?.title) || readText(rec.title);
      processItem(rec, shelfHeaderTitle);
      for (const child of shelfContents) {
        processItem(child, shelfHeaderTitle);
      }
    } else {
      processItem(rec, '');
    }
  }

  if (!topResult) {
    if (songs[0]) topResult = { kind: 'track', track: songs[0] };
    else if (videos[0]) topResult = { kind: 'track', track: videos[0] };
    else if (artists[0]) topResult = { kind: 'artist', entity: artists[0] };
    else if (albums[0]) topResult = { kind: 'album', entity: albums[0] };
  }

  return { songs, videos, artists, albums, playlists, topResult };
}

/**
 * F02 Authorization Gate: Undocumented InnerTube catalog access remains
 * disabled until explicit documented authorization is verified.
 * No env var, query param, browser storage, or client flag can override this.
 */
export const YTMUSIC_CATALOG_AUTHORIZED = false as const;
export const YTMUSIC_CATALOG_DISABLED_CODE = 'CATALOG_AUTHORIZATION_REQUIRED' as const;
const YTMUSIC_CATALOG_DISABLED_MESSAGE =
  'YouTube Music catalog access is disabled pending documented authorization.';

function disabledSuggestionsPayload(): ServerSuggestionsPayload & { code: string } {
  return {
    query: '',
    queries: [],
    entities: [],
    provider: 'ytmusic',
    cached: false,
    code: YTMUSIC_CATALOG_DISABLED_CODE,
    error: YTMUSIC_CATALOG_DISABLED_MESSAGE,
  };
}

function disabledSearchPayload(type: ServerSearchType = 'all'): ServerSearchPayload & { code: string } {
  return {
    query: '',
    type,
    songs: [],
    videos: [],
    artists: [],
    albums: [],
    playlists: [],
    topResult: null,
    hasMore: false,
    nextCursor: null,
    providerStatus: {
      ytmusic: 'error',
      ytmusicError: YTMUSIC_CATALOG_DISABLED_MESSAGE,
    },
    cached: false,
    code: YTMUSIC_CATALOG_DISABLED_CODE,
  };
}

function disabledEntityPayload(kind: 'artist' | 'album' | 'playlist'): ServerEntityDetailsPayload & { code: string } {
  return {
    kind,
    id: '',
    title: '',
    subtitle: '',
    tracks: [],
    code: YTMUSIC_CATALOG_DISABLED_CODE,
    error: YTMUSIC_CATALOG_DISABLED_MESSAGE,
  };
}

export async function fetchYtMusicSuggestions(
  query: string,
  explicitGl?: string | null
): Promise<ServerSuggestionsPayload> {
  if (!YTMUSIC_CATALOG_AUTHORIZED) {
    return disabledSuggestionsPayload();
  }
  const cleaned = query.normalize('NFKC').trim();
  if (!cleaned) {
    return { query: '', queries: [], entities: [], provider: 'ytmusic', cached: false };
  }

  const region = resolveRegion(cleaned, explicitGl);
  const cacheKey = `${region}:${cleaned.toLowerCase()}`;
  pruneMap(suggestionsCache, 200);

  const hit = suggestionsCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { ...hit.value, cached: true };
  }

  const yt = await getInnertubeClient(region);
  const rawSections = await withTimeout(
    yt.music.getSearchSuggestions(cleaned),
    4500,
    'YouTube Music suggestions'
  );

  const queries: string[] = [];
  const seenQueries = new Set<string>();
  const entities: ServerAutocompleteEntity[] = [];
  const seenEntityKeys = new Set<string>();

  const sections = Array.isArray(rawSections) ? rawSections : [];
  for (const sec of sections) {
    const secRec = asRecord(sec);
    const items = Array.isArray(secRec?.contents) ? secRec.contents : [];
    for (const item of items) {
      const rec = asRecord(item);
      if (!rec) continue;
      const suggestionStr =
        readText(rec.suggestion) || readText(rec.query) || readText(rec.text);
      const { videoId, browseId } = readEndpointIds(rec);

      if (videoId) {
        const track = normalizeTrackNode(rec, 'song');
        if (track && !seenEntityKeys.has(videoId)) {
          seenEntityKeys.add(videoId);
          entities.push({
            id: track.id,
            kind: track.genre === 'Music Video' ? 'video' : 'song',
            provider: 'ytmusic',
            title: track.title,
            subtitle: `${track.artist}${track.album ? ` · ${track.album}` : ''}`,
            artworkUrl: track.artworkUrl,
            videoId: track.videoId,
            track,
          });
        }
        continue;
      }

      if (browseId) {
        const ent = normalizeEntityNode(rec);
        if (ent && !seenEntityKeys.has(browseId)) {
          seenEntityKeys.add(browseId);
          entities.push({
            id: ent.id,
            kind: ent.kind,
            provider: 'ytmusic',
            title: ent.kind === 'artist' ? ent.name : ent.title,
            subtitle: ent.subtitle,
            artworkUrl: ent.artworkUrl,
            browseId: ent.browseId,
          });
        }
        continue;
      }

      if (suggestionStr && !seenQueries.has(suggestionStr.toLowerCase())) {
        seenQueries.add(suggestionStr.toLowerCase());
        queries.push(suggestionStr);
      }
    }
  }

  // Fallback to general YouTube search suggestions if music suggestions returned 0 query completions
  if (queries.length === 0) {
    try {
      const fallbackStrings = await withTimeout(
        yt.getSearchSuggestions(cleaned),
        2500,
        'YouTube fallback suggestions'
      );
      for (const s of fallbackStrings) {
        const txt = String(s).trim();
        if (txt && !seenQueries.has(txt.toLowerCase())) {
          seenQueries.add(txt.toLowerCase());
          queries.push(txt);
        }
      }
    } catch {
      // Optional suggestion fallback ignored
    }
  }

  const payload: ServerSuggestionsPayload = {
    query: cleaned,
    queries: queries.slice(0, 8),
    entities: entities.slice(0, 5),
    provider: 'ytmusic',
    cached: false,
  };

  suggestionsCache.set(cacheKey, {
    value: payload,
    expiresAt: Date.now() + 60_000,
  });

  return payload;
}

export async function searchYtMusicCatalog(
  query: string,
  type: ServerSearchType = 'all',
  cursor?: string | null,
  explicitGl?: string | null
): Promise<ServerSearchPayload> {
  if (!YTMUSIC_CATALOG_AUTHORIZED) {
    return disabledSearchPayload(type);
  }
  const cleaned = query.normalize('NFKC').trim();
  const region = resolveRegion(cleaned, explicitGl);
  const locale = normalizeLocaleCode('en');

  if (cursor) {
    pruneMap(continuationCache, 150);
    const contEntry = continuationCache.get(cursor);
    const binding = validateCursorBinding(contEntry, {
      provider: 'ytmusic',
      query: cleaned,
      type,
      region,
      locale,
    });
    if (!binding.ok || !contEntry) {
      return {
        query: cleaned,
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: {
          ytmusic: 'error',
          ytmusicError: !binding.ok
            ? binding.error
            : 'Pagination cursor expired. Restart search from page 1.',
        },
        cached: false,
      };
    }

    const feedObj = contEntry.feed as {
      has_continuation?: boolean;
      getContinuation: () => Promise<unknown>;
    };
    const nextFeed = await withTimeout(
      feedObj.getContinuation(),
      7000,
      'YouTube Music pagination'
    );
    const buckets = collectSearchBuckets(nextFeed, contEntry.type);
    const hasMore = Boolean(asRecord(nextFeed)?.has_continuation);
    let nextCursor: string | null = null;
    if (hasMore) {
      nextCursor = `ytc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      continuationCache.set(nextCursor, {
        provider: 'ytmusic',
        feed: nextFeed,
        query: contEntry.query,
        type: contEntry.type,
        region: contEntry.region,
        locale: contEntry.locale,
        expiresAt: Date.now() + 10 * 60_000,
      });
    }

    return {
      query: contEntry.query,
      type: contEntry.type,
      ...buckets,
      hasMore,
      nextCursor,
      providerStatus: { ytmusic: 'ok', ytmusicError: null },
      cached: false,
    };
  }

  if (!cleaned) {
    return {
      query: '',
      type,
      songs: [],
      videos: [],
      artists: [],
      albums: [],
      playlists: [],
      topResult: null,
      hasMore: false,
      nextCursor: null,
      providerStatus: { ytmusic: 'ok', ytmusicError: null },
      cached: false,
    };
  }

  const cacheKey = `${region}:${type}:${cleaned.toLowerCase()}`;
  pruneMap(searchCache, 180);
  const hit = searchCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { ...hit.value, cached: true };
  }

  const yt = await getInnertubeClient(region);
  const searchFeed = await withTimeout(
    yt.music.search(cleaned, { type }),
    7500,
    'YouTube Music search'
  );

  const buckets = collectSearchBuckets(searchFeed, type);
  const hasMore = Boolean(asRecord(searchFeed)?.has_continuation);
  let nextCursor: string | null = null;

  if (hasMore) {
    pruneMap(continuationCache, 150);
    nextCursor = `ytc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    continuationCache.set(nextCursor, {
      provider: 'ytmusic',
      feed: searchFeed,
      query: cleaned,
      type,
      region,
      locale,
      expiresAt: Date.now() + 10 * 60_000,
    });
  }

  const payload: ServerSearchPayload = {
    query: cleaned,
    type,
    ...buckets,
    hasMore,
    nextCursor,
    providerStatus: { ytmusic: 'ok', ytmusicError: null },
    cached: false,
  };

  searchCache.set(cacheKey, {
    value: payload,
    expiresAt: Date.now() + 180_000,
  });

  return payload;
}

export async function browseYtMusicEntity(
  kind: 'artist' | 'album' | 'playlist',
  browseId: string,
  explicitGl?: string | null
): Promise<ServerEntityDetailsPayload> {
  if (!YTMUSIC_CATALOG_AUTHORIZED) {
    return disabledEntityPayload(kind);
  }
  const cleanId = browseId.trim();
  const region = resolveRegion('', explicitGl ?? 'IN');
  const locale = normalizeLocaleCode('en');
  const cacheKey = buildEntityCacheKey({
    provider: 'ytmusic',
    kind,
    id: cleanId,
    region,
    locale,
  });
  pruneMap(entityCache, 120);
  const hit = entityCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value;
  }

  const yt = await getInnertubeClient(region);

  let title = cleanId;
  let subtitle = '';
  let artworkUrl: string | undefined;
  const tracks: ServerTrackResult[] = [];
  const albums: ServerAlbumResult[] = [];

  if (kind === 'album') {
    const album = await withTimeout(yt.music.getAlbum(cleanId), 7500, 'Album lookup');
    const rec = asRecord(album);
    const header = asRecord(rec?.header);
    title = readText(header?.title) || 'Album';
    subtitle =
      readText(header?.subtitle) ||
      readText(header?.artists) ||
      'YouTube Music Album';
    artworkUrl = pickBestThumbnail(header?.thumbnails ?? header?.thumbnail);

    const contents = Array.isArray(rec?.contents) ? rec.contents : [];
    const artistHint = subtitle.split('•')[0]?.trim() || 'Unknown Artist';
    for (const row of contents) {
      const track = normalizeTrackNode(row, 'song', title, artistHint, artworkUrl);
      if (track) tracks.push(track);
    }
  } else if (kind === 'playlist') {
    const playlist = await withTimeout(
      yt.music.getPlaylist(cleanId.replace(/^VL/, '')),
      7500,
      'Playlist lookup'
    );
    const rec = asRecord(playlist);
    const header = asRecord(rec?.header);
    title = readText(header?.title) || 'Playlist';
    subtitle = readText(header?.subtitle) || 'YouTube Music Playlist';
    artworkUrl = pickBestThumbnail(header?.thumbnails ?? header?.thumbnail);

    const contents = Array.isArray(rec?.contents)
      ? rec.contents
      : Array.isArray(rec?.items)
        ? rec.items
        : [];
    for (const row of contents) {
      const track = normalizeTrackNode(row, 'song', undefined, undefined, artworkUrl);
      if (track) tracks.push(track);
    }
  } else {
    const artist = await withTimeout(yt.music.getArtist(cleanId), 7500, 'Artist lookup');
    const rec = asRecord(artist);
    const header = asRecord(rec?.header);
    title = readText(header?.title) || 'Artist';
    subtitle = readText(header?.description) || 'YouTube Music Artist';
    artworkUrl = pickBestThumbnail(header?.thumbnails ?? header?.thumbnail);

    const sections = Array.isArray(rec?.sections) ? rec.sections : [];
    for (const sec of sections) {
      const secRec = asRecord(sec);
      if (!secRec) continue;
      const secTitle =
        readText(asRecord(secRec.header)?.title) || readText(secRec.title);
      const secLower = secTitle.toLowerCase();
      const contents = Array.isArray(secRec.contents) ? secRec.contents : [];
      for (const item of contents) {
        const itemRec = asRecord(item);
        if (!itemRec) continue;
        const { videoId, browseId: itemBrowse } = readEndpointIds(itemRec);
        if (videoId && !secLower.includes('album') && !secLower.includes('single')) {
          const track = normalizeTrackNode(itemRec, 'song', undefined, title, artworkUrl);
          if (track) tracks.push(track);
        } else if (itemBrowse && (secLower.includes('album') || secLower.includes('single'))) {
          const ent = normalizeEntityNode(itemRec, 'album');
          if (ent && ent.kind === 'album') albums.push(ent);
        }
      }
    }
  }

  const payload: ServerEntityDetailsPayload = {
    kind,
    id: cleanId,
    title,
    subtitle,
    artworkUrl,
    tracks,
    albums: albums.length > 0 ? albums : undefined,
    error: null,
  };

  entityCache.set(cacheKey, {
    value: payload,
    expiresAt: Date.now() + 300_000,
  });

  return payload;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function classifyHttpError(err: unknown): { status: number; message: string; isTimeout: boolean } {
  const msg = err instanceof Error ? err.message : 'Unexpected provider error';
  const isTimeout = msg.toLowerCase().includes('timed out');
  return {
    status: isTimeout ? 504 : 502,
    message: msg,
    isTimeout,
  };
}

export async function handleMusicSuggestionsRequest(url: URL): Promise<Response> {
  if (!YTMUSIC_CATALOG_AUTHORIZED) {
    return jsonResponse(disabledSuggestionsPayload(), 503);
  }
  const qCheck = validateSearchQuery(url.searchParams.get('q'), true);
  if (!qCheck.ok) {
    return jsonResponse(
      { query: '', queries: [], entities: [], provider: 'ytmusic', cached: false, error: qCheck.error, code: qCheck.code },
      qCheck.status
    );
  }
  const q = qCheck.value;
  const gl = url.searchParams.get('gl');
  if (!q) {
    return jsonResponse({
      query: '',
      queries: [],
      entities: [],
      provider: 'ytmusic',
      cached: false,
    });
  }
  if (activeServerRequests >= MAX_CONCURRENT_SERVER_REQUESTS) {
    return jsonResponse(
      { query: '', queries: [], entities: [], provider: 'ytmusic', cached: false, error: 'Too many concurrent requests. Please retry shortly.' },
      429
    );
  }
  activeServerRequests += 1;
  try {
    const payload = await fetchYtMusicSuggestions(q, gl);
    return jsonResponse(payload);
  } catch (err) {
    const info = classifyHttpError(err);
    return jsonResponse(
      {
        query: '',
        queries: [],
        entities: [],
        provider: 'ytmusic',
        cached: false,
        error: info.message,
      },
      info.status
    );
  } finally {
    activeServerRequests = Math.max(0, activeServerRequests - 1);
  }
}

export async function handleMusicSearchRequest(url: URL): Promise<Response> {
  const type = validateSearchType(url.searchParams.get('type'));
  if (!YTMUSIC_CATALOG_AUTHORIZED) {
    return jsonResponse(disabledSearchPayload(type), 503);
  }
  const qCheck = validateSearchQuery(url.searchParams.get('q'), true);
  if (!qCheck.ok) {
    return jsonResponse(
      {
        query: '',
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: { ytmusic: 'error', ytmusicError: qCheck.error },
        cached: false,
      },
      qCheck.status
    );
  }
  const cursorCheck = validateCursor(url.searchParams.get('cursor'));
  if (!cursorCheck.ok) {
    return jsonResponse(
      {
        query: '',
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: { ytmusic: 'error', ytmusicError: cursorCheck.error },
        cached: false,
      },
      cursorCheck.status
    );
  }
  if (activeServerRequests >= MAX_CONCURRENT_SERVER_REQUESTS) {
    return jsonResponse(
      {
        query: '',
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: { ytmusic: 'error', ytmusicError: 'Too many concurrent requests. Please retry shortly.' },
        cached: false,
      },
      429
    );
  }
  const q = qCheck.value;
  const cursor = cursorCheck.value;
  const gl = url.searchParams.get('gl');

  activeServerRequests += 1;
  try {
    const payload = await searchYtMusicCatalog(q, type, cursor, gl);
    return jsonResponse(payload);
  } catch (err) {
    const info = classifyHttpError(err);
    return jsonResponse(
      {
        query: '',
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: {
          ytmusic: info.isTimeout ? 'timeout' : 'error',
          ytmusicError: info.message,
        },
        cached: false,
      },
      info.status
    );
  } finally {
    activeServerRequests = Math.max(0, activeServerRequests - 1);
  }
}

export async function handleMusicEntityRequest(url: URL): Promise<Response> {
  const kindCheck = validateEntityKind(url.searchParams.get('kind') ?? 'album');
  const fallbackKind = kindCheck.ok ? kindCheck.value : 'album';
  if (!YTMUSIC_CATALOG_AUTHORIZED) {
    return jsonResponse(disabledEntityPayload(fallbackKind), 503);
  }
  if (!kindCheck.ok) {
    return jsonResponse(
      { kind: 'album', id: '', title: '', subtitle: '', tracks: [], error: kindCheck.error, code: kindCheck.code },
      kindCheck.status
    );
  }
  const kind = kindCheck.value;
  const idCheck = validateEntityId(url.searchParams.get('id'));
  if (!idCheck.ok) {
    return jsonResponse(
      { kind, id: '', title: '', subtitle: '', tracks: [], error: idCheck.error, code: idCheck.code },
      idCheck.status
    );
  }
  const gl = url.searchParams.get('gl');
  if (activeServerRequests >= MAX_CONCURRENT_SERVER_REQUESTS) {
    return jsonResponse(
      { kind, id: '', title: '', subtitle: '', tracks: [], error: 'Too many concurrent requests. Please retry shortly.' },
      429
    );
  }
  activeServerRequests += 1;
  try {
    const payload = await browseYtMusicEntity(kind, idCheck.value, gl);
    return jsonResponse(payload);
  } catch (err) {
    const info = classifyHttpError(err);
    return jsonResponse(
      {
        kind,
        id: '',
        title: '',
        subtitle: '',
        tracks: [],
        error: info.message,
      },
      info.status
    );
  } finally {
    activeServerRequests = Math.max(0, activeServerRequests - 1);
  }
}
