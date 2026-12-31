import { useEffect, useRef, type RefObject } from 'react';
import {
  AudioLines,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  AUDIO_PRESETS,
  audioEngine,
  type AudioPresetId,
} from '../../lib/audioEngine';
import type { Track } from '../../types/soniq';

interface HeroAudioPlayerProps {
  activeTrack: Track | null;
  hasMultipleTracks: boolean;
  isPlaying: boolean;
  isDemoActive: boolean;
  isDemoPlaying: boolean;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  volume: number;
  isMuted: boolean;
  activePreset: AudioPresetId | null;
  onPlayPause: () => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (sec: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onSelectPreset: (presetId: AudioPresetId) => void;
  reducedMotion: boolean;
}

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

export function HeroAudioPlayer({
  activeTrack,
  hasMultipleTracks,
  isPlaying,
  isDemoActive,
  isDemoPlaying,
  playbackTimeRef,
  seekVersion,
  volume,
  isMuted,
  activePreset,
  onPlayPause,
  onStepTrack,
  onScrub,
  onChangeVolume,
  onToggleMute,
  onSelectPreset,
  reducedMotion,
}: HeroAudioPlayerProps) {
  const scrubberRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const isScrubbingRef = useRef(false);
  const dragPreviewSecRef = useRef(0);
  const lastSecondRef = useRef(-1);

  const effectivelyPlaying = isPlaying || isDemoPlaying;
  const durationSec = isDemoActive
    ? audioEngine.getDemoSynthDurationSec()
    : activeTrack
      ? Math.max(1, activeTrack.durationSec)
      : audioEngine.getDemoSynthDurationSec();

  const hasTimeline = isDemoActive || Boolean(activeTrack);
  const effectiveVolumePct = Math.round((isMuted ? 0 : volume) * 100);

  useEffect(() => {
    const syncDom = (sec: number) => {
      const clamped = hasTimeline
        ? Math.max(0, Math.min(sec, durationSec))
        : 0;
      const whole = Math.floor(clamped);
      const pct = hasTimeline
        ? Math.min(100, Math.max(0, (clamped / durationSec) * 100))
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
        : audioEngine.getPlaybackTimeSec() ?? playbackTimeRef.current;
      syncDom(t);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    durationSec,
    effectivelyPlaying,
    hasTimeline,
    isDemoActive,
    playbackTimeRef,
    seekVersion,
  ]);

  const title = isDemoActive
    ? 'Ambient Spatial Demo Synth'
    : activeTrack
      ? activeTrack.title
      : 'Spatial Demo Synth Ready';

  const subtitle = isDemoActive
    ? 'Web Audio API synthesis · Live FFT active'
    : activeTrack
      ? `${activeTrack.artist} · ${activeTrack.spatialProfile}`
      : 'No stream loaded — click Play to hear offline demo audio';

  const statusText = isDemoPlaying
    ? 'DEMO PLAYING'
    : isDemoActive
      ? 'DEMO PAUSED'
      : isPlaying
        ? 'PLAYING'
        : activeTrack
          ? 'PAUSED'
          : 'DEMO READY';

  return (
    <div className="space-y-3.5">
      {/* Compact Dark Translucent Glassmorphism Player */}
      <div
        className="soniq-glass-elevated soniq-dock-blur rounded-2xl p-4 sm:p-5 space-y-3.5"
        style={{
          borderColor: effectivelyPlaying
            ? 'rgba(16, 185, 129, 0.34)'
            : 'var(--border-hairline)',
        }}
        role="region"
        aria-label="Hero spatial audio player"
      >
        {/* Top Row: Track Info + Status Pill */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="shrink-0 size-10 rounded-xl flex items-center justify-center border"
              style={{
                background: effectivelyPlaying
                  ? 'linear-gradient(135deg, rgba(16,185,129,0.22), rgba(6,182,212,0.16), rgba(139,92,246,0.2))'
                  : 'var(--bg-pill)',
                borderColor: effectivelyPlaying
                  ? 'rgba(16, 185, 129, 0.42)'
                  : 'var(--border-hairline)',
              }}
              aria-hidden="true"
            >
              <AudioLines
                className="size-4"
                style={{
                  color: isDemoActive
                    ? 'var(--accent-cyan-text)'
                    : 'var(--accent-emerald-text)',
                }}
              />
            </div>

            <div className="min-w-0">
              <div className="font-display font-semibold text-sm sm:text-[15px] tracking-tight truncate">
                {title}
              </div>
              <div
                className="text-[11px] sm:text-xs truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                {subtitle}
              </div>
            </div>
          </div>

          <span
            role="status"
            aria-live="polite"
            className="shrink-0 font-mono-tabular text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-full border whitespace-nowrap"
            style={{
              borderColor: isDemoPlaying
                ? 'rgba(6, 182, 212, 0.42)'
                : isPlaying
                  ? 'rgba(16, 185, 129, 0.42)'
                  : 'var(--border-hairline)',
              backgroundColor: isDemoPlaying
                ? 'rgba(6, 182, 212, 0.12)'
                : isPlaying
                  ? 'rgba(16, 185, 129, 0.12)'
                  : 'var(--bg-pill)',
              color: isDemoPlaying
                ? 'var(--accent-cyan-text)'
                : isPlaying
                  ? 'var(--accent-emerald-text)'
                  : 'var(--text-muted)',
            }}
          >
            {statusText}
          </span>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <input
            ref={scrubberRef}
            type="range"
            disabled={!hasTimeline}
            min={0}
            max={durationSec}
            defaultValue={0}
            aria-label="Seek hero audio playback"
            onPointerDown={() => {
              isScrubbingRef.current = true;
              dragPreviewSecRef.current = isDemoActive
                ? audioEngine.getDemoSynthTimeSec()
                : playbackTimeRef.current;
            }}
            onPointerUp={() => {
              if (!isScrubbingRef.current) return;
              isScrubbingRef.current = false;
              onScrub(dragPreviewSecRef.current);
            }}
            onPointerCancel={() => {
              if (!isScrubbingRef.current) return;
              isScrubbingRef.current = false;
              onScrub(dragPreviewSecRef.current);
            }}
            onChange={(e) => {
              const next = Number(e.target.value);
              dragPreviewSecRef.current = next;
              if (elapsedRef.current) {
                elapsedRef.current.textContent = formatTimecode(next);
              }
              if (!isScrubbingRef.current) {
                onScrub(next);
              }
            }}
            className="focus-ring soniq-range w-full disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              background:
                'linear-gradient(90deg, var(--accent-emerald) 0%, var(--border-strong) 0%)',
            }}
          />
          <div
            className="flex items-center justify-between font-mono-tabular text-[10px] sm:text-[11px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span ref={elapsedRef}>00:00</span>
            <span>{formatTimecode(durationSec)}</span>
          </div>
        </div>

        {/* Controls Row: Transport + Volume */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isDemoActive || !hasMultipleTracks}
              onClick={() => onStepTrack(-1)}
              aria-label="Previous track"
              className="focus-ring size-10 rounded-full border flex items-center justify-center transition-colors duration-150 hover:border-emerald-500/40 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <SkipBack className="size-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPlayPause}
              aria-label={effectivelyPlaying ? 'Pause audio' : 'Play audio'}
              className="focus-ring soniq-cta-btn size-11 rounded-full text-white flex items-center justify-center cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                boxShadow: '0 8px 22px -4px var(--accent-emerald-glow)',
              }}
            >
              {effectivelyPlaying ? (
                <Pause className="size-4 fill-current" aria-hidden="true" />
              ) : (
                <Play
                  className="size-4 fill-current translate-x-[1px]"
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              type="button"
              disabled={isDemoActive || !hasMultipleTracks}
              onClick={() => onStepTrack(1)}
              aria-label="Next track"
              className="focus-ring size-10 rounded-full border flex items-center justify-center transition-colors duration-150 hover:border-emerald-500/40 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-hairline)',
              }}
            >
              <SkipForward className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-[130px] max-w-[185px]">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              aria-pressed={isMuted}
              className="focus-ring size-9 rounded-full border flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-hairline)',
                color: isMuted ? 'var(--text-muted)' : 'var(--text-primary)',
              }}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="size-4" aria-hidden="true" />
              ) : (
                <Volume2 className="size-4" aria-hidden="true" />
              )}
            </button>

            <label htmlFor="hero-volume-slider" className="sr-only">
              Volume
            </label>
            <input
              id="hero-volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              aria-valuetext={`${effectiveVolumePct}%`}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              className="focus-ring soniq-range flex-1 min-w-[60px]"
              style={{
                background: `linear-gradient(90deg, var(--accent-emerald) ${effectiveVolumePct}%, var(--border-strong) ${effectiveVolumePct}%)`,
              }}
            />
            <span
              className="font-mono-tabular text-[11px] w-8 text-right shrink-0"
              style={{ color: 'var(--text-secondary)' }}
            >
              {effectiveVolumePct}%
            </span>
          </div>
        </div>
      </div>

      {/* Four Rounded Glass Audio Preset Buttons */}
      <div
        className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2"
        role="group"
        aria-label="Audio presets"
      >
        {PRESET_ORDER.map((id) => {
          const preset = AUDIO_PRESETS[id];
          const selected = activePreset === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectPreset(id)}
              aria-pressed={selected}
              title={preset.description}
              className="focus-ring relative h-11 px-3 rounded-full text-xs font-semibold border transition-colors duration-200 cursor-pointer overflow-hidden"
              style={{
                backgroundColor: selected
                  ? 'rgba(16, 185, 129, 0.16)'
                  : 'var(--bg-surface)',
                borderColor: selected
                  ? 'rgba(16, 185, 129, 0.65)'
                  : 'var(--border-hairline)',
                color: selected
                  ? 'var(--accent-emerald-text)'
                  : 'var(--text-secondary)',
                boxShadow: selected
                  ? '0 0 22px -6px var(--accent-emerald-glow)'
                  : 'none',
              }}
            >
              {selected && !reducedMotion && (
                <motion.span
                  layoutId="hero-preset-pill"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-full -z-10"
                  style={{
                    background:
                      'linear-gradient(135deg, rgba(16,185,129,0.22), rgba(6,182,212,0.1))',
                  }}
                />
              )}
              <span className="relative z-10">{preset.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
