import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canCrossfadeTracks,
  isWebAudioCapableTrack,
} from '../src/lib/audioCapabilities';
import type { Track } from '../src/types/soniq';
import { installMockAudioEnv } from './helpers/audioMocks';

function makeTrack(
  id: string,
  url: string,
  provider: Track['provider'] = 'audius'
): Track {
  return {
    id,
    provider,
    providerTrackId: id,
    title: `P04 ${id}`,
    artist: 'Test Artist',
    album: 'Test Album',
    genre: 'Ambient',
    moodLabel: 'Test',
    bpm: 100,
    durationSec: 180,
    bitrate: provider === 'ytmusic' ? 'YT MUSIC' : 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    audioUrl: provider === 'ytmusic' ? undefined : url,
    moodAffinity: {
      'deep-focus': 70,
      'kinetic-drive': 70,
      'analog-warmth': 70,
      'spatial-drift': 70,
    },
    lyrics: [],
  };
}

describe('Phase 04 — F06 deterministic pause & stop mid-crossfade', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  for (const pauseAtMs of [100, 1500, 2900]) {
    it(`pauses both decks at ${pauseAtMs}ms of a 3s fade, retires outgoing, and resumes ONLY incoming`, async () => {
      vi.useFakeTimers();
      vi.resetModules();
      const env = installMockAudioEnv(48000);
      const { SpatialAudioEngine } = await import('../src/lib/audioEngine');
      const engine = SpatialAudioEngine.getInstance();

      try {
        engine.loadTrack(makeTrack('deck-a', 'https://example.test/a.mp3'), 0, true);
        await Promise.resolve();
        const elA = env.audioElements[0];
        expect(elA.paused).toBe(false);

        const committed = vi.fn();
        expect(
          engine.crossfadeTo(makeTrack('deck-b', 'https://example.test/b.mp3'), 3.0, {
            onCommitted: committed,
          })
        ).toBe(true);
        await Promise.resolve();

        const elB = env.audioElements[1];
        expect(elA.paused).toBe(false);
        expect(elB.paused).toBe(false);
        expect(committed).toHaveBeenCalledTimes(1);

        // Pause at specified offset within the 3s fade
        await vi.advanceTimersByTimeAsync(pauseAtMs);
        engine.pause();
        expect(elA.paused).toBe(true);
        expect(elB.paused).toBe(true);
        expect(engine.getPlaybackState()).toBe('paused');
        expect(engine.isLoadedForTrack('deck-a')).toBe(false);
        expect(engine.isLoadedForTrack('deck-b')).toBe(true);

        // Advance well past original 3080ms cleanup timer — deck B must remain intact
        await vi.advanceTimersByTimeAsync(3500);
        expect(engine.isLoadedForTrack('deck-b')).toBe(true);

        // Resume plays ONLY deck B
        expect(engine.resume('deck-b')).toBe(true);
        await Promise.resolve();
        expect(elA.paused).toBe(true);
        expect(elB.paused).toBe(false);
      } finally {
        engine.stop();
        env.cleanup();
      }
    });
  }

  it('stop() clears both decks and pending timers cleanly', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const env = installMockAudioEnv(48000);
    const { SpatialAudioEngine } = await import('../src/lib/audioEngine');
    const engine = SpatialAudioEngine.getInstance();

    try {
      engine.loadTrack(makeTrack('s-a', 'https://example.test/sa.mp3'), 0, true);
      await Promise.resolve();
      engine.crossfadeTo(makeTrack('s-b', 'https://example.test/sb.mp3'), 3.0);
      await Promise.resolve();

      engine.stop();
      expect(env.audioElements[0].paused).toBe(true);
      expect(env.audioElements[1].paused).toBe(true);
      expect(engine.getPlaybackState()).toBe('idle');
      expect(engine.isLoadedForTrack('s-a')).toBe(false);
      expect(engine.isLoadedForTrack('s-b')).toBe(false);
    } finally {
      env.cleanup();
    }
  });
});

describe('Phase 04 — F22 prepare-before-commit & failed transition recovery', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('preserves outgoing A untouched and audible when incoming B play() rejects', async () => {
    vi.resetModules();
    const env = installMockAudioEnv(48000);
    const { SpatialAudioEngine } = await import('../src/lib/audioEngine');
    const engine = SpatialAudioEngine.getInstance();

    try {
      engine.loadTrack(makeTrack('keep-a', 'https://example.test/a.mp3'), 0, true);
      await Promise.resolve();
      const elA = env.audioElements[0];
      elA.currentTime = 42;

      env.setPlayBehavior(async (el) => {
        if (el !== elA) throw new Error('Decode failure on B');
        el.paused = false;
        el.emit('playing');
      });

      const onCommitted = vi.fn();
      const onFailed = vi.fn();
      engine.crossfadeTo(makeTrack('bad-b', 'https://example.test/b.mp3'), 3.0, {
        onCommitted,
        onFailed,
      });
      for (let i = 0; i < 6; i++) await Promise.resolve();

      expect(onCommitted).not.toHaveBeenCalled();
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(engine.isLoadedForTrack('keep-a')).toBe(true);
      expect(engine.isLoadedForTrack('bad-b')).toBe(false);
      expect(elA.paused).toBe(false);
      expect(engine.getPlaybackTimeSec('keep-a')).toBe(42);
    } finally {
      engine.stop();
      env.cleanup();
    }
  });

  it('recovers cleanly when incoming B times out before starting (keeps A playing)', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const env = installMockAudioEnv(48000);
    const { SpatialAudioEngine } = await import('../src/lib/audioEngine');
    const engine = SpatialAudioEngine.getInstance();

    try {
      engine.loadTrack(makeTrack('alive-a', 'https://example.test/a.mp3'), 0, true);
      await Promise.resolve();
      const elA = env.audioElements[0];

      // Never-resolving play() on B
      env.setPlayBehavior(() => new Promise<void>(() => {}));

      const onCommitted = vi.fn();
      const onFailed = vi.fn();
      engine.crossfadeTo(makeTrack('hang-b', 'https://example.test/b.mp3'), 3.0, {
        onCommitted,
        onFailed,
      });

      await vi.advanceTimersByTimeAsync(4100);
      expect(onCommitted).not.toHaveBeenCalled();
      expect(onFailed).toHaveBeenCalledTimes(1);
      expect(elA.paused).toBe(false);
      expect(engine.isLoadedForTrack('alive-a')).toBe(true);
    } finally {
      engine.stop();
      env.cleanup();
    }
  });
});

describe('Phase 04 — F24 capability-based DSP & crossfade routing', () => {
  it('excludes ytmusic, demo, missing-URL, and mixed transitions from Web Audio crossfade', () => {
    const aud1 = makeTrack('aud1', 'https://example.test/1.mp3', 'audius');
    const aud2 = makeTrack('aud2', 'https://example.test/2.mp3', 'audius');
    const loc1 = makeTrack('local-1', 'blob:http://127.0.0.1/1', 'local');
    const yt1 = makeTrack('yt-1', '', 'ytmusic');
    const demo1 = { ...aud1, id: 'demo-1', provider: 'demo' as const, isDemo: true };

    expect(isWebAudioCapableTrack(aud1)).toBe(true);
    expect(isWebAudioCapableTrack(loc1)).toBe(true);
    expect(isWebAudioCapableTrack(yt1)).toBe(false);
    expect(isWebAudioCapableTrack(demo1)).toBe(false);
    expect(isWebAudioCapableTrack(null)).toBe(false);

    expect(canCrossfadeTracks(aud1, aud2)).toBe(true);
    expect(canCrossfadeTracks(aud1, loc1)).toBe(true);
    expect(canCrossfadeTracks(aud1, aud1)).toBe(false);
    expect(canCrossfadeTracks(aud1, yt1)).toBe(false);
    expect(canCrossfadeTracks(yt1, aud2)).toBe(false);
    expect(canCrossfadeTracks(demo1, aud2)).toBe(false);
  });
});

describe('Phase 04 — F23 strict disjoint single-bin frequency sweep', () => {
  for (const sampleRate of [44100, 48000]) {
    it(`assigns every single FFT bin to at most one band at ${sampleRate} Hz`, async () => {
      vi.resetModules();
      const env = installMockAudioEnv(sampleRate);
      const { SpatialAudioEngine } = await import('../src/lib/audioEngine');
      const engine = SpatialAudioEngine.getInstance();

      try {
        engine.loadTrack(makeTrack(`sweep-${sampleRate}`, 'https://example.test/s.mp3'), 0, true);
        await Promise.resolve();

        const ranges = engine.getBandBinRanges();
        expect(ranges.fftSize).toBe(1024);
        expect(ranges.binCount).toBe(512);
        expect(env.getAnalyser()?.frequencyBinCount).toBe(512);

        // Verify strict half-open disjoint ranges excluding DC (0) and Nyquist (511)
        expect(ranges.bass[0]).toBe(1);
        expect(ranges.bass[1]).toBe(ranges.mid[0]);
        expect(ranges.mid[1]).toBe(ranges.treble[0]);
        expect(ranges.treble[1]).toBeLessThanOrEqual(511);

        // Sweep EVERY single bin 0..511
        for (let bin = 0; bin < 512; bin++) {
          env.analyserBins.fill(0);
          env.analyserBins[bin] = 255;
          const bands = engine.getFrequencyBands();
          const activeCount =
            (bands.bass > 0 ? 1 : 0) +
            (bands.mid > 0 ? 1 : 0) +
            (bands.treble > 0 ? 1 : 0);
          expect(activeCount).toBeLessThanOrEqual(1);
          if (bin === 0 || bin === 511) {
            expect(activeCount).toBe(0);
          }
        }
      } finally {
        engine.stop();
        env.cleanup();
      }
    });
  }
});

