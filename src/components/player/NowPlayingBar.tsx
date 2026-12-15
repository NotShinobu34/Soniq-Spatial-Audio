import {
  Disc3,
  Heart,
  Maximize2,
  Mic2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RepeatMode, Track } from '../../types/soniq';
import { TrackArtwork } from './TrackArtwork';

interface NowPlayingBarProps {
  activeTrack: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  isLiked: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  eqOpen: boolean;
  lyricsActive: boolean;
  stageMode: boolean;
  volume: number;
  isMuted: boolean;
  onTogglePlay: () => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (sec: number) => void;
  onToggleLike: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleEq: () => void;
  onToggleLyrics: () => void;
  onToggleStageMode: () => void;
  onChangeVolume: (nextVol: number) => void;
  onToggleMute: () => void;
}

export function formatTimeShort(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function NowPlayingBar({
  activeTrack,
  isPlaying,
  currentTimeSec,
  isLiked,
  shuffle,
  repeat,
  eqOpen,
  lyricsActive,
  stageMode,
  volume,
  isMuted,
  onTogglePlay,
  onStepTrack,
  onScrub,
  onToggleLike,
  onToggleShuffle,
  onCycleRepeat,
  onToggleEq,
  onToggleLyrics,
  onToggleStageMode,
  onChangeVolume,
  onToggleMute,
}: NowPlayingBarProps) {
  const progressPct = Math.min(
    100,
    Math.max(0, (currentTimeSec / Math.max(1, activeTrack.durationSec)) * 100)
  );
  const effectiveVolume = isMuted ? 0 : volume;

  const repeatLabel =
    repeat === 'one'
      ? 'Repeat one track'
      : repeat === 'all'
      ? 'Repeat playlist'
      : 'Enable repeat';

  return (
    <footer
      aria-label="Now playing controls"
      className="soniq-glass-elevated rounded-2xl px-3 sm:px-5 py-2.5 sm:py-3 shrink-0"
    >
      <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 md:gap-4">
        {/* Left: Active Track Cover + Metadata + Like Toggle */}
        <div className="md:col-span-4 flex items-center gap-3 min-w-0">
          <TrackArtwork
            gradient={activeTrack.coverGradient}
            artworkUrl={activeTrack.artworkUrl}
            title={activeTrack.title}
            size="sm"
            isActive
            isPlaying={isPlaying}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-semibold text-sm truncate">
                {activeTrack.title}
              </span>
              <span
                className="hidden xl:inline-block font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded border shrink-0"
                style={{
                  borderColor: 'rgba(16, 185, 129, 0.35)',
                  color: 'var(--accent-emerald-text)',
                  backgroundColor: 'rgba(16, 185, 129, 0.1)',
                }}
              >
                24-BIT
              </span>
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--text-secondary)' }}
            >
              {activeTrack.artist}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleLike}
            aria-pressed={isLiked}
            aria-label={isLiked ? `Unlike ${activeTrack.title}` : `Like ${activeTrack.title}`}
            className="focus-ring size-11 rounded-full flex items-center justify-center transition-transform active:scale-90 cursor-pointer shrink-0"
            style={{
              color: isLiked ? 'var(--accent-emerald)' : 'var(--text-secondary)',
            }}
          >
            <Heart
              className={`size-4 ${isLiked ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Center: Transport Controls + Progress Scrubber */}
        <div className="md:col-span-4 flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-pressed={shuffle}
              aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
              className="focus-ring size-10 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{
                color: shuffle ? 'var(--accent-emerald-text)' : 'var(--text-secondary)',
                backgroundColor: shuffle ? 'rgba(16, 185, 129, 0.14)' : 'transparent',
              }}
            >
              <Shuffle className="size-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onStepTrack(-1)}
              aria-label="Previous track"
              className="focus-ring size-10 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <SkipBack className="size-4 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="focus-ring size-11 rounded-full text-white flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                boxShadow: '0 6px 20px -4px var(--accent-emerald-glow)',
              }}
            >
              {isPlaying ? (
                <Pause className="size-4 fill-current" aria-hidden="true" />
              ) : (
                <Play
                  className="size-4 fill-current translate-x-[1px]"
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => onStepTrack(1)}
              aria-label="Next track"
              className="focus-ring size-10 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <SkipForward className="size-4 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-pressed={repeat !== 'off'}
              aria-label={repeatLabel}
              className="focus-ring size-10 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{
                color:
                  repeat !== 'off'
                    ? 'var(--accent-emerald-text)'
                    : 'var(--text-secondary)',
                backgroundColor:
                  repeat !== 'off' ? 'rgba(16, 185, 129, 0.14)' : 'transparent',
              }}
            >
              {repeat === 'one' ? (
                <Repeat1 className="size-4" aria-hidden="true" />
              ) : (
                <Repeat className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="w-full flex items-center gap-2.5">
            <span
              className="font-mono-tabular text-[11px] w-9 text-right shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              {formatTimeShort(currentTimeSec)}
            </span>
            <input
              type="range"
              min={0}
              max={activeTrack.durationSec}
              value={Math.floor(currentTimeSec)}
              onChange={(e) => onScrub(Number(e.target.value))}
              aria-label="Seek track progress"
              aria-valuetext={`${formatTimeShort(currentTimeSec)} of ${formatTimeShort(activeTrack.durationSec)}`}
              className="focus-ring soniq-range flex-1 min-w-0"
              style={{
                background: `linear-gradient(90deg, var(--accent-emerald) ${progressPct}%, var(--border-strong) ${progressPct}%)`,
              }}
            />
            <span
              className="font-mono-tabular text-[11px] w-9 shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              {formatTimeShort(activeTrack.durationSec)}
            </span>
          </div>
        </div>

        {/* Right: EQ Drawer Toggle + Lyrics Toggle + 3D Stage Toggle + Volume Slider */}
        <div className="md:col-span-4 flex items-center justify-between md:justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onToggleEq}
            aria-pressed={eqOpen}
            aria-label={eqOpen ? 'Close EQ drawer' : 'Open EQ drawer'}
            className="focus-ring h-10 px-2.5 sm:px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: eqOpen
                ? 'rgba(16, 185, 129, 0.16)'
                : 'var(--bg-pill)',
              borderColor: eqOpen
                ? 'rgba(16, 185, 129, 0.45)'
                : 'var(--border-hairline)',
              color: eqOpen
                ? 'var(--accent-emerald-text)'
                : 'var(--text-secondary)',
            }}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>EQ</span>
          </button>

          <button
            type="button"
            onClick={onToggleLyrics}
            aria-pressed={lyricsActive}
            aria-label={lyricsActive ? 'Close synced lyrics view' : 'Open synced lyrics view'}
            className="focus-ring h-10 px-2.5 sm:px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: lyricsActive
                ? 'rgba(16, 185, 129, 0.16)'
                : 'var(--bg-pill)',
              borderColor: lyricsActive
                ? 'rgba(16, 185, 129, 0.45)'
                : 'var(--border-hairline)',
              color: lyricsActive
                ? 'var(--accent-emerald-text)'
                : 'var(--text-secondary)',
            }}
          >
            <Mic2 className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Lyrics</span>
          </button>

          <button
            type="button"
            onClick={onToggleStageMode}
            aria-pressed={stageMode}
            aria-label={stageMode ? 'Exit 3D Stage Mode' : 'Enter 3D Stage Mode'}
            className="focus-ring h-10 px-2.5 sm:px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: stageMode
                ? 'rgba(139, 92, 246, 0.18)'
                : 'var(--bg-pill)',
              borderColor: stageMode
                ? 'rgba(139, 92, 246, 0.5)'
                : 'var(--border-hairline)',
              color: stageMode
                ? 'var(--accent-violet-text)'
                : 'var(--text-primary)',
            }}
          >
            {stageMode ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
            <span className="hidden lg:inline whitespace-nowrap">
              3D Stage
            </span>
            <Disc3 className="size-3.5 lg:hidden" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-1 min-w-[96px] sm:min-w-[118px]">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute volume' : 'Mute volume'}
              aria-pressed={isMuted}
              className="focus-ring size-10 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="size-4" aria-hidden="true" />
              ) : (
                <Volume2 className="size-4" aria-hidden="true" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(effectiveVolume * 100)}
              onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
              aria-label="Volume"
              aria-valuetext={`${Math.round(effectiveVolume * 100)}%`}
              className="focus-ring soniq-range w-16 sm:w-20"
              style={{
                background: `linear-gradient(90deg, var(--accent-emerald) ${Math.round(
                  effectiveVolume * 100
                )}%, var(--border-strong) ${Math.round(effectiveVolume * 100)}%)`,
              }}
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
