import { useCallback, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { Compass, RotateCcw } from 'lucide-react';
import type { SpatialPosition } from '../../lib/audioEngine';

interface SpatialStagePadProps {
  position: SpatialPosition;
  spatialEnabled: boolean;
  autoOrbit: boolean;
  isPlaying: boolean;
  onChange: (next: SpatialPosition) => void;
  onReset: () => void;
  onToggleAutoOrbit: () => void;
}

export function SpatialStagePad({
  position,
  spatialEnabled,
  autoOrbit,
  isPlaying,
  onChange,
  onReset,
  onToggleAutoOrbit,
}: SpatialStagePadProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const updateFromClientCoords = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
      const clampedX = Math.max(-1, Math.min(1, Number(nx.toFixed(2))));
      const clampedZ = Math.max(-1, Math.min(1, Number(ny.toFixed(2))));
      onChange({
        ...position,
        panX: clampedX,
        frontBackZ: clampedZ,
      });
    },
    [onChange, position]
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientCoords(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientCoords(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.2 : 0.1;
    let nextX = position.panX;
    let nextZ = position.frontBackZ;
    let handled = true;

    switch (e.key) {
      case 'ArrowLeft':
        nextX = Math.max(-1, Number((position.panX - step).toFixed(2)));
        break;
      case 'ArrowRight':
        nextX = Math.min(1, Number((position.panX + step).toFixed(2)));
        break;
      case 'ArrowUp':
        nextZ = Math.min(1, Number((position.frontBackZ + step).toFixed(2)));
        break;
      case 'ArrowDown':
        nextZ = Math.max(-1, Number((position.frontBackZ - step).toFixed(2)));
        break;
      case 'Home':
        onReset();
        return;
      default:
        handled = false;
    }

    if (handled) {
      e.preventDefault();
      onChange({ ...position, panX: nextX, frontBackZ: nextZ });
    }
  };

  const orbLeftPct = ((position.panX + 1) / 2) * 100;
  const orbTopPct = ((-position.frontBackZ + 1) / 2) * 100;
  const panLabel =
    Math.abs(position.panX) < 0.05
      ? 'Center'
      : position.panX < 0
        ? `${Math.round(Math.abs(position.panX) * 100)}% L`
        : `${Math.round(position.panX * 100)}% R`;
  const depthLabel =
    Math.abs(position.frontBackZ) < 0.05
      ? 'Mid'
      : position.frontBackZ > 0
        ? `${Math.round(position.frontBackZ * 100)}% Front`
        : `${Math.round(Math.abs(position.frontBackZ) * 100)}% Back`;

  const orbScale = Math.max(0.76, Math.min(1.22, 1.32 - position.distance * 0.2));

  return (
    <div
      className="rounded-2xl p-4 border space-y-4"
      style={{
        backgroundColor: 'var(--bg-pill)',
        borderColor: 'var(--border-hairline)',
      }}
      role="group"
      aria-label="Interactive spatial sound positioning controls"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
          <Compass
            className="size-3.5"
            style={{ color: 'var(--accent-cyan-text)' }}
            aria-hidden="true"
          />
          Spatial Stage Pad
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAutoOrbit}
            aria-pressed={autoOrbit}
            disabled={!spatialEnabled}
            className="focus-ring h-8 px-2.5 rounded-full text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              backgroundColor:
                autoOrbit && spatialEnabled
                  ? 'rgba(6, 182, 212, 0.16)'
                  : 'transparent',
              borderColor:
                autoOrbit && spatialEnabled
                  ? 'rgba(6, 182, 212, 0.45)'
                  : 'var(--border-hairline)',
              color:
                autoOrbit && spatialEnabled
                  ? 'var(--accent-cyan-text)'
                  : 'var(--text-secondary)',
            }}
          >
            Orbit: {autoOrbit && spatialEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={onReset}
            aria-label="Reset sound source to center position"
            className="focus-ring h-8 px-2.5 rounded-full text-[11px] font-medium border inline-flex items-center gap-1 transition-colors hover:border-emerald-500/40 cursor-pointer"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* 2D Radar Soundstage */}
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div
          ref={padRef}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleKeyDown}
          aria-label={`Sound source pad. Currently ${panLabel}, ${depthLabel}, ${position.distance.toFixed(1)} meters away. Use arrow keys or drag to reposition.`}
          className="focus-ring relative shrink-0 w-full max-w-[210px] aspect-square rounded-2xl border overflow-hidden select-none touch-none cursor-crosshair"
          style={{
            borderColor: spatialEnabled
              ? 'rgba(16, 185, 129, 0.32)'
              : 'var(--border-hairline)',
            background:
              'radial-gradient(circle at 50% 50%, rgba(16,185,129,0.12) 0%, rgba(6,182,212,0.06) 45%, rgba(139,92,246,0.05) 100%)',
          }}
        >
          {/* Axis Lines */}
          <div
            aria-hidden="true"
            className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-px"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          {/* Concentric Distance Rings */}
          <div
            aria-hidden="true"
            className="absolute inset-[16%] rounded-full border border-dashed"
            style={{ borderColor: 'var(--border-hairline)' }}
          />
          <div
            aria-hidden="true"
            className="absolute inset-[34%] rounded-full border"
            style={{ borderColor: 'var(--border-hairline)' }}
          />

          {/* Cardinal Labels */}
          <span
            aria-hidden="true"
            className="absolute top-1.5 left-1/2 -translate-x-1/2 font-mono-tabular text-[10px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Front
          </span>
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 left-1/2 -translate-x-1/2 font-mono-tabular text-[10px] uppercase tracking-wider"
            style={{ color: 'var(--text-muted)' }}
          >
            Back
          </span>
          <span
            aria-hidden="true"
            className="absolute left-2 top-1/2 -translate-y-1/2 font-mono-tabular text-[10px] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            L
          </span>
          <span
            aria-hidden="true"
            className="absolute right-2 top-1/2 -translate-y-1/2 font-mono-tabular text-[10px] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            R
          </span>

          {/* Vector Line from Listener to Source */}
          <svg
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
            viewBox="0 0 100 100"
          >
            <line
              x1="50"
              y1="50"
              x2={orbLeftPct}
              y2={orbTopPct}
              stroke={spatialEnabled ? 'var(--accent-emerald)' : 'var(--text-muted)'}
              strokeWidth="0.9"
              strokeDasharray="2.5 2.5"
              opacity={spatialEnabled ? 0.65 : 0.35}
            />
          </svg>

          {/* Center Listener Marker */}
          <div
            aria-hidden="true"
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 size-4 rounded-full border-2 flex items-center justify-center"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--text-secondary)',
            }}
          >
            <span
              className="size-1 rounded-full"
              style={{ backgroundColor: 'var(--text-primary)' }}
            />
          </div>

          {/* Draggable Sound Source Orb */}
          <div
            aria-hidden="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 transition-[left,top,transform] duration-75"
            style={{
              left: `${orbLeftPct}%`,
              top: `${orbTopPct}%`,
              transform: `translate(-50%, -50%) scale(${orbScale.toFixed(2)})`,
            }}
          >
            <span
              className={`block size-7 rounded-full border-2 ${
                isPlaying && spatialEnabled
                  ? 'animate-pulse motion-reduce:animate-none'
                  : ''
              }`}
              style={{
                background: spatialEnabled
                  ? 'radial-gradient(circle, #34d399 0%, #06b6d4 55%, #8b5cf6 100%)'
                  : 'var(--text-muted)',
                borderColor: '#ffffff',
                boxShadow: spatialEnabled
                  ? '0 0 18px rgba(16, 185, 129, 0.7)'
                  : '0 2px 6px rgba(0,0,0,0.4)',
              }}
            />
          </div>
        </div>

        {/* Fine-Grained Accessible Sliders */}
        <div className="flex-1 w-full space-y-3.5 min-w-0">
          {/* Left / Right Pan */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="spatial-pan-x"
                className="font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Left / Right
              </label>
              <span
                className="font-mono-tabular text-[11px]"
                style={{ color: 'var(--accent-emerald-text)' }}
              >
                {panLabel}
              </span>
            </div>
            <input
              id="spatial-pan-x"
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={position.panX}
              aria-valuetext={panLabel}
              onChange={(e) =>
                onChange({ ...position, panX: Number(e.target.value) })
              }
              className="focus-ring soniq-range w-full"
              style={{
                background: `linear-gradient(90deg, var(--accent-cyan) ${
                  ((position.panX + 1) / 2) * 100
                }%, var(--border-strong) ${((position.panX + 1) / 2) * 100}%)`,
              }}
            />
          </div>

          {/* Front / Back Depth */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="spatial-depth-z"
                className="font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Front / Back
              </label>
              <span
                className="font-mono-tabular text-[11px]"
                style={{ color: 'var(--accent-cyan-text)' }}
              >
                {depthLabel}
              </span>
            </div>
            <input
              id="spatial-depth-z"
              type="range"
              min={-1}
              max={1}
              step={0.01}
              value={position.frontBackZ}
              aria-valuetext={depthLabel}
              onChange={(e) =>
                onChange({ ...position, frontBackZ: Number(e.target.value) })
              }
              className="focus-ring soniq-range w-full"
              style={{
                background: `linear-gradient(90deg, var(--accent-emerald) ${
                  ((position.frontBackZ + 1) / 2) * 100
                }%, var(--border-strong) ${
                  ((position.frontBackZ + 1) / 2) * 100
                }%)`,
              }}
            />
          </div>

          {/* Distance */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="spatial-distance"
                className="font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Distance
              </label>
              <span
                className="font-mono-tabular text-[11px]"
                style={{ color: 'var(--accent-violet-text)' }}
              >
                {position.distance.toFixed(1)} m
              </span>
            </div>
            <input
              id="spatial-distance"
              type="range"
              min={0.5}
              max={3.0}
              step={0.05}
              value={position.distance}
              aria-valuetext={`${position.distance.toFixed(1)} meters`}
              onChange={(e) =>
                onChange({ ...position, distance: Number(e.target.value) })
              }
              className="focus-ring soniq-range w-full"
              style={{
                background: `linear-gradient(90deg, var(--accent-violet) ${
                  ((position.distance - 0.5) / 2.5) * 100
                }%, var(--border-strong) ${
                  ((position.distance - 0.5) / 2.5) * 100
                }%)`,
              }}
            />
          </div>

          <p
            className="text-[11px] leading-snug"
            style={{ color: 'var(--text-muted)' }}
          >
            {spatialEnabled
              ? 'Stereo pan, subtle low-pass depth & ambient delay respond live.'
              : 'Enable Spatial 3D or pick a preset to hear depth & distance cues.'}
          </p>
        </div>
      </div>
    </div>
  );
}
