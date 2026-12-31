import type { PlaybackState, Track } from '../types/soniq';
import { canCrossfadeTracks } from './audioCapabilities';

export interface FrequencyBands {
  bass: number;
  mid: number;
  treble: number;
  energy: number;
}

export interface EqSettings {
  subBass60: number;
  bass230: number;
  mid910: number;
  presence3k6: number;
  brilliance14k: number;
}

export interface PlaybackSnapshot {
  state: PlaybackState;
  trackId: string | null;
  currentTimeSec: number;
  durationSec: number;
  bufferedPct: number;
  isSeekable: boolean;
  errorMessage: string | null;
}

export interface CrossfadeCallbacks {
  onCommitted?: (track: Track) => void;
  onFailed?: (track: Track, reason?: string) => void;
}

interface ActiveTransition {
  id: number;
  outgoingDeckId: 'A' | 'B';
  incomingDeckId: 'A' | 'B';
  outgoingSessionId: number;
  incomingSessionId: number;
  committed: boolean;
  prepareTimer: number | null;
}

const ANALYSER_FFT_SIZE = 1024;
const CROSSFADE_PREPARE_TIMEOUT_MS = 4000;

export const DEFAULT_EQ_SETTINGS: EqSettings = {
  subBass60: 0,
  bass230: 0,
  mid910: 0,
  presence3k6: 0,
  brilliance14k: 0,
};

interface AudioDeck {
  id: 'A' | 'B';
  audioEl: HTMLAudioElement | null;
  mediaSource: MediaElementAudioSourceNode | null;
  gainNode: GainNode | null;
  currentMediaUrl: string | null;
  preloadedUrl: string | null;
  preloadedTrack: Track | null;
  fadeStopTimer: number | null;
  pendingSeekSec: number | null;
  resumeAfterSeek: boolean;
  userPaused: boolean;
  sessionId: number;
  endedEmittedForSession: number;
  track: Track | null;
}

function createEmptyDeck(id: 'A' | 'B'): AudioDeck {
  return {
    id,
    audioEl: null,
    mediaSource: null,
    gainNode: null,
    currentMediaUrl: null,
    preloadedUrl: null,
    preloadedTrack: null,
    fadeStopTimer: null,
    pendingSeekSec: null,
    resumeAfterSeek: false,
    userPaused: false,
    sessionId: 0,
    endedEmittedForSession: -1,
    track: null,
  };
}

/**
 * Single persistent audio engine managing two reusable HTMLAudioElement decks,
 * a flat-by-default 5-band parametric EQ, optional spatial bus, stereo AnalyserNode,
 * native media state machine, TimeRanges buffer tracking, and pending seeks.
 *
 * Strictly plays real media URLs / user-imported local files; zero synthetic audio.
 */
export class SpatialAudioEngine {
  private static instance: SpatialAudioEngine | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private panner: StereoPannerNode | null = null;
  private eq60: BiquadFilterNode | null = null;
  private eq230: BiquadFilterNode | null = null;
  private eq910: BiquadFilterNode | null = null;
  private eq3600: BiquadFilterNode | null = null;
  private eq14000: BiquadFilterNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delaySendGain: GainNode | null = null;

  private readonly deckA: AudioDeck = createEmptyDeck('A');
  private readonly deckB: AudioDeck = createEmptyDeck('B');
  private activeDeckId: 'A' | 'B' = 'A';

  private eqSettings: EqSettings = { ...DEFAULT_EQ_SETTINGS };
  private eqHeadroomScale = 1.0;

  private dataArray: Uint8Array<ArrayBuffer> = new Uint8Array(
    new ArrayBuffer(ANALYSER_FFT_SIZE / 2)
  );
  private readonly bands: FrequencyBands = {
    bass: 0,
    mid: 0,
    treble: 0,
    energy: 0,
  };

  // F23: Disjoint half-open [start, end) bin ranges (DC bin 0 & Nyquist excluded)
  private bassStartBin = 1;
  private bassEndBin = 4;
  private midStartBin = 4;
  private midEndBin = 43;
  private trebleStartBin = 43;
  private trebleEndBin = 277;

  private transitionSeq = 0;
  private activeTransition: ActiveTransition | null = null;

  private panRaf: number | null = null;
  private playbackState: PlaybackState = 'idle';
  private bufferedPct = 0;
  private isSeekable = true;
  private lastErrorMessage: string | null = null;

  // Spatial processing OFF by default for pure flat uncolored stereo output
  private spatialEnabled = false;
  private isMuted = false;
  private volume = 0.72;

  private onEndedCb: (() => void) | null = null;
  private onDurationCb:
    | ((durationSec: number, trackId?: string) => void)
    | null = null;
  private onPlaybackErrorCb:
    | ((track: Track | null, reason?: string) => void)
    | null = null;
  private onPreviewFallbackCb: ((track: Track | null) => void) | null = null;
  private onStateChangeCb: ((snapshot: PlaybackSnapshot) => void) | null = null;

  private constructor() {}

  public static getInstance(): SpatialAudioEngine {
    if (!SpatialAudioEngine.instance) {
      SpatialAudioEngine.instance = new SpatialAudioEngine();
    }
    return SpatialAudioEngine.instance;
  }

  private getActiveDeck(): AudioDeck {
    return this.activeDeckId === 'A' ? this.deckA : this.deckB;
  }

  private getStandbyDeck(): AudioDeck {
    return this.activeDeckId === 'A' ? this.deckB : this.deckA;
  }

  private computeEqHeadroomScale(eq: EqSettings): number {
    const maxBoost = Math.max(
      0,
      eq.subBass60,
      eq.bass230,
      eq.mid910,
      eq.presence3k6,
      eq.brilliance14k
    );
    if (maxBoost <= 0.5) return 1.0;
    // Attenuate proportional to max positive boost to prevent digital clipping
    return Math.pow(10, -(maxBoost * 0.65) / 20);
  }

  private computeTargetMasterGain(): number {
    if (this.isMuted) return 0;
    return Math.max(0, Math.min(1, this.volume * this.eqHeadroomScale));
  }

  private emitSnapshot(): void {
    if (!this.onStateChangeCb) return;
    const deck = this.getActiveDeck();
    const audio = deck.audioEl;
    const durationSec =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : deck.track?.durationSec ?? 0;
    const currentTimeSec =
      audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;

    this.onStateChangeCb({
      state: this.playbackState,
      trackId: deck.track?.id ?? null,
      currentTimeSec,
      durationSec,
      bufferedPct: this.bufferedPct,
      isSeekable: this.isSeekable,
      errorMessage: this.lastErrorMessage,
    });
  }

  private setState(next: PlaybackState, errorMessage: string | null = null): void {
    this.playbackState = next;
    this.lastErrorMessage = errorMessage;
    this.emitSnapshot();
  }

  private updateBufferedMetrics(deck: AudioDeck): void {
    if (this.activeDeckId !== deck.id || !deck.audioEl) return;
    const audio = deck.audioEl;
    const duration =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : deck.track?.durationSec ?? 0;

    this.isSeekable = audio.seekable.length > 0;

    if (duration <= 0 || audio.buffered.length === 0) {
      this.bufferedPct = 0;
      return;
    }

    const current = audio.currentTime || 0;
    let bufferedEnd = 0;
    for (let i = 0; i < audio.buffered.length; i++) {
      const start = audio.buffered.start(i);
      const end = audio.buffered.end(i);
      if (current >= start - 0.5 && current <= end + 0.5) {
        bufferedEnd = Math.max(bufferedEnd, end);
      } else if (end > bufferedEnd) {
        bufferedEnd = end;
      }
    }
    this.bufferedPct = Math.min(100, Math.max(0, (bufferedEnd / duration) * 100));
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();

      const masterGain = ctx.createGain();
      this.eqHeadroomScale = this.computeEqHeadroomScale(this.eqSettings);
      masterGain.gain.value = this.computeTargetMasterGain();

      const analyser = ctx.createAnalyser();
      analyser.fftSize = ANALYSER_FFT_SIZE;
      analyser.smoothingTimeConstant = 0.82;
      analyser.channelCount = 2;
      analyser.channelCountMode = 'explicit';
      if (this.dataArray.length !== analyser.frequencyBinCount) {
        this.dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      }

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      // 5-band parametric EQ chain (0 dB flat by default)
      const eq60 = ctx.createBiquadFilter();
      eq60.type = 'lowshelf';
      eq60.frequency.value = 60;
      eq60.gain.value = this.eqSettings.subBass60;

      const eq230 = ctx.createBiquadFilter();
      eq230.type = 'peaking';
      eq230.frequency.value = 230;
      eq230.Q.value = 1.0;
      eq230.gain.value = this.eqSettings.bass230;

      const eq910 = ctx.createBiquadFilter();
      eq910.type = 'peaking';
      eq910.frequency.value = 910;
      eq910.Q.value = 1.0;
      eq910.gain.value = this.eqSettings.mid910;

      const eq3600 = ctx.createBiquadFilter();
      eq3600.type = 'peaking';
      eq3600.frequency.value = 3600;
      eq3600.Q.value = 1.0;
      eq3600.gain.value = this.eqSettings.presence3k6;

      const eq14000 = ctx.createBiquadFilter();
      eq14000.type = 'highshelf';
      eq14000.frequency.value = 14000;
      eq14000.gain.value = this.eqSettings.brilliance14k;

      // Isolated wet spatial delay bus (gain = 0 when spatialEnabled is false)
      const delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = 0.24;

      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = this.spatialEnabled ? 0.24 : 0;

      const delaySendGain = ctx.createGain();
      delaySendGain.gain.value = this.spatialEnabled ? 0.22 : 0;

      const initDeckNodes = (deck: AudioDeck) => {
        const gainNode = ctx.createGain();
        gainNode.gain.value = 1.0;
        gainNode.connect(panner);
        deck.gainNode = gainNode;
      };

      initDeckNodes(this.deckA);
      initDeckNodes(this.deckB);

      // Dry bit-transparent stereo path + optional wet spatial path
      panner.connect(eq60);
      panner.connect(delaySendGain);
      delaySendGain.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(eq60);

      eq60.connect(eq230);
      eq230.connect(eq910);
      eq910.connect(eq3600);
      eq3600.connect(eq14000);
      eq14000.connect(masterGain);

      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.analyser = analyser;
      this.panner = panner;
      this.eq60 = eq60;
      this.eq230 = eq230;
      this.eq910 = eq910;
      this.eq3600 = eq3600;
      this.eq14000 = eq14000;
      this.delayFeedback = delayFeedback;
      this.delaySendGain = delaySendGain;

      this.computeBandBins(
        ctx.sampleRate,
        analyser.fftSize,
        analyser.frequencyBinCount
      );
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  private computeBandBins(
    sampleRate: number,
    fftSize: number,
    binCount: number
  ): void {
    // F23: Strict disjoint half-open [start, end) ranges excluding DC (0) and Nyquist (binCount - 1)
    const binHz = sampleRate / fftSize;
    const nyquistSafeEnd = Math.max(1, binCount - 1);
    const bassStart = 1;
    const bassEnd = Math.min(
      nyquistSafeEnd,
      Math.max(bassStart + 1, Math.round(180 / binHz))
    );
    const midStart = bassEnd;
    const midEnd = Math.min(
      nyquistSafeEnd,
      Math.max(midStart + 1, Math.round(2000 / binHz))
    );
    const trebleStart = midEnd;
    const trebleEnd = Math.min(
      nyquistSafeEnd,
      Math.max(trebleStart + 1, Math.floor(13000 / binHz))
    );

    this.bassStartBin = bassStart;
    this.bassEndBin = bassEnd;
    this.midStartBin = midStart;
    this.midEndBin = midEnd;
    this.trebleStartBin = trebleStart;
    this.trebleEndBin = trebleEnd;
  }

  public getBandBinRanges(): {
    fftSize: number;
    binCount: number;
    bass: [number, number];
    mid: [number, number];
    treble: [number, number];
  } {
    return {
      fftSize: this.analyser?.fftSize ?? ANALYSER_FFT_SIZE,
      binCount: this.dataArray.length,
      bass: [this.bassStartBin, this.bassEndBin],
      mid: [this.midStartBin, this.midEndBin],
      treble: [this.trebleStartBin, this.trebleEndBin],
    };
  }

  private ensureDeckAudioElement(
    ctx: AudioContext,
    deck: AudioDeck
  ): HTMLAudioElement {
    if (!deck.audioEl) {
      const audio = new Audio();
      // CRITICAL CORS RULE: Set crossOrigin BEFORE src once on persistent element
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.loop = false;

      // Associate exactly one MediaElementAudioSourceNode per HTMLAudioElement lifetime
      const mediaSource = ctx.createMediaElementSource(audio);
      if (deck.gainNode) {
        mediaSource.connect(deck.gainNode);
      } else if (this.panner) {
        mediaSource.connect(this.panner);
      }
      deck.mediaSource = mediaSource;

      const isActive = () =>
        this.activeDeckId === deck.id && Boolean(deck.currentMediaUrl);

      audio.addEventListener('loadstart', () => {
        if (!isActive()) return;
        this.bufferedPct = 0;
        this.setState('loading-metadata');
      });

      audio.addEventListener('durationchange', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        if (
          Number.isFinite(audio.duration) &&
          audio.duration > 1 &&
          this.onDurationCb
        ) {
          this.onDurationCb(audio.duration, deck.track?.id);
        }
        this.emitSnapshot();
      });

      audio.addEventListener('loadedmetadata', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        if (
          Number.isFinite(audio.duration) &&
          audio.duration > 1 &&
          this.onDurationCb
        ) {
          this.onDurationCb(audio.duration, deck.track?.id);
        }
        if (
          deck.pendingSeekSec !== null &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0
        ) {
          const target = Math.max(0, Math.min(deck.pendingSeekSec, audio.duration));
          deck.pendingSeekSec = null;
          audio.currentTime = target;
        }
        this.emitSnapshot();
      });

      audio.addEventListener('loadeddata', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        this.emitSnapshot();
      });

      audio.addEventListener('canplay', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        if (this.playbackState === 'loading-metadata' && deck.userPaused) {
          this.setState('paused');
        } else {
          this.emitSnapshot();
        }
      });

      audio.addEventListener('progress', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        this.emitSnapshot();
      });

      audio.addEventListener('waiting', () => {
        if (!isActive() || deck.userPaused) return;
        this.setState('buffering');
      });

      audio.addEventListener('stalled', () => {
        if (!isActive() || deck.userPaused) return;
        this.setState('buffering');
      });

      audio.addEventListener('seeking', () => {
        if (!isActive()) return;
        this.setState('seeking');
      });

      audio.addEventListener('seeked', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        if (audio.paused || deck.userPaused) {
          this.setState('paused');
        } else {
          this.setState('playing');
        }
      });

      audio.addEventListener('playing', () => {
        if (!isActive()) return;
        deck.userPaused = false;
        this.updateBufferedMetrics(deck);
        this.setState('playing');
        this.startSpatialOrbit();
      });

      audio.addEventListener('pause', () => {
        if (!isActive()) return;
        if (!audio.ended && this.playbackState !== 'seeking') {
          this.clearOrbitRaf();
          this.setState('paused');
        }
      });

      audio.addEventListener('timeupdate', () => {
        if (!isActive()) return;
        this.updateBufferedMetrics(deck);
        this.emitSnapshot();
      });

      audio.addEventListener('ended', () => {
        if (!isActive()) return;
        // F08: Advance queue at most once per media session
        if (deck.endedEmittedForSession === deck.sessionId) return;
        deck.endedEmittedForSession = deck.sessionId;
        this.clearOrbitRaf();
        this.setState('ended');
        if (this.onEndedCb) {
          this.onEndedCb();
        }
      });

      audio.addEventListener('error', () => {
        if (!isActive()) return;
        const failedUrl = deck.currentMediaUrl;
        const failedTrack = deck.track;
        if (failedTrack?.previewUrl && failedTrack.previewUrl !== failedUrl) {
          this.onPreviewFallbackCb?.(failedTrack);
          this.assignAndPlayDeck(deck, failedTrack, failedTrack.previewUrl, false);
          return;
        }
        this.clearOrbitRaf();
        const reason =
          audio.error?.message ||
          'Audio stream failed to load or lacked CORS/Range access.';
        this.setState('error', reason);
        this.onPlaybackErrorCb?.(failedTrack, reason);
      });

      deck.audioEl = audio;
    }
    return deck.audioEl;
  }

  public prepareOnUserGesture(): void {
    this.ensureContext();
  }

  public notifyResolvingSource(trackId: string | null): void {
    const deck = this.getActiveDeck();
    if (deck.track && deck.track.id === trackId) return;
    this.setState('resolving-source');
  }

  /**
   * Loads and starts playing a newly selected track from `startAtSec` (default 0).
   * Should ONLY be called when switching tracks or loading a restored session track.
   */
  public loadTrack(track: Track, startAtSec = 0, autoPlay = true): boolean {
    const url = track.audioUrl?.trim();
    if (!url) {
      this.setState('error', 'No playable audio source URL.');
      this.onPlaybackErrorCb?.(track, 'No playable audio source URL.');
      return false;
    }

    const isBlob = url.startsWith('blob:');
    if (!isBlob && typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setState('error', 'You appear to be offline.');
      this.onPlaybackErrorCb?.(track, 'You appear to be offline.');
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    // F06: Cancel any in-flight transition cleanly before loading a new track
    this.cancelActiveTransition('replace');

    const standby = this.getStandbyDeck();
    if (standby.preloadedUrl === url) {
      const previous = this.getActiveDeck();
      this.clearDeck(previous);
      this.activeDeckId = standby.id;
    } else {
      this.clearDeck(standby);
    }

    const deck = this.getActiveDeck();
    const reusePreloaded = deck.preloadedUrl === url;
    if (!reusePreloaded) {
      this.clearDeck(deck);
    } else {
      this.clearDeckTimers(deck);
    }

    if (deck.gainNode) {
      const now = ctx.currentTime;
      deck.gainNode.gain.cancelScheduledValues(now);
      deck.gainNode.gain.setValueAtTime(1.0, now);
    }

    deck.pendingSeekSec = startAtSec > 0 ? startAtSec : null;
    deck.userPaused = !autoPlay;
    this.bufferedPct = 0;
    this.assignAndPlayDeck(deck, track, url, reusePreloaded, autoPlay);
    return true;
  }

  /**
   * Backward-compatible alias that routes to loadTrack(track).
   */
  public start(track: Track): boolean {
    return this.loadTrack(track, 0, true);
  }

  /**
   * Pauses playback deterministically across single-deck and active crossfades.
   * F06: When a fade is committed, cancels gain ramps & outgoing timer, pauses
   * both elements, retires the outgoing deck, and normalizes the retained deck
   * gain to 1.0 while paused. Before commit, cancels incoming prep and retains A.
   */
  public pause(): void {
    const transition = this.activeTransition;
    const now = this.ctx?.currentTime ?? 0;

    if (transition) {
      if (transition.prepareTimer !== null) {
        window.clearTimeout(transition.prepareTimer);
        transition.prepareTimer = null;
      }
      const outgoing = transition.outgoingDeckId === 'A' ? this.deckA : this.deckB;
      const incoming = transition.incomingDeckId === 'A' ? this.deckA : this.deckB;
      this.activeTransition = null;

      // Cancel gain ramps and outgoing retirement timers on both decks
      this.clearDeckTimers(outgoing);
      this.clearDeckTimers(incoming);
      if (outgoing.gainNode) {
        outgoing.gainNode.gain.cancelScheduledValues(now);
      }
      if (incoming.gainNode) {
        incoming.gainNode.gain.cancelScheduledValues(now);
      }

      if (transition.committed) {
        // Retire outgoing deck and retain incoming deck paused at gain 1.0
        outgoing.userPaused = true;
        if (outgoing.audioEl && !outgoing.audioEl.paused) {
          outgoing.audioEl.pause();
        }
        this.clearDeck(outgoing);
        if (outgoing.gainNode) {
          outgoing.gainNode.gain.setValueAtTime(1.0, now);
        }

        incoming.userPaused = true;
        if (incoming.audioEl && !incoming.audioEl.paused) {
          incoming.audioEl.pause();
        }
        if (incoming.gainNode) {
          incoming.gainNode.gain.setValueAtTime(1.0, now);
        }
        this.activeDeckId = incoming.id;
      } else {
        // Pre-commit: abort incoming B, keep outgoing A paused at gain 1.0
        this.clearDeck(incoming);
        if (incoming.gainNode) {
          incoming.gainNode.gain.setValueAtTime(1.0, now);
        }
        outgoing.userPaused = true;
        if (outgoing.audioEl && !outgoing.audioEl.paused) {
          outgoing.audioEl.pause();
        }
        if (outgoing.gainNode) {
          outgoing.gainNode.gain.setValueAtTime(1.0, now);
        }
        this.activeDeckId = outgoing.id;
      }

      this.setState('paused');
      this.clearOrbitRaf();
      if (this.panner && this.ctx) {
        this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.12);
      }
      return;
    }

    const deck = this.getActiveDeck();
    deck.userPaused = true;
    if (deck.audioEl && !deck.audioEl.paused) {
      deck.audioEl.pause();
    } else {
      this.setState('paused');
    }
    this.clearOrbitRaf();

    if (this.panner && this.ctx) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    }
  }

  /**
   * Resumes playback on the exact same HTMLAudioElement and source at its saved currentTime.
   * Returns false only if no track source is currently loaded in the deck.
   */
  public resume(expectedTrackId?: string): boolean {
    const deck = this.getActiveDeck();
    if (
      !deck.audioEl ||
      !deck.currentMediaUrl ||
      (expectedTrackId && deck.track?.id !== expectedTrackId)
    ) {
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    deck.userPaused = false;
    const sessionId = deck.sessionId;
    const playPromise = deck.audioEl.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: unknown) => {
        if (deck.sessionId !== sessionId || deck.userPaused) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        const reason =
          err instanceof Error ? err.message : 'Playback blocked by browser.';
        this.setState('error', reason);
        this.onPlaybackErrorCb?.(deck.track, reason);
      });
    }
    this.startSpatialOrbit();
    return true;
  }

  /**
   * Explicitly restarts the active ended track from 0:00.
   */
  public replayCurrentTrack(): boolean {
    const deck = this.getActiveDeck();
    if (!deck.audioEl || !deck.currentMediaUrl) return false;
    const ctx = this.ensureContext();
    if (!ctx) return false;

    deck.userPaused = false;
    deck.audioEl.currentTime = 0;
    return this.resume(deck.track?.id);
  }

  /**
   * Seeks to `seconds` on the loaded track without resetting or recreating the element.
   * Preserves playing/paused intent; stores pendingSeekSec if metadata is not yet ready.
   */
  public seek(seconds: number): void {
    const deck = this.getActiveDeck();
    if (!deck.audioEl || !deck.currentMediaUrl) return;
    const audio = deck.audioEl;

    if (!Number.isFinite(audio.duration) || audio.readyState < 1) {
      deck.pendingSeekSec = Math.max(0, seconds);
      return;
    }

    const clamped = Math.max(0, Math.min(seconds, audio.duration));
    deck.pendingSeekSec = null;
    audio.currentTime = clamped;
    this.emitSnapshot();
  }

  public preloadNext(track: Track): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const url = track.audioUrl?.trim();
    if (!url) return;
    if (
      !url.startsWith('blob:') &&
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      return;
    }

    const standby = this.getStandbyDeck();
    if (standby.fadeStopTimer !== null || standby.preloadedUrl === url) return;

    this.clearDeck(standby);
    const audio = this.ensureDeckAudioElement(ctx, standby);
    // CRITICAL CORS RULE: crossOrigin="anonymous" BEFORE src; metadata preload avoids downloading many full songs
    audio.preload = 'metadata';
    audio.crossOrigin = 'anonymous';
    audio.src = url;
    standby.preloadedUrl = url;
    standby.preloadedTrack = track;
  }

  private cancelActiveTransition(reason: 'replace' | 'stop' | 'error'): void {
    const transition = this.activeTransition;
    if (!transition) return;
    this.activeTransition = null;
    if (transition.prepareTimer !== null) {
      window.clearTimeout(transition.prepareTimer);
      transition.prepareTimer = null;
    }
    const outgoing = transition.outgoingDeckId === 'A' ? this.deckA : this.deckB;
    const incoming = transition.incomingDeckId === 'A' ? this.deckA : this.deckB;
    const now = this.ctx?.currentTime ?? 0;

    this.clearDeckTimers(outgoing);
    this.clearDeckTimers(incoming);
    if (outgoing.gainNode) {
      outgoing.gainNode.gain.cancelScheduledValues(now);
      outgoing.gainNode.gain.setValueAtTime(1.0, now);
    }
    if (incoming.gainNode) {
      incoming.gainNode.gain.cancelScheduledValues(now);
      incoming.gainNode.gain.setValueAtTime(1.0, now);
    }

    if (reason === 'error' && !transition.committed) {
      // Preserve outgoing A untouched; retire only failed incoming B
      this.clearDeck(incoming);
      this.activeDeckId = outgoing.id;
    }
  }

  /**
   * F22 & F24: Prepare-before-commit dual-deck crossfade.
   * Keeps outgoing deck A authoritative and audible at gain 1.0 until incoming
   * deck B's play() actually succeeds. If B rejects, errors, times out, or is
   * cancelled, A stays playing untouched at its current position.
   */
  public crossfadeTo(
    nextTrack: Track,
    crossfadeSec = 3.0,
    callbacks?: CrossfadeCallbacks
  ): boolean {
    const outgoing = this.getActiveDeck();
    const url = nextTrack.audioUrl?.trim();
    if (!url || !canCrossfadeTracks(outgoing.track, nextTrack)) {
      callbacks?.onFailed?.(nextTrack, 'Source is not eligible for Web Audio crossfade.');
      return false;
    }
    if (
      !url.startsWith('blob:') &&
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      callbacks?.onFailed?.(nextTrack, 'You appear to be offline.');
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      callbacks?.onFailed?.(nextTrack, 'AudioContext unavailable.');
      return false;
    }

    this.cancelActiveTransition('replace');

    const incoming = this.getStandbyDeck();
    const preloadedMatches =
      incoming.preloadedUrl === url && incoming.preloadedTrack?.id === nextTrack.id;

    if (!preloadedMatches) {
      this.clearDeck(incoming);
    } else {
      this.clearDeckTimers(incoming);
    }

    const audio = this.ensureDeckAudioElement(ctx, incoming);
    incoming.track = nextTrack;
    incoming.sessionId += 1;
    const incomingSessionId = incoming.sessionId;
    const outgoingSessionId = outgoing.sessionId;
    incoming.currentMediaUrl = url;
    incoming.preloadedUrl = null;
    incoming.preloadedTrack = null;
    incoming.userPaused = false;
    incoming.pendingSeekSec = null;

    if (!preloadedMatches || audio.src !== url) {
      audio.preload = 'auto';
      audio.crossOrigin = 'anonymous';
      audio.src = url;
      audio.currentTime = 0;
    } else {
      audio.preload = 'auto';
    }

    const prepNow = ctx.currentTime;
    if (incoming.gainNode) {
      incoming.gainNode.gain.cancelScheduledValues(prepNow);
      incoming.gainNode.gain.setValueAtTime(0.0001, prepNow);
    }

    const transitionId = ++this.transitionSeq;
    const transition: ActiveTransition = {
      id: transitionId,
      outgoingDeckId: outgoing.id,
      incomingDeckId: incoming.id,
      outgoingSessionId,
      incomingSessionId,
      committed: false,
      prepareTimer: null,
    };
    this.activeTransition = transition;

    const failTransition = (reason: string) => {
      if (this.activeTransition?.id !== transitionId || transition.committed) {
        return;
      }
      this.cancelActiveTransition('error');
      callbacks?.onFailed?.(nextTrack, reason);
    };

    const commitTransition = () => {
      if (this.activeTransition?.id !== transitionId || transition.committed) {
        return;
      }
      if (
        outgoing.sessionId !== outgoingSessionId ||
        incoming.sessionId !== incomingSessionId ||
        incoming.userPaused ||
        outgoing.userPaused
      ) {
        failTransition('Transition cancelled before commit.');
        return;
      }

      transition.committed = true;
      if (transition.prepareTimer !== null) {
        window.clearTimeout(transition.prepareTimer);
        transition.prepareTimer = null;
      }

      const now = ctx.currentTime;
      if (outgoing.gainNode) {
        outgoing.gainNode.gain.cancelScheduledValues(now);
        outgoing.gainNode.gain.setValueAtTime(
          Math.max(0.0001, outgoing.gainNode.gain.value),
          now
        );
        outgoing.gainNode.gain.linearRampToValueAtTime(0.0001, now + crossfadeSec);
      }
      if (incoming.gainNode) {
        incoming.gainNode.gain.cancelScheduledValues(now);
        incoming.gainNode.gain.setValueAtTime(0.0001, now);
        incoming.gainNode.gain.linearRampToValueAtTime(1.0, now + crossfadeSec);
      }

      this.activeDeckId = incoming.id;
      this.updateBufferedMetrics(incoming);
      this.setState('playing');
      callbacks?.onCommitted?.(nextTrack);

      outgoing.fadeStopTimer = window.setTimeout(() => {
        if (outgoing.sessionId === outgoingSessionId) {
          this.clearDeck(outgoing);
          if (outgoing.gainNode && this.ctx) {
            outgoing.gainNode.gain.cancelScheduledValues(this.ctx.currentTime);
            outgoing.gainNode.gain.setValueAtTime(1.0, this.ctx.currentTime);
          }
        }
        if (this.activeTransition?.id === transitionId) {
          this.activeTransition = null;
        }
      }, crossfadeSec * 1000 + 80);
    };

    transition.prepareTimer = window.setTimeout(() => {
      failTransition('Incoming crossfade track timed out before starting.');
    }, CROSSFADE_PREPARE_TIMEOUT_MS);

    let playPromise: Promise<void> | undefined;
    try {
      playPromise = audio.play();
    } catch (err) {
      failTransition(
        err instanceof Error ? err.message : 'Unable to start incoming track.'
      );
      return false;
    }

    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.then(
        () => commitTransition(),
        (err: unknown) => {
          const msg =
            err instanceof Error ? err.message : 'Incoming track playback rejected.';
          failTransition(msg);
        }
      );
    } else {
      commitTransition();
    }
    return true;
  }

  private assignAndPlayDeck(
    deck: AudioDeck,
    track: Track,
    url: string,
    reusePreloaded: boolean,
    autoPlay = true
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    deck.track = track;
    deck.sessionId += 1;
    const sessionId = deck.sessionId;

    const audio = this.ensureDeckAudioElement(ctx, deck);
    deck.currentMediaUrl = url;

    if (!reusePreloaded || audio.src !== url) {
      audio.preload = 'auto';
      audio.crossOrigin = 'anonymous';
      audio.src = url;
    } else {
      audio.preload = 'auto';
    }
    deck.preloadedUrl = null;
    deck.preloadedTrack = null;

    if (!reusePreloaded) {
      audio.currentTime = 0;
    }

    this.setState(autoPlay ? 'loading-metadata' : 'paused');

    if (!autoPlay) return;

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: unknown) => {
        if (deck.sessionId !== sessionId || deck.userPaused) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        if (track.previewUrl && track.previewUrl !== url) {
          this.onPreviewFallbackCb?.(track);
          this.assignAndPlayDeck(deck, track, track.previewUrl, false, true);
          return;
        }
        const reason =
          err instanceof Error ? err.message : 'Unable to start audio playback.';
        this.setState('error', reason);
        this.onPlaybackErrorCb?.(track, reason);
      });
    }
  }

  public stop(): void {
    this.cancelActiveTransition('stop');
    this.clearDeck(this.deckA);
    this.clearDeck(this.deckB);
    this.clearOrbitRaf();
    this.bufferedPct = 0;

    if (this.panner && this.ctx) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
    this.setState('idle');
  }

  private clearDeck(deck: AudioDeck): void {
    deck.sessionId += 1;
    deck.preloadedUrl = null;
    deck.preloadedTrack = null;
    deck.pendingSeekSec = null;
    deck.userPaused = false;
    deck.track = null;
    this.clearDeckTimers(deck);
    deck.currentMediaUrl = null;
    if (deck.audioEl) {
      deck.audioEl.pause();
      deck.audioEl.removeAttribute('src');
    }
  }

  private clearDeckTimers(deck: AudioDeck): void {
    if (deck.fadeStopTimer !== null) {
      window.clearTimeout(deck.fadeStopTimer);
      deck.fadeStopTimer = null;
    }
  }

  public setSpatialEnabled(enabled: boolean): void {
    this.spatialEnabled = enabled;
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    if (this.delaySendGain) {
      this.delaySendGain.gain.setTargetAtTime(enabled ? 0.22 : 0, now, 0.12);
    }
    if (this.delayFeedback) {
      this.delayFeedback.gain.setTargetAtTime(enabled ? 0.24 : 0, now, 0.12);
    }
    if (!enabled) {
      this.clearOrbitRaf();
      if (this.panner) {
        this.panner.pan.setTargetAtTime(0, now, 0.12);
      }
    } else if (this.playbackState === 'playing') {
      this.startSpatialOrbit();
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.computeTargetMasterGain(),
        this.ctx.currentTime,
        0.06
      );
    }
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.max(0, Math.min(1, nextVolume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.computeTargetMasterGain(),
        this.ctx.currentTime,
        0.06
      );
    }
  }

  public setEq(next: EqSettings): void {
    const clampDb = (db: number) => Math.max(-12, Math.min(12, db));
    this.eqSettings = {
      subBass60: clampDb(next.subBass60),
      bass230: clampDb(next.bass230),
      mid910: clampDb(next.mid910),
      presence3k6: clampDb(next.presence3k6),
      brilliance14k: clampDb(next.brilliance14k),
    };
    this.eqHeadroomScale = this.computeEqHeadroomScale(this.eqSettings);

    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.eq60?.gain.setTargetAtTime(this.eqSettings.subBass60, now, 0.05);
    this.eq230?.gain.setTargetAtTime(this.eqSettings.bass230, now, 0.05);
    this.eq910?.gain.setTargetAtTime(this.eqSettings.mid910, now, 0.05);
    this.eq3600?.gain.setTargetAtTime(this.eqSettings.presence3k6, now, 0.05);
    this.eq14000?.gain.setTargetAtTime(this.eqSettings.brilliance14k, now, 0.05);
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.computeTargetMasterGain(),
        now,
        0.05
      );
    }
  }

  public getPlaybackState(): PlaybackState {
    return this.playbackState;
  }

  public getBufferedPct(): number {
    return this.bufferedPct;
  }

  public isLoadedForTrack(trackId: string): boolean {
    const deck = this.getActiveDeck();
    return Boolean(deck.audioEl && deck.currentMediaUrl && deck.track?.id === trackId);
  }

  public getPlaybackTimeSec(expectedTrackId?: string): number | null {
    const deck = this.getActiveDeck();
    if (expectedTrackId && deck.track?.id !== expectedTrackId) {
      return null;
    }
    if (
      deck.audioEl &&
      deck.currentMediaUrl &&
      Number.isFinite(deck.audioEl.currentTime) &&
      deck.audioEl.currentTime >= 0
    ) {
      return deck.audioEl.currentTime;
    }
    return null;
  }

  public setOnEnded(cb: (() => void) | null): void {
    this.onEndedCb = cb;
  }

  public setOnDurationChange(
    cb: ((durationSec: number, trackId?: string) => void) | null
  ): void {
    this.onDurationCb = cb;
  }

  public setOnPlaybackError(
    cb: ((track: Track | null, reason?: string) => void) | null
  ): void {
    this.onPlaybackErrorCb = cb;
  }

  public setOnPreviewFallback(cb: ((track: Track | null) => void) | null): void {
    this.onPreviewFallbackCb = cb;
  }

  public setOnStateChange(cb: ((snapshot: PlaybackSnapshot) => void) | null): void {
    this.onStateChangeCb = cb;
  }

  public getByteFrequencyData(): Uint8Array<ArrayBuffer> {
    const activelyAudible =
      this.playbackState === 'playing' || this.playbackState === 'seeking';
    if (
      this.analyser &&
      this.ctx &&
      this.ctx.state === 'running' &&
      activelyAudible &&
      !this.isMuted
    ) {
      this.analyser.getByteFrequencyData(this.dataArray);
    } else {
      this.dataArray.fill(0);
    }
    return this.dataArray;
  }

  public getFrequencyBands(): FrequencyBands {
    const data = this.getByteFrequencyData();
    const len = data.length;

    if (
      !this.analyser ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      this.playbackState !== 'playing' ||
      this.isMuted
    ) {
      this.bands.bass = 0;
      this.bands.mid = 0;
      this.bands.treble = 0;
      this.bands.energy = 0;
      return this.bands;
    }

    let bassSum = 0;
    let bassPeak = 0;
    let bassCount = 0;
    const bassEnd = Math.min(len, this.bassEndBin);
    for (let i = this.bassStartBin; i < bassEnd; i++) {
      const val = data[i] / 255;
      bassSum += val;
      if (val > bassPeak) bassPeak = val;
      bassCount++;
    }
    const bassAvg = bassCount > 0 ? bassSum / bassCount : 0;
    this.bands.bass = Math.min(1, bassAvg * 0.6 + bassPeak * 0.45);

    let midSum = 0;
    let midPeak = 0;
    let midCount = 0;
    const midEnd = Math.min(len, this.midEndBin);
    for (let i = this.midStartBin; i < midEnd; i++) {
      const val = data[i] / 255;
      midSum += val;
      if (val > midPeak) midPeak = val;
      midCount++;
    }
    const midAvg = midCount > 0 ? midSum / midCount : 0;
    this.bands.mid = Math.min(1, midAvg * 0.72 + midPeak * 0.32);

    let trebleSum = 0;
    let treblePeak = 0;
    let trebleCount = 0;
    const trebleEnd = Math.min(len, this.trebleEndBin);
    for (let i = this.trebleStartBin; i < trebleEnd; i++) {
      const val = data[i] / 255;
      trebleSum += val;
      if (val > treblePeak) treblePeak = val;
      trebleCount++;
    }
    const trebleAvg = trebleCount > 0 ? trebleSum / trebleCount : 0;
    this.bands.treble = Math.min(1, trebleAvg * 0.7 + treblePeak * 0.45);

    this.bands.energy = Math.min(
      1,
      this.bands.bass * 0.38 + this.bands.mid * 0.4 + this.bands.treble * 0.22
    );

    return this.bands;
  }

  private startSpatialOrbit(): void {
    this.clearOrbitRaf();
    if (!this.spatialEnabled) return;
    const updateOrbit = () => {
      if (this.playbackState !== 'playing' || !this.spatialEnabled) return;
      if (this.ctx && this.panner) {
        const azimuth = Math.sin(this.ctx.currentTime * 0.85) * 0.68;
        this.panner.pan.setTargetAtTime(azimuth, this.ctx.currentTime, 0.06);
      }
      this.panRaf = window.requestAnimationFrame(updateOrbit);
    };
    this.panRaf = window.requestAnimationFrame(updateOrbit);
  }

  private clearOrbitRaf(): void {
    if (this.panRaf !== null) {
      window.cancelAnimationFrame(this.panRaf);
      this.panRaf = null;
    }
  }
}

export const audioEngine = SpatialAudioEngine.getInstance();
