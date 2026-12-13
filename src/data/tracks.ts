import type { MoodPrompt, Track } from '../types/soniq';

export const TRACKS: Track[] = [
  {
    id: 'midnight-lofi',
    title: 'Midnight Lo-Fi',
    artist: 'Kaito & The Tape Echoes',
    moodLabel: 'Nocturnal Tape Warmth',
    bpm: 88,
    durationSec: 214,
    bitrate: '24-BIT / 96 KHZ FLAC',
    spatialProfile: 'Near-Field Studio Room',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    keySignature: 'F Minor 9',
    moodAffinity: {
      'deep-focus': 98,
      'analog-warmth': 92,
      'spatial-drift': 84,
      'kinetic-drive': 48,
    },
    synthConfig: {
      baseFreq: 174.61, // F3
      chordOffsets: [0, 3, 7, 10, 14], // Fm9
      pulseDivisor: 2,
      filterCutoff: 780,
      waveform: 'triangle',
      subWaveform: 'sine',
      textureType: 'vinyl',
    },
  },
  {
    id: 'cyberpunk-synth',
    title: 'Cyberpunk Synth',
    artist: 'Vespera Protocol',
    moodLabel: 'Kinetic Neon Pulse',
    bpm: 124,
    durationSec: 238,
    bitrate: '24-BIT / 192 KHZ FLAC',
    spatialProfile: '360° Orbital Dome',
    accentHex: '#8B5CF6',
    secondaryHex: '#10B981',
    keySignature: 'C# Minor',
    moodAffinity: {
      'kinetic-drive': 99,
      'spatial-drift': 86,
      'deep-focus': 64,
      'analog-warmth': 41,
    },
    synthConfig: {
      baseFreq: 138.59, // C#3
      chordOffsets: [0, 3, 7, 11, 15],
      pulseDivisor: 4,
      filterCutoff: 1900,
      waveform: 'sawtooth',
      subWaveform: 'triangle',
      textureType: 'arp',
    },
  },
  {
    id: 'acoustic-rain',
    title: 'Acoustic Rain',
    artist: 'Elinor & Glass Ensemble',
    moodLabel: 'Organic Glass Resonance',
    bpm: 72,
    durationSec: 256,
    bitrate: '24-BIT / 192 KHZ FLAC',
    spatialProfile: 'Binaural Rain Canopy',
    accentHex: '#10B981',
    secondaryHex: '#38BDF8',
    keySignature: 'D Major 7',
    moodAffinity: {
      'analog-warmth': 97,
      'spatial-drift': 95,
      'deep-focus': 87,
      'kinetic-drive': 32,
    },
    synthConfig: {
      baseFreq: 146.83, // D3
      chordOffsets: [0, 4, 7, 11, 14], // Dmaj9
      pulseDivisor: 1,
      filterCutoff: 1120,
      waveform: 'sine',
      subWaveform: 'sine',
      textureType: 'rain',
    },
  },
];

export const MOOD_PROMPTS: MoodPrompt[] = [
  {
    id: 'deep-focus',
    label: 'Late-Night Focus',
    promptText: '“Warm tape chords, sub-90 BPM pulse, zero vocal distraction”',
    aiTag: 'FLOW VECTOR 01',
    confidence: 98.4,
  },
  {
    id: 'kinetic-drive',
    label: 'Neon Kinetic Drive',
    promptText: '“High-energy arpeggiated synths, 120+ BPM, wide stereo orbit”',
    aiTag: 'DRIVE VECTOR 02',
    confidence: 99.1,
  },
  {
    id: 'analog-warmth',
    label: 'Rainy Analog Calm',
    promptText: '“Soft felt harmonics, subtle rain texture, binaural intimacy”',
    aiTag: 'CALM VECTOR 03',
    confidence: 97.2,
  },
  {
    id: 'spatial-drift',
    label: 'Zero-G Soundstage',
    promptText: '“Expansive 3D azimuth panning, lush harmonic decay, deep bass”',
    aiTag: 'SPATIAL VECTOR 04',
    confidence: 95.8,
  },
];
