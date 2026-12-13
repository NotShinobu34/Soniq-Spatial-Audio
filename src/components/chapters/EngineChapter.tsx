import { useEffect, useRef } from 'react';
import { Cpu, Disc3, Radio } from 'lucide-react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MaskedReveal } from '../ui/MaskedReveal';
import { SpotlightCard } from '../ui/SpotlightCard';

gsap.registerPlugin(ScrollTrigger);

interface EngineChapterProps {
  reducedMotion: boolean;
}

const ENGINE_FEATURES = [
  {
    id: 'ai-mood',
    index: '01',
    title: 'AI Mood Synthesis',
    metric: '128-DIM LATENT VECTOR',
    description:
      'Real-time spectral embeddings analyze harmonic tension, groove pocket, and room decay to sequence tracks around your cognitive state.',
    icon: Cpu,
    accent: 'emerald',
  },
  {
    id: 'lossless-engine',
    index: '02',
    title: 'Lossless 24-Bit Engine',
    metric: '192 KHZ / BIT-PERFECT',
    description:
      'Zero psychoacoustic compression. Native 24-bit FLAC pipelines preserve micro-transients, vinyl air, and sub-bass phase alignment.',
    icon: Disc3,
    accent: 'violet',
  },
  {
    id: 'adaptive-soundstage',
    index: '03',
    title: 'Adaptive Soundstage',
    metric: 'BINAURAL HRTF ORBIT',
    description:
      'Dynamic acoustic ray-tracing expands stereo stems into a tactile 3D dome that breathes with tempo and real-time listener focus.',
    icon: Radio,
    accent: 'emerald',
  },
] as const;

export function EngineChapter({ reducedMotion }: EngineChapterProps) {
  const cardsContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = cardsContainerRef.current;
    if (!container || reducedMotion) return;

    const cards = container.querySelectorAll('.engine-feature-card');
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cards,
        { opacity: 0, x: 42, y: 16 },
        {
          opacity: 1,
          x: 0,
          y: 0,
          duration: 0.7,
          stagger: 0.14,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: container,
            start: 'top 80%',
            once: true,
          },
        }
      );
    }, container);

    return () => ctx.revert();
  }, [reducedMotion]);

  return (
    <section
      id="chapter-engine"
      aria-label="Spatial Audio and AI Engine"
      className="relative min-h-[100dvh] flex items-center py-24 sm:py-32"
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10">
          {/* Left Column Reserved for Macro 3D Grooves Orbit */}
          <div className="hidden lg:block lg:col-span-5 xl:col-span-6 h-[480px]" aria-hidden="true" />

          {/* Right Column: Section Header + 3 Sequential Cards with Signal Beams */}
          <div className="lg:col-span-7 xl:col-span-6 space-y-8">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: 'var(--accent-emerald)' }}
                />
                <span
                  className="text-xs font-mono-tabular uppercase tracking-widest"
                  style={{ color: 'var(--accent-emerald-text)' }}
                >
                  Chapter 02 · Spatial &amp; Neural Architecture
                </span>
              </div>

              <MaskedReveal reducedMotion={reducedMotion}>
                <h2 className="font-display font-bold tracking-[-0.03em] leading-[1.05] text-3xl sm:text-4xl lg:text-5xl text-balance">
                  Precision Glass Optics Meets Living Sound
                </h2>
              </MaskedReveal>

              <p
                className="text-sm sm:text-base leading-relaxed max-w-xl"
                style={{ color: 'var(--text-secondary)' }}
              >
                Every transient feeds our acoustic core—translating sub-millisecond
                frequency peaks into physical wave displacement and spatial panning.
              </p>
            </div>

            {/* Cards + Animated Signal Beam Spine */}
            <div ref={cardsContainerRef} className="relative pl-6 sm:pl-8 space-y-4">
              {/* Vertical Signal Beam Conduit */}
              <div
                aria-hidden="true"
                className="absolute left-[7px] top-6 bottom-6 w-[2px] overflow-hidden rounded-full"
                style={{ backgroundColor: 'var(--border-hairline)' }}
              >
                <div
                  className="signal-beam-dot w-full h-24 rounded-full"
                  style={{
                    background:
                      'linear-gradient(180deg, transparent, var(--accent-emerald), var(--accent-violet), transparent)',
                  }}
                />
              </div>

              {ENGINE_FEATURES.map((feature) => {
                const Icon = feature.icon;
                const isViolet = feature.accent === 'violet';
                return (
                  <div key={feature.id} className="engine-feature-card relative">
                    {/* Conduit Node */}
                    <span
                      aria-hidden="true"
                      className="absolute -left-6 sm:-left-8 top-7 size-4 rounded-full border-2 flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: isViolet
                          ? 'var(--accent-violet)'
                          : 'var(--accent-emerald)',
                      }}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        style={{
                          backgroundColor: isViolet
                            ? 'var(--accent-violet)'
                            : 'var(--accent-emerald)',
                        }}
                      />
                    </span>

                    <SpotlightCard className="p-5 sm:p-6">
                      <div className="flex items-start gap-4">
                        <div
                          className="shrink-0 size-11 rounded-xl flex items-center justify-center border"
                          style={{
                            backgroundColor: isViolet
                              ? 'rgba(139, 92, 246, 0.12)'
                              : 'rgba(16, 185, 129, 0.12)',
                            borderColor: isViolet
                              ? 'rgba(139, 92, 246, 0.28)'
                              : 'rgba(16, 185, 129, 0.28)',
                          }}
                        >
                          <Icon
                            className="size-5"
                            style={{
                              color: isViolet
                                ? 'var(--accent-violet-text)'
                                : 'var(--accent-emerald-text)',
                            }}
                            aria-hidden="true"
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-display font-semibold text-lg tracking-tight">
                              {feature.title}
                            </h3>
                            <span
                              className="font-mono-tabular text-[11px] uppercase px-2 py-0.5 rounded-md border"
                              style={{
                                borderColor: 'var(--border-hairline)',
                                backgroundColor: 'var(--bg-pill)',
                                color: isViolet
                                  ? 'var(--accent-violet-text)'
                                  : 'var(--accent-emerald-text)',
                              }}
                            >
                              {feature.metric}
                            </span>
                          </div>

                          <p
                            className="text-sm leading-relaxed"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {feature.description}
                          </p>
                        </div>
                      </div>
                    </SpotlightCard>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
