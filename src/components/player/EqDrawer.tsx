import { useEffect, useRef } from 'react';
import { Headphones, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { audioEngine, type EqSettings } from '../../lib/audioEngine';

interface EqDrawerProps {
  open: boolean;
  eq: EqSettings;
  spatialEnabled: boolean;
  isPlaying: boolean;
  onChangeEq: (next: EqSettings) => void;
  onToggleSpatial: () => void;
  onClose: () => void;
}

const EQ_PRESETS: { id: string; label: string; eq: EqSettings }[] = [
  { id: 'flat', label: 'Flat Reference', eq: { lowDb: 0, midDb: 0, highDb: 0 } },
  { id: 'bass', label: 'Sub-Bass Boost', eq: { lowDb: 6, midDb: -1, highDb: 2 } },
  { id: 'air', label: 'Studio Air', eq: { lowDb: 1, midDb: 2, highDb: 6 } },
  { id: 'warm', label: 'Midnight Warmth', eq: { lowDb: 4, midDb: 1, highDb: -3 } },
];

const EQ_BAR_COUNT = 24;

export function EqDrawer({
  open,
  eq,
  spatialEnabled,
  isPlaying,
  onChangeEq,
  onToggleSpatial,
  onClose,
}: EqDrawerProps) {
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    let rafId = 0;

    const tick = () => {
      const bins = audioEngine.getByteFrequencyData();
      for (let i = 0; i < EQ_BAR_COUNT; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const binIdx = Math.min(60, Math.floor((i / EQ_BAR_COUNT) * 56));
        const val = isPlaying ? Math.max(0.1, (bins[binIdx] ?? 0) / 255) : 0.1;
        el.style.transform = `scaleY(${val.toFixed(3)})`;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, open]);

  if (!open) return null;

  const formatDb = (db: number) => `${db > 0 ? '+' : ''}${db} dB`;

  return (
    <section
      aria-label="Spatial Equalizer Drawer"
      className="soniq-glass-elevated rounded-2xl p-4 sm:p-5 shrink-0 border"
      style={{ borderColor: 'var(--border-strong)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span
            className="size-8 rounded-xl flex items-center justify-center border"
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              borderColor: 'rgba(16, 185, 129, 0.35)',
            }}
          >
            <SlidersHorizontal
              className="size-4"
              style={{ color: 'var(--accent-emerald-text)' }}
              aria-hidden="true"
            />
          </span>
          <div>
            <h2 className="font-display font-semibold text-sm leading-none">
              3-Band Parametric EQ &amp; Spatial Stage
            </h2>
            <p
              className="font-mono-tabular text-[11px] mt-1"
              style={{ color: 'var(--text-muted)' }}
            >
              Real-time Web Audio BiquadFilterNode shaping
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleSpatial}
            aria-pressed={spatialEnabled}
            className="focus-ring h-9 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: spatialEnabled
                ? 'rgba(16, 185, 129, 0.15)'
                : 'var(--bg-pill)',
              borderColor: spatialEnabled
                ? 'rgba(16, 185, 129, 0.45)'
                : 'var(--border-hairline)',
              color: spatialEnabled
                ? 'var(--accent-emerald-text)'
                : 'var(--text-secondary)',
            }}
          >
            <Headphones className="size-3.5" aria-hidden="true" />
            <span>Spatial 3D: {spatialEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeEq({ lowDb: 0, midDb: 0, highDb: 0 })}
            aria-label="Reset EQ to flat"
            className="focus-ring h-9 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close EQ drawer"
            className="focus-ring size-9 rounded-full border flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        {/* 3 Parametric Band Sliders */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono-tabular">
              <label htmlFor="eq-low">Low · 85 Hz</label>
              <span style={{ color: 'var(--accent-emerald-text)' }}>
                {formatDb(eq.lowDb)}
              </span>
            </div>
            <input
              id="eq-low"
              type="range"
              min={-12}
              max={12}
              step={1}
              value={eq.lowDb}
              onChange={(e) =>
                onChangeEq({ ...eq, lowDb: Number(e.target.value) })
              }
              className="focus-ring soniq-range w-full"
              style={{
                background: `linear-gradient(90deg, var(--accent-emerald) ${
                  ((eq.lowDb + 12) / 24) * 100
                }%, var(--border-strong) ${((eq.lowDb + 12) / 24) * 100}%)`,
              }}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono-tabular">
              <label htmlFor="eq-mid">Mid · 1.0 kHz</label>
              <span style={{ color: 'var(--accent-emerald-text)' }}>
                {formatDb(eq.midDb)}
              </span>
            </div>
            <input
              id="eq-mid"
              type="range"
              min={-12}
              max={12}
              step={1}
              value={eq.midDb}
              onChange={(e) =>
                onChangeEq({ ...eq, midDb: Number(e.target.value) })
              }
              className="focus-ring soniq-range w-full"
              style={{
                background: `linear-gradient(90deg, var(--accent-emerald) ${
                  ((eq.midDb + 12) / 24) * 100
                }%, var(--border-strong) ${((eq.midDb + 12) / 24) * 100}%)`,
              }}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-mono-tabular">
              <label htmlFor="eq-high">High · 7.5 kHz</label>
              <span style={{ color: 'var(--accent-violet-text)' }}>
                {formatDb(eq.highDb)}
              </span>
            </div>
            <input
              id="eq-high"
              type="range"
              min={-12}
              max={12}
              step={1}
              value={eq.highDb}
              onChange={(e) =>
                onChangeEq({ ...eq, highDb: Number(e.target.value) })
              }
              className="focus-ring soniq-range w-full"
              style={{
                background: `linear-gradient(90deg, var(--accent-violet) ${
                  ((eq.highDb + 12) / 24) * 100
                }%, var(--border-strong) ${((eq.highDb + 12) / 24) * 100}%)`,
              }}
            />
          </div>
        </div>

        {/* Presets + Live FFT Mini Strip */}
        <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-center gap-3">
          <div className="flex flex-wrap gap-1.5 flex-1">
            {EQ_PRESETS.map((preset) => {
              const active =
                eq.lowDb === preset.eq.lowDb &&
                eq.midDb === preset.eq.midDb &&
                eq.highDb === preset.eq.highDb;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChangeEq(preset.eq)}
                  aria-pressed={active}
                  className="focus-ring min-h-8 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? 'rgba(139, 92, 246, 0.16)'
                      : 'var(--bg-pill)',
                    borderColor: active
                      ? 'rgba(139, 92, 246, 0.48)'
                      : 'var(--border-hairline)',
                    color: active
                      ? 'var(--accent-violet-text)'
                      : 'var(--text-secondary)',
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div
            className="h-10 w-full sm:w-36 px-2 py-1.5 rounded-xl border flex items-end gap-[2px] shrink-0"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
            }}
            aria-hidden="true"
          >
            {Array.from({ length: EQ_BAR_COUNT }).map((_, i) => (
              <div
                key={i}
                ref={(el) => {
                  barRefs.current[i] = el;
                }}
                className="flex-1 h-full origin-bottom rounded-full will-change-transform"
                style={{
                  transform: 'scaleY(0.1)',
                  background:
                    i > 16
                      ? 'var(--accent-violet)'
                      : 'var(--accent-emerald)',
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
