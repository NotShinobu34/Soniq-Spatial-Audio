import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getActivePlaybackTimeSec,
  resolveRecoveryTimeSec,
} from '../src/lib/playbackClock';
import {
  YOUTUBE_EMBED_RELEASE_ALLOWED,
  youtubePlayerBridge,
  YouTubePlayerBridge,
  type YTNamespace,
} from '../src/lib/youtubePlayer';
import type { Track } from '../src/types/soniq';
import { installMockAudioEnv } from './helpers/audioMocks';

function makeTrack(
  id: string,
  provider: Track['provider'] = 'ytmusic',
  durationSec = 200,
  audioUrl?: string
): Track {
  return {
    id,
    provider,
    providerTrackId: id,
    videoId: provider === 'ytmusic' ? id : undefined,
    title: `Phase03 ${id}`,
    artist: 'Test Artist',
    album: 'Test Album',
    genre: 'Test',
    moodLabel: 'Test',
    bpm: 110,
    durationSec,
    bitrate: provider === 'ytmusic' ? 'YT MUSIC' : 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    audioUrl,
    moodAffinity: {
      'deep-focus': 70,
      'kinetic-drive': 70,
      'analog-warmth': 70,
      'spatial-drift': 70,
    },
    lyrics: [],
  };
}

function createFakeYtHarness(options?: { throwOnConstructCount?: number }) {
  let constructCalls = 0;
  let throwRemaining = options?.throwOnConstructCount ?? 0;
  const instances: Array<{
    options: Parameters<YTNamespace['Player']>[1] extends never ? never : {
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: FakePlayer }) => void;
        onStateChange?: (e: { data: number; target: FakePlayer }) => void;
        onError?: (e: { data: number; target?: FakePlayer }) => void;
      };
    };
    player: FakePlayer;
  }> = [];

  type FakePlayer = {
    cueVideoById: ReturnType<typeof vi.fn>;
    loadVideoById: ReturnType<typeof vi.fn>;
    playVideo: ReturnType<typeof vi.fn>;
    pauseVideo: ReturnType<typeof vi.fn>;
    seekTo: ReturnType<typeof vi.fn>;
    setVolume: ReturnType<typeof vi.fn>;
    mute: ReturnType<typeof vi.fn>;
    unMute: ReturnType<typeof vi.fn>;
    getCurrentTime: ReturnType<typeof vi.fn>;
    getDuration: ReturnType<typeof vi.fn>;
    getVideoLoadedFraction: ReturnType<typeof vi.fn>;
    getPlayerState: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  };

  const YT: YTNamespace = {
    PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
    Player: class {
      constructor(_el: unknown, opts: (typeof instances)[number]['options']) {
        constructCalls += 1;
        if (throwRemaining > 0) {
          throwRemaining -= 1;
          throw new Error('Simulated constructor crash');
        }
        const player: FakePlayer = {
          cueVideoById: vi.fn(),
          loadVideoById: vi.fn(),
          playVideo: vi.fn(),
          pauseVideo: vi.fn(),
          seekTo: vi.fn(),
          setVolume: vi.fn(),
          mute: vi.fn(),
          unMute: vi.fn(),
          getCurrentTime: vi.fn(() => 9),
          getDuration: vi.fn(() => 200),
          getVideoLoadedFraction: vi.fn(() => 0.4),
          getPlayerState: vi.fn(() => 1),
          destroy: vi.fn(),
        };
        instances.push({ options: opts, player });
        return player;
      }
    } as unknown as YTNamespace['Player'],
  };

  const container = { innerHTML: '', appendChild: vi.fn() } as unknown as HTMLElement;
  return {
    YT,
    container,
    instances,
    getConstructCalls: () => constructCalls,
  };
}

describe('Phase 03 — F07 & F10 YouTubePlayerBridge (isolated DI transport)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps production singleton release guard unconditionally false', async () => {
    expect(YOUTUBE_EMBED_RELEASE_ALLOWED).toBe(false);
    let state = '';
    youtubePlayerBridge.setOnStateChange((s) => { state = s.state; });
    await youtubePlayerBridge.loadTrack(makeTrack('VID_PROD_BLK', 'ytmusic'), 9, true);
    expect(state).toBe('error');
    expect(youtubePlayerBridge.getPlaybackTimeSec('VID_PROD_BLK')).toBeNull();
    youtubePlayerBridge.setOnStateChange(null);
  });

  it('DEFECT-YT-INIT-RACE (FIXED): rapid A -> B before onReady uses neutral init, 1 player, only loads B', async () => {
    const h = createFakeYtHarness();
    vi.stubGlobal('document', { createElement: () => ({ style: {} }) });
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      YT: h.YT,
    });

    const bridge = new YouTubePlayerBridge({
      allowSimulatedTransport: true,
      loadApiImpl: () => Promise.resolve(h.YT),
    });
    bridge.attachContainer(h.container);

    const pA = bridge.loadTrack(makeTrack('VID_AAAAAAA', 'ytmusic'), 0, true);
    const pB = bridge.loadTrack(makeTrack('VID_BBBBBBB', 'ytmusic'), 9, true);
    await Promise.resolve();

    expect(h.getConstructCalls()).toBe(1);
    // Neutral initial state: track A is NOT bound as videoId with autoplay
    expect(h.instances[0].options.videoId).toBeUndefined();
    expect(h.instances[0].options.playerVars?.autoplay).toBe(0);

    h.instances[0].options.events?.onReady?.({ target: h.instances[0].player });
    await Promise.all([pA, pB]);

    expect(h.instances[0].player.loadVideoById).toHaveBeenCalledTimes(1);
    expect(h.instances[0].player.loadVideoById).toHaveBeenCalledWith({
      videoId: 'VID_BBBBBBB',
      startSeconds: 9,
    });
    expect(bridge.getCurrentVideoId()).toBe('VID_BBBBBBB');
    bridge.dispose();
  });

  it('handles 100 deterministic rapid selections and applies only the final video once', async () => {
    const h = createFakeYtHarness();
    vi.stubGlobal('document', { createElement: () => ({ style: {} }) });
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      YT: h.YT,
    });

    const bridge = new YouTubePlayerBridge({
      allowSimulatedTransport: true,
      loadApiImpl: () => Promise.resolve(h.YT),
    });
    bridge.attachContainer(h.container);

    const loads: Array<Promise<void>> = [];
    for (let i = 0; i < 100; i++) {
      loads.push(bridge.loadTrack(makeTrack(`VID_${String(i).padStart(4, '0')}`, 'ytmusic'), i, true));
    }
    await Promise.resolve();
    h.instances[0].options.events?.onReady?.({ target: h.instances[0].player });
    await Promise.all(loads);

    expect(h.getConstructCalls()).toBe(1);
    expect(h.instances[0].player.loadVideoById).toHaveBeenCalledTimes(1);
    expect(h.instances[0].player.loadVideoById).toHaveBeenCalledWith({
      videoId: 'VID_0099',
      startSeconds: 99,
    });
    bridge.dispose();
  });

  it('prevents autoplay when pause() or stop() occurs before onReady, and deduplicates ENDED', async () => {
    const h = createFakeYtHarness();
    const clearIntervalSpy = vi.fn();
    vi.stubGlobal('document', { createElement: () => ({ style: {} }) });
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: vi.fn(() => 42),
      clearInterval: clearIntervalSpy,
      YT: h.YT,
    });

    const bridge = new YouTubePlayerBridge({
      allowSimulatedTransport: true,
      loadApiImpl: () => Promise.resolve(h.YT),
    });
    const endedCb = vi.fn();
    bridge.setOnEnded(endedCb);
    bridge.attachContainer(h.container);

    const p = bridge.loadTrack(makeTrack('VID_STOPPED', 'ytmusic'), 0, true);
    await Promise.resolve();
    bridge.stop();
    h.instances[0].options.events?.onReady?.({ target: h.instances[0].player });
    await p;

    expect(h.instances[0].player.loadVideoById).not.toHaveBeenCalled();
    expect(h.instances[0].player.playVideo).not.toHaveBeenCalled();

    // Now load a real active track and emit duplicate ENDED
    await bridge.loadTrack(makeTrack('VID_ENDONCE', 'ytmusic'), 0, true);
    h.instances[0].options.events?.onStateChange?.({ data: 0, target: h.instances[0].player });
    h.instances[0].options.events?.onStateChange?.({ data: 0, target: h.instances[0].player });
    expect(endedCb).toHaveBeenCalledTimes(1);
    expect(clearIntervalSpy).toHaveBeenCalled();
    bridge.dispose();
  });

  it('F10: handles constructor throw, ready timeout, stale callbacks, and clean retry (1 new player)', async () => {
    vi.useFakeTimers();
    const h = createFakeYtHarness({ throwOnConstructCount: 1 });
    vi.stubGlobal('document', { createElement: () => ({ style: {} }) });
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: vi.fn(() => 7),
      clearInterval: vi.fn(),
      YT: h.YT,
    });

    const bridge = new YouTubePlayerBridge({
      allowSimulatedTransport: true,
      readyTimeoutMs: 500,
      loadApiImpl: () => Promise.resolve(h.YT),
    });
    const states: Array<{ state: string; error: string | null }> = [];
    bridge.setOnStateChange((s) => states.push({ state: s.state, error: s.errorMessage }));
    bridge.attachContainer(h.container);

    // 1st attempt throws in constructor -> settles cleanly in error
    await bridge.loadTrack(makeTrack('VID_FAIL1', 'ytmusic'), 0, true);
    expect(states.at(-1)?.state).toBe('error');
    expect(states.at(-1)?.error).toContain('constructor');

    // 2nd attempt hits ready timeout (no onReady) -> destroys instance & rejects cleanly
    const pTimeout = bridge.loadTrack(makeTrack('VID_TIMEOUT', 'ytmusic'), 0, true);
    await vi.advanceTimersByTimeAsync(600);
    await pTimeout;
    expect(states.at(-1)?.state).toBe('error');
    expect(states.at(-1)?.error).toContain('readiness timed out');
    const timedOutPlayer = h.instances[0].player;
    expect(timedOutPlayer.destroy).toHaveBeenCalledTimes(1);

    // Stale callback from timed-out player must be ignored
    const callsBefore = states.length;
    h.instances[0].options.events?.onStateChange?.({ data: 1, target: timedOutPlayer });
    expect(states.length).toBe(callsBefore);

    // 3rd attempt (explicit retry) creates exactly 1 new player and succeeds
    const pRetry = bridge.loadTrack(makeTrack('VID_RETRYOK', 'ytmusic'), 5, true);
    await Promise.resolve();
    expect(h.instances).toHaveLength(2);
    h.instances[1].options.events?.onReady?.({ target: h.instances[1].player });
    await pRetry;
    expect(h.instances[1].player.loadVideoById).toHaveBeenCalledWith({
      videoId: 'VID_RETRYOK',
      startSeconds: 5,
    });
    bridge.dispose();
  });

  it('F10: handles partial namespace and removes only failed Soniq-owned script while preserving shared callback', async () => {
    vi.useFakeTimers();
    const sharedCb = vi.fn();
    const removedNodes: unknown[] = [];
    let scriptEl: {
      src: string;
      async: boolean;
      onload: null | (() => void);
      onerror: null | (() => void);
      parentNode: { removeChild: (el: unknown) => void };
    } | null = null;

    vi.stubGlobal('document', {
      createElement: () => {
        scriptEl = {
          src: '',
          async: false,
          onload: null,
          onerror: null,
          parentNode: { removeChild: (el) => removedNodes.push(el) },
        };
        return scriptEl;
      },
      querySelector: () => null,
      head: { appendChild: vi.fn() },
    });
    const winObj: Record<string, unknown> = {
      location: { origin: 'http://127.0.0.1:5173' },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      onYouTubeIframeAPIReady: sharedCb,
      YT: {}, // partial namespace without Player!
    };
    vi.stubGlobal('window', winObj);

    const bridge = new YouTubePlayerBridge({
      allowSimulatedTransport: true,
      scriptTimeoutMs: 400,
    });
    bridge.attachContainer({ innerHTML: '', appendChild: vi.fn() } as unknown as HTMLElement);

    let errMsg: string | null = null;
    bridge.setOnStateChange((s) => { if (s.state === 'error') errMsg = s.errorMessage; });
    const p = bridge.loadTrack(makeTrack('VID_PARTIAL', 'ytmusic'), 0, true);
    await vi.advanceTimersByTimeAsync(500);
    await p;

    expect(errMsg).toContain('without Player');
    expect(removedNodes).toHaveLength(1);
    expect(removedNodes[0]).toBe(scriptEl);
    // Shared callback remains preserved when invoked
    (winObj.onYouTubeIframeAPIReady as () => void)?.();
    expect(sharedCb).toHaveBeenCalledTimes(1);
    bridge.dispose();
  });
});

describe('Phase 03 — F08 audioEngine session dedupe & 20 pause/resume cycles', () => {
  it('deduplicates ended events per session and runs 20 pause/resume cycles without extra Audio elements', async () => {
    vi.resetModules();
    const env = installMockAudioEnv();
    const { SpatialAudioEngine } = await import('../src/lib/audioEngine');
    const engine = SpatialAudioEngine.getInstance();
    const endedCb = vi.fn();
    engine.setOnEnded(endedCb);

    try {
      engine.loadTrack(makeTrack('aud-cycle', 'audius', 180, 'https://example.test/c.mp3'), 0, true);
      await Promise.resolve();
      const elementCountAfterLoad = env.audioElements.length;

      for (let i = 0; i < 20; i++) {
        engine.pause();
        expect(engine.getPlaybackState()).toBe('paused');
        expect(engine.resume('aud-cycle')).toBe(true);
        await Promise.resolve();
        expect(engine.getPlaybackState()).toBe('playing');
      }
      expect(env.audioElements.length).toBe(elementCountAfterLoad);

      // Duplicate ended fires callback ONCE
      env.audioElements[0].ended = true;
      env.audioElements[0].emit('ended');
      env.audioElements[0].emit('ended');
      expect(endedCb).toHaveBeenCalledTimes(1);

      // Mismatched trackId clock returns null
      expect(engine.getPlaybackTimeSec('other-track')).toBeNull();
    } finally {
      engine.stop();
      engine.setOnEnded(null);
      env.cleanup();
    }
  });
});

describe('Phase 03 — F09 unified provider-aware playback clock', () => {
  it('returns active B at 9s even when stale paused deck A reports 42s, preserves 0, rejects NaN/Infinity', () => {
    const sources = {
      getAudioTimeSec: (id: string) => (id === 'audius-a' ? 42 : null),
      getYouTubeTimeSec: (id: string) => (id === 'yt-b' ? 9 : null),
    };

    const ytTrackB = { id: 'yt-b', provider: 'ytmusic' as const, durationSec: 200 };
    expect(getActivePlaybackTimeSec(ytTrackB, 0, sources)).toBe(9);
    expect(resolveRecoveryTimeSec(ytTrackB, 0, sources)).toBe(9);

    // Unready 0 must NOT overwrite valid saved 9s on recovery
    const unreadySources = {
      getAudioTimeSec: () => null,
      getYouTubeTimeSec: () => 0,
    };
    expect(resolveRecoveryTimeSec(ytTrackB, 9, unreadySources)).toBe(9);
    // Genuine 0 fallback preserved
    expect(getActivePlaybackTimeSec(ytTrackB, 0, unreadySources)).toBe(0);

    // Non-finite / negative rejected, overflow clamped to duration
    const badSources = {
      getAudioTimeSec: () => Number.NaN,
      getYouTubeTimeSec: () => Infinity,
    };
    expect(getActivePlaybackTimeSec({ id: 'a', provider: 'audius', durationSec: 120 }, 15, badSources)).toBe(15);
    expect(getActivePlaybackTimeSec({ id: 'b', provider: 'ytmusic', durationSec: 120 }, 250, badSources)).toBe(120);
  });
});
