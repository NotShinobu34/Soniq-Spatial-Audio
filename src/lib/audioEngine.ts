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

const DEFAULT_FALLBACK_CONFIG: Track['synthConfig'] = {
  baseFreq: 174.61,
  chordOffsets: [0, 3, 7, 10, 14],
  pulseDivisor: 2,
  filterCutoff: 1100,
  waveform: 'triangle',
  subWaveform: 'sine',
  textureType: 'vinyl',
};

interface AudioDeck {
  id: 'A' | 'B';
  audioEl: HTMLAudioElement | null;
  gainNode: GainNode | null;
  synthFilter: BiquadFilterNode | null;
  currentMediaUrl: string | null;
  preloadedUrl: string | null;
  usingFallback: boolean;
  stepTimer: number | null;
  fallbackTimer: number | null;
  fadeStopTimer: number | null;
  stepIndex: number;
  sessionId: number;
  track: Track | null;
}

function createEmptyDeck(id: 'A' | 'B'): AudioDeck {
  return {
    id,
    audioEl: null,
    gainNode: null,
    synthFilter: null,
    currentMediaUrl: null,
    preloadedUrl: null,
    usingFallback: false,
    stepTimer: null,
    fallbackTimer: null,
    fadeStopTimer: null,
    stepIndex: 0,
    sessionId: 0,
    track: null,
  };
}

/**
 * Singleton Web Audio spatial, 5-band parametric EQ, dual-deck crossfade,
 * and FFT analysis engine for SONIQ.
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
  private noiseBuffer: AudioBuffer | null = null;

  private readonly deckA: AudioDeck = createEmptyDeck('A');
  private readonly deckB: AudioDeck = createEmptyDeck('B');
  private activeDeckId: 'A' | 'B' = 'A';
  private readonly failedUrls = new Set<string>();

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
  private onDurationCb: ((durationSec: number) => void) | null = null;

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

      // Dual-deck buses -> panner -> 5-band EQ -> masterGain -> analyser -> destination
      const initDeckNodes = (deck: AudioDeck) => {
        const gainNode = ctx.createGain();
        gainNode.gain.value = 1.0;

        const synthFilter = ctx.createBiquadFilter();
        synthFilter.type = 'lowpass';
        synthFilter.frequency.value = 1100;
        synthFilter.Q.value = 1.1;

        synthFilter.connect(gainNode);
        gainNode.connect(panner);

        deck.gainNode = gainNode;
        deck.synthFilter = synthFilter;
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
      this.noiseBuffer = this.createNoiseBuffer(ctx);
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

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      channel[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ensureDeckAudioElement(
    ctx: AudioContext,
    deck: AudioDeck
  ): HTMLAudioElement {
    if (!deck.audioEl) {
      const audio = new Audio();
      // CRITICAL CORS RULE: crossOrigin set on element creation
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.loop = false;

      const mediaSource = ctx.createMediaElementSource(audio);
      if (deck.gainNode) {
        mediaSource.connect(deck.gainNode);
      } else if (this.panner) {
        mediaSource.connect(this.panner);
      }

      const clearFallbackTimer = () => {
        if (deck.fallbackTimer !== null) {
          window.clearTimeout(deck.fallbackTimer);
          deck.fallbackTimer = null;
        }
      };

      audio.addEventListener('canplay', clearFallbackTimer);
      audio.addEventListener('playing', clearFallbackTimer);
      audio.addEventListener('loadedmetadata', () => {
        if (
          this.activeDeckId === deck.id &&
          deck.currentMediaUrl &&
          Number.isFinite(audio.duration) &&
          audio.duration > 1 &&
          this.onDurationCb
        ) {
          this.onDurationCb(audio.duration);
        }
      });
      audio.addEventListener('ended', () => {
        if (
          this.isPlaying &&
          this.activeDeckId === deck.id &&
          !deck.usingFallback &&
          this.onEndedCb
        ) {
          this.onEndedCb();
        }
      });

      audio.addEventListener('error', () => {
        clearFallbackTimer();
        const failedUrl = deck.currentMediaUrl;
        if (!failedUrl || !this.isPlaying || this.activeDeckId !== deck.id) {
          return;
        }
        if (!failedUrl.startsWith('blob:')) {
          this.failedUrls.add(failedUrl);
        }
        this.activateProceduralFallback(deck, deck.sessionId);
      });

      deck.audioEl = audio;
    }
    return deck.audioEl;
  }

  public start(track: Track): void {
    this.isPlaying = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    // Reuse standby deck if it already preloaded this exact URL
    const standby = this.getStandbyDeck();
    if (track.audioUrl && standby.preloadedUrl === track.audioUrl) {
      const previous = this.getActiveDeck();
      this.stopDeck(previous);
      this.activeDeckId = standby.id;
    } else {
      this.stopDeck(standby);
    }

    const deck = this.getActiveDeck();
    this.stopDeck(deck);

    if (deck.gainNode) {
      const now = ctx.currentTime;
      deck.gainNode.gain.cancelScheduledValues(now);
      deck.gainNode.gain.setValueAtTime(1.0, now);
    }

    this.startDeckPlayback(deck, track);
    this.startSpatialOrbit();
  }

  public preloadNext(track: Track): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const url = track.audioUrl?.trim();
    if (!url || this.failedUrls.has(url)) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false && !url.startsWith('blob:')) {
      return;
    }

    const standby = this.getStandbyDeck();
    // Don't interrupt an outgoing crossfade on standby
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
  public crossfadeTo(nextTrack: Track, crossfadeSec = 3.0): void {
    this.isPlaying = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const outgoing = this.getActiveDeck();
    const incoming = this.getStandbyDeck();
    const now = ctx.currentTime;

    // Fade out outgoing deck over crossfadeSec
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

    // Prepare incoming deck at 0.0001 and fade in to 1.0 over crossfadeSec
    this.activeDeckId = incoming.id;
    const preloadedMatches =
      Boolean(nextTrack.audioUrl) &&
      incoming.preloadedUrl === nextTrack.audioUrl;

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

    this.startDeckPlayback(incoming, nextTrack, preloadedMatches);
    this.startSpatialOrbit();
  }

  private startDeckPlayback(
    deck: AudioDeck,
    track: Track,
    reusePreloaded = false
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    deck.track = track;
    deck.sessionId += 1;
    const sessionId = deck.sessionId;

    if (deck.synthFilter) {
      deck.synthFilter.frequency.setTargetAtTime(
        track.synthConfig.filterCutoff,
        ctx.currentTime,
        0.18
      );
    }

    const url = track.audioUrl?.trim();
    if (url && !this.failedUrls.has(url)) {
      this.tryPlayDeckUrl(deck, url, sessionId, reusePreloaded);
      return;
    }

    this.activateProceduralFallback(deck, sessionId);
  }

  private tryPlayDeckUrl(
    deck: AudioDeck,
    url: string,
    sessionId: number,
    reusePreloaded = false
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const isBlob = url.startsWith('blob:');
    if (
      !isBlob &&
      typeof navigator !== 'undefined' &&
      navigator.onLine === false
    ) {
      this.activateProceduralFallback(deck, sessionId);
      return;
    }

    const audio = this.ensureDeckAudioElement(ctx, deck);
    deck.usingFallback = false;
    deck.currentMediaUrl = url;

    if (!reusePreloaded || audio.src !== url) {
      // CRITICAL CORS RULE: Set crossOrigin="anonymous" BEFORE assigning audio.src
      audio.crossOrigin = 'anonymous';
      audio.src = url;
    }
    deck.preloadedUrl = null;
    audio.currentTime = 0;

    if (!isBlob) {
      deck.fallbackTimer = window.setTimeout(() => {
        if (
          deck.sessionId === sessionId &&
          this.isPlaying &&
          this.activeDeckId === deck.id &&
          !deck.usingFallback &&
          audio.readyState < 2
        ) {
          this.failedUrls.add(url);
          this.activateProceduralFallback(deck, sessionId);
        }
      }, 6500);
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: unknown) => {
        if (deck.sessionId !== sessionId || !this.isPlaying) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        if (!isBlob) {
          this.failedUrls.add(url);
        }
        this.activateProceduralFallback(deck, sessionId);
      });
    }
  }

  private activateProceduralFallback(deck: AudioDeck, sessionId: number): void {
    if (deck.sessionId !== sessionId || !this.isPlaying) return;
    if (deck.usingFallback && deck.stepTimer !== null) return;

    this.clearDeckTimers(deck);
    this.stopDeckMedia(deck);
    deck.usingFallback = true;

    const track = deck.track;
    const bpm = track?.bpm ?? 88;
    const synthConfig = track?.synthConfig ?? DEFAULT_FALLBACK_CONFIG;

    if (this.ctx && deck.synthFilter) {
      deck.synthFilter.frequency.setTargetAtTime(
        synthConfig.filterCutoff,
        this.ctx.currentTime,
        0.16
      );
    }

    const divisor = Math.max(2, synthConfig.pulseDivisor);
    const stepMs = (60 / bpm / divisor) * 1000;

    this.triggerSynthStep(deck, synthConfig);
    deck.stepTimer = window.setInterval(() => {
      if (this.isPlaying && deck.sessionId === sessionId) {
        const currentCfg = deck.track?.synthConfig ?? synthConfig;
        this.triggerSynthStep(deck, currentCfg);
      }
    }, stepMs);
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
    deck.usingFallback = false;
    deck.preloadedUrl = null;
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
    if (deck.stepTimer !== null) {
      window.clearInterval(deck.stepTimer);
      deck.stepTimer = null;
    }
    if (deck.fallbackTimer !== null) {
      window.clearTimeout(deck.fallbackTimer);
      deck.fallbackTimer = null;
    }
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
      !deck.usingFallback &&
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

  public getIsUsingFallback(): boolean {
    return this.getActiveDeck().usingFallback;
  }

  public getPlaybackTimeSec(): number | null {
    const deck = this.getActiveDeck();
    if (
      !deck.usingFallback &&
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

  public setOnDurationChange(cb: ((durationSec: number) => void) | null): void {
    this.onDurationCb = cb;
  }

  /**
   * Refreshes and returns the shared Uint8Array FFT bin buffer (zero allocations).
   */
  public getByteFrequencyData(): Uint8Array<ArrayBuffer> {
    if (
      this.analyser &&
      this.ctx &&
      this.ctx.state === 'running' &&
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

  private triggerSynthStep(
    deck: AudioDeck,
    config: Track['synthConfig']
  ): void {
    const ctx = this.ctx;
    const filter = deck.synthFilter;
    const deckGain = deck.gainNode;
    if (!ctx || !filter || !deckGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const { baseFreq, chordOffsets, waveform, subWaveform, textureType } =
      config;
    const step = deck.stepIndex;

    if (step % 4 === 0) {
      const chordSpan = Math.min(3, chordOffsets.length);
      for (let i = 0; i < chordSpan; i++) {
        const semitone = chordOffsets[(step / 4 + i) % chordOffsets.length];
        const freq = baseFreq * Math.pow(2, semitone / 12);

        const padOsc = ctx.createOscillator();
        const padGain = ctx.createGain();
        padOsc.type = waveform;
        padOsc.frequency.setValueAtTime(freq, now);
        padOsc.detune.setValueAtTime((i - 1) * 4.5, now);

        padGain.gain.setValueAtTime(0.0001, now);
        padGain.gain.exponentialRampToValueAtTime(0.075, now + 0.14);
        padGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

        padOsc.connect(padGain);
        padGain.connect(filter);
        padOsc.start(now);
        padOsc.stop(now + 1.3);
      }
    }

    const melodySemitone = chordOffsets[step % chordOffsets.length];
    const melodyFreq =
      baseFreq *
      Math.pow(2, melodySemitone / 12) *
      (textureType === 'arp' ? 1.5 : 1.0);

    const leadOsc = ctx.createOscillator();
    const leadGain = ctx.createGain();
    leadOsc.type = waveform;
    leadOsc.frequency.setValueAtTime(melodyFreq, now);

    const attack = textureType === 'arp' ? 0.018 : 0.07;
    const release = textureType === 'arp' ? 0.32 : 0.78;
    leadGain.gain.setValueAtTime(0.0001, now);
    leadGain.gain.exponentialRampToValueAtTime(0.14, now + attack);
    leadGain.gain.exponentialRampToValueAtTime(0.0001, now + attack + release);

    leadOsc.connect(leadGain);
    leadGain.connect(filter);
    leadOsc.start(now);
    leadOsc.stop(now + attack + release + 0.05);

    if (step % 2 === 0) {
      const octaveMul = step % 8 === 0 ? 0.375 : 0.5;
      const subFreq = Math.max(44, Math.min(96, baseFreq * octaveMul));

      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = subWaveform;
      subOsc.frequency.setValueAtTime(subFreq, now);

      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.exponentialRampToValueAtTime(0.24, now + 0.035);
      subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

      subOsc.connect(subGain);
      subGain.connect(deckGain);
      subOsc.start(now);
      subOsc.stop(now + 0.62);

      if (step % 4 === 0) {
        const kickOsc = ctx.createOscillator();
        const kickGain = ctx.createGain();
        kickOsc.type = 'sine';
        kickOsc.frequency.setValueAtTime(118, now);
        kickOsc.frequency.exponentialRampToValueAtTime(48, now + 0.11);

        kickGain.gain.setValueAtTime(0.0001, now);
        kickGain.gain.exponentialRampToValueAtTime(0.32, now + 0.012);
        kickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

        kickOsc.connect(kickGain);
        kickGain.connect(deckGain);
        kickOsc.start(now);
        kickOsc.stop(now + 0.28);
      }
    }

    const shouldPlayHat =
      step % 2 === 1 || (textureType === 'arp' && step % 4 === 2);
    if (shouldPlayHat && this.noiseBuffer) {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;

      const hatFilter = ctx.createBiquadFilter();
      hatFilter.type = 'highpass';
      hatFilter.frequency.setValueAtTime(
        textureType === 'rain' ? 5400 : 6800,
        now
      );
      hatFilter.Q.setValueAtTime(1.2, now);

      const hatGain = ctx.createGain();
      const hatPeak = textureType === 'arp' ? 0.09 : 0.06;
      const hatDecay = textureType === 'rain' ? 0.085 : 0.055;
      hatGain.gain.setValueAtTime(0.0001, now);
      hatGain.gain.exponentialRampToValueAtTime(hatPeak, now + 0.005);
      hatGain.gain.exponentialRampToValueAtTime(0.0001, now + hatDecay);

      noiseSrc.connect(hatFilter);
      hatFilter.connect(hatGain);
      hatGain.connect(deckGain);

      const offset = Math.random() * 0.5;
      noiseSrc.start(now, offset, hatDecay + 0.02);
      noiseSrc.stop(now + hatDecay + 0.02);
    }

    deck.stepIndex += 1;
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
