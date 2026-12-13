export type ThemeMode = 'dark' | 'light';

export type TrackId = 'midnight-lofi' | 'cyberpunk-synth' | 'acoustic-rain';

export type MoodPromptId =
  | 'deep-focus'
  | 'kinetic-drive'
  | 'analog-warmth'
  | 'spatial-drift';

export interface Track {
  id: TrackId;
  title: string;
  artist: string;
  moodLabel: string;
  bpm: number;
  durationSec: number;
  bitrate: string;
  spatialProfile: string;
  accentHex: string;
  secondaryHex: string;
  keySignature: string;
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
