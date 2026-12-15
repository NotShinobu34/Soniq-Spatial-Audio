import { useEffect, useRef } from 'react';
import { Headphones, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  audioEngine,
  DEFAULT_EQ_SETTINGS,
  type EqSettings,
} from '../../lib/audioEngine';

interface EqDrawerProps {
  open: boolean;
  eq: EqSettings;
  spatialEnabled: boolean;
  isPlaying: boolean;
  onChangeEq: (next: EqSettings) => void;
  onToggleSpatial: () => void;
  onClose: () => void;
}

const EQ_BANDS: {
  key: keyof EqSettings;
  freqLabel: string;
  bandName: string;
}[] = [
  { key: 'subBass60', freqLabel: '60Hz', bandName: 'Sub-Bass' },
  { key: 'bass230', freqLabel: '230Hz', bandName: 'Bass' },
  { key: 'mid910', freqLabel: '910Hz', bandName: 'Mid' },
  { key: 'presence3k6', freqLabel: '3.6kHz', bandName: 'Presence' },
  { key: 'brilliance14k', freqLabel: '14kHz', bandName: 'Brilliance' },
];

const EQ_PRESETS: { id: string; label: string; eq: EqSettings }[] = [
  {
    id: 'flat',
    label: 'Flat',
    eq: { ...DEFAULT_EQ_SETTINGS },
  },
  {
    id: 'bass-boost',
    label: 'Bass Boost',
    eq: {
      subBass60: 7,
      bass230: 5,
      mid910: 0,
      presence3k6: 1,
      brilliance14k: 2,
    },
  },
  {
    id: 'vocal-clarity',
    label: 'Vocal Clarity',
    eq: {
      subBass60: -2,
      bass230: -1,
      mid910: 3,
      presence3k6: 5,
      brilliance14k: 3,
    },
  },
  {
    id: 'late-night-lofi',
    label: 'Late Night Lo-Fi',
    eq: {
      subBass60: 4,
      bass230: 2,
      mid910: 1,
      presence3k6: -3,
      brilliance14k: -6,
    },
  },
  {
    id: 'spatial-club',
    label: 'Spatial Club',
    eq: {
      subBass60: 6,
      bass230: 3,
      mid910: -1,
      presence3k6: 4,
      brilliance14k: 5,
    },
  },
];

const EQ_BAR_COUNT = 20;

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

  const formatDb = (db: number) => `${db > 0 ? '+' : ''}${db}dB`;

  const isPresetActive = (preset: EqSettings) =>
    preset.subBass60 === eq.subBass60 &&
    preset.bass230 === eq.bass230 &&
    preset.mid910 === eq.mid910 &&
    preset.presence3k6 === eq.presence3k6 &&
    preset.brilliance14k === eq.brilliance14k;

  return (
    <div
      role="dialog"
      aria-label="5-Band Parametric Equalizer"
      className="absolute bottom-full right-0 mb-3 z-40 w-[min(94vw,470px)] soniq-glass-elevated rounded-3xl p-4 sm:p-5 border shadow-2xl"
      style={{ borderColor: 'var(--border-strong)' }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="size-8 rounded-xl flex items-center justify-center border shrink-0"
            style={{
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              borderColor: 'var(--accent-dynamic)',
            }}
          >
            <SlidersHorizontal
              className="size-4"
              style={{ color: 'var(--accent-dynamic)' }}
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-sm leading-none truncate">
              5-Band Parametric EQ
            </h2>
            <p
              className="font-mono-tabular text-[11px] mt-1 truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              60Hz – 14kHz Web Audio BiquadFilter chain
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleSpatial}
            aria-pressed={spatialEnabled}
            aria-label={`Spatial 3D Audio ${spatialEnabled ? 'on' : 'off'}`}
            className="focus-ring h-8 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            style={{
              backgroundColor: spatialEnabled
                ? 'rgba(16, 185, 129, 0.15)'
                : 'var(--bg-pill)',
              borderColor: spatialEnabled
                ? 'var(--accent-dynamic)'
                : 'var(--border-hairline)',
              color: spatialEnabled
                ? 'var(--accent-emerald-text)'
                : 'var(--text-secondary)',
            }}
          >
            <Headphones className="size-3" aria-hidden="true" />
            <span>3D</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeEq({ ...DEFAULT_EQ_SETTINGS })}
            aria-label="Reset EQ to Flat"
            className="focus-ring size-8 rounded-full border flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close EQ popover"
            className="focus-ring size-8 rounded-full border flex items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 1-Click Presets */}
      <div
        className="flex flex-wrap gap-1.5 mb-4"
        role="group"
        aria-label="Equalizer presets"
      >
        {EQ_PRESETS.map((preset) => {
          const active = isPresetActive(preset.eq);
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChangeEq(preset.eq)}
              aria-pressed={active}
              className="focus-ring min-h-8 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: active
                  ? 'rgba(139, 92, 246, 0.18)'
                  : 'var(--bg-pill)',
                borderColor: active
                  ? 'var(--accent-dynamic)'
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

      {/* 5 Vertical Sliders (-12dB to +12dB) */}
      <div
        className="rounded-2xl p-3 sm:p-4 border mb-3"
        style={{
          backgroundColor: 'var(--bg-pill)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="grid grid-cols-5 gap-2">
          {EQ_BANDS.map((band) => {
            const val = eq[band.key];
            const pct = ((val + 12) / 24) * 100;
            const inputId = `eq-band-${band.key}`;
            return (
              <div
                key={band.key}
                className="flex flex-col items-center gap-2"
              >
                <span
                  className="font-mono-tabular text-[11px] font-medium"
                  style={{
                    color:
                      val !== 0
                        ? 'var(--accent-dynamic)'
                        : 'var(--text-secondary)',
                  }}
                >
                  {formatDb(val)}
                </span>

                <div className="relative flex items-center justify-center py-1">
                  <input
                    id={inputId}
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={val}
                    aria-label={`${band.freqLabel} ${band.bandName} gain`}
                    aria-valuetext={formatDb(val)}
                    onChange={(e) =>
                      onChangeEq({
                        ...eq,
                        [band.key]: Number(e.target.value),
                      })
                    }
                    className="focus-ring soniq-eq-vertical"
                    style={{
                      background: `linear-gradient(to top, var(--accent-dynamic) ${pct}%, var(--border-strong) ${pct}%)`,
                    }}
                  />
                </div>

                <label
                  htmlFor={inputId}
                  className="text-center cursor-pointer leading-tight"
                >
                  <div className="font-mono-tabular text-[11px] font-semibold">
                    {band.freqLabel}
                  </div>
                  <div
                    className="text-[10px] hidden sm:block mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {band.bandName}
                  </div>
                </label>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Output Spectrum Mini Strip */}
      <div
        className="h-7 px-2.5 py-1 rounded-xl border flex items-end gap-[3px]"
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
                i > 13
                  ? 'var(--accent-dynamic-secondary)'
                  : 'var(--accent-dynamic)',
            }}
          />
        ))}
      </div>
    </div>
  );
}
