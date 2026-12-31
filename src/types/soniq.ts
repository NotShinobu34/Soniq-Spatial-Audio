export type ThemeMode = 'dark' | 'light';

export type TrackId = string;

export type MoodPromptId =
  | 'deep-focus'
  | 'kinetic-drive'
  | 'analog-warmth'
  | 'spatial-drift';

export type PlaylistId = string;

export type LibraryFilter = 'all' | 'playlists' | 'local-lossless' | 'ai-mixes';

export type AppMode = 'showcase' | 'player';

export type PlayerNavView = 'home' | 'search' | 'library' | 'playlist' | 'lyrics';

export type RepeatMode = 'off' | 'all' | 'one';

export type PlaybackState =
  | 'idle'
  | 'resolving-source'
  | 'loading-metadata'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'seeking'
  | 'ended'
  | 'error';

export type AudioQualityKind =
  | 'lossless-local'
  | 'mp3-stream'
  | 'yt-embed'
  | 'aac-preview'
  | 'unknown';

export type TrackVersionKind =
  | 'original'
  | 'remix'
  | 'cover'
  | 'live'
  | 'lyric-video';

export type SearchResultTypeFilter =
  | 'all'
  | 'song'
  | 'video'
  | 'album'
  | 'artist'
  | 'playlist';

export type SearchProviderScope = 'all' | 'ytmusic' | 'audius' | 'library';

export type CatalogProviderId = 'ytmusic' | 'youtube' | 'audius' | 'musicbrainz' | 'local' | 'itunes' | 'demo';

export type TrackAvailabilityState =
  | 'full-playable'
  | 'official-player'
  | 'subscription-required'
  | 'preview-only'
  | 'metadata-only'
  | 'unavailable'
  | 'unverified';

export type LyricsStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'instrumental'
  | 'empty'
  | 'error';

export interface LyricLine {
  time: number;
  text: string;
}

export type LyricsSource =
  | 'lrclib-synced'
  | 'clashgram-synced'
  | 'lrclib-plain'
  | 'clashgram-plain'
  | 'instrumental'
  | 'none';

export interface Track {
  id: TrackId;
  provider?: CatalogProviderId;
  providerTrackId?: string;
  videoId?: string;
  artistId?: string;
  albumId?: string;
  versionKind?: TrackVersionKind;
  isOfficialMusic?: boolean;
  title: string;
  artist: string;
  album: string;
  genre: string;
  moodLabel: string;
  bpm: number;
  durationSec: number;
  bitrate: string;
  qualityKind?: AudioQualityKind;
  codecLabel?: string;
  isPreview?: boolean;
  isDemo?: boolean;
  availability?: TrackAvailabilityState;
  isrc?: string;
  recordingId?: string;
  releaseYear?: number;
  spatialProfile: string;
  accentHex: string;
  secondaryHex: string;
  coverGradient: string;
  artworkUrl?: string;
  previewUrl?: string;
  permalinkUrl?: string;
  source?: 'ytmusic' | 'youtube' | 'itunes' | 'audius' | 'musicbrainz' | 'saavn' | 'local' | 'studio';
  lyricsSource?: LyricsSource;
  lyricsStatus?: LyricsStatus;
  keySignature: string;
  audioUrl?: string;
  moodAffinity: Record<MoodPromptId, number>;
  lyrics: LyricLine[];
}

export interface CatalogArtist {
  id: string;
  kind: 'artist';
  provider: 'ytmusic' | 'audius' | 'musicbrainz';
  browseId: string;
  name: string;
  subtitle: string;
  artworkUrl?: string;
  permalinkUrl?: string;
}

export interface CatalogAlbum {
  id: string;
  kind: 'album';
  provider: 'ytmusic' | 'audius' | 'musicbrainz';
  browseId: string;
  title: string;
  artist: string;
  year?: string;
  subtitle: string;
  artworkUrl?: string;
  permalinkUrl?: string;
}

export interface CatalogPlaylist {
  id: string;
  kind: 'playlist';
  provider: 'ytmusic' | 'audius';
  browseId: string;
  title: string;
  author: string;
  trackCountText?: string;
  subtitle: string;
  artworkUrl?: string;
  permalinkUrl?: string;
}

export type CatalogEntityItem = CatalogArtist | CatalogAlbum | CatalogPlaylist;

export interface AutocompleteEntitySuggestion {
  id: string;
  kind: 'song' | 'video' | 'artist' | 'album' | 'playlist';
  provider: 'ytmusic' | 'audius';
  title: string;
  subtitle: string;
  artworkUrl?: string;
  videoId?: string;
  browseId?: string;
  track?: Track;
}

export interface SearchSuggestionsResponse {
  query: string;
  queries: string[];
  entities: AutocompleteEntitySuggestion[];
  provider: 'ytmusic' | 'audius' | 'fallback';
  cached?: boolean;
  error?: string | null;
}

export interface SearchCatalogResponse {
  query: string;
  type: SearchResultTypeFilter;
  songs: Track[];
  /** Strictly non-playable metadata-only discoveries (e.g. MusicBrainz WS/2). Never passed to audioEngine.play(). */
  metadataOnlySongs?: Track[];
  videos: Track[];
  artists: CatalogArtist[];
  albums: CatalogAlbum[];
  playlists: CatalogPlaylist[];
  topResult: {
    kind: 'track' | 'artist' | 'album' | 'playlist';
    track?: Track;
    entity?: CatalogEntityItem;
  } | null;
  hasMore: boolean;
  nextCursor: string | null;
  providerStatus: {
    ytmusic: 'ok' | 'error' | 'timeout' | 'skipped';
    audius: 'ok' | 'error' | 'skipped' | 'unsupported';
    musicbrainz?: 'ok' | 'error' | 'rate_limited' | 'skipped' | 'unsupported';
    ytmusicError?: string | null;
    audiusError?: string | null;
    musicbrainzError?: string | null;
  };
  cached?: boolean;
}

export interface CatalogEntityDetailsResponse {
  kind: 'artist' | 'album' | 'playlist';
  id: string;
  title: string;
  subtitle: string;
  artworkUrl?: string;
  tracks: Track[];
  albums?: CatalogAlbum[];
  error?: string | null;
}

export interface PlaybackRecoveryRecord {
  track: Track;
  currentTimeSec: number;
  savedAt: number;
}

export interface Playlist {
  id: PlaylistId;
  title: string;
  subtitle: string;
  description: string;
  category: Exclude<LibraryFilter, 'all'>;
  isLossless: boolean;
  isAiMix: boolean;
  isCustom?: boolean;
  accentHex: string;
  secondaryHex: string;
  coverGradient: string;
  trackIds: TrackId[];
}

export interface GenreTile {
  id: string;
  label: string;
  query: string;
  subtitle: string;
  gradient: string;
}

export interface MoodPrompt {
  id: MoodPromptId;
  label: string;
  promptText: string;
  aiTag: string;
  confidence: number;
}

export interface ScrollState {
  progress: number;
  velocity: number;
  chapter: number;
}
