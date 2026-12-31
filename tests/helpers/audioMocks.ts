import { vi } from 'vitest';

export interface MockAudioElementRecord {
  src: string;
  crossOrigin: string;
  preload: string;
  loop: boolean;
  currentTime: number;
  duration: number;
  readyState: number;
  paused: boolean;
  ended: boolean;
  seekable: { length: number };
  buffered: { length: number; start: (i: number) => number; end: (i: number) => number };
  error: { message: string } | null;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  removeAttribute: ReturnType<typeof vi.fn>;
  addEventListener: (event: string, cb: () => void) => void;
  emit: (event: string) => void;
}

export interface MockAudioEnvironment {
  audioElements: MockAudioElementRecord[];
  gainNodes: Array<{
    gain: {
      value: number;
      cancelScheduledValues: ReturnType<typeof vi.fn>;
      setValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
  }>;
  analyserBins: Uint8Array;
  setAnalyserFftSize?: (sz: number) => void;
  setPlayBehavior: (fn: (el: MockAudioElementRecord) => Promise<void>) => void;
  getAnalyser: () => { fftSize: number; frequencyBinCount: number } | null;
  cleanup: () => void;
}

export function installMockAudioEnv(sampleRate = 48000): MockAudioEnvironment {
  const audioElements: MockAudioElementRecord[] = [];
  const gainNodes: MockAudioEnvironment['gainNodes'] = [];
  let analyserBins = new Uint8Array(512);
  let analyserRef: { fftSize: number; frequencyBinCount: number } | null = null;
  let customPlay: ((el: MockAudioElementRecord) => Promise<void>) | null = null;

  class FakeAudio {
    src = '';
    crossOrigin = '';
    preload = '';
    loop = false;
    currentTime = 0;
    duration = 180;
    readyState = 4;
    paused = true;
    ended = false;
    seekable = { length: 1 };
    buffered = { length: 1, start: () => 0, end: () => 60 };
    error = null;
    private listeners = new Map<string, Array<() => void>>();

    play = vi.fn(async () => {
      if (customPlay) {
        return customPlay(this as unknown as MockAudioElementRecord);
      }
      this.paused = false;
      this.emit('playing');
    });
    pause = vi.fn(() => {
      this.paused = true;
      this.emit('pause');
    });
    removeAttribute = vi.fn((attr: string) => {
      if (attr === 'src') this.src = '';
    });

    constructor() {
      audioElements.push(this as unknown as MockAudioElementRecord);
    }

    addEventListener(event: string, cb: () => void) {
      if (!this.listeners.has(event)) this.listeners.set(event, []);
      this.listeners.get(event)!.push(cb);
    }

    emit(event: string) {
      for (const cb of this.listeners.get(event) ?? []) {
        cb();
      }
    }
  }

  class FakeAudioContext {
    sampleRate = sampleRate;
    currentTime = 1.0;
    state: AudioContextState = 'running';
    destination = {};
    resume = vi.fn(async () => {
      this.state = 'running';
    });
    createGain() {
      const node = {
        gain: {
          value: 1,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn((v: number) => {
            node.gain.value = v;
          }),
          linearRampToValueAtTime: vi.fn((v: number) => {
            node.gain.value = v;
          }),
          setTargetAtTime: vi.fn((v: number) => {
            node.gain.value = v;
          }),
        },
        connect: vi.fn(),
      };
      gainNodes.push(node);
      return node;
    }
    createAnalyser() {
      let _fftSize = 2048;
      const obj = {
        get fftSize() {
          return _fftSize;
        },
        set fftSize(v: number) {
          _fftSize = v;
          const nextCount = Math.floor(v / 2);
          if (analyserBins.length !== nextCount) {
            const next = new Uint8Array(nextCount);
            next.set(analyserBins.subarray(0, Math.min(analyserBins.length, nextCount)));
            analyserBins = next;
          }
        },
        get frequencyBinCount() {
          return Math.floor(_fftSize / 2);
        },
        smoothingTimeConstant: 0.82,
        channelCount: 2,
        channelCountMode: 'explicit',
        connect: vi.fn(),
        getByteFrequencyData: (arr: Uint8Array) => {
          arr.set(analyserBins.subarray(0, arr.length));
        },
      };
      analyserRef = obj;
      return obj;
    }
    createStereoPanner() {
      return {
        pan: { value: 0, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
    createBiquadFilter() {
      return {
        type: 'peaking',
        frequency: { value: 0, setTargetAtTime: vi.fn() },
        Q: { value: 1 },
        gain: { value: 0, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
    createDelay() {
      return {
        delayTime: { value: 0, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
      };
    }
    createMediaElementSource() {
      return { connect: vi.fn() };
    }
  }

  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('window', {
    AudioContext: FakeAudioContext,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: vi.fn(() => 1),
    cancelAnimationFrame: vi.fn(),
  });
  vi.stubGlobal('navigator', { onLine: true });

  return {
    audioElements,
    gainNodes,
    get analyserBins() {
      return analyserBins;
    },
    setPlayBehavior(fn) {
      customPlay = fn;
    },
    getAnalyser: () => analyserRef,
    cleanup: () => {
      vi.unstubAllGlobals();
    },
  };
}
