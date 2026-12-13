import { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  HardDriveDownload,
  Layers,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { MaskedReveal } from '../ui/MaskedReveal';
import { SpotlightCard } from '../ui/SpotlightCard';

interface BentoChapterProps {
  onLaunchSandbox: () => void;
  reducedMotion: boolean;
}

const INITIAL_STEMS = [
  { id: 'vocals', label: 'Vocals', level: 82, active: true },
  { id: 'synths', label: 'Harmonics', level: 94, active: true },
  { id: 'drums', label: 'Transients', level: 76, active: true },
  { id: 'sub', label: 'Sub-Bass', level: 88, active: true },
];

export function BentoChapter({
  onLaunchSandbox,
  reducedMotion,
}: BentoChapterProps) {
  const [stems, setStems] = useState(INITIAL_STEMS);

  const toggleStem = (id: string) => {
    setStems((prev) =>
      prev.map((s) => (s.id === id ? { ...s, active: !s.active } : s))
    );
  };

  return (
    <section
      id="chapter-bento"
      aria-label="Audio Performance Metrics and Final Call to Action"
      className="relative min-h-[100dvh] flex flex-col justify-between pt-24 pb-12 sm:pt-32 sm:pb-16"
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Chapter Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: 'var(--accent-violet)' }}
              />
              <span
                className="text-xs font-mono-tabular uppercase tracking-widest"
                style={{ color: 'var(--accent-violet-text)' }}
              >
                Chapter 04 · Acoustic Telemetry
              </span>
            </div>

            <MaskedReveal reducedMotion={reducedMotion}>
              <h2 className="font-display font-bold tracking-[-0.03em] leading-[1.04] text-3xl sm:text-4xl lg:text-5xl text-balance">
                Engineered for Reference-Grade Listening
              </h2>
            </MaskedReveal>
          </div>

          <p
            className="text-sm sm:text-base max-w-md leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Every node in SONIQ’s streaming fabric is calibrated for studio headroom,
            deterministic handoff, and instant offline recall.
          </p>
        </div>

        {/* Asymmetric 6-Column Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-6 gap-4 sm:gap-5">
          {/* Tile 1 (Wide): 24-Bit FLAC Streaming Metrics */}
          <SpotlightCard className="md:col-span-4 p-6 sm:p-7">
            <div className="flex flex-col justify-between h-full gap-6">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <span
                    className="font-mono-tabular text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    Master Stream Pipeline
                  </span>
                  <h3 className="font-display font-semibold text-xl sm:text-2xl tracking-tight">
                    24-Bit / 192 kHz Uncompressed FLAC
                  </h3>
                </div>
                <div
                  className="size-10 rounded-xl flex items-center justify-center border shrink-0"
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    borderColor: 'rgba(16, 185, 129, 0.28)',
                  }}
                >
                  <Activity
                    className="size-5"
                    style={{ color: 'var(--accent-emerald-text)' }}
                    aria-hidden="true"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-mono-tabular">
                    <span>SONIQ Studio Master</span>
                    <span style={{ color: 'var(--accent-emerald-text)' }}>
                      9,216 kbps
                    </span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-pill)' }}
                  >
                    <div
                      className="h-full rounded-full w-[94%]"
                      style={{
                        background:
                          'linear-gradient(90deg, var(--accent-emerald), var(--accent-violet))',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div
                    className="flex justify-between text-xs font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>Standard Lossy Stream</span>
                    <span>320 kbps</span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-pill)' }}
                  >
                    <div
                      className="h-full rounded-full w-[12%]"
                      style={{ backgroundColor: 'var(--text-muted)' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Tile 2 (Narrow): Sub-15ms Cross-Device Handoff */}
          <SpotlightCard className="md:col-span-2 p-6 sm:p-7">
            <div className="flex flex-col justify-between h-full gap-5">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="size-10 rounded-xl flex items-center justify-center border"
                  style={{
                    backgroundColor: 'rgba(139, 92, 246, 0.12)',
                    borderColor: 'rgba(139, 92, 246, 0.28)',
                  }}
                >
                  <Zap
                    className="size-5"
                    style={{ color: 'var(--accent-violet-text)' }}
                    aria-hidden="true"
                  />
                </div>
                <span
                  className="font-mono-tabular text-[11px] uppercase px-2.5 py-0.5 rounded-full border"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--accent-emerald-text)',
                  }}
                >
                  SYNC LOCKED
                </span>
              </div>

              <div>
                <div className="font-display font-bold text-3xl sm:text-4xl tracking-tight font-mono-tabular">
                  &lt; 15 ms
                </div>
                <h3 className="font-display font-semibold text-base mt-1">
                  Cross-Device Handoff
                </h3>
                <p
                  className="text-xs sm:text-sm mt-1.5 leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Seamless acoustic state transfer from desktop DAC to spatial
                  headphones without phase drift.
                </p>
              </div>
            </div>
          </SpotlightCard>

          {/* Tile 3 (Medium): Neural Stem Separation */}
          <SpotlightCard className="md:col-span-3 p-6 sm:p-7">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span
                    className="font-mono-tabular text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--accent-violet-text)' }}
                  >
                    Interactive Stem Isolation
                  </span>
                  <h3 className="font-display font-semibold text-xl tracking-tight mt-0.5">
                    Neural Stem Separation
                  </h3>
                </div>
                <Layers
                  className="size-5 shrink-0"
                  style={{ color: 'var(--accent-violet-text)' }}
                  aria-hidden="true"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {stems.map((stem) => (
                  <button
                    key={stem.id}
                    type="button"
                    onClick={() => toggleStem(stem.id)}
                    aria-pressed={stem.active}
                    className="focus-ring text-left p-3 rounded-xl border transition-all duration-150 cursor-pointer"
                    style={{
                      backgroundColor: stem.active
                        ? 'rgba(16, 185, 129, 0.1)'
                        : 'var(--bg-pill)',
                      borderColor: stem.active
                        ? 'rgba(16, 185, 129, 0.4)'
                        : 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between text-xs font-medium">
                      <span>{stem.label}</span>
                      <span
                        className="font-mono-tabular text-[11px]"
                        style={{
                          color: stem.active
                            ? 'var(--accent-emerald-text)'
                            : 'var(--text-muted)',
                        }}
                      >
                        {stem.active ? `${stem.level}%` : 'MUTED'}
                      </span>
                    </div>
                    <div
                      className="mt-2 h-1.5 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--border-hairline)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: stem.active ? `${stem.level}%` : '6%',
                          backgroundColor: stem.active
                            ? 'var(--accent-emerald)'
                            : 'var(--text-muted)',
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </SpotlightCard>

          {/* Tile 4 (Medium): Offline Lossless Caching */}
          <SpotlightCard className="md:col-span-3 p-6 sm:p-7">
            <div className="flex flex-col justify-between h-full gap-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span
                    className="font-mono-tabular text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    Predictive Edge Vault
                  </span>
                  <h3 className="font-display font-semibold text-xl tracking-tight mt-0.5">
                    Offline Lossless Caching
                  </h3>
                </div>
                <HardDriveDownload
                  className="size-5 shrink-0"
                  style={{ color: 'var(--accent-emerald-text)' }}
                  aria-hidden="true"
                />
              </div>

              <p
                className="text-sm leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                Pre-stages your next three mood transitions in encrypted local
                FLAC blocks so tunnels, flights, and zero-signal zones never break
                playback.
              </p>

              <div
                className="flex items-center justify-between pt-3 border-t text-xs font-mono-tabular"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck
                    className="size-4"
                    style={{ color: 'var(--accent-emerald-text)' }}
                    aria-hidden="true"
                  />
                  AES-256 LOCAL VAULT
                </span>
                <span style={{ color: 'var(--accent-emerald-text)' }}>
                  0.0 MS BUFFER
                </span>
              </div>
            </div>
          </SpotlightCard>
        </div>

        {/* High-Contrast Final CTA Bar (leaving center bottom clear for settled 3D disc) */}
        <SpotlightCard elevated className="p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <div
                className="font-mono-tabular text-xs uppercase tracking-widest"
                style={{ color: 'var(--accent-emerald-text)' }}
              >
                Ready for Pure Lossless Spatial Audio
              </div>
              <h3 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
                Step Inside the SONIQ Listening Room
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onLaunchSandbox}
                className="focus-ring h-12 px-6 rounded-full text-sm font-semibold text-white inline-flex items-center gap-2 transition-transform duration-150 active:scale-95 cursor-pointer"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                  boxShadow: '0 10px 28px -6px var(--accent-emerald-glow)',
                }}
              >
                <span>Open Live Sandbox</span>
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </SpotlightCard>
      </div>

      {/* Subtle Spacer + Studio Footer */}
      <footer
        className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 mt-20 pt-6 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs"
        style={{
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="font-mono-tabular">
          SONIQ SPATIAL AUDIO · DESIGNED FOR 24-BIT / 192 KHZ FIDELITY
        </div>
        <div className="font-mono-tabular">
          MIDNIGHT STUDIO &amp; ALABASTER VINYL CALIBRATED
        </div>
      </footer>
    </section>
  );
}
