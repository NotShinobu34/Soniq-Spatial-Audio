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
  onOpenWebPlayer: () => void;
  reducedMotion: boolean;
}

const INITIAL_STEMS = [
  { id: 'vocals', label: 'Vocals', level: 82, active: true },
  { id: 'synths', label: 'Harmonics', level: 94, active: true },
  { id: 'drums', label: 'Transients', level: 76, active: true },
  { id: 'sub', label: 'Sub-Bass', level: 88, active: true },
];

export function BentoChapter({
  onOpenWebPlayer,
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
                Engineered for Transparent Web Audio Fidelity
              </h2>
            </MaskedReveal>
          </div>

          <p
            className="text-sm sm:text-base max-w-md leading-relaxed"
            style={{ color: 'var(--text-secondary)' }}
          >
            Live browser DSP runs directly on your device today, alongside
            clearly marked roadmap targets for future streaming upgrades.
          </p>
        </div>

        {/* Asymmetric 6-Column Bento Grid */}
        <div className="grid grid-cols-1 md:grid-cols-6 gap-4 sm:gap-5">
          {/* Tile 1 (Wide): Web Audio Processing Pipeline */}
          <SpotlightCard className="md:col-span-4 p-6 sm:p-7">
            <div className="flex flex-col justify-between h-full gap-6">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono-tabular text-[11px] uppercase tracking-wider"
                      style={{ color: 'var(--accent-emerald-text)' }}
                    >
                      Live DSP Pipeline
                    </span>
                    <span
                      className="font-mono-tabular text-[10px] uppercase px-2 py-0.5 rounded-full border"
                      style={{
                        borderColor: 'rgba(16, 185, 129, 0.35)',
                        color: 'var(--accent-emerald-text)',
                      }}
                    >
                      Working Now
                    </span>
                  </div>
                  <h3 className="font-display font-semibold text-xl sm:text-2xl tracking-tight">
                    32-Bit Float Web Audio Graph &amp; 5-Band EQ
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
                    <span>Local Files &amp; Lossless Browser Input</span>
                    <span style={{ color: 'var(--accent-emerald-text)' }}>
                      Device Native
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
                          'linear-gradient(90deg, var(--accent-emerald), var(--accent-cyan), var(--accent-violet))',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div
                    className="flex justify-between text-xs font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>Server-Side 24-Bit / 192 kHz FLAC Vault</span>
                    <span>Planned</span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-pill)' }}
                  >
                    <div
                      className="h-full rounded-full w-[28%]"
                      style={{ backgroundColor: 'var(--accent-violet)' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Tile 2 (Narrow): FFT & Waveform Telemetry */}
          <SpotlightCard className="md:col-span-2 p-6 sm:p-7">
            <div className="flex flex-col justify-between h-full gap-5">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="size-10 rounded-xl flex items-center justify-center border"
                  style={{
                    backgroundColor: 'rgba(6, 182, 212, 0.12)',
                    borderColor: 'rgba(6, 182, 212, 0.28)',
                  }}
                >
                  <Zap
                    className="size-5"
                    style={{ color: 'var(--accent-cyan-text)' }}
                    aria-hidden="true"
                  />
                </div>
                <span
                  className="font-mono-tabular text-[10px] uppercase px-2.5 py-0.5 rounded-full border"
                  style={{
                    borderColor: 'rgba(16, 185, 129, 0.35)',
                    color: 'var(--accent-emerald-text)',
                  }}
                >
                  LIVE
                </span>
              </div>

              <div>
                <div className="font-display font-bold text-3xl sm:text-4xl tracking-tight font-mono-tabular">
                  60 fps
                </div>
                <h3 className="font-display font-semibold text-base mt-1">
                  Zero-Allocation Visualizer
                </h3>
                <p
                  className="text-xs sm:text-sm mt-1.5 leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Pre-allocated FFT and waveform buffers update visuals smoothly
                  outside React re-render cycles.
                </p>
              </div>
            </div>
          </SpotlightCard>

          {/* Tile 3 (Medium): Stem Separation UI Preview */}
          <SpotlightCard className="md:col-span-3 p-6 sm:p-7">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span
                    className="font-mono-tabular text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--accent-violet-text)' }}
                  >
                    Planned · Interactive UI Preview
                  </span>
                  <h3 className="font-display font-semibold text-xl tracking-tight mt-0.5">
                    Stem Isolation Controls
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

          {/* Tile 4 (Medium): Local Audio Import & Persistence */}
          <SpotlightCard className="md:col-span-3 p-6 sm:p-7">
            <div className="flex flex-col justify-between h-full gap-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span
                    className="font-mono-tabular text-[11px] uppercase tracking-wider"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    Working Now · Browser Storage
                  </span>
                  <h3 className="font-display font-semibold text-xl tracking-tight mt-0.5">
                    Local Audio &amp; State Recall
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
                Import your own audio files directly into the browser Web Player
                with zero upload required, while playlists, EQ curves, theme,
                and playback recovery persist in local storage.
              </p>

              <div
                className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t text-xs font-mono-tabular"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck
                    className="size-4"
                    style={{ color: 'var(--accent-emerald-text)' }}
                    aria-hidden="true"
                  />
                  LOCAL-FIRST AUDIO
                </span>
                <span style={{ color: 'var(--accent-emerald-text)' }}>
                  ZERO UPLOAD
                </span>
              </div>
            </div>
          </SpotlightCard>
        </div>

        {/* High-Contrast Final CTA Bar */}
        <SpotlightCard elevated className="p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <div
                className="font-mono-tabular text-xs uppercase tracking-widest"
                style={{ color: 'var(--accent-emerald-text)' }}
              >
                Ready to Explore the Listening Room
              </div>
              <h3 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
                Step Inside the SONIQ Web Player
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenWebPlayer}
                className="focus-ring soniq-cta-btn h-12 px-6 rounded-full text-sm font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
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
        id="site-footer"
        className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 mt-20 pt-6 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-center sm:text-left"
        style={{
          borderColor: 'var(--border-hairline)',
          color: 'var(--text-muted)',
        }}
      >
        <div className="font-mono-tabular">
          SONIQ SPATIAL AUDIO · WEB AUDIO API &amp; THREE.JS
        </div>
        <div className="font-mono-tabular">
          MIDNIGHT STUDIO &amp; ALABASTER VINYL THEMES
        </div>
      </footer>
    </section>
  );
}
