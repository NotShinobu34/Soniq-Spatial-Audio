import type { PlaybackState, Track } from '../types/soniq';
import type { PlaybackSnapshot } from './audioEngine';

interface YTPlayerInstance {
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

interface YTNamespace {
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
        onError?: (event: { data: number }) => void;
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

export class YouTubePlayerBridge {
  private static instance: YouTubePlayerBridge | null = null;

  private apiPromise: Promise<YTNamespace> | null = null;
  private player: YTPlayerInstance | null = null;
  private containerEl: HTMLElement | null = null;
  private ready = false;

  private currentTrack: Track | null = null;
  private currentVideoId: string | null = null;
  private pendingStartSec = 0;
  private pendingAutoplay = false;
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

  static getInstance(): YouTubePlayerBridge {
    if (!YouTubePlayerBridge.instance) {
      YouTubePlayerBridge.instance = new YouTubePlayerBridge();
    }
    return YouTubePlayerBridge.instance;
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
          currentTimeSec: Number.isFinite(cur) ? cur : this.snapshot.currentTimeSec,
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

  private loadApi(): Promise<YTNamespace> {
    if (window.YT?.Player) {
      return Promise.resolve(window.YT);
    }
    if (this.apiPromise) return this.apiPromise;

    this.apiPromise = new Promise<YTNamespace>((resolve, reject) => {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prevReady?.();
        if (window.YT?.Player) resolve(window.YT);
      };

      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src="https://www.youtube.com/iframe_api"]'
      );
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
          this.apiPromise = null;
          reject(new Error('Failed to load YouTube IFrame Player API.'));
        };
        document.head.appendChild(script);
      }

      window.setTimeout(() => {
        if (window.YT?.Player) {
          resolve(window.YT);
        } else if (!window.YT) {
          this.apiPromise = null;
          reject(new Error('YouTube IFrame API load timed out.'));
        }
      }, 10_000);
    });

    return this.apiPromise;
  }

  private async ensurePlayer(initialVideoId: string): Promise<void> {
    if (this.player && this.ready) return;

    const YT = await this.loadApi();
    if (!this.containerEl) {
      throw new Error('YouTube player container is not mounted.');
    }

    if (this.player) return;

    await new Promise<void>((resolve) => {
      const mountTarget = document.createElement('div');
      mountTarget.style.width = '100%';
      mountTarget.style.height = '100%';
      this.containerEl!.innerHTML = '';
      this.containerEl!.appendChild(mountTarget);

      this.player = new YT.Player(mountTarget, {
        width: '100%',
        height: '100%',
        videoId: initialVideoId,
        playerVars: {
          autoplay: this.pendingAutoplay ? 1 : 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            this.ready = true;
            e.target.setVolume(Math.round(this.volume * 100));
            if (this.pendingStartSec > 0.2) {
              e.target.seekTo(this.pendingStartSec, true);
            }
            if (this.pendingAutoplay) {
              e.target.playVideo();
            } else {
              e.target.pauseVideo();
            }
            this.startPolling();
            resolve();
          },
          onStateChange: (e) => {
            if (!this.currentTrack) return;
            const PS = window.YT?.PlayerState;
            const cur = this.safeGetCurrentTime();
            const dur = this.safeGetDuration();

            if (PS && e.data === PS.PLAYING) {
              this.emitState({
                state: 'playing',
                trackId: this.currentTrack.id,
                currentTimeSec: cur,
                durationSec: dur,
                errorMessage: null,
              });
            } else if (PS && e.data === PS.PAUSED) {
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
              this.emitState({
                state: 'paused',
                trackId: this.currentTrack.id,
                currentTimeSec: cur,
                durationSec: dur,
              });
            } else if (PS && e.data === PS.ENDED) {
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
              trackId: this.currentTrack?.id ?? null,
              errorMessage: msg,
            });
          },
        },
      });
    });
  }

  private safeGetCurrentTime(): number {
    try {
      const t = this.player?.getCurrentTime();
      return typeof t === 'number' && Number.isFinite(t) ? t : this.snapshot.currentTimeSec;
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
    this.currentTrack = track;
    this.currentVideoId = videoId;
    this.pendingStartSec = Math.max(0, startSec);
    this.pendingAutoplay = autoplay;

    this.emitState({
      state: 'loading-metadata',
      trackId: track.id,
      currentTimeSec: this.pendingStartSec,
      durationSec: track.durationSec,
      bufferedPct: 0,
      isSeekable: true,
      errorMessage: null,
    });

    try {
      const hadPlayer = Boolean(this.player && this.ready);
      await this.ensurePlayer(videoId);
      if (reqSession !== this.sessionId || !this.player) return;

      if (hadPlayer) {
        if (autoplay) {
          this.player.loadVideoById({
            videoId,
            startSeconds: this.pendingStartSec,
          });
        } else {
          this.player.cueVideoById({
            videoId,
            startSeconds: this.pendingStartSec,
          });
        }
      }
      this.startPolling();
    } catch (err) {
      if (reqSession !== this.sessionId) return;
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
    if (!this.player || !this.ready || !this.currentTrack) return false;
    if (expectedTrackId && this.currentTrack.id !== expectedTrackId) return false;
    try {
      this.player.playVideo();
      return true;
    } catch {
      return false;
    }
  }

  replayCurrentTrack(): boolean {
    if (!this.player || !this.ready || !this.currentTrack) return false;
    try {
      this.player.seekTo(0, true);
      this.player.playVideo();
      return true;
    } catch {
      return false;
    }
  }

  seek(seconds: number): void {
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
    this.pendingAutoplay = false;
    if (this.player && this.ready) {
      try {
        this.player.pauseVideo();
      } catch {
        // ignore
      }
    }
    this.stopPolling();
    this.currentTrack = null;
    this.currentVideoId = null;
    this.emitState({
      state: 'idle',
      trackId: null,
      currentTimeSec: 0,
      durationSec: 0,
      bufferedPct: 0,
      errorMessage: null,
    });
  }

  getPlaybackTimeSec(): number | null {
    if (!this.currentTrack || !this.player || !this.ready) return null;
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
