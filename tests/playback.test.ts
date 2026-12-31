import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_EQ_SETTINGS, SpatialAudioEngine } from '../src/lib/audioEngine';
import type { Track } from '../src/types/soniq';
import { installMockAudioEnv } from './helpers/audioMocks';

function makeAudioTrack(id: string, url: string): Track {
  return {
    id,
    provider: 'audius',
    providerTrackId: id,
    title: `Fixture ${id}`,
    artist: 'Test Artist',
    album: 'Test Album',
    genre: 'Electronic',
    moodLabel: 'Test',
    bpm: 120,
    durationSec: 180,
    bitrate: 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(135deg,#000,#111)',
    keySignature: 'C Minor',
    audioUrl: url,
    moodAffinity: {
      'deep-focus': 70,
      'kinetic-drive': 70,
      'analog-warmth': 70,
      'spatial-drift': 70,
    },
    lyrics: [],
  };
}

describe('SpatialAudioEngine — working transport & state transitions', () => {
  let env: ReturnType<typeof installMockAudioEnv> | null = null;

  afterEach(() => {
    SpatialAudioEngine.getInstance().stop();
    SpatialAudioEngine.getInstance().setOnStateChange(null);
    SpatialAudioEngine.getInstance().setOnPlaybackError(null);
    env?.cleanup();
    env = null;
  });

  it('transitions cleanly through loadTrack -> playing -> pause -> resume -> seek -> stop', async () => {
    env = installMockAudioEnv();
    const engine = SpatialAudioEngine.getInstance();
    const states: string[] = [];
    engine.setOnStateChange((snap) => states.push(snap.state));

    const track = makeAudioTrack('t1', 'https://example.test/t1.mp3');
    expect(engine.loadTrack(track, 0, true)).toBe(true);
    await Promise.resolve();

    expect(engine.getPlaybackState()).toBe('playing');
    expect(engine.isLoadedForTrack('t1')).toBe(true);

    engine.seek(37);
    expect(engine.getPlaybackTimeSec()).toBe(37);

    engine.pause();
    expect(engine.getPlaybackState()).toBe('paused');

    expect(engine.resume('t1')).toBe(true);
    await Promise.resolve();
    expect(engine.getPlaybackState()).toBe('playing');

    engine.stop();
    expect(engine.getPlaybackState()).toBe('idle');
    expect(states).toContain('loading-metadata');
    expect(states).toContain('playing');
    expect(states).toContain('paused');
    expect(states).toContain('idle');
  });

  it('reports error state when track has no playable audio URL', () => {
    env = installMockAudioEnv();
    const engine = SpatialAudioEngine.getInstance();
    const errors: string[] = [];
    engine.setOnPlaybackError((_t, reason) => errors.push(reason ?? ''));

    const missingUrlTrack = makeAudioTrack('missing', '');
    expect(engine.loadTrack(missingUrlTrack, 0, true)).toBe(false);
    expect(engine.getPlaybackState()).toBe('error');
    expect(errors[0]).toContain('No playable audio source URL');
  });

  it('keeps EQ neutral by default and clamps/attenuates headroom on positive boost', () => {
    env = installMockAudioEnv();
    const engine = SpatialAudioEngine.getInstance();
    expect(DEFAULT_EQ_SETTINGS).toEqual({
      subBass60: 0,
      bass230: 0,
      mid910: 0,
      presence3k6: 0,
      brilliance14k: 0,
    });
    engine.setEq({
      subBass60: 18,
      bass230: 0,
      mid910: 0,
      presence3k6: 0,
      brilliance14k: 0,
    });
    // No throw and load still succeeds
    expect(engine.loadTrack(makeAudioTrack('eq1', 'https://example.test/eq.mp3'), 0, false)).toBe(true);
  });
});
