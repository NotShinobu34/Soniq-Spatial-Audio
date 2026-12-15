import type { Track } from '../types/soniq';

export interface FrequencyBands {
  bass: number;
  mid: number;
  treble: number;
  energy: number;
}

export interface EqSettings {
  lowDb: number;
  midDb: number;
  highDb: number;
}

const DEFAULT_FALLBACK_CONFIG: Track['synthConfig'] = {
  baseFreq: 174.61,
  chordOffsets: [0, 3, 7, 10, 14],
  pulseDivisor: 2,
  filterCutoff: 1100,
  waveform: 'triangle',
  subWaveform: 'sine',
  textureType: 'vinyl',
};

/**
 * Singleton Web Audio spatial & spectral analysis engine for SONIQ.
 *
 * Manages a single AudioContext, stereo AnalyserNode (fftSize = 256), and GainNode.
 * Supports external .mp3/.wav playback via MediaElementAudioSourceNode with
 * automatic fallback to a procedural Web Audio synthesizer (ambient chords,
 * sub-bass kick pulse, and filtered-noise hi-hat groove).
 */
export class SpatialAudioEngine {
  private static instance: SpatialAudioEngine | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private panner: StereoPannerNode | null = null;
  private lowEq: BiquadFilterNode | null = null;
  private midEq: BiquadFilterNode | null = null;
  private highEq: BiquadFilterNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private synthFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private eqSettings: EqSettings = { lowDb: 0, midDb: 0, highDb: 0 };

  private audioEl: HTMLAudioElement | null = null;
  private currentMediaUrl: string | null = null;
  private readonly failedUrls = new Set<string>();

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

  private stepTimer: number | null = null;
  private mediaFallbackTimer: number | null = null;
  private panRaf: number | null = null;
  private activeTrack: Track | null = null;
  private isPlaying = false;
  private usingFallback = false;
  private spatialEnabled = true;
  private isMuted = false;
  private volume = 0.28;
  private stepIndex = 0;
  private playSessionId = 0;
  private onEndedCb: (() => void) | null = null;
  private onDurationCb: ((durationSec: number) => void) | null = null;

  private constructor() {}

  public static getInstance(): SpatialAudioEngine {
    if (!SpatialAudioEngine.instance) {
      SpatialAudioEngine.instance = new SpatialAudioEngine();
    }
    return SpatialAudioEngine.instance;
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

      const synthFilter = ctx.createBiquadFilter();
      synthFilter.type = 'lowpass';
      synthFilter.frequency.value = 1100;
      synthFilter.Q.value = 1.1;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      const lowEq = ctx.createBiquadFilter();
      lowEq.type = 'lowshelf';
      lowEq.frequency.value = 85;
      lowEq.gain.value = this.eqSettings.lowDb;

      const midEq = ctx.createBiquadFilter();
      midEq.type = 'peaking';
      midEq.frequency.value = 1000;
      midEq.Q.value = 0.9;
      midEq.gain.value = this.eqSettings.midDb;

      const highEq = ctx.createBiquadFilter();
      highEq.type = 'highshelf';
      highEq.frequency.value = 7500;
      highEq.gain.value = this.eqSettings.highDb;

      const delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = this.spatialEnabled ? 0.29 : 0.12;

      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = this.spatialEnabled ? 0.34 : 0.06;

      // Stereo signal graph:
      // sources -> panner -> 3-band EQ -> masterGain -> stereo analyser -> destination
      //                \-> delay -> feedback -> delay -> lowEq
      synthFilter.connect(panner);
      panner.connect(lowEq);
      panner.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayFeedback.connect(lowEq);

      lowEq.connect(midEq);
      midEq.connect(highEq);
      highEq.connect(masterGain);

      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.analyser = analyser;
      this.synthFilter = synthFilter;
      this.panner = panner;
      this.lowEq = lowEq;
      this.midEq = midEq;
      this.highEq = highEq;
      this.delayNode = delayNode;
      this.delayFeedback = delayFeedback;
      this.noiseBuffer = this.createNoiseBuffer(ctx);
      this.computeBandBins(ctx.sampleRate, analyser.fftSize, analyser.frequencyBinCount);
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
    // Bin 0 spans [0, 0.5*binHz], bin 1 spans [0.5*binHz, 1.5*binHz]
    // With fftSize=256 @ 48kHz, binHz = 187.5 Hz, so 20-140 Hz maps to bins 0..1
    this.bassEndBin = Math.min(binCount - 1, Math.max(1, Math.floor(140 / binHz) + 1));
    this.midStartBin = Math.min(binCount - 1, Math.max(1, Math.floor(140 / binHz)));
    this.midEndBin = Math.min(
      binCount - 1,
      Math.max(this.midStartBin, Math.floor(2000 / binHz))
    );
    this.trebleStartBin = Math.min(
      binCount - 1,
      Math.max(this.midEndBin + 1, Math.ceil(2000 / binHz))
    );
    // Focus treble energy on audible harmonic air (2 kHz - 13 kHz) so 128-bin average stays responsive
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

  private ensureMediaElement(ctx: AudioContext): HTMLAudioElement {
    if (!this.audioEl) {
      const audio = new Audio();
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.loop = false;

      const mediaSource = ctx.createMediaElementSource(audio);
      if (this.panner) {
        mediaSource.connect(this.panner);
      } else if (this.masterGain) {
        mediaSource.connect(this.masterGain);
      }

      const clearFallbackTimer = () => {
        if (this.mediaFallbackTimer !== null) {
          window.clearTimeout(this.mediaFallbackTimer);
          this.mediaFallbackTimer = null;
        }
      };

      audio.addEventListener('canplay', clearFallbackTimer);
      audio.addEventListener('playing', clearFallbackTimer);
      audio.addEventListener('loadedmetadata', () => {
        if (
          this.currentMediaUrl &&
          Number.isFinite(audio.duration) &&
          audio.duration > 1 &&
          this.onDurationCb
        ) {
          this.onDurationCb(audio.duration);
        }
      });
      audio.addEventListener('ended', () => {
        if (this.isPlaying && !this.usingFallback && this.onEndedCb) {
          this.onEndedCb();
        }
      });

      audio.addEventListener('error', () => {
        clearFallbackTimer();
        const failedUrl = this.currentMediaUrl;
        if (!failedUrl || !this.isPlaying) return;
        if (!failedUrl.startsWith('blob:')) {
          this.failedUrls.add(failedUrl);
        }
        this.activateProceduralFallback(this.playSessionId);
      });

      this.audioEl = audio;
    }
    return this.audioEl;
  }

  public start(track: Track): void {
    this.activeTrack = track;
    this.isPlaying = true;
    this.playSessionId += 1;
    const sessionId = this.playSessionId;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.clearPlaybackTimers();
    this.stopMediaElement();

    if (this.synthFilter) {
      this.synthFilter.frequency.setTargetAtTime(
        track.synthConfig.filterCutoff,
        ctx.currentTime,
        0.18
      );
    }

    this.startSpatialOrbit();

    const url = track.audioUrl?.trim();
    if (url && !this.failedUrls.has(url)) {
      this.tryPlayMediaUrl(url, sessionId);
      return;
    }

    this.activateProceduralFallback(sessionId);
  }

  public playUrl(url: string, fallbackTrack?: Track): void {
    const trimmed = url.trim();
    if (!trimmed) return;

    if (fallbackTrack) {
      this.activeTrack = fallbackTrack;
    }
    this.isPlaying = true;
    this.playSessionId += 1;
    const sessionId = this.playSessionId;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.clearPlaybackTimers();
    this.stopMediaElement();
    this.startSpatialOrbit();

    if (this.failedUrls.has(trimmed)) {
      this.activateProceduralFallback(sessionId);
      return;
    }

    this.tryPlayMediaUrl(trimmed, sessionId);
  }

  private tryPlayMediaUrl(url: string, sessionId: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const isBlob = url.startsWith('blob:');
    if (!isBlob && typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.activateProceduralFallback(sessionId);
      return;
    }

    const audio = this.ensureMediaElement(ctx);
    this.usingFallback = false;
    this.currentMediaUrl = url;

    // CRITICAL CORS RULE: Set crossOrigin="anonymous" BEFORE assigning audio.src
    audio.crossOrigin = 'anonymous';
    audio.src = url;
    audio.currentTime = 0;

    // Watchdog in case a remote stream stalls or fails silently
    if (!isBlob) {
      this.mediaFallbackTimer = window.setTimeout(() => {
        if (
          this.playSessionId === sessionId &&
          this.isPlaying &&
          !this.usingFallback &&
          audio.readyState < 2
        ) {
          this.failedUrls.add(url);
          this.activateProceduralFallback(sessionId);
        }
      }, 6500);
    }

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch((err: unknown) => {
        if (this.playSessionId !== sessionId || !this.isPlaying) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        if (!isBlob) {
          this.failedUrls.add(url);
        }
        this.activateProceduralFallback(sessionId);
      });
    }
  }

  private activateProceduralFallback(sessionId: number): void {
    if (this.playSessionId !== sessionId || !this.isPlaying) return;
    if (this.usingFallback && this.stepTimer !== null) return;

    this.clearPlaybackTimers();
    this.stopMediaElement();
    this.usingFallback = true;

    const track = this.activeTrack;
    const bpm = track?.bpm ?? 88;
    const synthConfig = track?.synthConfig ?? DEFAULT_FALLBACK_CONFIG;

    if (this.ctx && this.synthFilter) {
      this.synthFilter.frequency.setTargetAtTime(
        synthConfig.filterCutoff,
        this.ctx.currentTime,
        0.16
      );
    }

    const divisor = Math.max(2, synthConfig.pulseDivisor);
    const stepMs = (60 / bpm / divisor) * 1000;

    this.triggerSynthStep(synthConfig);
    this.stepTimer = window.setInterval(() => {
      if (this.isPlaying && this.playSessionId === sessionId) {
        const currentCfg = this.activeTrack?.synthConfig ?? synthConfig;
        this.triggerSynthStep(currentCfg);
      }
    }, stepMs);
  }

  public stop(): void {
    this.isPlaying = false;
    this.usingFallback = false;
    this.playSessionId += 1;
    this.clearPlaybackTimers();
    this.clearOrbitRaf();
    this.stopMediaElement();

    if (this.panner && this.ctx) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
  }

  public seek(seconds: number): void {
    if (
      this.audioEl &&
      this.currentMediaUrl &&
      !this.usingFallback &&
      Number.isFinite(this.audioEl.duration)
    ) {
      this.audioEl.currentTime = Math.max(
        0,
        Math.min(seconds, this.audioEl.duration)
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
      lowDb: clampDb(next.lowDb),
      midDb: clampDb(next.midDb),
      highDb: clampDb(next.highDb),
    };
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.lowEq) {
      this.lowEq.gain.setTargetAtTime(this.eqSettings.lowDb, now, 0.05);
    }
    if (this.midEq) {
      this.midEq.gain.setTargetAtTime(this.eqSettings.midDb, now, 0.05);
    }
    if (this.highEq) {
      this.highEq.gain.setTargetAtTime(this.eqSettings.highDb, now, 0.05);
    }
  }

  public getIsUsingFallback(): boolean {
    return this.usingFallback;
  }

  public getPlaybackTimeSec(): number | null {
    if (
      !this.usingFallback &&
      this.audioEl &&
      this.currentMediaUrl &&
      !this.audioEl.paused &&
      Number.isFinite(this.audioEl.currentTime)
    ) {
      return this.audioEl.currentTime;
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
    if (this.analyser && this.ctx && this.ctx.state === 'running' && !this.isMuted) {
      this.analyser.getByteFrequencyData(this.dataArray);
    } else {
      this.dataArray.fill(0);
    }
    return this.dataArray;
  }

  /**
   * Zero-allocation frequency band extraction from the stereo AnalyserNode.
   * Returns normalized 0.0-1.0 values for bass (20-140 Hz), mid (140-2000 Hz),
   * treble (2000+ Hz), and overall spectral energy.
   */
  public getFrequencyBands(): FrequencyBands {
    const data = this.getByteFrequencyData();
    const len = data.length;

    if (!this.analyser || !this.ctx || this.ctx.state !== 'running' || this.isMuted) {
      this.bands.bass = 0;
      this.bands.mid = 0;
      this.bands.treble = 0;
      this.bands.energy = 0;
      return this.bands;
    }

    // Bass: 20 - 140 Hz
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

    // Mid: 140 - 2000 Hz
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

    // Treble: 2000+ Hz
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

  private triggerSynthStep(config: Track['synthConfig']): void {
    const ctx = this.ctx;
    const filter = this.synthFilter;
    const panner = this.panner;
    if (!ctx || !filter || !panner || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const { baseFreq, chordOffsets, waveform, subWaveform, textureType } = config;
    const step = this.stepIndex;

    // 1. Warm ambient chord pad on downbeats (140-2000 Hz harmonic body)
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

    // 2. Melodic voice / arpeggio motif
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

    // 3. Sub-bass pulse & kick thump (20-140 Hz)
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
      subGain.connect(panner);
      subOsc.start(now);
      subOsc.stop(now + 0.62);

      // Punchy kick transient on primary downbeats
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
        kickGain.connect(panner);
        kickOsc.start(now);
        kickOsc.stop(now + 0.28);
      }
    }

    // 4. Gentle hi-hat groove with highpass-filtered noise (2000+ Hz)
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
      hatGain.connect(panner);

      const offset = Math.random() * 0.5;
      noiseSrc.start(now, offset, hatDecay + 0.02);
      noiseSrc.stop(now + hatDecay + 0.02);
    }

    this.stepIndex += 1;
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

  private stopMediaElement(): void {
    this.currentMediaUrl = null;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
    }
  }

  private clearPlaybackTimers(): void {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    if (this.mediaFallbackTimer !== null) {
      window.clearTimeout(this.mediaFallbackTimer);
      this.mediaFallbackTimer = null;
    }
  }

  private clearOrbitRaf(): void {
    if (this.panRaf !== null) {
      window.cancelAnimationFrame(this.panRaf);
      this.panRaf = null;
    }
  }
}

export const audioEngine = SpatialAudioEngine.getInstance();
