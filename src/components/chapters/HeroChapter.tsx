import { useEffect, useRef } from 'react';
import { ArrowDownRight, Play, Sparkles } from 'lucide-react';
import gsap from 'gsap';
import { MaskedReveal } from '../ui/MaskedReveal';

interface HeroChapterProps {
  onOpenWebPlayer: () => void;
  onExploreEngine: () => void;
  reducedMotion: boolean;
}

export function HeroChapter({
  onOpenWebPlayer,
  onExploreEngine,
  reducedMotion,
}: HeroChapterProps) {
  const magneticBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const btn = magneticBtnRef.current;
    if (!btn || reducedMotion) return;

    const xTo = gsap.quickTo(btn, 'x', { duration: 0.45, ease: 'power3.out' });
    const yTo = gsap.quickTo(btn, 'y', { duration: 0.45, ease: 'power3.out' });

    const onPointerMove = (e: PointerEvent) => {
      const rect = btn.getBoundingClientRect();
      const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.24;
      const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.24;
      xTo(Math.max(-14, Math.min(14, dx)));
      yTo(Math.max(-10, Math.min(10, dy)));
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

  return (
    <section
      id="chapter-hero"
      aria-label="SONIQ Introduction"
      className="relative min-h-[100dvh] flex items-center pt-24 pb-16 sm:pt-28 sm:pb-24"
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10">
          {/* Left Narrative Column */}
          <div className="lg:col-span-7 xl:col-span-6 space-y-6 sm:space-y-8">
            <div
              className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full border soniq-glass"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <Sparkles
                className="size-3.5"
                style={{ color: 'var(--accent-emerald-text)' }}
                aria-hidden="true"
              />
              <span
                className="text-[11px] font-mono-tabular uppercase tracking-wider font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                AI-Curated Spatial Audio · 24-Bit / 192 kHz
              </span>
            </div>

            <MaskedReveal immediate reducedMotion={reducedMotion}>
              <h1 className="font-display font-bold tracking-[-0.035em] leading-[0.98] text-[clamp(2.65rem,5.4vw,5.1rem)] text-balance">
                Feel Every Frequency in{' '}
                <span
                  className="bg-clip-text text-transparent"
                  style={{
                    backgroundImage:
                      'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-violet) 100%)',
                  }}
                >
                  Pure Spatial Depth
                </span>
              </h1>
            </MaskedReveal>

            <p
              className="text-base sm:text-lg leading-relaxed max-w-xl"
              style={{ color: 'var(--text-secondary)' }}
            >
              SONIQ pairs neural mood synthesis with studio-mastered lossless
              streams, sculpting live 3D acoustics and glass-reactive visuals
              around every beat.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                ref={magneticBtnRef}
                type="button"
                onClick={onOpenWebPlayer}
                className="focus-ring group inline-flex items-center justify-center gap-3 h-12 sm:h-13 px-6 sm:px-7 rounded-full text-sm font-semibold text-white will-change-transform transition-shadow duration-200 cursor-pointer"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                  boxShadow: '0 12px 32px -6px var(--accent-emerald-glow)',
                }}
              >
                <span className="size-6 rounded-full bg-white/20 flex items-center justify-center">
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
                className="focus-ring inline-flex items-center justify-center gap-2 h-12 sm:h-13 px-5 sm:px-6 rounded-full text-sm font-medium soniq-glass transition-colors duration-200 cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <span>Explore Sound Engine</span>
                <ArrowDownRight
                  className="size-4"
                  style={{ color: 'var(--accent-emerald-text)' }}
                  aria-hidden="true"
                />
              </button>
            </div>

            {/* Compact Telemetry Strip */}
            <div
              className="pt-4 grid grid-cols-3 gap-4 max-w-md border-t"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div>
                <div className="font-mono-tabular text-sm sm:text-base font-semibold">
                  9,216 <span className="text-[11px] font-normal">kbps</span>
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  FLAC Peak Stream
                </div>
              </div>
              <div>
                <div className="font-mono-tabular text-sm sm:text-base font-semibold">
                  360° <span className="text-[11px] font-normal">HRTF</span>
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Dynamic Stage
                </div>
              </div>
              <div>
                <div
                  className="font-mono-tabular text-sm sm:text-base font-semibold"
                  style={{ color: 'var(--accent-emerald-text)' }}
                >
                  11.4 <span className="text-[11px] font-normal">ms</span>
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Adaptive Sync
                </div>
              </div>
            </div>
          </div>

          {/* Right Column Reserved for 3D Glass Vinyl & Ferrofluid Core */}
          <div className="hidden lg:block lg:col-span-5 xl:col-span-6 h-[420px]" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
