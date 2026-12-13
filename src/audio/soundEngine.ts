import type { Track } from '../types/soniq';

/**
 * Pure Web Audio API synthesis & spatialization engine for SONIQ's live sandbox.
 * Generates real-time harmonic chords, rhythmic pulses, and FFT spectrum data
 * with zero external audio asset dependencies.
 */
class SoniqAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private panner: StereoPannerNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private filterNode: BiquadFilterNode | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(32));

  private stepTimer: number | null = null;
  private panRaf: number | null = null;
  private activeTrack: Track | null = null;
  private isPlaying = false;
  private spatialEnabled = true;
  private isMuted = false;
  private stepIndex = 0;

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
      masterGain.gain.value = this.isMuted ? 0 : 0.24;

      const filterNode = ctx.createBiquadFilter();
      filterNode.type = 'lowpass';
      filterNode.frequency.value = 1100;
      filterNode.Q.value = 1.2;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      const delayNode = ctx.createDelay(1.0);
      delayNode.delayTime.value = 0.28;

      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = this.spatialEnabled ? 0.34 : 0.08;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.82;
      this.freqBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      // Signal graph: filter -> panner -> masterGain -> analyser -> destination
      //                           \-> delay -> feedback -> delay -> masterGain
      filterNode.connect(panner);
      panner.connect(masterGain);
      panner.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayFeedback.connect(masterGain);

      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = masterGain;
      this.filterNode = filterNode;
      this.panner = panner;
      this.delayNode = delayNode;
      this.delayFeedback = delayFeedback;
      this.analyser = analyser;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public start(track: Track): void {
    this.activeTrack = track;
    this.isPlaying = true;
    const ctx = this.ensureContext();
    if (!ctx || !this.filterNode) return;

    this.filterNode.frequency.setTargetAtTime(
      track.synthConfig.filterCutoff,
      ctx.currentTime,
      0.18
    );

    this.clearTimers();

    const stepMs = (60 / track.bpm / track.synthConfig.pulseDivisor) * 1000;
    this.triggerStep(track);
    this.stepTimer = window.setInterval(() => {
      if (this.isPlaying && this.activeTrack) {
        this.triggerStep(this.activeTrack);
      }
    }, stepMs);

    this.startSpatialOrbit();
  }

  public stop(): void {
    this.isPlaying = false;
    this.clearTimers();
    if (this.panner && this.ctx) {
      this.panner.pan.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
  }

  public setSpatialEnabled(enabled: boolean): void {
    this.spatialEnabled = enabled;
    if (!this.ctx) return;
    if (this.delayFeedback) {
      this.delayFeedback.gain.setTargetAtTime(
        enabled ? 0.36 : 0.06,
        this.ctx.currentTime,
        0.15
      );
    }
    if (this.delayNode) {
      this.delayNode.delayTime.setTargetAtTime(
        enabled ? 0.31 : 0.12,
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
        muted ? 0 : 0.24,
        this.ctx.currentTime,
        0.08
      );
    }
  }

  public sampleSpectrum(
    outBins: number[],
    bpm: number,
    playing: boolean,
    elapsedTime: number
  ): number {
    const count = outBins.length;
    if (!playing) {
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const idle = 0.08 + 0.04 * Math.sin(elapsedTime * 1.4 + i * 0.45);
        outBins[i] = idle;
        sum += idle;
      }
      return sum / count;
    }

    let hasAudioEnergy = false;
    if (this.analyser && this.ctx && this.ctx.state === 'running' && !this.isMuted) {
      this.analyser.getByteFrequencyData(this.freqBuffer);
      for (let i = 0; i < this.freqBuffer.length; i++) {
        if (this.freqBuffer[i] > 4) {
          hasAudioEnergy = true;
          break;
        }
      }
    }

    const beatFreq = bpm / 60;
    const beatPulse = Math.pow(0.5 + 0.5 * Math.sin(elapsedTime * Math.PI * 2 * beatFreq), 2);
    let sum = 0;

    for (let i = 0; i < count; i++) {
      const normalizedIdx = i / Math.max(1, count - 1);
      const harmonic =
        0.38 * Math.abs(Math.sin(elapsedTime * 3.1 + i * 0.52)) +
        0.27 * Math.abs(Math.cos(elapsedTime * 1.9 - i * 0.31)) +
        0.35 * beatPulse * (1 - normalizedIdx * 0.55);

      let value = harmonic;
      if (hasAudioEnergy) {
        const binIndex = Math.min(
          this.freqBuffer.length - 1,
          Math.floor(normalizedIdx * (this.freqBuffer.length * 0.75))
        );
        const liveFft = this.freqBuffer[binIndex] / 255;
        value = liveFft * 0.72 + harmonic * 0.28;
      }

      const clamped = Math.max(0.08, Math.min(1, value));
      outBins[i] = clamped;
      sum += clamped;
    }

    return sum / count;
  }

  private triggerStep(track: Track): void {
    const ctx = this.ctx;
    const filter = this.filterNode;
    if (!ctx || !filter || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const { baseFreq, chordOffsets, waveform, subWaveform, textureType } =
      track.synthConfig;

    const semitone = chordOffsets[this.stepIndex % chordOffsets.length];
    const octaveShift = this.stepIndex % 8 === 0 ? 0.5 : 1;
    const noteFreq = baseFreq * Math.pow(2, semitone / 12) * (textureType === 'arp' ? 1.5 : 1);

    // Melodic voice
    const osc = ctx.createOscillator();
    const noteGain = ctx.createGain();
    osc.type = waveform;
    osc.frequency.setValueAtTime(noteFreq, now);

    const attack = textureType === 'arp' ? 0.02 : 0.08;
    const release = textureType === 'arp' ? 0.34 : 0.85;
    noteGain.gain.setValueAtTime(0.0001, now);
    noteGain.gain.exponentialRampToValueAtTime(0.22, now + attack);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + attack + release);

    osc.connect(noteGain);
    noteGain.connect(filter);
    osc.start(now);
    osc.stop(now + attack + release + 0.04);

    // Warm sub bass pulse on downbeats
    if (this.stepIndex % 2 === 0) {
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = subWaveform;
      subOsc.frequency.setValueAtTime(baseFreq * octaveShift * 0.5, now);

      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.exponentialRampToValueAtTime(0.28, now + 0.04);
      subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

      subOsc.connect(subGain);
      subGain.connect(filter);
      subOsc.start(now);
      subOsc.stop(now + 0.68);
    }

    this.stepIndex += 1;
  }

  private startSpatialOrbit(): void {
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

  private clearTimers(): void {
    if (this.stepTimer !== null) {
      window.clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    if (this.panRaf !== null) {
      window.cancelAnimationFrame(this.panRaf);
      this.panRaf = null;
    }
  }
}

export const soundEngine = new SoniqAudioEngine();
