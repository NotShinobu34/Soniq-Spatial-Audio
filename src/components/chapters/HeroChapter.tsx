import { useEffect, useRef, type RefObject } from 'react';
import { ArrowDownRight, Play, Sparkles } from 'lucide-react';
import gsap from 'gsap';
import { motion } from 'motion/react';
import type { AudioPresetId } from '../../lib/audioEngine';
import type { ThemeMode, Track } from '../../types/soniq';
import { HeroAudioPlayer } from '../ui/HeroAudioPlayer';
import { MaskedReveal } from '../ui/MaskedReveal';

interface HeroChapterProps {
  theme: ThemeMode;
  activeTrack: Track | null;
  hasMultipleTracks: boolean;
  isPlaying: boolean;
  isDemoActive: boolean;
  isDemoPlaying: boolean;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  volume: number;
  isMuted: boolean;
  spatialEnabled: boolean;
  activePreset: AudioPresetId | null;
  onPlayPause: () => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (sec: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onSelectPreset: (presetId: AudioPresetId) => void;
  onOpenWebPlayer: () => void;
  onExploreEngine: () => void;
  reducedMotion: boolean;
}

export function HeroChapter({
  theme: _theme,
  activeTrack,
  hasMultipleTracks,
  isPlaying,
  isDemoActive,
  isDemoPlaying,
  playbackTimeRef,
  seekVersion,
  volume,
  isMuted,
  spatialEnabled: _spatialEnabled,
  activePreset,
  onPlayPause,
  onStepTrack,
  onScrub,
  onChangeVolume,
  onToggleMute,
  onSelectPreset,
  onOpenWebPlayer,
  onExploreEngine,
  reducedMotion,
}: HeroChapterProps) {
  const magneticBtnRef = useRef<HTMLButtonElement>(null);
  const heroSectionRef = useRef<HTMLElement>(null);
  const isLight = _theme === 'light';

  useEffect(() => {
    const btn = magneticBtnRef.current;
    if (!btn || reducedMotion) return;

    const xTo = gsap.quickTo(btn, 'x', { duration: 0.45, ease: 'power3.out' });
    const yTo = gsap.quickTo(btn, 'y', { duration: 0.45, ease: 'power3.out' });

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const rect = btn.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.2;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.2;
      xTo(Math.max(-10, Math.min(10, dx)));
      yTo(Math.max(-8, Math.min(8, dy)));
    };

    const onPointerLeave = () => {
      xTo(0);
      yTo(0);
    };

    btn.addEventListener('pointermove', onPointerMove);
    btn.addEventListener('pointerleave', onPointerLeave);
    return () => {
      btn.removeEventListener('pointermove', onPointerMove);
      btn.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [reducedMotion]);

  const fadeProps = (delay: number) =>
    reducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          animate: { opacity: 1, y: 0 },
          transition: {
            duration: 0.65,
            delay,
            ease: [0.22, 1, 0.36, 1] as const,
          },
        };

  return (
    <section
      ref={heroSectionRef}
      id="chapter-hero"
      aria-label="SONIQ Introduction"
      className="relative min-h-[100dvh] flex items-center pt-24 pb-16 sm:pt-28 sm:pb-20 lg:pt-28 lg:pb-24 overflow-x-clip"
    >
      {/* Subtle Ambient Hero Background Glow (replaces oversized 3D sphere in Hero) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="absolute -top-24 right-[-8%] w-[520px] h-[520px] rounded-full blur-[120px]"
          style={{
            background: isLight
              ? 'rgba(16, 185, 129, 0.12)'
              : 'rgba(16, 185, 129, 0.16)',
          }}
        />
        <div
          className="absolute bottom-[-12%] left-[-6%] w-[460px] h-[460px] rounded-full blur-[130px]"
          style={{
            background: isLight
              ? 'rgba(139, 92, 246, 0.1)'
              : 'rgba(139, 92, 246, 0.15)',
          }}
        />
        <div
          className="absolute top-[28%] left-[44%] w-[360px] h-[360px] rounded-full blur-[120px]"
          style={{
            background: isLight
              ? 'rgba(6, 182, 212, 0.08)'
              : 'rgba(6, 182, 212, 0.1)',
          }}
        />
        <div className="soniq-ambient-grid absolute inset-0 opacity-60" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12 xl:gap-16">
          {/* LEFT COLUMN: Branding badge, Headline, Description, CTAs, Compact Specs */}
          <div className="lg:col-span-6 space-y-6 sm:space-y-7 min-w-0">
            <motion.div
              {...fadeProps(0)}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border soniq-glass max-w-full"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <Sparkles
                className="size-3.5 shrink-0"
                style={{ color: 'var(--accent-emerald-text)' }}
                aria-hidden="true"
              />
              <span
                className="text-[11px] font-mono-tabular uppercase tracking-wider font-medium truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                SONIQ · AI-Curated Spatial Audio
              </span>
            </motion.div>

            <MaskedReveal immediate reducedMotion={reducedMotion} delay={0.05}>
              <h1 className="font-display font-bold tracking-[-0.035em] leading-[1.03] text-[clamp(2.2rem,4.9vw,4.5rem)] text-balance">
                Feel Every Frequency in{' '}
                <span className="soniq-gradient-text">
                  Pure Spatial Depth
                </span>
              </h1>
            </MaskedReveal>

            <motion.p
              {...fadeProps(0.15)}
              className="text-base sm:text-lg leading-relaxed max-w-xl"
              style={{ color: 'var(--text-secondary)' }}
            >
              Experience flowing spatial waveforms, real-time Web Audio
              frequency analysis, and interactive stereo sound positioning in a
              refined dark glass listening room.
            </motion.p>

            {/* Primary & Secondary CTA Buttons */}
            <motion.div
              {...fadeProps(0.22)}
              className="flex flex-col min-[420px]:flex-row flex-wrap items-stretch min-[420px]:items-center gap-3 pt-1"
            >
              <button
                ref={magneticBtnRef}
                type="button"
                onClick={onOpenWebPlayer}
                className="focus-ring soniq-cta-btn group inline-flex items-center justify-center gap-3 h-12 sm:h-13 px-6 sm:px-7 rounded-full text-sm font-semibold text-white will-change-transform cursor-pointer"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                  boxShadow: '0 12px 32px -6px var(--accent-emerald-glow)',
                }}
              >
                <span className="size-6 rounded-full bg-white/20 flex items-center justify-center transition-transform duration-200 group-hover:scale-110">
                  <Play
                    className="size-3.5 fill-current translate-x-[1px]"
                    aria-hidden="true"
                  />
                </span>
                <span>Open Live Sandbox</span>
              </button>

              <button
                type="button"
                onClick={onExploreEngine}
                className="focus-ring group inline-flex items-center justify-center gap-2 h-12 sm:h-13 px-5 sm:px-6 rounded-full text-sm font-medium soniq-glass transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-500/40 cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <span>Explore Sound Engine</span>
                <ArrowDownRight
                  className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:translate-y-0.5"
                  style={{ color: 'var(--accent-emerald-text)' }}
                  aria-hidden="true"
                />
              </button>
            </motion.div>

            {/* Compact Audio Specification Indicators */}
            <motion.div
              {...fadeProps(0.3)}
              className="pt-5 grid grid-cols-3 gap-3 sm:gap-5 max-w-lg border-t"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div>
                <div className="font-mono-tabular text-xs sm:text-base font-semibold">
                  256-Bin <span className="text-[11px] font-normal">FFT</span>
                </div>
                <div
                  className="text-[11px] sm:text-xs mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Live Analysis
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-xs sm:text-base font-semibold">
                  X / Z <span className="text-[11px] font-normal">Stage</span>
                </div>
                <div
                  className="text-[11px] sm:text-xs mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Spatial Panner
                </div>
              </div>
              <div>
                <div
                  className="font-mono-tabular text-xs sm:text-base font-semibold"
                  style={{ color: 'var(--accent-emerald-text)' }}
                >
                  5-Band <span className="text-[11px] font-normal">EQ</span>
                </div>
                <div
                  className="text-[11px] sm:text-xs mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Parametric Bus
                </div>
              </div>
            </motion.div>
          </div>

          {/* RIGHT COLUMN: Open Spacer for Global Floating Waveform + Glassmorphism Player + Presets */}
          <motion.div
            {...fadeProps(0.18)}
            className="lg:col-span-6 space-y-4 min-w-0"
          >
            {/* Transparent spacer anchored to the single global scroll-reactive waveform */}
            <div
              id="waveform-anchor-hero"
              aria-hidden="true"
              className="w-full h-[230px] sm:h-[290px] lg:h-[315px] xl:h-[345px] pointer-events-none"
            />

            <HeroAudioPlayer
              activeTrack={activeTrack}
              hasMultipleTracks={hasMultipleTracks}
              isPlaying={isPlaying}
              isDemoActive={isDemoActive}
              isDemoPlaying={isDemoPlaying}
              playbackTimeRef={playbackTimeRef}
              seekVersion={seekVersion}
              volume={volume}
              isMuted={isMuted}
              activePreset={activePreset}
              onPlayPause={onPlayPause}
              onStepTrack={onStepTrack}
              onScrub={onScrub}
              onChangeVolume={onChangeVolume}
              onToggleMute={onToggleMute}
              onSelectPreset={onSelectPreset}
              reducedMotion={reducedMotion}
            />
          </motion.div>
        </div>
      </div>
    </section>
  );
}
