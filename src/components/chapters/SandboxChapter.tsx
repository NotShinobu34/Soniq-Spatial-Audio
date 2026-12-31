import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  Headphones,
  ListMusic,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { motion } from 'motion/react';
import { MOOD_PROMPTS } from '../../data/tracks';
import { audioEngine } from '../../lib/audioEngine';
import { getActivePlaybackTimeSec } from '../../lib/playbackClock';
import type { MoodPromptId, Track, TrackId } from '../../types/soniq';
import { MaskedReveal } from '../ui/MaskedReveal';
import { SpotlightCard } from '../ui/SpotlightCard';

interface SandboxChapterProps {
  tracks: Track[];
  activeTrack: Track | null;
  canPlay: boolean;
  isPlaying: boolean;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  spatialEnabled: boolean;
  isMuted: boolean;
  selectedMoodId: MoodPromptId;
  onSelectTrack: (id: TrackId, autoplay?: boolean) => void;
  onTogglePlay: () => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (nextSec: number) => void;
  onToggleSpatial: () => void;
  onToggleMute: () => void;
  onSelectMood: (moodId: MoodPromptId) => void;
  reducedMotion: boolean;
}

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
  playbackTimeRef,
  seekVersion,
  spatialEnabled,
  isMuted,
  selectedMoodId,
  onSelectTrack,
  onTogglePlay,
  onStepTrack,
  onScrub,
  onToggleSpatial,
  onToggleMute,
  onSelectMood,
  reducedMotion,
}: SandboxChapterProps) {
  const [customPrompt, setCustomPrompt] = useState('');
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);
  const spectrumBinsRef = useRef<number[]>(new Array(BAR_COUNT).fill(0.12));
  const scrubberRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const isScrubbingRef = useRef(false);
  const dragPreviewSecRef = useRef(0);
  const lastSecondRef = useRef(-1);

  const activeMood = useMemo(
    () => MOOD_PROMPTS.find((m) => m.id === selectedMoodId) ?? MOOD_PROMPTS[0],
    [selectedMoodId]
  );

  // 60fps real-time frequency visualizer loop synced to the shared Uint8Array FFT bins
  useEffect(() => {
    let rafId = 0;
    const startMs = performance.now();

    const tick = (nowMs: number) => {
      const elapsed = (nowMs - startMs) / 1000;
      const fftBins = audioEngine.getByteFrequencyData();

      for (let i = 0; i < BAR_COUNT; i++) {
        const el = barRefs.current[i];
        if (!el) continue;

        const binIdx = BAR_BIN_INDICES[i];
        const liveLevel = binIdx < fftBins.length ? fftBins[binIdx] / 255 : 0;

        let target: number;
        if (isPlaying || liveLevel > 0.02) {
          target = Math.max(0.08, Math.min(1, liveLevel));
        } else {
          target = reducedMotion
            ? 0.14
            : 0.08 + 0.03 * Math.sin(elapsed * 1.4 + i * 0.45);
        }

        const prev = spectrumBinsRef.current[i];
        const next = prev + (target - prev) * (target > prev ? 0.55 : 0.35);
        spectrumBinsRef.current[i] = next;
        el.style.transform = `scaleY(${next.toFixed(3)})`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, reducedMotion]);

  const handleCustomPromptSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = customPrompt.trim().toLowerCase();
    if (!q) return;

    if (q.includes('cyber') || q.includes('neon') || q.includes('fast') || q.includes('drive') || q.includes('synth')) {
      onSelectMood('kinetic-drive');
    } else if (q.includes('rain') || q.includes('acoustic') || q.includes('warm') || q.includes('calm')) {
      onSelectMood('analog-warmth');
    } else if (q.includes('space') || q.includes('3d') || q.includes('orbit') || q.includes('float')) {
      onSelectMood('spatial-drift');
    } else {
      onSelectMood('deep-focus');
    }
  };

  const displayTrack = activeTrack ?? tracks[0];

  // Drive sandbox timeline scrubber + timecode via requestAnimationFrame refs
  useEffect(() => {
    const durationSec = Math.max(1, displayTrack.durationSec);

    const syncDom = (sec: number) => {
      const clamped = activeTrack
        ? Math.max(0, Math.min(sec, durationSec))
        : 0;
      const whole = Math.floor(clamped);
      const pct = activeTrack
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
    syncDom(playbackTimeRef.current);

    if (!isPlaying || !activeTrack) return;

    let rafId = 0;
    const tick = () => {
      const t = getActivePlaybackTimeSec(activeTrack, playbackTimeRef.current);
      syncDom(t);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTrack, displayTrack.durationSec, isPlaying, playbackTimeRef, seekVersion]);

  return (
    <section
      id="chapter-sandbox"
      aria-label="Interactive Spatial Music Player and Mood Sandbox"
      className="relative min-h-[100dvh] flex items-center py-24 sm:py-32"
    >
      <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Centered Chapter Header */}
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full soniq-glass">
            <span
              className={`size-2 rounded-full ${isPlaying ? 'animate-pulse motion-reduce:animate-none' : ''}`}
              style={{ backgroundColor: 'var(--accent-emerald)' }}
            />
            <span
              className="text-xs font-mono-tabular uppercase tracking-widest"
              style={{ color: 'var(--accent-emerald-text)' }}
            >
              Chapter 03 · Interactive Live Sandbox
            </span>
          </div>

          <MaskedReveal reducedMotion={reducedMotion}>
            <h2 className="font-display font-bold tracking-[-0.03em] leading-[1.05] text-3xl sm:text-4xl lg:text-5xl text-balance">
              Command the Soundstage in Real Time
            </h2>
          </MaskedReveal>

          <p
            className="text-sm sm:text-base leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Press play to accelerate the 3D vinyl backdrop and pulse live ferrofluid
            waves, or prompt the AI to reorder the lossless queue instantaneously.
          </p>
        </div>

        {/* Main Frosted Glass Player Shell */}
        <SpotlightCard elevated className="p-5 sm:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-8 items-start">
            {/* Left / Primary Deck: Now Playing + Visualizer + Controls */}
            <div className="lg:col-span-7 space-y-6">
              {/* Track Metadata Header */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-tabular text-[11px] uppercase px-2.5 py-0.5 rounded-full border"
                      style={{
                        borderColor: 'rgba(16, 185, 129, 0.35)',
                        backgroundColor: 'rgba(16, 185, 129, 0.12)',
                        color: 'var(--accent-emerald-text)',
                      }}
                    >
                      {displayTrack.bitrate}
                    </span>
                    <span
                      className="font-mono-tabular text-[11px] uppercase px-2.5 py-0.5 rounded-full border"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: 'var(--bg-pill)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {displayTrack.bpm} BPM · {displayTrack.keySignature}
                    </span>
                  </div>

                  <h3 className="font-display font-bold text-2xl sm:text-3xl tracking-tight truncate">
                    {activeTrack ? activeTrack.title : 'Ready to Stream'}
                  </h3>
                  <p
                    className="text-sm"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {activeTrack
                      ? `${activeTrack.artist} · ${activeTrack.spatialProfile}`
                      : 'Select a live stream or open the Web Player'}
                  </p>
                </div>

                {/* Spatial 3D Audio + Mute Controls */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleSpatial}
                    aria-pressed={spatialEnabled}
                    className="focus-ring h-11 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-2 transition-all duration-200 cursor-pointer"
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
                      Spatial 3D: {spatialEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                    aria-pressed={isMuted}
                    className="focus-ring size-11 rounded-full border flex items-center justify-center transition-colors duration-200 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                      color: isMuted
                        ? 'var(--text-muted)'
                        : 'var(--text-primary)',
                    }}
                  >
                    {isMuted ? (
                      <VolumeX className="size-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Real-Time Frequency Spectrum Visualizer */}
              <div
                className="rounded-xl p-4 border"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <div className="flex items-center justify-between mb-3">
                  <span
                    className="font-mono-tabular text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Real-Time Spectral Energy
                  </span>
                  <span
                    role="status"
                    aria-live="polite"
                    className="font-mono-tabular text-[11px]"
                    style={{
                      color: isPlaying
                        ? 'var(--accent-emerald-text)'
                        : 'var(--text-muted)',
                    }}
                  >
                    {isPlaying
                      ? spatialEnabled
                        ? 'HRTF BINAURAL ACTIVE'
                        : 'STEREO PCM ACTIVE'
                      : 'STANDBY — PRESS PLAY'}
                  </span>
                </div>

                <div
                  className="h-24 flex items-end gap-[4px] sm:gap-[5px]"
                  role="img"
                  aria-label="Live audio frequency spectrum bars"
                >
                  {Array.from({ length: BAR_COUNT }).map((_, i) => (
                    <div
                      key={i}
                      ref={(el) => {
                        barRefs.current[i] = el;
                      }}
                      className="flex-1 h-full origin-bottom rounded-full will-change-transform"
                      style={{
                        transform: 'scaleY(0.12)',
                        background:
                          i % 5 === 0
                            ? 'linear-gradient(180deg, var(--accent-violet) 0%, var(--accent-emerald) 100%)'
                            : 'linear-gradient(180deg, #34d399 0%, var(--accent-emerald-deep) 100%)',
                        opacity: isPlaying ? 0.95 : 0.42,
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Scrubbing Timeline */}
              <div className="space-y-2">
                <div className="relative flex items-center">
                  <input
                    ref={scrubberRef}
                    type="range"
                    disabled={!activeTrack}
                    min={0}
                    max={displayTrack.durationSec}
                    defaultValue={0}
                    onPointerDown={() => {
                      isScrubbingRef.current = true;
                      dragPreviewSecRef.current = playbackTimeRef.current;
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
                    aria-label="Seek track timeline"
                    className="focus-ring soniq-range w-full disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{
                      background:
                        'linear-gradient(90deg, var(--accent-emerald) 0%, var(--border-strong) 0%)',
                      accentColor: 'var(--accent-emerald)',
                    }}
                  />
                </div>
                <div
                  className="flex items-center justify-between font-mono-tabular text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span ref={elapsedRef}>00:00</span>
                  <span>{displayTrack.moodLabel}</span>
                  <span>{formatTimecode(displayTrack.durationSec)}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div className="flex items-center justify-between gap-4 pt-1">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onStepTrack(-1)}
                    aria-label="Previous track"
                    className="focus-ring size-11 rounded-full border flex items-center justify-center transition-colors duration-150 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <SkipBack className="size-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    disabled={!canPlay}
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
                    className="focus-ring h-12 min-w-[164px] px-6 rounded-full text-sm font-semibold text-white inline-flex items-center justify-center gap-2.5 transition-transform duration-150 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    style={{
                      background:
                        'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                      boxShadow: '0 10px 26px -6px var(--accent-emerald-glow)',
                    }}
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="size-4 fill-current" aria-hidden="true" />
                        <span>Pause Stream</span>
                      </>
                    ) : (
                      <>
                        <Play
                          className="size-4 fill-current translate-x-[1px]"
                          aria-hidden="true"
                        />
                        <span>Play Lossless</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onStepTrack(1)}
                    aria-label="Next track"
                    className="focus-ring size-11 rounded-full border flex items-center justify-center transition-colors duration-150 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <SkipForward className="size-4" aria-hidden="true" />
                  </button>
                </div>

                <div
                  className="hidden sm:flex items-center gap-2 text-xs font-mono-tabular"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Sparkles
                    className="size-3.5"
                    style={{ color: 'var(--accent-violet-text)' }}
                    aria-hidden="true"
                  />
                  <span>AI Match {displayTrack.moodAffinity[selectedMoodId]}%</span>
                </div>
              </div>
            </div>

            {/* Right Column: Live AI Mood Prompt Selector + Dynamic Reordered Queue */}
            <div
              className="lg:col-span-5 space-y-5 lg:border-l lg:pl-7"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {/* AI Mood Prompt Selector */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                    <Wand2
                      className="size-3.5"
                      style={{ color: 'var(--accent-violet-text)' }}
                      aria-hidden="true"
                    />
                    AI Mood Prompt
                  </span>
                  <span
                    className="font-mono-tabular text-[11px]"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    {activeMood.aiTag} · {activeMood.confidence}%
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
                        className="focus-ring min-h-[44px] px-3.5 py-2 rounded-full text-xs font-medium border transition-all duration-200 cursor-pointer"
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

                {/* Live Prompt Input to Reorder Queue */}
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
                    className="focus-ring flex-1 min-w-0 h-11 px-3.5 rounded-xl text-xs border bg-transparent"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-pill)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    className="focus-ring h-11 px-4 rounded-xl text-xs font-medium border shrink-0 transition-colors cursor-pointer"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-pill)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Curate
                  </button>
                </form>

                <p
                  className="text-xs italic leading-relaxed"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {activeMood.promptText}
                </p>
              </div>

              {/* AI-Ranked Queue */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ListMusic className="size-3.5" aria-hidden="true" />
                    Adaptive Queue (3)
                  </span>
                  <span
                    className="font-mono-tabular text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    RANKED BY MOOD
                  </span>
                </div>

                <div className="space-y-2">
                  {tracks.map((track, idx) => {
                    const isActive = track.id === activeTrack?.id;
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
                        className="focus-ring w-full text-left p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-colors duration-200 cursor-pointer"
                        style={{
                          backgroundColor: isActive
                            ? 'rgba(16, 185, 129, 0.11)'
                            : 'var(--bg-pill)',
                          borderColor: isActive
                            ? 'rgba(16, 185, 129, 0.45)'
                            : 'var(--border-hairline)',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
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
                            <div className="font-medium text-sm truncate">
                              {track.title}
                            </div>
                            <div
                              className="text-xs truncate"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {track.bpm} BPM · {track.moodLabel}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-2">
                          <span
                            className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-md border"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              color: isActive
                                ? 'var(--accent-emerald-text)'
                                : 'var(--text-secondary)',
                            }}
                          >
                            {affinity}%
                          </span>
                        </div>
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
