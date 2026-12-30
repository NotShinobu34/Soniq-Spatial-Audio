import { useEffect, useRef } from 'react';
import {
  Activity,
  Compass,
  Headphones,
  Orbit,
  Sliders,
} from 'lucide-react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MaskedReveal } from '../ui/MaskedReveal';
import { SpotlightCard } from '../ui/SpotlightCard';

gsap.registerPlugin(ScrollTrigger);

interface EngineChapterProps {
  isPlaying: boolean;
  isDemoPlaying: boolean;
  isMuted: boolean;
  reducedMotion: boolean;
}

const ENGINE_FEATURES = [
  {
    id: 'spatial-audio',
    index: '01',
    title: 'Spatial Audio',
    status: 'Working',
    metric: 'WEB AUDIO BUS',
    description:
      'Routes audio through a live StereoPannerNode, gentle front/back low-pass depth filter, and toggleable ambient delay bus directly in the browser.',
    icon: Headphones,
    accent: 'emerald',
  },
  {
    id: 'sound-positioning',
    index: '02',
    title: 'Sound Positioning',
    status: 'Working',
    metric: 'X / Z + DISTANCE',
    description:
      'Drag or use keyboard controls on the 2D soundstage pad to steer left/right pan, front/back tonal warmth, and distance attenuation in real time.',
    icon: Compass,
    accent: 'cyan',
  },
  {
    id: 'audio-reactive-visuals',
    index: '03',
    title: 'Audio-Reactive Visuals',
    status: 'Working',
    metric: 'THREE.JS + GLSL',
    description:
      'Bass drives sphere breathing and wave displacement, mids accelerate the orbital rings, and highs illuminate metallic rims and highlights.',
    icon: Orbit,
    accent: 'violet',
  },
  {
    id: 'frequency-analysis',
    index: '04',
    title: 'Real-Time Frequency Analysis',
    status: 'Working',
    metric: '256-BIN ANALYSER',
    description:
      'Reads genuine FFT spectrum magnitudes and time-domain oscilloscope waveforms from the Web Audio AnalyserNode with zero simulated audio metrics.',
    icon: Activity,
    accent: 'emerald',
  },
  {
    id: 'immersive-experience',
    index: '05',
    title: 'Immersive Sound Experience',
    status: 'Hybrid',
    metric: 'PRESETS · HRTF PLANNED',
    description:
      'Instant Immersive, Studio, Ambient, and Cinema presets with 5-band parametric EQ work today. True measured HRTF profiles and neural audio embeddings are planned.',
    icon: Sliders,
    accent: 'violet',
  },
] as const;

function getAccentTokens(accent: 'emerald' | 'cyan' | 'violet') {
  if (accent === 'violet') {
    return {
      bg: 'rgba(139, 92, 246, 0.12)',
      border: 'rgba(139, 92, 246, 0.3)',
      solid: 'var(--accent-violet)',
      text: 'var(--accent-violet-text)',
    };
  }
  if (accent === 'cyan') {
    return {
      bg: 'rgba(6, 182, 212, 0.12)',
      border: 'rgba(6, 182, 212, 0.32)',
      solid: 'var(--accent-cyan)',
      text: 'var(--accent-cyan-text)',
    };
  }
  return {
    bg: 'rgba(16, 185, 129, 0.12)',
    border: 'rgba(16, 185, 129, 0.3)',
    solid: 'var(--accent-emerald)',
    text: 'var(--accent-emerald-text)',
  };
}

export function EngineChapter({
  isPlaying: _isPlaying,
  isDemoPlaying: _isDemoPlaying,
  isMuted: _isMuted,
  reducedMotion,
}: EngineChapterProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const cardsContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = cardsContainerRef.current;
    if (!container || reducedMotion) return;

    const cards = container.querySelectorAll('.engine-feature-card');
    const ctx = gsap.context(() => {
      gsap.fromTo(
        cards,
        { opacity: 0, x: 32, y: 14 },
        {
          opacity: 1,
          x: 0,
          y: 0,
          duration: 0.65,
          stagger: 0.1,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: container,
            start: 'top 82%',
            once: true,
          },
        }
      );
    }, container);

    return () => ctx.revert();
  }, [reducedMotion]);

  return (
    <section
      ref={sectionRef}
      id="chapter-engine"
      aria-label="Spatial Audio Sound Engine"
      className="relative min-h-[100dvh] flex items-center py-20 sm:py-28"
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-start gap-8 lg:gap-12 xl:gap-14">
          {/* Header: First on mobile, top of right column on desktop */}
          <div className="order-1 lg:col-start-6 lg:col-span-7 lg:row-start-1 space-y-3">
            <div className="inline-flex items-center gap-2">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: 'var(--accent-emerald)' }}
                aria-hidden="true"
              />
              <span
                className="text-xs font-mono-tabular uppercase tracking-widest"
                style={{ color: 'var(--accent-emerald-text)' }}
              >
                Chapter 02 · Sound Engine Architecture
              </span>
            </div>

            <MaskedReveal reducedMotion={reducedMotion}>
              <h2 className="font-display font-bold tracking-[-0.03em] leading-[1.06] text-3xl sm:text-4xl lg:text-5xl text-balance">
                Built on Real Browser Audio &amp; Living Optics
              </h2>
            </MaskedReveal>

            <p
              className="text-sm sm:text-base leading-relaxed max-w-2xl"
              style={{ color: 'var(--text-secondary)' }}
            >
              Every working control connects directly to the Web Audio API and
              Three.js scene. Capabilities still in development are labeled
              transparently below.
            </p>
          </div>

          {/* Left Column Sticky Spacer: sleek, uncluttered anchor pinning the vertical waveform until the end of the feature list */}
          <div className="order-2 lg:col-start-1 lg:col-span-5 lg:row-start-1 lg:row-span-2 soniq-sticky-stage flex flex-col items-center justify-center pointer-events-none">
            <div
              id="waveform-anchor-engine"
              aria-hidden="true"
              className="w-full max-w-[440px] h-[200px] sm:h-[260px] lg:h-[480px]"
            />
          </div>

          {/* Cards + Animated Signal Beam Spine: After visualization on mobile, right column on desktop */}
          <div className="order-3 lg:col-start-6 lg:col-span-7 lg:row-start-2">
            <div
              ref={cardsContainerRef}
              className="relative pl-6 sm:pl-8 space-y-3.5"
            >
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
                      'linear-gradient(180deg, transparent, var(--accent-emerald), var(--accent-cyan), var(--accent-violet), transparent)',
                  }}
                />
              </div>

              {ENGINE_FEATURES.map((feature) => {
                const Icon = feature.icon;
                const accent = getAccentTokens(feature.accent);
                return (
                  <div key={feature.id} className="engine-feature-card relative">
                    {/* Conduit Node */}
                    <span
                      aria-hidden="true"
                      className="absolute -left-6 sm:-left-8 top-6 size-4 rounded-full border-2 flex items-center justify-center"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: accent.solid,
                      }}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: accent.solid }}
                      />
                    </span>

                    <SpotlightCard className="p-4 sm:p-5 transition-transform duration-200 hover:-translate-y-0.5">
                      <div className="flex items-start gap-3.5 sm:gap-4">
                        <div
                          className="shrink-0 size-10 sm:size-11 rounded-xl flex items-center justify-center border"
                          style={{
                            backgroundColor: accent.bg,
                            borderColor: accent.border,
                          }}
                        >
                          <Icon
                            className="size-5"
                            style={{ color: accent.text }}
                            aria-hidden="true"
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-display font-semibold text-base sm:text-lg tracking-tight">
                              {feature.title}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="font-mono-tabular text-[10px] uppercase px-2 py-0.5 rounded-full border font-medium"
                                style={{
                                  borderColor:
                                    feature.status === 'Working'
                                      ? 'rgba(16, 185, 129, 0.35)'
                                      : 'rgba(139, 92, 246, 0.38)',
                                  backgroundColor:
                                    feature.status === 'Working'
                                      ? 'rgba(16, 185, 129, 0.1)'
                                      : 'rgba(139, 92, 246, 0.12)',
                                  color:
                                    feature.status === 'Working'
                                      ? 'var(--accent-emerald-text)'
                                      : 'var(--accent-violet-text)',
                                }}
                              >
                                {feature.status}
                              </span>
                              <span
                                className="font-mono-tabular text-[10px] uppercase px-2 py-0.5 rounded-md border"
                                style={{
                                  borderColor: 'var(--border-hairline)',
                                  backgroundColor: 'var(--bg-pill)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                {feature.metric}
                              </span>
                            </div>
                          </div>

                          <p
                            className="text-xs sm:text-sm leading-relaxed"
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
