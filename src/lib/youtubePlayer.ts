import type { PlaybackState, Track } from '../types/soniq';
import type { PlaybackSnapshot } from './audioEngine';

/**
 * F03 Containment Flag: Legacy undocumented YouTube Music (`ytmusic`) embeds
 * remain permanently disabled. Independent of official YouTube Data API embeds.
 */
export const YOUTUBE_EMBED_RELEASE_ALLOWED = false as const;

/**
 * Phase 14.6.1 Official YouTube Embed Flag: Enables the official YouTube
 * IFrame Player API strictly for `provider === 'youtube'` items when the
 * actual rendered viewport complies with YouTube's >= 200x200px minimum.
 */
export const OFFICIAL_YOUTUBE_EMBED_ENABLED = true as const;

export const YOUTUBE_EMBED_DISABLED_MESSAGE =
  'Embedded YouTube playback is disabled pending minimum player size compliance (200x200px required).';

export const YOUTUBE_VIEWPORT_TOO_SMALL_MESSAGE =
  'Official YouTube player requires a visible viewport of at least 200x200px. Open on YouTube or widen the player.';

const YT_SCRIPT_SRC = 'https://www.youtube.com/iframe_api';
const DEFAULT_SCRIPT_TIMEOUT_MS = 10_000;
const DEFAULT_READY_TIMEOUT_MS = 8_000;

export interface YTPlayerInstance {
  cueVideoById: (args: { videoId: string; startSeconds?: number }) => void;
  loadVideoById: (args: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

export interface YTNamespace {
  Player: new (
    elementId: string | HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number; target?: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface PendingIntent {
  sessionId: number;
  track: Track;
  videoId: string;
  startSec: number;
  autoplay: boolean;
}

export interface YouTubeBridgeTestDeps {
  allowSimulatedTransport: true;
  scriptTimeoutMs?: number;
  readyTimeoutMs?: number;
  loadApiImpl?: () => Promise<YTNamespace>;
}

/**
 * F07 & F10 hardened YouTube IFrame bridge.
 *
 * - Production singleton (`youtubePlayerBridge`) ALWAYS enforces
 *   `YOUTUBE_EMBED_RELEASE_ALLOWED === false` with zero runtime/env/query bypass.
 * - Serializes initialization through one shared `initPromise` per live player.
 * - Uses neutral initial state (never binds track A as autoplaying initial video).
 * - Applies only the newest eligible intent after `onReady`.
 * - Guards all events by player instance identity AND current media identity.
 * - Enforces separate script-load and player-ready deadlines and clears owned
 *   timers, listeners, polling, failed Soniq-owned scripts, and obsolete players.
 */
export class YouTubePlayerBridge {
  private static instance: YouTubePlayerBridge | null = null;

  private readonly allowSimulatedTransport: boolean;
  private readonly scriptTimeoutMs: number;
  private readonly readyTimeoutMs: number;
  private readonly loadApiImpl?: () => Promise<YTNamespace>;

  private apiPromise: Promise<YTNamespace> | null = null;
  private initPromise: Promise<void> | null = null;
  private initGen = 0;
  private ownedScriptEl: HTMLScriptElement | null = null;
  private readyTimer: number | null = null;
  private apiTimer: number | null = null;
  private readyResolver: { resolve: () => void; reject: (err: Error) => void } | null = null;

  private player: YTPlayerInstance | null = null;
  private containerEl: HTMLElement | null = null;
  private ready = false;

  private currentTrack: Track | null = null;
  private currentVideoId: string | null = null;
  private pendingIntent: PendingIntent | null = null;
  private endedForSessionId = -1;
  private volume = 0.85;
  private sessionId = 0;

  private snapshot: PlaybackSnapshot = {
    state: 'idle',
    trackId: null,
    currentTimeSec: 0,
    durationSec: 0,
    bufferedPct: 0,
    isSeekable: true,
    errorMessage: null,
  };

  private onStateCallback: ((snap: PlaybackSnapshot) => void) | null = null;
  private onEndedCallback: (() => void) | null = null;
  private pollTimer: number | null = null;

  constructor(deps?: YouTubeBridgeTestDeps) {
    this.allowSimulatedTransport = Boolean(deps?.allowSimulatedTransport);
    this.scriptTimeoutMs = deps?.scriptTimeoutMs ?? DEFAULT_SCRIPT_TIMEOUT_MS;
    this.readyTimeoutMs = deps?.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
    this.loadApiImpl = deps?.loadApiImpl;
  }

  static getInstance(): YouTubePlayerBridge {
    if (!YouTubePlayerBridge.instance) {
      YouTubePlayerBridge.instance = new YouTubePlayerBridge();
    }
    return YouTubePlayerBridge.instance;
  }

  private isEmbedPermitted(provider?: Track['provider']): boolean {
    if (this.allowSimulatedTransport) return true;
    const effective = provider ?? this.currentTrack?.provider;
    if (effective === 'youtube') {
      return OFFICIAL_YOUTUBE_EMBED_ENABLED && this.hasCompliantViewportSize();
    }
    return YOUTUBE_EMBED_RELEASE_ALLOWED;
  }

  setOnStateChange(cb: ((snap: PlaybackSnapshot) => void) | null): void {
    this.onStateCallback = cb;
  }

  setOnEnded(cb: (() => void) | null): void {
    this.onEndedCallback = cb;
  }

  attachContainer(el: HTMLElement | null): void {
    this.containerEl = el;
  }

  /**
   * Verifies that the attached player viewport meets YouTube's official
   * 200x200px minimum visible embed dimensions.
   */
  hasCompliantViewportSize(): boolean {
    if (!this.containerEl) return false;
    try {
      const rect = this.containerEl.getBoundingClientRect();
      return rect.width >= 200 && rect.height >= 200;
    } catch {
      return false;
    }
  }

  private emitState(patch: Partial<PlaybackSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.onStateCallback?.({ ...this.snapshot });
  }

  private startPolling(): void {
    if (this.pollTimer !== null || typeof window === 'undefined') return;
    this.pollTimer = window.setInterval(() => {
      if (!this.player || !this.ready || !this.currentTrack) return;
      try {
        const cur = this.player.getCurrentTime();
        const dur = this.player.getDuration();
        const frac = this.player.getVideoLoadedFraction();
        this.snapshot = {
          ...this.snapshot,
          currentTimeSec:
            Number.isFinite(cur) && cur >= 0 ? cur : this.snapshot.currentTimeSec,
          durationSec:
            Number.isFinite(dur) && dur > 0
              ? dur
              : this.currentTrack.durationSec,
          bufferedPct: Number.isFinite(frac)
            ? Math.max(0, Math.min(100, frac * 100))
            : this.snapshot.bufferedPct,
        };
      } catch {
        // ignore transient player read errors
      }
    }, 250);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private clearApiTimer(): void {
    if (this.apiTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.apiTimer);
      this.apiTimer = null;
    }
  }

  private clearReadyTimer(): void {
    if (this.readyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
  }

  private cleanupFailedOwnedScript(): void {
    if (this.ownedScriptEl) {
      try {
        this.ownedScriptEl.onload = null;
        this.ownedScriptEl.onerror = null;
        this.ownedScriptEl.parentNode?.removeChild(this.ownedScriptEl);
      } catch {
        // ignore DOM removal error
      }
      this.ownedScriptEl = null;
    }
  }

  private destroyCurrentPlayer(): void {
    this.clearReadyTimer();
    this.stopPolling();
    const oldPlayer = this.player;
    this.player = null;
    this.ready = false;
    this.initPromise = null;
    this.initGen += 1;

    if (this.readyResolver) {
      const pending = this.readyResolver;
      this.readyResolver = null;
      pending.reject(new Error('YouTube player disposed before becoming ready.'));
    }

    if (oldPlayer) {
      try {
        oldPlayer.destroy();
      } catch {
        // ignore destroy error
      }
    }
  }

  private getEmbedBlockedMessage(provider?: Track['provider']): string {
    const effective = provider ?? this.currentTrack?.provider;
    if (effective === 'youtube' && OFFICIAL_YOUTUBE_EMBED_ENABLED) {
      return YOUTUBE_VIEWPORT_TOO_SMALL_MESSAGE;
    }
    return YOUTUBE_EMBED_DISABLED_MESSAGE;
  }

  private loadApi(provider?: Track['provider']): Promise<YTNamespace> {
    if (!this.isEmbedPermitted(provider)) {
      return Promise.reject(new Error(this.getEmbedBlockedMessage(provider)));
    }
    if (this.loadApiImpl) {
      return this.loadApiImpl();
    }
    if (typeof window === 'undefined') {
      return Promise.reject(new Error('Browser window is unavailable.'));
    }
    if (window.YT?.Player) {
      return Promise.resolve(window.YT);
    }
    if (this.apiPromise) return this.apiPromise;

    this.apiPromise = new Promise<YTNamespace>((resolve, reject) => {
      let settled = false;
      const finishResolve = (yt: YTNamespace) => {
        if (settled) return;
        settled = true;
        this.clearApiTimer();
        resolve(yt);
      };
      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        this.clearApiTimer();
        this.apiPromise = null;
        this.cleanupFailedOwnedScript();
        reject(err);
      };

      const prevReady = window.onYouTubeIframeAPIReady;
      const wrappedReady = () => {
        // Preserve any external/shared callback registered before Soniq
        try {
          prevReady?.();
        } catch {
          // ignore external callback error
        }
        if (window.YT?.Player) {
          finishResolve(window.YT);
        } else {
          finishReject(new Error('YouTube IFrame API namespace is incomplete.'));
        }
      };
      window.onYouTubeIframeAPIReady = wrappedReady;

      const existingScript = document.querySelector<HTMLScriptElement>(
        `script[src="${YT_SCRIPT_SRC}"]`
      );
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = YT_SCRIPT_SRC;
        script.async = true;
        script.onerror = () => {
          finishReject(new Error('Failed to load YouTube IFrame Player API.'));
        };
        this.ownedScriptEl = script;
        document.head.appendChild(script);
      }

      this.apiTimer = window.setTimeout(() => {
        if (window.YT?.Player) {
          finishResolve(window.YT);
        } else if (window.YT && !window.YT.Player) {
          finishReject(new Error('YouTube IFrame API loaded partially without Player constructor.'));
        } else {
          finishReject(new Error('YouTube IFrame API load timed out.'));
        }
      }, this.scriptTimeoutMs);
    });

    return this.apiPromise;
  }

  private applyIntent(intent: PendingIntent): void {
    if (!this.player || !this.ready) return;
    if (intent.sessionId !== this.sessionId) return;
    if (this.currentVideoId !== intent.videoId) return;

    try {
      this.player.setVolume(Math.round(this.volume * 100));
      if (intent.autoplay) {
        this.player.loadVideoById({
          videoId: intent.videoId,
          startSeconds: intent.startSec,
        });
        this.startPolling();
      } else {
        this.player.cueVideoById({
          videoId: intent.videoId,
          startSeconds: intent.startSec,
        });
        this.stopPolling();
      }
    } catch (err) {
      this.emitState({
        state: 'error',
        trackId: intent.track.id,
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Unable to apply YouTube playback command.',
      });
    }
  }

  private ensurePlayer(provider?: Track['provider']): Promise<void> {
    if (!this.isEmbedPermitted(provider)) {
      return Promise.reject(new Error(this.getEmbedBlockedMessage(provider)));
    }
    if (this.player && this.ready) {
      return Promise.resolve();
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    const myInitGen = ++this.initGen;
    const promise = (async () => {
      const YT = await this.loadApi(provider);
      if (!YT || typeof YT.Player !== 'function') {
        throw new Error('YouTube IFrame API namespace is missing Player constructor.');
      }
      if (!this.containerEl) {
        throw new Error('YouTube player container is not mounted.');
      }

      // Guard against stale init if stop()/dispose() happened during loadApi()
      if (this.initGen !== myInitGen) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let createdInstance: YTPlayerInstance | null = null;

        const settleResolve = () => {
          if (settled) return;
          settled = true;
          this.clearReadyTimer();
          this.readyResolver = null;
          resolve();
        };
        const settleReject = (err: Error) => {
          if (settled) return;
          settled = true;
          this.clearReadyTimer();
          this.readyResolver = null;
          if (this.player === createdInstance || this.player === null) {
            this.destroyCurrentPlayer();
          }
          reject(err);
        };

        this.readyResolver = { resolve: settleResolve, reject: settleReject };

        const mountTarget = document.createElement('div');
        mountTarget.style.width = '100%';
        mountTarget.style.height = '100%';
        this.containerEl!.innerHTML = '';
        this.containerEl!.appendChild(mountTarget);

        this.readyTimer = window.setTimeout(() => {
          settleReject(new Error('YouTube player readiness timed out.'));
        }, this.readyTimeoutMs);

        try {
          // F07: Neutral initial state — never bind track A as an autoplaying videoId
          createdInstance = new YT.Player(mountTarget, {
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay: 0,
              controls: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (e) => {
                // Guard by player instance identity
                if (this.player !== createdInstance && e.target !== this.player) {
                  try {
                    e.target.destroy();
                  } catch {
                    // ignore
                  }
                  return;
                }
                this.ready = true;
                settleResolve();
                // Apply strictly the newest active intent if still eligible
                const latest = this.pendingIntent;
                if (latest && latest.sessionId === this.sessionId && this.currentTrack) {
                  this.pendingIntent = null;
                  this.applyIntent(latest);
                }
              },
              onStateChange: (e) => {
                // Guard by player instance identity & active media identity
                if (this.player !== createdInstance) return;
                if (!this.currentTrack || !this.currentVideoId) return;
                const PS = window.YT?.PlayerState;
                const cur = this.safeGetCurrentTime();
                const dur = this.safeGetDuration();

                if (PS && e.data === PS.PLAYING) {
                  this.startPolling();
                  this.emitState({
                    state: 'playing',
                    trackId: this.currentTrack.id,
                    currentTimeSec: cur,
                    durationSec: dur,
                    errorMessage: null,
                  });
                } else if (PS && e.data === PS.PAUSED) {
                  this.stopPolling();
                  this.emitState({
                    state: 'paused',
                    trackId: this.currentTrack.id,
                    currentTimeSec: cur,
                    durationSec: dur,
                  });
                } else if (PS && e.data === PS.BUFFERING) {
                  this.emitState({
                    state: 'buffering',
                    trackId: this.currentTrack.id,
                    currentTimeSec: cur,
                    durationSec: dur,
                  });
                } else if (PS && e.data === PS.CUED) {
                  this.stopPolling();
                  this.emitState({
                    state: 'paused',
                    trackId: this.currentTrack.id,
                    currentTimeSec: cur,
                    durationSec: dur,
                  });
                } else if (PS && e.data === PS.ENDED) {
                  this.stopPolling();
                  if (this.endedForSessionId === this.sessionId) return;
                  this.endedForSessionId = this.sessionId;
                  this.emitState({
                    state: 'ended',
                    trackId: this.currentTrack.id,
                    currentTimeSec: dur,
                    durationSec: dur,
                  });
                  this.onEndedCallback?.();
                }
              },
              onError: (e) => {
                if (this.player !== createdInstance) return;
                if (!this.currentTrack || !this.currentVideoId) return;
                this.stopPolling();
                let msg = 'YouTube playback error.';
                if (e.data === 101 || e.data === 150) {
                  msg =
                    'This upload restricts embedded playback (YouTube Error ' +
                    e.data +
                    '). Use "Open on YT Music" or pick another catalog version.';
                } else if (e.data === 100) {
                  msg = 'This track is unavailable or removed on YouTube.';
                } else if (e.data === 2) {
                  msg = 'Invalid YouTube track ID.';
                }
                this.emitState({
                  state: 'error',
                  trackId: this.currentTrack.id,
                  errorMessage: msg,
                });
              },
            },
          });
          this.player = createdInstance;
        } catch (err) {
          settleReject(
            err instanceof Error
              ? err
              : new Error('YouTube player constructor failed.')
          );
        }
      });
    })();

    this.initPromise = promise;
    promise.catch(() => {
      if (this.initPromise === promise) {
        this.initPromise = null;
      }
    });
    return promise;
  }

  private safeGetCurrentTime(): number {
    try {
      const t = this.player?.getCurrentTime();
      return typeof t === 'number' && Number.isFinite(t) && t >= 0
        ? t
        : this.snapshot.currentTimeSec;
    } catch {
      return this.snapshot.currentTimeSec;
    }
  }

  private safeGetDuration(): number {
    try {
      const d = this.player?.getDuration();
      if (typeof d === 'number' && Number.isFinite(d) && d > 0) return d;
    } catch {
      // ignore
    }
    return this.currentTrack?.durationSec ?? 0;
  }

  isLoadedForTrack(trackId: string): boolean {
    return Boolean(this.currentTrack?.id === trackId && this.player && this.ready);
  }

  async loadTrack(
    track: Track,
    startSec = 0,
    autoplay = true
  ): Promise<void> {
    if (!this.isEmbedPermitted(track.provider)) {
      this.sessionId += 1;
      this.pendingIntent = null;
      this.currentTrack = null;
      this.currentVideoId = null;
      this.emitState({
        state: 'error',
        trackId: track.id,
        currentTimeSec: 0,
        durationSec: track.durationSec,
        bufferedPct: 0,
        isSeekable: false,
        errorMessage: this.getEmbedBlockedMessage(track.provider),
      });
      return;
    }

    const videoId = track.videoId ?? track.providerTrackId;
    if (!videoId) {
      this.emitState({
        state: 'error',
        trackId: track.id,
        errorMessage: 'Missing YouTube videoId for track.',
      });
      return;
    }

    const reqSession = ++this.sessionId;
    const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
    const intent: PendingIntent = {
      sessionId: reqSession,
      track,
      videoId,
      startSec: safeStart,
      autoplay,
    };

    this.currentTrack = track;
    this.currentVideoId = videoId;
    this.pendingIntent = intent;

    this.emitState({
      state: 'loading-metadata',
      trackId: track.id,
      currentTimeSec: safeStart,
      durationSec: track.durationSec,
      bufferedPct: 0,
      isSeekable: true,
      errorMessage: null,
    });

    try {
      const wasReady = Boolean(this.player && this.ready);
      await this.ensurePlayer(track.provider);
      if (reqSession !== this.sessionId || !this.player) return;

      if (wasReady && this.pendingIntent?.sessionId === reqSession) {
        this.pendingIntent = null;
        this.applyIntent(intent);
      }
    } catch (err) {
      if (reqSession !== this.sessionId) return;
      this.pendingIntent = null;
      this.emitState({
        state: 'error',
        trackId: track.id,
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Unable to initialize official YouTube player.',
      });
    }
  }

  pause(): void {
    this.sessionId += 1;
    if (this.pendingIntent) {
      this.pendingIntent = null;
    }
    this.stopPolling();
    if (!this.player || !this.ready || !this.currentTrack) return;
    const exactTime = this.safeGetCurrentTime();
    try {
      this.player.pauseVideo();
    } catch {
      // ignore
    }
    this.emitState({
      state: 'paused',
      trackId: this.currentTrack.id,
      currentTimeSec: exactTime,
    });
  }

  resume(expectedTrackId?: string): boolean {
    if (!this.isEmbedPermitted(this.currentTrack?.provider)) {
      this.emitState({
        state: 'error',
        trackId: expectedTrackId ?? this.currentTrack?.id ?? null,
        isSeekable: false,
        errorMessage: this.getEmbedBlockedMessage(this.currentTrack?.provider),
      });
      return false;
    }
    if (!this.player || !this.ready || !this.currentTrack) return false;
    if (expectedTrackId && this.currentTrack.id !== expectedTrackId) return false;
    try {
      this.player.playVideo();
      this.startPolling();
      return true;
    } catch {
      return false;
    }
  }

  replayCurrentTrack(): boolean {
    if (!this.isEmbedPermitted(this.currentTrack?.provider)) {
      this.emitState({
        state: 'error',
        trackId: this.currentTrack?.id ?? null,
        isSeekable: false,
        errorMessage: this.getEmbedBlockedMessage(this.currentTrack?.provider),
      });
      return false;
    }
    if (!this.player || !this.ready || !this.currentTrack) return false;
    try {
      this.endedForSessionId = -1;
      this.player.seekTo(0, true);
      this.player.playVideo();
      this.startPolling();
      return true;
    } catch {
      return false;
    }
  }

  seek(seconds: number): void {
    if (!this.isEmbedPermitted(this.currentTrack?.provider)) return;
    if (!this.player || !this.ready || !this.currentTrack) return;
    const dur = Math.max(this.safeGetDuration(), 1);
    const target = Math.max(0, Math.min(seconds, dur));
    try {
      this.player.seekTo(target, true);
      this.emitState({
        currentTimeSec: target,
      });
    } catch {
      // ignore
    }
  }

  setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.player && this.ready) {
      try {
        this.player.setVolume(Math.round(this.volume * 100));
      } catch {
        // ignore
      }
    }
  }

  stop(): void {
    this.sessionId += 1;
    this.pendingIntent = null;
    this.stopPolling();
    if (this.player && this.ready) {
      try {
        this.player.pauseVideo();
      } catch {
        // ignore
      }
    }
    this.currentTrack = null;
    this.currentVideoId = null;
    this.endedForSessionId = -1;
    this.emitState({
      state: 'idle',
      trackId: null,
      currentTimeSec: 0,
      durationSec: 0,
      bufferedPct: 0,
      errorMessage: null,
    });
  }

  dispose(): void {
    this.sessionId += 1;
    this.pendingIntent = null;
    this.currentTrack = null;
    this.currentVideoId = null;
    this.endedForSessionId = -1;
    this.clearApiTimer();
    this.cleanupFailedOwnedScript();
    this.destroyCurrentPlayer();
  }

  getPlaybackTimeSec(expectedTrackId?: string): number | null {
    if (!this.currentTrack || !this.player || !this.ready) return null;
    if (expectedTrackId && this.currentTrack.id !== expectedTrackId) return null;
    return this.safeGetCurrentTime();
  }

  getDurationSec(): number {
    return this.safeGetDuration();
  }

  getBufferedPct(): number {
    if (!this.player || !this.ready) return 0;
    try {
      const frac = this.player.getVideoLoadedFraction();
      return Number.isFinite(frac) ? Math.max(0, Math.min(100, frac * 100)) : 0;
    } catch {
      return this.snapshot.bufferedPct;
    }
  }

  getState(): PlaybackState {
    return this.snapshot.state;
  }

  getCurrentVideoId(): string | null {
    return this.currentVideoId;
  }
}

export const youtubePlayerBridge = YouTubePlayerBridge.getInstance();
