import { useEffect, useMemo, useRef } from 'react';
import { Minimize2, Moon, Sparkles, Sun } from 'lucide-react';
import type { ThemeMode, Track } from '../../types/soniq';
import { formatTimeShort } from './NowPlayingBar';

interface StageModeOverlayProps {
  track: Track | null;
  currentTimeSec: number;
  isPlaying: boolean;
  spatialEnabled: boolean;
  theme: ThemeMode;
  reducedMotion: boolean;
  onSeek: (sec: number) => void;
  onExitStageMode: () => void;
  onToggleTheme: () => void;
}

export function StageModeOverlay({
  track,
  currentTimeSec,
  isPlaying,
  spatialEnabled,
  theme,
  reducedMotion,
  onSeek,
  onExitStageMode,
  onToggleTheme,
}: StageModeOverlayProps) {
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const isLight = theme === 'light';

  const activeLineIndex = useMemo(() => {
    if (!track) return 0;
    let idx = 0;
    for (let i = 0; i < track.lyrics.length; i++) {
      if (currentTimeSec >= track.lyrics[i].time) {
        idx = i;
      }
    }
    return idx;
  }, [currentTimeSec, track]);

  useEffect(() => {
    const el = activeLineRef.current;
    if (!el) return;
    el.scrollIntoView({
      block: 'center',
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [activeLineIndex, reducedMotion]);

  return (
    <div className="flex-1 min-h-0 flex flex-col justify-between gap-4">
      {/* Top Stage Mode Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="soniq-glass rounded-full px-4 py-2 inline-flex items-center gap-2.5">
          <span
            className={`size-2 rounded-full ${
              isPlaying ? 'animate-pulse motion-reduce:animate-none' : ''
            }`}
            style={{ backgroundColor: 'var(--accent-emerald)' }}
          />
          <span className="font-mono-tabular text-xs uppercase tracking-wider">
            3D Stage Mode · {track ? track.bitrate : 'IDLE AMBIENT CORE'}
          </span>
          <span
            className="hidden sm:inline font-mono-tabular text-xs"
            style={{ color: 'var(--accent-violet-text)' }}
          >
            {spatialEnabled ? '· HRTF 360°' : '· Stereo PCM'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              isLight ? 'Switch to dark theme' : 'Switch to light theme'
            }
            className="focus-ring h-11 px-3.5 rounded-full soniq-glass inline-flex items-center gap-2 text-xs font-medium cursor-pointer"
          >
            {isLight ? (
              <Sun
                className="size-4"
                style={{ color: 'var(--accent-emerald-text)' }}
                aria-hidden="true"
              />
            ) : (
              <Moon
                className="size-4"
                style={{ color: 'var(--accent-emerald-text)' }}
                aria-hidden="true"
              />
            )}
            <span className="hidden sm:inline">
              {isLight ? 'Alabaster' : 'Midnight'}
            </span>
          </button>

          <button
            type="button"
            onClick={onExitStageMode}
            className="focus-ring h-11 px-4 rounded-full soniq-glass-elevated inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Minimize2 className="size-4" aria-hidden="true" />
            <span>Exit 3D Stage</span>
          </button>
        </div>
      </div>

      {/* Synced Lyrics Column Balanced Beside Centered 3D Vinyl */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 items-end lg:items-center gap-6">
        {/* Left area left open for the 3D Liquid-Glass Vinyl */}
        <div className="hidden lg:block lg:col-span-6" aria-hidden="true" />

        {/* Right: Synced Lyrics & Track Telemetry */}
        <div className="lg:col-span-6 flex flex-col max-h-[42vh] lg:max-h-[58vh] soniq-glass rounded-3xl p-5 sm:p-7">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-[var(--border-hairline)]">
            <div className="min-w-0">
              <div
                className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-wider"
                style={{ color: 'var(--accent-emerald-text)' }}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>Synced Acoustic Lyrics</span>
              </div>
              <h2 className="font-display font-bold text-xl sm:text-2xl truncate mt-0.5">
                {track ? track.title : 'Ready to Stream'}
              </h2>
              <p
                className="text-xs truncate"
                style={{ color: 'var(--text-secondary)' }}
              >
                {track
                  ? `${track.artist} · ${track.bpm} BPM · ${track.keySignature}`
                  : 'Choose a track or import local audio to activate live lyrics'}
              </p>
            </div>
          </div>

          <div
            className="flex-1 overflow-y-auto py-4 space-y-2.5 pr-1"
            aria-label="Synchronized track lyrics"
          >
            {track ? (
              track.lyrics.map((line, i) => {
                const isActive = i === activeLineIndex;
                const isPast = i < activeLineIndex;

                return (
                  <button
                    key={`${track.id}-${i}-${line.time}`}
                    ref={isActive ? activeLineRef : undefined}
                    type="button"
                    onClick={() => onSeek(line.time)}
                    className="focus-ring w-full text-left px-3 py-2 rounded-xl transition-all duration-300 flex items-baseline gap-3 cursor-pointer"
                    style={{
                      backgroundColor: isActive
                        ? 'rgba(16, 185, 129, 0.14)'
                        : 'transparent',
                      opacity: isActive ? 1 : isPast ? 0.65 : 0.48,
                    }}
                  >
                    <span
                      className="font-mono-tabular text-[11px] shrink-0"
                      style={{
                        color: isActive
                          ? 'var(--accent-emerald-text)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {formatTimeShort(line.time)}
                    </span>
                    <span
                      className={`font-display leading-snug transition-all duration-300 ${
                        isActive
                          ? 'text-lg sm:text-xl font-bold'
                          : 'text-sm sm:text-base font-medium'
                      }`}
                      style={{
                        color: isActive
                          ? 'var(--text-primary)'
                          : 'var(--text-secondary)',
                      }}
                    >
                      {line.text}
                    </span>
                  </button>
                );
              })
            ) : (
              <p
                className="text-sm py-4"
                style={{ color: 'var(--text-secondary)' }}
              >
                No active audio stream. Pick any track from Home, Search, or
                Your Library to begin playback.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
