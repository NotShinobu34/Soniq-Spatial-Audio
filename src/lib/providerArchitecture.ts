import type {
  CatalogProviderId,
  SearchResultTypeFilter,
  Track,
} from '../types/soniq';
import {
  normalizeSearchText,
  detectSearchScripts,
} from './searchNormalization';
import { classifyVersionKind } from './searchProviders';

export type ProviderOperationStatus =
  | 'available'
  | 'disabled'
  | 'unsupported'
  | 'unauthorized'
  | 'authentication_required'
  | 'subscription_required'
  | 'temporarily_unavailable'
  | 'rate_limited'
  | 'timeout'
  | 'error'
  | 'empty'
  | 'unverified';

export type PlaybackAvailabilityState =
  | 'full-playable'
  | 'official-player'
  | 'subscription-required'
  | 'preview-only'
  | 'metadata-only'
  | 'unavailable'
  | 'unverified';

export type ProviderClassification =
  | 'READY_FOR_IMPLEMENTATION'
  | 'METADATA_ONLY'
  | 'ACCOUNT_REQUIRED'
  | 'CREDENTIALS_REQUIRED'
  | 'SUBSCRIPTION_REQUIRED'
  | 'OFFICIAL_PLAYER_REQUIRED'
  | 'BLOCKED_BY_EXISTING_UI_CONSTRAINT'
  | 'UNSUPPORTED'
  | 'UNVERIFIED';

export interface UniversalProviderCapabilities {
  searchTracks: boolean;
  searchArtists: boolean;
  searchAlbums: boolean;
  searchPlaylists: boolean;
  searchVideos: boolean;
  suggestions: boolean;
  pagination: boolean;
  entityBrowsing: boolean;
  metadata: boolean;
  directPlayback: boolean;
  officialPlayerPlayback: boolean;
  previewPlayback: boolean;
  customAudioProcessing: boolean;
  spatialAudio: boolean;
  crossfade: boolean;
  requiresAuthentication: boolean;
  requiresSubscription: boolean;
}

export interface ProviderDescriptor {
  id: string;
  label: string;
  classification: ProviderClassification;
  status: ProviderOperationStatus;
  capabilities: UniversalProviderCapabilities;
  monthlyCostNote: string;
  docsUrl: string;
  remainingRequirement: string;
}

/**
 * Typed capability matrix documenting active, metadata-only, disabled, and
 * credential/subscription-gated providers honestly (never marks unconfigured
 * providers as operational).
 */
export const PROVIDER_DESCRIPTORS: readonly ProviderDescriptor[] = [
  {
    id: 'local',
    label: 'Local Audio Library',
    classification: 'READY_FOR_IMPLEMENTATION',
    status: 'available',
    capabilities: {
      searchTracks: true, searchArtists: false, searchAlbums: false, searchPlaylists: false,
      searchVideos: false, suggestions: false, pagination: false, entityBrowsing: false,
      metadata: true, directPlayback: true, officialPlayerPlayback: false, previewPlayback: false,
      customAudioProcessing: true, spatialAudio: true, crossfade: true,
      requiresAuthentication: false, requiresSubscription: false,
    },
    monthlyCostNote: 'Free (user files)',
    docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API',
    remainingRequirement: 'None (active)',
  },
  {
    id: 'audius',
    label: 'Audius Open Audio',
    classification: 'READY_FOR_IMPLEMENTATION',
    status: 'available',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: true, searchPlaylists: true,
      searchVideos: false, suggestions: true, pagination: true, entityBrowsing: true,
      metadata: true, directPlayback: true, officialPlayerPlayback: false, previewPlayback: false,
      customAudioProcessing: true, spatialAudio: true, crossfade: true,
      requiresAuthentication: false, requiresSubscription: false,
    },
    monthlyCostNote: 'Free',
    docsUrl: 'https://docs.audius.org/',
    remainingRequirement: 'Independent catalog only; limited mainstream Bollywood/Odia/English coverage',
  },
  {
    id: 'musicbrainz',
    label: 'MusicBrainz WS/2',
    classification: 'METADATA_ONLY',
    status: 'available',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: true, searchPlaylists: false,
      searchVideos: false, suggestions: false, pagination: true, entityBrowsing: false,
      metadata: true, directPlayback: false, officialPlayerPlayback: false, previewPlayback: false,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: false, requiresSubscription: false,
    },
    monthlyCostNote: 'Free (1 req/sec rate limit)',
    docsUrl: 'https://musicbrainz.org/doc/MusicBrainz_API',
    remainingRequirement: 'Metadata-only (no audio streams)',
  },
  {
    id: 'youtube',
    label: 'YouTube Data API v3 (Official)',
    classification: 'OFFICIAL_PLAYER_REQUIRED',
    status: 'authentication_required',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: false, searchPlaylists: true,
      searchVideos: true, suggestions: false, pagination: true, entityBrowsing: true,
      metadata: true, directPlayback: false, officialPlayerPlayback: true, previewPlayback: false,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: true, requiresSubscription: false,
    },
    monthlyCostNote: 'Free 10,000 units/day quota (100 searches/day)',
    docsUrl: 'https://developers.google.com/youtube/v3',
    remainingRequirement: 'Set server-side YOUTUBE_DATA_API_ENABLED=true and YOUTUBE_DATA_API_KEY; official IFrame requires >=200x200px visible player & forbids Web Audio DSP',
  },
  {
    id: 'ytmusic',
    label: 'YouTube Music (InnerTube)',
    classification: 'BLOCKED_BY_EXISTING_UI_CONSTRAINT',
    status: 'disabled',
    capabilities: {
      searchTracks: false, searchArtists: false, searchAlbums: false, searchPlaylists: false,
      searchVideos: false, suggestions: false, pagination: false, entityBrowsing: false,
      metadata: false, directPlayback: false, officialPlayerPlayback: false, previewPlayback: false,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: false, requiresSubscription: false,
    },
    monthlyCostNote: 'Disabled pending authorization',
    docsUrl: 'https://developers.google.com/youtube/v3',
    remainingRequirement: 'YTMUSIC_CATALOG_AUTHORIZED & YTMUSIC_CATALOG_ENABLED remain false; official YouTube Data API allows 100 searches/day free and IFrame forbids Web Audio DSP',
  },
  {
    id: 'spotify',
    label: 'Spotify Web API & Playback SDK',
    classification: 'SUBSCRIPTION_REQUIRED',
    status: 'authentication_required',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: true, searchPlaylists: true,
      searchVideos: false, suggestions: false, pagination: true, entityBrowsing: true,
      metadata: true, directPlayback: false, officialPlayerPlayback: true, previewPlayback: false,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: true, requiresSubscription: true,
    },
    monthlyCostNote: 'API free (Personal tier <=5 users); Spotify Premium required for playback',
    docsUrl: 'https://developer.spotify.com/documentation/web-playback-sdk',
    remainingRequirement: 'Requires OAuth client ID + user Spotify Premium; DRM blocks Web Audio EQ/spatial',
  },
  {
    id: 'apple-musickit',
    label: 'Apple MusicKit JS / API',
    classification: 'SUBSCRIPTION_REQUIRED',
    status: 'authentication_required',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: true, searchPlaylists: true,
      searchVideos: false, suggestions: true, pagination: true, entityBrowsing: true,
      metadata: true, directPlayback: false, officialPlayerPlayback: true, previewPlayback: true,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: true, requiresSubscription: true,
    },
    monthlyCostNote: '$99/yr Apple Developer Program + Apple Music user subscription',
    docsUrl: 'https://developer.apple.com/documentation/musickitjs',
    remainingRequirement: 'Paid Apple Developer Program JWT + user subscription; blocks Web Audio EQ',
  },
  {
    id: 'jamendo',
    label: 'Jamendo API',
    classification: 'CREDENTIALS_REQUIRED',
    status: 'authentication_required',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: true, searchPlaylists: true,
      searchVideos: false, suggestions: false, pagination: true, entityBrowsing: true,
      metadata: true, directPlayback: true, officialPlayerPlayback: false, previewPlayback: false,
      customAudioProcessing: true, spatialAudio: true, crossfade: true,
      requiresAuthentication: true, requiresSubscription: false,
    },
    monthlyCostNote: 'Free non-commercial (35,000 req/month)',
    docsUrl: 'https://developer.jamendo.com/v3.0',
    remainingRequirement: 'Requires free Jamendo client_id (CC-licensed catalog only, not mainstream labels)',
  },
  {
    id: 'soundcloud',
    label: 'SoundCloud Official API',
    classification: 'SUBSCRIPTION_REQUIRED',
    status: 'authentication_required',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: false, searchPlaylists: true,
      searchVideos: false, suggestions: false, pagination: true, entityBrowsing: true,
      metadata: true, directPlayback: false, officialPlayerPlayback: true, previewPlayback: true,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: true, requiresSubscription: true,
    },
    monthlyCostNote: 'Artist Pro ($99/yr) required for official API app registration',
    docsUrl: 'https://developers.soundcloud.com/',
    remainingRequirement: 'Requires paid Artist Pro subscription for API credentials',
  },
  {
    id: 'itunes',
    label: 'iTunes Search API',
    classification: 'METADATA_ONLY',
    status: 'unverified',
    capabilities: {
      searchTracks: true, searchArtists: true, searchAlbums: true, searchPlaylists: false,
      searchVideos: false, suggestions: false, pagination: false, entityBrowsing: false,
      metadata: true, directPlayback: false, officialPlayerPlayback: false, previewPlayback: true,
      customAudioProcessing: false, spatialAudio: false, crossfade: false,
      requiresAuthentication: false, requiresSubscription: false,
    },
    monthlyCostNote: 'Free (~20 req/min); 30s preview only (store promo terms apply)',
    docsUrl: 'https://performance-partners.apple.com/search-api',
    remainingRequirement: 'CORS requires server proxy; 30s preview ONLY (never full playback); promotional terms restrict standalone player use',
  },
];

/**
 * Resolves honest playback availability state for a track.
 * NEVER classifies previews or metadata-only entries as full playback.
 */
export function classifyPlaybackAvailability(
  track: Partial<Track> | null | undefined
): PlaybackAvailabilityState {
  if (!track) return 'unavailable';
  if (track.availability) return track.availability;

  if (track.provider === 'local' || track.source === 'local') {
    return track.audioUrl ? 'full-playable' : 'unavailable';
  }
  if (track.provider === 'musicbrainz') {
    return 'metadata-only';
  }
  if (track.isPreview || track.qualityKind === 'aac-preview') {
    return 'preview-only';
  }
  if (track.provider === 'audius' || track.source === 'audius') {
    return track.audioUrl ? 'full-playable' : 'unavailable';
  }
  if (
    track.provider === 'ytmusic' ||
    track.source === 'ytmusic' ||
    track.provider === 'youtube' ||
    track.source === 'youtube'
  ) {
    return track.videoId ? 'official-player' : 'unavailable';
  }
  if (track.provider === 'itunes' || track.source === 'itunes') {
    return track.previewUrl ? 'preview-only' : 'metadata-only';
  }
  if (track.audioUrl && !track.isPreview) {
    return 'unverified';
  }
  return 'metadata-only';
}

export interface CatalogRecordingIdentity {
  canonicalId: string;
  provider: string;
  providerTrackId: string;
  title: string;
  normalizedTitle: string;
  primaryArtist: string;
  normalizedPrimaryArtist: string;
  artists: string[];
  album?: string;
  durationSec?: number;
  isrc?: string;
  recordingId?: string;
  versionKind: string;
  releaseYear?: number;
  language?: string;
  scripts: string[];
}

export function buildCatalogRecordingIdentity(track: Track): CatalogRecordingIdentity {
  const provider = String(track.provider ?? track.source ?? 'unknown').toLowerCase();
  const providerTrackId = String(track.providerTrackId ?? track.id ?? '');
  const normalizedTitle = normalizeSearchText(
    track.title.replace(/\s*[(\[][^)\]]*(?:official|audio|video|lyrics?)[)\]]/gi, '')
  );
  const primaryArtistRaw = track.artist.split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0] ?? track.artist;
  const normalizedPrimaryArtist = normalizeSearchText(primaryArtistRaw);
  const versionKind =
    track.versionKind ?? classifyVersionKind(track.title, track.album);
  const scripts = detectSearchScripts(`${track.title} ${track.artist}`);

  const canonicalId = JSON.stringify([
    'cat-rec-v1',
    provider,
    providerTrackId,
    track.isrc ?? '',
    track.recordingId ?? '',
    normalizedTitle,
    normalizedPrimaryArtist,
    versionKind,
  ]);

  return {
    canonicalId,
    provider,
    providerTrackId,
    title: track.title,
    normalizedTitle,
    primaryArtist: primaryArtistRaw.trim(),
    normalizedPrimaryArtist,
    artists: track.artist
      .split(/\s*(?:,|&|feat\.?|ft\.?|featuring)\s*/i)
      .map((s) => normalizeSearchText(s))
      .filter(Boolean),
    album: track.album || undefined,
    durationSec:
      typeof track.durationSec === 'number' && Number.isFinite(track.durationSec) && track.durationSec > 0
        ? track.durationSec
        : undefined,
    isrc: track.isrc ? track.isrc.trim().toUpperCase() : undefined,
    recordingId: track.recordingId ? track.recordingId.trim() : undefined,
    versionKind,
    releaseYear: track.releaseYear,
    scripts,
  };
}

/**
 * Conservative cross-provider recording equivalence check:
 * - Never merges different artists with identical titles.
 * - Never merges different versions (`original` vs `live`/`remix`/`cover`).
 * - Never merges different scripts/languages.
 * - Never merges recordings with materially conflicting durations (> 5s).
 * - Does not trust ISRC blindly when title/artist/version/duration strongly conflict.
 */
export function areCatalogRecordingsEquivalent(
  a: CatalogRecordingIdentity,
  b: CatalogRecordingIdentity
): boolean {
  if (a.provider === b.provider && a.providerTrackId && a.providerTrackId === b.providerTrackId) {
    return true;
  }
  if (!a.normalizedTitle || !b.normalizedTitle || a.normalizedTitle !== b.normalizedTitle) {
    return false;
  }
  if (
    !a.normalizedPrimaryArtist ||
    !b.normalizedPrimaryArtist ||
    a.normalizedPrimaryArtist !== b.normalizedPrimaryArtist
  ) {
    return false;
  }
  if (a.versionKind !== b.versionKind) {
    return false;
  }
  // Distinct non-Latin scripts must not collapse as identical recordings
  const aNonLatin = a.scripts.filter((s) => s !== 'latin' && s !== 'other');
  const bNonLatin = b.scripts.filter((s) => s !== 'latin' && s !== 'other');
  if (aNonLatin.length > 0 && bNonLatin.length > 0 && aNonLatin[0] !== bNonLatin[0]) {
    return false;
  }
  if (
    a.durationSec !== undefined &&
    b.durationSec !== undefined &&
    Math.abs(a.durationSec - b.durationSec) > 5
  ) {
    return false;
  }
  // If both provide ISRC and they differ, they are distinct recordings
  if (a.isrc && b.isrc && a.isrc !== b.isrc) {
    return false;
  }
  // Same title + primary artist + version + compatible duration
  if (a.isrc && b.isrc && a.isrc === b.isrc) {
    return true;
  }
  return a.durationSec !== undefined && b.durationSec !== undefined;
}

/**
 * Conservatively deduplicates catalog results while:
 * - ALWAYS preferring local file ownership (`provider === 'local'`)
 * - Preferring full-playable > official-player > preview-only > metadata-only
 * - NEVER dropping distinct versions or different artists
 */
export function dedupeCatalogTracksConservative(tracks: readonly Track[]): Track[] {
  const availabilityRank: Record<PlaybackAvailabilityState, number> = {
    'full-playable': 6,
    'official-player': 5,
    'subscription-required': 4,
    'preview-only': 3,
    'unverified': 2,
    'metadata-only': 1,
    'unavailable': 0,
  };

  const kept: Array<{ track: Track; id: CatalogRecordingIdentity; rank: number }> = [];
  const exactIdSet = new Map<string, number>();

  for (const track of tracks) {
    const existingIdx = exactIdSet.get(track.id);
    const id = buildCatalogRecordingIdentity(track);
    const avail = classifyPlaybackAvailability(track);
    const isLocal = track.provider === 'local' || track.source === 'local';
    const rank = isLocal ? 100 : availabilityRank[avail];

    if (existingIdx !== undefined) {
      if (rank > kept[existingIdx].rank) {
        kept[existingIdx] = { track, id, rank };
      }
      continue;
    }

    const eqIdx = kept.findIndex((item) => areCatalogRecordingsEquivalent(item.id, id));
    if (eqIdx >= 0) {
      // Never overwrite a local recording with a remote entry
      if (kept[eqIdx].track.provider === 'local' && !isLocal) {
        continue;
      }
      if (rank > kept[eqIdx].rank) {
        kept[eqIdx] = { track, id, rank };
      }
      continue;
    }

    exactIdSet.set(track.id, kept.length);
    kept.push({ track, id, rank });
  }

  return kept.map((k) => k.track);
}

export interface PaginationSession {
  provider: string;
  query: string;
  type: SearchResultTypeFilter;
  region: string;
  locale: string;
  nextCursor: string;
  seenCursors: Set<string>;
  seenItemIds: Set<string>;
  expiresAt: number;
}

const MAX_PAGINATION_SESSIONS = 60;
const PAGINATION_TTL_MS = 5 * 60 * 1000;

/**
 * Bounded, provider-aware pagination session manager preventing:
 * - Cursor reuse across different queries/providers/types/regions
 * - Repeated-cursor infinite pagination loops
 * - Stale/expired continuations
 */
export class CatalogPaginationManager {
  private readonly sessions = new Map<string, PaginationSession>();

  private prune(now = Date.now()): void {
    for (const [k, s] of this.sessions.entries()) {
      if (s.expiresAt <= now) this.sessions.delete(k);
    }
    while (this.sessions.size > MAX_PAGINATION_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (!oldest) break;
      this.sessions.delete(oldest);
    }
  }

  private buildSessionKey(params: {
    provider: string;
    query: string;
    type: SearchResultTypeFilter;
    region: string;
    locale: string;
  }): string {
    return JSON.stringify([
      'pg-v1',
      params.provider,
      params.region.toUpperCase(),
      params.locale.toLowerCase(),
      params.type,
      normalizeSearchText(params.query),
    ]);
  }

  public recordPage(params: {
    provider: string;
    query: string;
    type: SearchResultTypeFilter;
    region: string;
    locale: string;
    cursorUsed: string | null;
    nextCursor: string | null;
    itemIds: readonly string[];
    now?: number;
  }): { acceptedNextCursor: string | null; duplicateLoopDetected: boolean } {
    const now = params.now ?? Date.now();
    this.prune(now);

    const key = this.buildSessionKey(params);
    const existing = params.cursorUsed ? this.sessions.get(key) : undefined;
    const seenCursors = existing ? new Set(existing.seenCursors) : new Set<string>();
    const seenItemIds = existing ? new Set(existing.seenItemIds) : new Set<string>();

    if (params.cursorUsed) {
      seenCursors.add(params.cursorUsed);
    }
    for (const id of params.itemIds) {
      seenItemIds.add(id);
    }

    if (!params.nextCursor) {
      this.sessions.delete(key);
      return { acceptedNextCursor: null, duplicateLoopDetected: false };
    }

    if (seenCursors.has(params.nextCursor)) {
      this.sessions.delete(key);
      return { acceptedNextCursor: null, duplicateLoopDetected: true };
    }

    this.sessions.set(key, {
      provider: params.provider,
      query: params.query,
      type: params.type,
      region: params.region,
      locale: params.locale,
      nextCursor: params.nextCursor,
      seenCursors,
      seenItemIds,
      expiresAt: now + PAGINATION_TTL_MS,
    });
    this.prune(now);

    return { acceptedNextCursor: params.nextCursor, duplicateLoopDetected: false };
  }

  public validateCursor(params: {
    provider: string;
    query: string;
    type: SearchResultTypeFilter;
    region: string;
    locale: string;
    cursor: string;
    now?: number;
  }): boolean {
    const now = params.now ?? Date.now();
    this.prune(now);
    const key = this.buildSessionKey(params);
    const session = this.sessions.get(key);
    if (!session || session.expiresAt <= now) return false;
    return session.nextCursor === params.cursor && !session.seenCursors.has(params.cursor);
  }

  public clear(): void {
    this.sessions.clear();
  }

  public get size(): number {
    return this.sessions.size;
  }
}

export const defaultPaginationManager = new CatalogPaginationManager();

/**
 * Helper resolving provider ID safely from entity browseId prefix.
 */
export function inferEntityProvider(
  browseId: string,
  explicitProvider?: CatalogProviderId | string
): 'audius' | 'musicbrainz' | 'ytmusic' | 'unknown' {
  if (explicitProvider === 'audius') return 'audius';
  if (explicitProvider === 'musicbrainz') return 'musicbrainz';
  if (explicitProvider === 'ytmusic') return 'ytmusic';
  if (browseId.startsWith('audius:')) return 'audius';
  if (browseId.startsWith('audius-')) return 'audius';
  if (browseId.startsWith('mb:')) return 'musicbrainz';
  if (browseId.startsWith('musicbrainz-')) return 'musicbrainz';
  if (browseId.startsWith('ytmusic-') || browseId.startsWith('UC') || browseId.startsWith('MPRE') || browseId.startsWith('VL')) {
    return 'ytmusic';
  }
  return 'unknown';
}
