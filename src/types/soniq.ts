export type ThemeMode = 'dark' | 'light';

export type TrackId =
  | 'midnight-lofi'
  | 'cyberpunk-synth'
  | 'acoustic-rain'
  | 'velvet-terminal'
  | 'obsidian-pulse'
  | 'glass-horizon'
  | 'aurora-submerged'
  | 'binaural-cedar'
  | 'chrome-velodrome'
  | 'solar-ember';

export type MoodPromptId =
  | 'deep-focus'
  | 'kinetic-drive'
  | 'analog-warmth'
  | 'spatial-drift';

export type PlaylistId =
  | 'midnight-coding'
  | 'neon-drift'
  | 'deep-focus-24bit'
  | 'acoustic-rain'
  | 'liked-songs';

export type LibraryFilter = 'all' | 'playlists' | 'lossless' | 'ai-mixes';

export type AppMode = 'showcase' | 'player';

export type PlayerNavView = 'home' | 'search' | 'library' | 'playlist' | 'lyrics';

export type RepeatMode = 'off' | 'all' | 'one';

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface Track {
  id: TrackId;
  title: string;
  artist: string;
  album: string;
  genre: string;
  moodLabel: string;
  bpm: number;
  durationSec: number;
  bitrate: string;
  spatialProfile: string;
  accentHex: string;
  secondaryHex: string;
  coverGradient: string;
  keySignature: string;
  audioUrl?: string;
  moodAffinity: Record<MoodPromptId, number>;
  synthConfig: {
    baseFreq: number;
    chordOffsets: number[];
    pulseDivisor: number;
    filterCutoff: number;
    waveform: OscillatorType;
    subWaveform: OscillatorType;
    textureType: 'vinyl' | 'arp' | 'rain';
  };
  lyrics: LyricLine[];
}

export interface Playlist {
  id: Exclude<PlaylistId, 'liked-songs'>;
  title: string;
  subtitle: string;
  description: string;
  category: Exclude<LibraryFilter, 'all'>;
  isLossless: boolean;
  isAiMix: boolean;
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
