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
  | 'aac-preview'
  | 'unknown';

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
  provider?: 'audius' | 'local' | 'itunes' | 'demo';
  providerTrackId?: string;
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
  spatialProfile: string;
  accentHex: string;
  secondaryHex: string;
  coverGradient: string;
  artworkUrl?: string;
  previewUrl?: string;
  permalinkUrl?: string;
  source?: 'itunes' | 'audius' | 'saavn' | 'local' | 'studio';
  lyricsSource?: LyricsSource;
  lyricsStatus?: LyricsStatus;
  keySignature: string;
  audioUrl?: string;
  moodAffinity: Record<MoodPromptId, number>;
  lyrics: LyricLine[];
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
