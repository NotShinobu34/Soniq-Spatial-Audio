import type { Track } from '../types/soniq';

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
  gainNode: GainNode | null;
  currentMediaUrl: string | null;
  preloadedUrl: string | null;
  fadeStopTimer: number | null;
  sessionId: number;
  track: Track | null;
}

function createEmptyDeck(id: 'A' | 'B'): AudioDeck {
  return {
    id,
    audioEl: null,
    gainNode: null,
    currentMediaUrl: null,
    preloadedUrl: null,
    fadeStopTimer: null,
    sessionId: 0,
    track: null,
  };
}

/**
 * Singleton Web Audio spatial, 5-band parametric EQ, dual-deck crossfade,
 * and FFT analysis engine for SONIQ.
 *
 * Strictly plays real HTMLAudioElement streams (with crossOrigin="anonymous")
 * or user-imported local files. Contains zero procedural/synthetic audio generation.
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
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;

  private readonly deckA: AudioDeck = createEmptyDeck('A');
  private readonly deckB: AudioDeck = createEmptyDeck('B');
  private activeDeckId: 'A' | 'B' = 'A';

  private eqSettings: EqSettings = { ...DEFAULT_EQ_SETTINGS };

  // Pre-allocated buffers for zero-allocation 60fps/120fps reads
  private readonly dataArray: Uint8Array<ArrayBuffer> = new Uint8Array(
    new ArrayBuffer(128)
  );
  private readonly bands: FrequencyBands = {
    bass: 0,
    mid: 0,
    treble: 0,
    energy: 0,
  };

  // Precomputed FFT bin boundaries for 20-140 Hz, 140-2000 Hz, and 2000+ Hz
  private bassEndBin = 1;
  private midStartBin = 1;
  private midEndBin = 10;
  private trebleStartBin = 11;
  private trebleEndBin = 64;

  private panRaf: number | null = null;
  private isPlaying = false;
  private spatialEnabled = true;
  private isMuted = false;
  private volume = 0.28;
  private onEndedCb: (() => void) | null = null;
  private onDurationCb:
    | ((durationSec: number, trackId?: string) => void)
    | null = null;
  private onPlaybackErrorCb: ((track: Track | null) => void) | null = null;
  private onPreviewFallbackCb: ((track: Track | null) => void) | null = null;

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
      masterGain.gain.value = this.isMuted ? 0 : this.volume;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      analyser.channelCount = 2;
      analyser.channelCountMode = 'explicit';

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      // 5-band parametric EQ chain: 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz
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

      const delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = this.spatialEnabled ? 0.29 : 0.12;

      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = this.spatialEnabled ? 0.34 : 0.06;

      const initDeckNodes = (deck: AudioDeck) => {
        const gainNode = ctx.createGain();
        gainNode.gain.value = 1.0;
        gainNode.connect(panner);
        deck.gainNode = gainNode;
      };

      initDeckNodes(this.deckA);
      initDeckNodes(this.deckB);

      panner.connect(eq60);
      panner.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayFeedback.connect(eq60);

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
      this.delayNode = delayNode;
      this.delayFeedback = delayFeedback;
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
    const binHz = sampleRate / fftSize;
    this.bassEndBin = Math.min(
      binCount - 1,
      Math.max(1, Math.floor(140 / binHz) + 1)
    );
    this.midStartBin = Math.min(
      binCount - 1,
      Math.max(1, Math.floor(140 / binHz))
    );
    this.midEndBin = Math.min(
      binCount - 1,
      Math.max(this.midStartBin, Math.floor(2000 / binHz))
    );
    this.trebleStartBin = Math.min(
      binCount - 1,
      Math.max(this.midEndBin + 1, Math.ceil(2000 / binHz))
    );
    this.trebleEndBin = Math.min(
      binCount - 1,
      Math.max(this.trebleStartBin, Math.floor(13000 / binHz))
    );
  }

  private ensureDeckAudioElement(
    ctx: AudioContext,
    deck: AudioDeck
  ): HTMLAudioElement {
    if (!deck.audioEl) {
      const audio = new Audio();
      // CRITICAL CORS RULE: crossOrigin set BEFORE src
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.loop = false;

      const mediaSource = ctx.createMediaElementSource(audio);
      if (deck.gainNode) {
        mediaSource.connect(deck.gainNode);
      } else if (this.panner) {
        mediaSource.connect(this.panner);
      }

      audio.addEventListener('loadedmetadata', () => {
        if (
          this.activeDeckId === deck.id &&
          deck.currentMediaUrl &&
          Number.isFinite(audio.duration) &&
          audio.duration > 1 &&
          this.onDurationCb
        ) {
          this.onDurationCb(audio.duration, deck.track?.id);
        }
      });

      audio.addEventListener('ended', () => {
        if (this.isPlaying && this.activeDeckId === deck.id && this.onEndedCb) {
          this.onEndedCb();
        }
      });

      audio.addEventListener('error', () => {
        if (!deck.currentMediaUrl || !this.isPlaying || this.activeDeckId !== deck.id) {
          return;
        }
        const failedUrl = deck.currentMediaUrl;
        const failedTrack = deck.track;
        if (
          failedTrack?.previewUrl &&
          failedTrack.previewUrl !== failedUrl
        ) {
          this.onPreviewFallbackCb?.(failedTrack);
          this.playDeckUrl(deck, failedTrack, failedTrack.previewUrl, false);
          return;
        }
        this.stop();
        this.onPlaybackErrorCb?.(failedTrack);
      });

      deck.audioEl = audio;
    }
    return deck.audioEl;
  }

  /**
   * Call synchronously inside a click handler before async stream resolution
   * so the AudioContext stays unlocked under browser autoplay policies.
   */
  public prepareOnUserGesture(): void {
    this.ensureContext();
  }

  public start(track: Track): boolean {
    const url = track.audioUrl?.trim();
    if (!url) {
      this.stop();
      this.onPlaybackErrorCb?.(track);
      return false;
    }

    const isBlob = url.startsWith('blob:');
    if (!isBlob && typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.stop();
      this.onPlaybackErrorCb?.(track);
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.isPlaying = true;

    const standby = this.getStandbyDeck();
    if (standby.preloadedUrl === url) {
      const previous = this.getActiveDeck();
      this.stopDeck(previous);
      this.activeDeckId = standby.id;
    } else {
      this.stopDeck(standby);
    }

    const deck = this.getActiveDeck();
    const reusePreloaded = deck.preloadedUrl === url;
    if (!reusePreloaded) {
      this.stopDeck(deck);
    } else {
      this.clearDeckTimers(deck);
    }

    if (deck.gainNode) {
      const now = ctx.currentTime;
      deck.gainNode.gain.cancelScheduledValues(now);
      deck.gainNode.gain.setValueAtTime(1.0, now);
    }

    this.playDeckUrl(deck, track, url, reusePreloaded);
    this.startSpatialOrbit();
    return true;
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

    this.stopDeck(standby);
    const audio = this.ensureDeckAudioElement(ctx, standby);
    // CRITICAL CORS RULE: Set crossOrigin="anonymous" BEFORE assigning audio.src
    audio.crossOrigin = 'anonymous';
    audio.src = url;
    standby.preloadedUrl = url;
    audio.load();
  }

  /**
   * Smoothly ramps down outgoing deck's GainNode over `crossfadeSec` while
   * fading in the incoming deck's GainNode with the next queue track.
   */
  public crossfadeTo(nextTrack: Track, crossfadeSec = 3.0): boolean {
    const url = nextTrack.audioUrl?.trim();
    if (!url) return false;
    if (
      !url.startsWith('blob:') &&
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.isPlaying = true;
    const outgoing = this.getActiveDeck();
    const incoming = this.getStandbyDeck();
    const now = ctx.currentTime;

    if (outgoing.fadeStopTimer !== null) {
      window.clearTimeout(outgoing.fadeStopTimer);
      outgoing.fadeStopTimer = null;
    }
    if (outgoing.gainNode) {
      outgoing.gainNode.gain.cancelScheduledValues(now);
      outgoing.gainNode.gain.setValueAtTime(
        Math.max(0.0001, outgoing.gainNode.gain.value),
        now
      );
      outgoing.gainNode.gain.linearRampToValueAtTime(0.0001, now + crossfadeSec);
    }
    const outgoingSession = outgoing.sessionId;
    outgoing.fadeStopTimer = window.setTimeout(() => {
      if (outgoing.sessionId === outgoingSession) {
        this.stopDeck(outgoing);
      }
    }, crossfadeSec * 1000 + 80);

    this.activeDeckId = incoming.id;
    const preloadedMatches = incoming.preloadedUrl === url;
    if (!preloadedMatches) {
      this.stopDeck(incoming);
    } else {
      this.clearDeckTimers(incoming);
    }

    if (incoming.gainNode) {
      incoming.gainNode.gain.cancelScheduledValues(now);
      incoming.gainNode.gain.setValueAtTime(0.0001, now);
      incoming.gainNode.gain.linearRampToValueAtTime(1.0, now + crossfadeSec);
    }

    this.playDeckUrl(incoming, nextTrack, url, preloadedMatches);
    this.startSpatialOrbit();
    return true;
  }

  private playDeckUrl(
    deck: AudioDeck,
    track: Track,
    url: string,
    reusePreloaded: boolean
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    deck.track = track;
    deck.sessionId += 1;
    const sessionId = deck.sessionId;

    const audio = this.ensureDeckAudioElement(ctx, deck);
    deck.currentMediaUrl = url;

    if (!reusePreloaded || audio.src !== url) {
      // CRITICAL CORS RULE: Set crossOrigin="anonymous" BEFORE assigning audio.src
      audio.crossOrigin = 'anonymous';
      audio.src = url;
    }
    deck.preloadedUrl = null;
    audio.currentTime = 0;

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: unknown) => {
        if (deck.sessionId !== sessionId || !this.isPlaying) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        if (track.previewUrl && track.previewUrl !== url) {
          this.onPreviewFallbackCb?.(track);
          this.playDeckUrl(deck, track, track.previewUrl, false);
          return;
        }
        this.stop();
        this.onPlaybackErrorCb?.(track);
      });
    }
  }

  public pause(): void {
    this.isPlaying = false;
    const deck = this.getActiveDeck();
    if (deck.audioEl) {
      deck.audioEl.pause();
    }
    this.stopDeck(this.getStandbyDeck());
    this.clearOrbitRaf();

    if (this.panner && this.ctx) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
  }

  public resume(track: Track): boolean {
    const deck = this.getActiveDeck();
    if (
      deck.audioEl &&
      deck.currentMediaUrl &&
      deck.track?.id === track.id
    ) {
      const ctx = this.ensureContext();
      if (!ctx) return false;
      this.isPlaying = true;
      const playPromise = deck.audioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        const sessionId = deck.sessionId;
        playPromise.catch((err: unknown) => {
          if (deck.sessionId !== sessionId || !this.isPlaying) return;
          const name = err instanceof Error ? err.name : '';
          if (name === 'AbortError') return;
          this.stop();
          this.onPlaybackErrorCb?.(track);
        });
      }
      this.startSpatialOrbit();
      return true;
    }
    return this.start(track);
  }

  public stop(): void {
    this.isPlaying = false;
    this.stopDeck(this.deckA);
    this.stopDeck(this.deckB);
    this.clearOrbitRaf();

    if (this.panner && this.ctx) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
  }

  private stopDeck(deck: AudioDeck): void {
    deck.sessionId += 1;
    deck.preloadedUrl = null;
    deck.track = null;
    this.clearDeckTimers(deck);
    this.stopDeckMedia(deck);
  }

  private stopDeckMedia(deck: AudioDeck): void {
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

  public seek(seconds: number): void {
    const deck = this.getActiveDeck();
    if (
      deck.audioEl &&
      deck.currentMediaUrl &&
      Number.isFinite(deck.audioEl.duration)
    ) {
      deck.audioEl.currentTime = Math.max(
        0,
        Math.min(seconds, deck.audioEl.duration)
      );
    }
  }

  public setSpatialEnabled(enabled: boolean): void {
    this.spatialEnabled = enabled;
    if (!this.ctx) return;

    if (this.delayFeedback) {
      this.delayFeedback.gain.setTargetAtTime(
        enabled ? 0.34 : 0.06,
        this.ctx.currentTime,
        0.15
      );
    }
    if (this.delayNode) {
      this.delayNode.delayTime.setTargetAtTime(
        enabled ? 0.29 : 0.12,
        this.ctx.currentTime,
        0.15
      );
    }
    if (!enabled && this.panner) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.volume,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  public setVolume(nextVolume: number): void {
    this.volume = Math.max(0, Math.min(1, nextVolume));
    if (this.masterGain && this.ctx && !this.isMuted) {
      this.masterGain.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        0.08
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
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.eq60?.gain.setTargetAtTime(this.eqSettings.subBass60, now, 0.05);
    this.eq230?.gain.setTargetAtTime(this.eqSettings.bass230, now, 0.05);
    this.eq910?.gain.setTargetAtTime(this.eqSettings.mid910, now, 0.05);
    this.eq3600?.gain.setTargetAtTime(this.eqSettings.presence3k6, now, 0.05);
    this.eq14000?.gain.setTargetAtTime(this.eqSettings.brilliance14k, now, 0.05);
  }

  public getPlaybackTimeSec(): number | null {
    const deck = this.getActiveDeck();
    if (
      deck.audioEl &&
      deck.currentMediaUrl &&
      !deck.audioEl.paused &&
      Number.isFinite(deck.audioEl.currentTime)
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

  public setOnPlaybackError(cb: ((track: Track | null) => void) | null): void {
    this.onPlaybackErrorCb = cb;
  }

  public setOnPreviewFallback(cb: ((track: Track | null) => void) | null): void {
    this.onPreviewFallbackCb = cb;
  }

  /**
   * Refreshes and returns the shared Uint8Array FFT bin buffer (zero allocations).
   */
  public getByteFrequencyData(): Uint8Array<ArrayBuffer> {
    if (
      this.analyser &&
      this.ctx &&
      this.ctx.state === 'running' &&
      this.isPlaying &&
      !this.isMuted
    ) {
      this.analyser.getByteFrequencyData(this.dataArray);
    } else {
      this.dataArray.fill(0);
    }
    return this.dataArray;
  }

  /**
   * Zero-allocation frequency band extraction from the stereo AnalyserNode.
   */
  public getFrequencyBands(): FrequencyBands {
    const data = this.getByteFrequencyData();
    const len = data.length;

    if (
      !this.analyser ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !this.isPlaying ||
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
    const bassEnd = Math.min(len - 1, this.bassEndBin);
    for (let i = 0; i <= bassEnd; i++) {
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
    const midEnd = Math.min(len - 1, this.midEndBin);
    for (let i = this.midStartBin; i <= midEnd; i++) {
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
    const trebleEnd = Math.min(len - 1, this.trebleEndBin);
    for (let i = this.trebleStartBin; i <= trebleEnd; i++) {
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
    const updateOrbit = () => {
      if (!this.isPlaying) return;
      if (this.ctx && this.panner && this.spatialEnabled) {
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
