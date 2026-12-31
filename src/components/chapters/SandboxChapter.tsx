import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import {
  AudioLines,
  BarChart3,
  Headphones,
  ListMusic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Wand2,
  Waves,
} from 'lucide-react';
import { motion } from 'motion/react';
import { MOOD_PROMPTS } from '../../data/tracks';
import {
  AUDIO_PRESETS,
  audioEngine,
  type AudioPresetId,
  type SpatialPosition,
} from '../../lib/audioEngine';
import { getActivePlaybackTimeSec } from '../../lib/playbackClock';
import type { MoodPromptId, Track, TrackId } from '../../types/soniq';
import { MaskedReveal } from '../ui/MaskedReveal';
import { SpatialStagePad } from '../ui/SpatialStagePad';
import { SpotlightCard } from '../ui/SpotlightCard';

interface SandboxChapterProps {
  tracks: Track[];
  activeTrack: Track | null;
  canPlay: boolean;
  isPlaying: boolean;
  demoMode: 'off' | 'playing' | 'paused';
  activePreset: AudioPresetId | null;
  spatialPos: SpatialPosition;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  spatialEnabled: boolean;
  isMuted: boolean;
  volume: number;
  selectedMoodId: MoodPromptId;
  onSelectTrack: (id: TrackId, autoplay?: boolean) => void;
  onTogglePlay: () => void;
  onToggleDemoSynth: () => void;
  onStopPlayback: () => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (nextSec: number) => void;
  onToggleSpatial: () => void;
  onSelectPreset: (presetId: AudioPresetId) => void;
  onChangeSpatialPos: (next: SpatialPosition) => void;
  onResetSpatialPos: () => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onSelectMood: (moodId: MoodPromptId) => void;
  reducedMotion: boolean;
}

type VisualizerMode = 'spectrum' | 'waveform';

const PRESET_ORDER: AudioPresetId[] = [
  'immersive',
  'studio',
  'ambient',
  'cinema',
];

function formatTimecode(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const BAR_COUNT = 28;
const BAR_BIN_INDICES = Array.from({ length: BAR_COUNT }, (_, i) =>
  i < 4
    ? i
    : Math.min(
        64,
        4 + Math.floor(Math.pow((i - 4) / (BAR_COUNT - 5), 1.35) * 60)
      )
);

export function SandboxChapter({
  tracks,
  activeTrack,
  canPlay,
  isPlaying,
  demoMode,
  activePreset,
  spatialPos,
  playbackTimeRef,
  seekVersion,
  spatialEnabled,
  isMuted,
  volume,
  selectedMoodId,
  onSelectTrack,
  onTogglePlay,
  onToggleDemoSynth,
  onStopPlayback,
  onStepTrack,
  onScrub,
  onToggleSpatial,
  onSelectPreset,
  onChangeSpatialPos,
  onResetSpatialPos,
  onChangeVolume,
  onToggleMute,
  onSelectMood,
  reducedMotion,
}: SandboxChapterProps) {
  const [customPrompt, setCustomPrompt] = useState('');
  const [vizMode, setVizMode] = useState<VisualizerMode>('spectrum');
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [statusLabel, setStatusLabel] = useState<string>('STANDBY');

  const barRefs = useRef<(HTMLDivElement | null)[]>([]);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const spectrumBinsRef = useRef<number[]>(new Array(BAR_COUNT).fill(0.06));
  const scrubberRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const isScrubbingRef = useRef(false);
  const dragPreviewSecRef = useRef(0);
  const lastSecondRef = useRef(-1);

  const isDemoActive = demoMode !== 'off';
  const isDemoPlaying = demoMode === 'playing';
  const effectivelyPlaying = isDemoPlaying || isPlaying;

  const activeMood = useMemo(
    () => MOOD_PROMPTS.find((m) => m.id === selectedMoodId) ?? MOOD_PROMPTS[0],
    [selectedMoodId]
  );

  // Keep status label transparent & accurate
  useEffect(() => {
    if (isDemoPlaying) {
      setStatusLabel(
        spatialEnabled ? 'DEMO SYNTH · SPATIAL ON' : 'DEMO SYNTH · STEREO'
      );
    } else if (demoMode === 'paused') {
      setStatusLabel('DEMO SYNTH · PAUSED');
    } else if (isPlaying) {
      setStatusLabel(
        spatialEnabled ? 'LIVE AUDIO · SPATIAL FFT' : 'LIVE AUDIO · STEREO FFT'
      );
    } else if (activeTrack) {
      setStatusLabel('PAUSED — READY');
    } else {
      setStatusLabel('STANDBY — PRESS PLAY OR DEMO');
    }
  }, [activeTrack, demoMode, isDemoPlaying, isPlaying, spatialEnabled]);

  useEffect(() => {
    if (!spatialEnabled && autoOrbit) {
      setAutoOrbit(false);
      audioEngine.setSpatialAutoOrbit(false);
    }
  }, [autoOrbit, spatialEnabled]);

  // 60fps real-time frequency visualizer OR real time-domain waveform
  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      if (vizMode === 'spectrum') {
        const fftBins = audioEngine.getByteFrequencyData();
        const audible = effectivelyPlaying && !isMuted;

        for (let i = 0; i < BAR_COUNT; i++) {
          const el = barRefs.current[i];
          if (!el) continue;

          const binIdx = BAR_BIN_INDICES[i];
          const liveLevel =
            audible && binIdx < fftBins.length ? fftBins[binIdx] / 255 : 0;

          // Honest display: flat baseline when no audio is actively playing
          const target = audible ? Math.max(0.05, Math.min(1, liveLevel)) : 0.05;
          const prev = spectrumBinsRef.current[i];
          const next = reducedMotion
            ? target
            : prev + (target - prev) * (target > prev ? 0.55 : 0.28);
          spectrumBinsRef.current[i] = next;
          el.style.transform = `scaleY(${next.toFixed(3)})`;
        }
      } else {
        const canvas = waveformCanvasRef.current;
        if (canvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const width = canvas.clientWidth;
          const height = canvas.clientHeight;
          if (width > 0 && height > 0) {
            if (
              canvas.width !== Math.round(width * dpr) ||
              canvas.height !== Math.round(height * dpr)
            ) {
              canvas.width = Math.round(width * dpr);
              canvas.height = Math.round(height * dpr);
            }
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
              ctx.clearRect(0, 0, width, height);

              const data = audioEngine.getByteTimeDomainData();
              const midY = height / 2;

              // Subtle center reference line
              ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(0, midY);
              ctx.lineTo(width, midY);
              ctx.stroke();

              // Gradient waveform stroke
              const grad = ctx.createLinearGradient(0, 0, width, 0);
              grad.addColorStop(0, '#10b981');
              grad.addColorStop(0.5, '#06b6d4');
              grad.addColorStop(1, '#8b5cf6');

              ctx.strokeStyle = grad;
              ctx.lineWidth = 2.2;
              ctx.lineJoin = 'round';
              ctx.lineCap = 'round';
              ctx.beginPath();

              const sliceWidth = width / Math.max(1, data.length - 1);
              for (let i = 0; i < data.length; i++) {
                const v = (data[i] - 128) / 128;
                const y = midY + v * (height * 0.42);
                const x = i * sliceWidth;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.stroke();
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [effectivelyPlaying, isMuted, reducedMotion, vizMode]);

  const handleToggleDemoSynth = onToggleDemoSynth;

  const handlePlayPausePrimary = useCallback(() => {
    if (isDemoActive) {
      handleToggleDemoSynth();
      return;
    }
    if (!activeTrack && !canPlay) {
      handleToggleDemoSynth();
      return;
    }
    onTogglePlay();
  }, [activeTrack, canPlay, handleToggleDemoSynth, isDemoActive, onTogglePlay]);

  const handleStop = useCallback(() => {
    onStopPlayback();
    playbackTimeRef.current = 0;
    lastSecondRef.current = -1;
    if (elapsedRef.current) elapsedRef.current.textContent = '00:00';
    if (scrubberRef.current) {
      scrubberRef.current.value = '0';
      scrubberRef.current.style.background =
        'linear-gradient(90deg, var(--accent-emerald) 0%, var(--border-strong) 0%)';
    }
    setStatusLabel('STOPPED');
  }, [onStopPlayback, playbackTimeRef]);

  const handleApplyPreset = useCallback(
    (presetId: AudioPresetId) => {
      onSelectPreset(presetId);
    },
    [onSelectPreset]
  );

  const handleSpatialPositionChange = useCallback(
    (next: SpatialPosition) => {
      if (autoOrbit) {
        setAutoOrbit(false);
        audioEngine.setSpatialAutoOrbit(false);
      }
      onChangeSpatialPos(next);
    },
    [autoOrbit, onChangeSpatialPos]
  );

  const handleResetSpatialPosition = useCallback(() => {
    setAutoOrbit(false);
    audioEngine.setSpatialAutoOrbit(false);
    onResetSpatialPos();
  }, [onResetSpatialPos]);

  const handleToggleAutoOrbit = useCallback(() => {
    setAutoOrbit((prev) => {
      const next = !prev;
      audioEngine.setSpatialAutoOrbit(next);
      return next;
    });
  }, []);

  const handleCustomPromptSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = customPrompt.trim().toLowerCase();
    if (!q) return;

    if (
      q.includes('cyber') ||
      q.includes('neon') ||
      q.includes('fast') ||
      q.includes('drive') ||
      q.includes('synth')
    ) {
      onSelectMood('kinetic-drive');
    } else if (
      q.includes('rain') ||
      q.includes('acoustic') ||
      q.includes('warm') ||
      q.includes('calm')
    ) {
      onSelectMood('analog-warmth');
    } else if (
      q.includes('space') ||
      q.includes('3d') ||
      q.includes('orbit') ||
      q.includes('float')
    ) {
      onSelectMood('spatial-drift');
    } else {
      onSelectMood('deep-focus');
    }
  };

  const displayTrack = activeTrack ?? tracks[0];
  const displayDurationSec = isDemoActive
    ? audioEngine.getDemoSynthDurationSec()
    : Math.max(1, displayTrack.durationSec);

  const handleScrubUnified = useCallback(
    (nextSec: number) => {
      if (isDemoActive) {
        audioEngine.seekDemoSynth(nextSec);
        playbackTimeRef.current = nextSec;
      } else {
        onScrub(nextSec);
      }
    },
    [isDemoActive, onScrub, playbackTimeRef]
  );

  // Drive sandbox timeline scrubber + timecode via requestAnimationFrame refs
  useEffect(() => {
    const syncDom = (sec: number) => {
      const hasTimeline = isDemoActive || Boolean(activeTrack);
      const clamped = hasTimeline
        ? Math.max(0, Math.min(sec, displayDurationSec))
        : 0;
      const whole = Math.floor(clamped);
      const pct = hasTimeline
        ? Math.min(100, Math.max(0, (clamped / displayDurationSec) * 100))
        : 0;

      if (elapsedRef.current && lastSecondRef.current !== whole) {
        lastSecondRef.current = whole;
        elapsedRef.current.textContent = formatTimecode(clamped);
      }
      if (scrubberRef.current) {
        scrubberRef.current.style.background = `linear-gradient(90deg, var(--accent-emerald) ${pct.toFixed(
          2
        )}%, var(--border-strong) ${pct.toFixed(2)}%)`;
        if (!isScrubbingRef.current) {
          scrubberRef.current.value = String(whole);
        }
      }
    };

    lastSecondRef.current = -1;
    const initialSec = isDemoActive
      ? audioEngine.getDemoSynthTimeSec()
      : playbackTimeRef.current;
    syncDom(initialSec);

    if (!effectivelyPlaying) return;

    let rafId = 0;
    const tick = () => {
      const t = isDemoActive
        ? audioEngine.getDemoSynthTimeSec()
        : getActivePlaybackTimeSec(activeTrack, playbackTimeRef.current);
      syncDom(t);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeTrack,
    displayDurationSec,
    effectivelyPlaying,
    isDemoActive,
    playbackTimeRef,
    seekVersion,
  ]);

  const effectiveVolumePct = Math.round((isMuted ? 0 : volume) * 100);

  return (
    <section
      id="chapter-sandbox"
      aria-label="Interactive Live Spatial Audio Sandbox"
      className="relative min-h-[100dvh] flex items-center py-20 sm:py-28"
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 space-y-9">
        {/* Centered Chapter Header */}
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full soniq-glass">
            <span
              className={`size-2 rounded-full ${
                effectivelyPlaying
                  ? 'animate-pulse motion-reduce:animate-none'
                  : ''
              }`}
              style={{
                backgroundColor: isDemoPlaying
                  ? 'var(--accent-cyan)'
                  : 'var(--accent-emerald)',
              }}
              aria-hidden="true"
            />
            <span
              className="text-xs font-mono-tabular uppercase tracking-widest"
              style={{
                color: isDemoPlaying
                  ? 'var(--accent-cyan-text)'
                  : 'var(--accent-emerald-text)',
              }}
            >
              Chapter 03 · Live Audio Sandbox
            </span>
          </div>

          <MaskedReveal reducedMotion={reducedMotion}>
            <h2 className="font-display font-bold tracking-[-0.03em] leading-[1.06] text-3xl sm:text-4xl lg:text-5xl text-balance">
              Command the Soundstage in Real Time
            </h2>
          </MaskedReveal>

          <p
            className="text-sm sm:text-base leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Play a live track or launch the clearly labeled Web Audio demo synth
            to test real-time FFT visuals, presets, and 2D spatial positioning.
          </p>
        </div>

        {/* Main Frosted Glass Player Shell */}
        <SpotlightCard elevated className="p-4 sm:p-7 lg:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-8 items-start">
            {/* Left / Primary Deck: Now Playing + Visualizer + Transport + Presets + Spatial Pad */}
            <div className="lg:col-span-7 space-y-5">
              {/* Track Metadata Header */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-tabular text-[10px] sm:text-[11px] uppercase px-2.5 py-0.5 rounded-full border font-medium"
                      style={{
                        borderColor: isDemoActive
                          ? 'rgba(6, 182, 212, 0.4)'
                          : 'rgba(16, 185, 129, 0.35)',
                        backgroundColor: isDemoActive
                          ? 'rgba(6, 182, 212, 0.12)'
                          : 'rgba(16, 185, 129, 0.12)',
                        color: isDemoActive
                          ? 'var(--accent-cyan-text)'
                          : 'var(--accent-emerald-text)',
                      }}
                    >
                      {isDemoActive
                        ? 'DEMO MODE · WEB AUDIO SYNTH'
                        : displayTrack.bitrate}
                    </span>
                    {!isDemoActive && (
                      <span
                        className="font-mono-tabular text-[10px] sm:text-[11px] uppercase px-2.5 py-0.5 rounded-full border"
                        style={{
                          borderColor: 'var(--border-hairline)',
                          backgroundColor: 'var(--bg-pill)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {displayTrack.bpm} BPM · {displayTrack.keySignature}
                      </span>
                    )}
                  </div>

                  <h3 className="font-display font-bold text-xl sm:text-3xl tracking-tight truncate">
                    {isDemoActive
                      ? 'Ambient Spatial Demo Synth'
                      : activeTrack
                        ? activeTrack.title
                        : 'Ready to Stream'}
                  </h3>
                  <p
                    className="text-xs sm:text-sm"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {isDemoActive
                      ? 'Synthesized chord pad routed through live Web Audio panner, EQ & FFT analyser'
                      : activeTrack
                        ? `${activeTrack.artist} · ${activeTrack.spatialProfile}`
                        : 'Choose a track, import local audio in Web Player, or click Demo Synth'}
                  </p>
                </div>

                {/* Spatial 3D Toggle */}
                <button
                  type="button"
                  onClick={onToggleSpatial}
                  aria-pressed={spatialEnabled}
                  className="focus-ring h-10 sm:h-11 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-2 transition-all duration-200 cursor-pointer shrink-0"
                  style={{
                    backgroundColor: spatialEnabled
                      ? 'rgba(16, 185, 129, 0.15)'
                      : 'var(--bg-pill)',
                    borderColor: spatialEnabled
                      ? 'rgba(16, 185, 129, 0.48)'
                      : 'var(--border-hairline)',
                    color: spatialEnabled
                      ? 'var(--accent-emerald-text)'
                      : 'var(--text-secondary)',
                  }}
                >
                  <Headphones className="size-4" aria-hidden="true" />
                  <span className="whitespace-nowrap">
                    Spatial: {spatialEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>

              {/* Audio Presets: Immersive, Studio, Ambient, Cinema */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Acoustic Presets
                  </span>
                  <span
                    className="font-mono-tabular text-[11px] truncate"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {activePreset
                      ? AUDIO_PRESETS[activePreset].description
                      : 'Custom EQ & stage'}
                  </span>
                </div>
                <div
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2"
                  role="group"
                  aria-label="Audio presets"
                >
                  {PRESET_ORDER.map((id) => {
                    const preset = AUDIO_PRESETS[id];
                    const active = activePreset === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleApplyPreset(id)}
                        aria-pressed={active}
                        className="focus-ring min-h-[42px] px-3 rounded-xl text-xs font-medium border transition-all duration-200 cursor-pointer"
                        style={{
                          background: active
                            ? 'linear-gradient(135deg, rgba(16,185,129,0.18), rgba(6,182,212,0.14), rgba(139,92,246,0.16))'
                            : 'var(--bg-pill)',
                          borderColor: active
                            ? 'rgba(16, 185, 129, 0.5)'
                            : 'var(--border-hairline)',
                          color: active
                            ? 'var(--text-primary)'
                            : 'var(--text-secondary)',
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Real-Time Spectrum / Waveform Visualizer */}
              <div
                className="rounded-2xl p-4 border"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setVizMode('spectrum')}
                      aria-pressed={vizMode === 'spectrum'}
                      className="focus-ring h-8 px-2.5 rounded-full text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        backgroundColor:
                          vizMode === 'spectrum'
                            ? 'rgba(16, 185, 129, 0.16)'
                            : 'transparent',
                        borderColor:
                          vizMode === 'spectrum'
                            ? 'rgba(16, 185, 129, 0.42)'
                            : 'var(--border-hairline)',
                        color:
                          vizMode === 'spectrum'
                            ? 'var(--accent-emerald-text)'
                            : 'var(--text-secondary)',
                      }}
                    >
                      <BarChart3 className="size-3" aria-hidden="true" />
                      <span>Spectrum</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVizMode('waveform')}
                      aria-pressed={vizMode === 'waveform'}
                      className="focus-ring h-8 px-2.5 rounded-full text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer"
                      style={{
                        backgroundColor:
                          vizMode === 'waveform'
                            ? 'rgba(6, 182, 212, 0.16)'
                            : 'transparent',
                        borderColor:
                          vizMode === 'waveform'
                            ? 'rgba(6, 182, 212, 0.42)'
                            : 'var(--border-hairline)',
                        color:
                          vizMode === 'waveform'
                            ? 'var(--accent-cyan-text)'
                            : 'var(--text-secondary)',
                      }}
                    >
                      <Waves className="size-3" aria-hidden="true" />
                      <span>Waveform</span>
                    </button>
                  </div>

                  <span
                    role="status"
                    aria-live="polite"
                    className="font-mono-tabular text-[10px] sm:text-[11px]"
                    style={{
                      color: isDemoPlaying
                        ? 'var(--accent-cyan-text)'
                        : effectivelyPlaying
                          ? 'var(--accent-emerald-text)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {statusLabel}
                  </span>
                </div>

                {vizMode === 'spectrum' ? (
                  <div
                    className="h-24 flex items-end gap-[3px] sm:gap-[5px]"
                    role="img"
                    aria-label="Real-time Web Audio frequency spectrum analyzer"
                  >
                    {Array.from({ length: BAR_COUNT }).map((_, i) => (
                      <div
                        key={i}
                        ref={(el) => {
                          barRefs.current[i] = el;
                        }}
                        className="flex-1 h-full origin-bottom rounded-full will-change-transform"
                        style={{
                          transform: 'scaleY(0.05)',
                          background:
                            i % 6 === 0
                              ? 'linear-gradient(180deg, var(--accent-violet) 0%, var(--accent-cyan) 100%)'
                              : i % 3 === 0
                                ? 'linear-gradient(180deg, var(--accent-cyan) 0%, var(--accent-emerald-deep) 100%)'
                                : 'linear-gradient(180deg, #34d399 0%, var(--accent-emerald-deep) 100%)',
                          opacity: effectivelyPlaying && !isMuted ? 0.95 : 0.35,
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <canvas
                    ref={waveformCanvasRef}
                    role="img"
                    aria-label="Real-time Web Audio time-domain waveform oscilloscope"
                    className="w-full h-24 block"
                  />
                )}
              </div>

              {/* Scrubbing Timeline */}
              <div className="space-y-2">
                <input
                  ref={scrubberRef}
                  type="range"
                  disabled={!isDemoActive && !activeTrack}
                  min={0}
                  max={displayDurationSec}
                  defaultValue={0}
                  onPointerDown={() => {
                    isScrubbingRef.current = true;
                    dragPreviewSecRef.current = isDemoActive
                      ? audioEngine.getDemoSynthTimeSec()
                      : playbackTimeRef.current;
                  }}
                  onPointerUp={() => {
                    if (!isScrubbingRef.current) return;
                    isScrubbingRef.current = false;
                    handleScrubUnified(dragPreviewSecRef.current);
                  }}
                  onPointerCancel={() => {
                    if (!isScrubbingRef.current) return;
                    isScrubbingRef.current = false;
                    handleScrubUnified(dragPreviewSecRef.current);
                  }}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    dragPreviewSecRef.current = next;
                    if (elapsedRef.current) {
                      elapsedRef.current.textContent = formatTimecode(next);
                    }
                    if (!isScrubbingRef.current) {
                      handleScrubUnified(next);
                    }
                  }}
                  aria-label="Seek playback progress"
                  className="focus-ring soniq-range w-full disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    background:
                      'linear-gradient(90deg, var(--accent-emerald) 0%, var(--border-strong) 0%)',
                  }}
                />
                <div
                  className="flex items-center justify-between font-mono-tabular text-[11px] sm:text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span ref={elapsedRef}>00:00</span>
                  <span className="truncate px-2">
                    {isDemoActive ? 'Ambient Cycle (Looping)' : displayTrack.moodLabel}
                  </span>
                  <span>{formatTimecode(displayDurationSec)}</span>
                </div>
              </div>

              {/* Transport Controls + Demo Synth + Volume */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isDemoActive}
                    onClick={() => onStepTrack(-1)}
                    aria-label="Previous track"
                    className="focus-ring size-10 sm:size-11 rounded-full border flex items-center justify-center transition-colors duration-150 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <SkipBack className="size-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={handlePlayPausePrimary}
                    aria-label={effectivelyPlaying ? 'Pause audio' : 'Play audio'}
                    className="focus-ring soniq-cta-btn h-11 sm:h-12 min-w-[132px] px-5 rounded-full text-xs sm:text-sm font-semibold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                    style={{
                      background:
                        'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                      boxShadow: '0 10px 26px -6px var(--accent-emerald-glow)',
                    }}
                  >
                    {effectivelyPlaying ? (
                      <>
                        <Pause className="size-4 fill-current" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play
                          className="size-4 fill-current translate-x-[1px]"
                          aria-hidden="true"
                        />
                        <span>{activeTrack ? 'Resume' : 'Play'}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleStop}
                    disabled={!isDemoActive && !activeTrack}
                    aria-label="Stop playback"
                    className="focus-ring size-10 sm:size-11 rounded-full border flex items-center justify-center transition-colors duration-150 hover:border-emerald-500/40 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <Square className="size-3.5 fill-current" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    disabled={isDemoActive}
                    onClick={() => onStepTrack(1)}
                    aria-label="Next track"
                    className="focus-ring size-10 sm:size-11 rounded-full border flex items-center justify-center transition-colors duration-150 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <SkipForward className="size-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Volume Control */}
                <div className="flex items-center gap-2.5 sm:min-w-[175px]">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                    aria-pressed={isMuted}
                    className="focus-ring size-10 rounded-full border flex items-center justify-center transition-colors duration-200 cursor-pointer shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                      color: isMuted
                        ? 'var(--text-muted)'
                        : 'var(--text-primary)',
                    }}
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="size-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="size-4" aria-hidden="true" />
                    )}
                  </button>

                  <label htmlFor="sandbox-volume" className="sr-only">
                    Volume
                  </label>
                  <input
                    id="sandbox-volume"
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={isMuted ? 0 : volume}
                    aria-valuetext={`${effectiveVolumePct}%`}
                    onChange={(e) => onChangeVolume(Number(e.target.value))}
                    className="focus-ring soniq-range flex-1 min-w-[80px]"
                    style={{
                      background: `linear-gradient(90deg, var(--accent-emerald) ${effectiveVolumePct}%, var(--border-strong) ${effectiveVolumePct}%)`,
                    }}
                  />
                  <span
                    className="font-mono-tabular text-[11px] w-9 text-right shrink-0"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {effectiveVolumePct}%
                  </span>
                </div>
              </div>

              {/* Explicit Demo Mode Trigger */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  No audio file loaded? Test spatial controls offline with real
                  Web Audio synthesis.
                </p>
                <button
                  type="button"
                  onClick={handleToggleDemoSynth}
                  aria-pressed={isDemoPlaying}
                  className="focus-ring h-9 px-3.5 rounded-full text-xs font-medium border inline-flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                  style={{
                    backgroundColor: isDemoPlaying
                      ? 'rgba(6, 182, 212, 0.18)'
                      : 'var(--bg-pill)',
                    borderColor: isDemoPlaying
                      ? 'rgba(6, 182, 212, 0.5)'
                      : 'var(--border-strong)',
                    color: isDemoPlaying
                      ? 'var(--accent-cyan-text)'
                      : 'var(--text-primary)',
                  }}
                >
                  <AudioLines className="size-3.5" aria-hidden="true" />
                  <span>
                    {isDemoPlaying ? 'Pause Demo Synth' : 'Try Demo Synth'}
                  </span>
                </button>
              </div>
            </div>

            {/* Right Column: Interactive Spatial Stage Pad + AI Mood Prompt + Queue */}
            <div
              className="lg:col-span-5 space-y-5 lg:border-l lg:pl-7"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {/* Interactive 2D Spatial Stage Pad */}
              <SpatialStagePad
                position={spatialPos}
                spatialEnabled={spatialEnabled}
                autoOrbit={autoOrbit}
                isPlaying={effectivelyPlaying}
                onChange={handleSpatialPositionChange}
                onReset={handleResetSpatialPosition}
                onToggleAutoOrbit={handleToggleAutoOrbit}
              />

              {/* AI Mood Prompt Selector */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                    <Wand2
                      className="size-3.5"
                      style={{ color: 'var(--accent-violet-text)' }}
                      aria-hidden="true"
                    />
                    Mood Queue Curation
                  </span>
                  <span
                    className="font-mono-tabular text-[11px]"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    {activeMood.aiTag}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {MOOD_PROMPTS.map((mood) => {
                    const selected = mood.id === selectedMoodId;
                    return (
                      <button
                        key={mood.id}
                        type="button"
                        onClick={() => onSelectMood(mood.id)}
                        aria-pressed={selected}
                        className="focus-ring min-h-[38px] px-3 py-1.5 rounded-full text-xs font-medium border transition-all duration-200 cursor-pointer"
                        style={{
                          backgroundColor: selected
                            ? 'rgba(139, 92, 246, 0.16)'
                            : 'var(--bg-pill)',
                          borderColor: selected
                            ? 'rgba(139, 92, 246, 0.5)'
                            : 'var(--border-hairline)',
                          color: selected
                            ? 'var(--accent-violet-text)'
                            : 'var(--text-secondary)',
                        }}
                      >
                        {mood.label}
                      </button>
                    );
                  })}
                </div>

                <form onSubmit={handleCustomPromptSubmit} className="flex gap-2">
                  <label htmlFor="ai-mood-input" className="sr-only">
                    Describe a listening mood to reorder queue
                  </label>
                  <input
                    id="ai-mood-input"
                    type="text"
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="Type mood: neon drive, rain, focus..."
                    className="focus-ring flex-1 min-w-0 h-10 px-3.5 rounded-xl text-xs border bg-transparent"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-pill)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    className="focus-ring h-10 px-4 rounded-xl text-xs font-medium border shrink-0 transition-colors hover:border-emerald-500/40 cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-pill)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Rank
                  </button>
                </form>

                <p
                  className="text-[11px] leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Sparkles
                    className="inline size-3 mr-1 -mt-0.5"
                    style={{ color: 'var(--accent-violet-text)' }}
                    aria-hidden="true"
                  />
                  {activeMood.promptText}
                </p>
              </div>

              {/* Adaptive Queue */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ListMusic className="size-3.5" aria-hidden="true" />
                    Ranked Queue ({tracks.length})
                  </span>
                  <span
                    className="font-mono-tabular text-[10px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    KEYWORD AFFINITY
                  </span>
                </div>

                <div className="space-y-2">
                  {tracks.map((track, idx) => {
                    const isActive = !isDemoActive && track.id === activeTrack?.id;
                    const affinity = track.moodAffinity[selectedMoodId];

                    return (
                      <motion.button
                        key={track.id}
                        layout={!reducedMotion}
                        transition={{
                          type: 'spring',
                          stiffness: 350,
                          damping: 30,
                        }}
                        type="button"
                        onClick={() => onSelectTrack(track.id, true)}
                        className="focus-ring w-full text-left p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors duration-200 hover:border-emerald-500/40 cursor-pointer"
                        style={{
                          backgroundColor: isActive
                            ? 'rgba(16, 185, 129, 0.11)'
                            : 'var(--bg-pill)',
                          borderColor: isActive
                            ? 'rgba(16, 185, 129, 0.45)'
                            : 'var(--border-hairline)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="font-mono-tabular text-xs w-5 shrink-0"
                            style={{
                              color: isActive
                                ? 'var(--accent-emerald-text)'
                                : 'var(--text-muted)',
                            }}
                          >
                            0{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-xs sm:text-sm truncate">
                              {track.title}
                            </div>
                            <div
                              className="text-[11px] truncate"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {track.bpm} BPM · {track.moodLabel}
                            </div>
                          </div>
                        </div>

                        <span
                          className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-md border shrink-0"
                          style={{
                            borderColor: 'var(--border-hairline)',
                            color: isActive
                              ? 'var(--accent-emerald-text)'
                              : 'var(--text-secondary)',
                          }}
                        >
                          {affinity}%
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </SpotlightCard>
      </div>
    </section>
  );
}
