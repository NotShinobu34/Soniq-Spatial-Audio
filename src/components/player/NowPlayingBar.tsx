import { useEffect, useRef, type RefObject } from 'react';
import {
  ArrowLeftRight,
  Disc3,
  Heart,
  ListMusic,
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
import { audioEngine, type EqSettings } from '../../lib/audioEngine';
import type { RepeatMode, Track } from '../../types/soniq';
import { EqDrawer } from './EqDrawer';
import { TrackArtwork } from './TrackArtwork';

interface NowPlayingBarProps {
  activeTrack: Track | null;
  canPlay: boolean;
  isPlaying: boolean;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  isLiked: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  automixEnabled: boolean;
  eqOpen: boolean;
  eq: EqSettings;
  spatialEnabled: boolean;
  lyricsActive: boolean;
  queueOpen: boolean;
  queueCount: number;
  stageMode: boolean;
  volume: number;
  isMuted: boolean;
  onTogglePlay: () => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (sec: number) => void;
  onToggleLike: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutomix: () => void;
  onToggleEq: () => void;
  onCloseEq: () => void;
  onChangeEq: (next: EqSettings) => void;
  onToggleSpatial: () => void;
  onToggleLyrics: () => void;
  onToggleQueue: () => void;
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
  canPlay,
  isPlaying,
  playbackTimeRef,
  seekVersion,
  isLiked,
  shuffle,
  repeat,
  automixEnabled,
  eqOpen,
  eq,
  spatialEnabled,
  lyricsActive,
  queueOpen,
  queueCount,
  stageMode,
  volume,
  isMuted,
  onTogglePlay,
  onStepTrack,
  onScrub,
  onToggleLike,
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutomix,
  onToggleEq,
  onCloseEq,
  onChangeEq,
  onToggleSpatial,
  onToggleLyrics,
  onToggleQueue,
  onToggleStageMode,
  onChangeVolume,
  onToggleMute,
}: NowPlayingBarProps) {
  const durationSec = activeTrack?.durationSec ?? 0;
  const effectiveVolume = isMuted ? 0 : volume;

  const scrubberRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const isScrubbingRef = useRef(false);
  const lastShownSecRef = useRef(-1);

  useEffect(() => {
    const safeDuration = Math.max(1, durationSec);

    const syncScrubberDom = (sec: number) => {
      const clamped = activeTrack
        ? Math.max(0, Math.min(sec, safeDuration))
        : 0;
      const whole = Math.floor(clamped);
      const pct =
        activeTrack && durationSec > 0
          ? Math.min(100, Math.max(0, (clamped / durationSec) * 100))
          : 0;

      if (elapsedRef.current && lastShownSecRef.current !== whole) {
        lastShownSecRef.current = whole;
        elapsedRef.current.textContent = formatTimeShort(clamped);
      }

      if (scrubberRef.current) {
        scrubberRef.current.style.background = `linear-gradient(90deg, var(--accent-dynamic) ${pct.toFixed(
          2
        )}%, var(--border-strong) ${pct.toFixed(2)}%)`;
        if (!isScrubbingRef.current) {
          scrubberRef.current.value = String(whole);
        }
      }
    };

    lastShownSecRef.current = -1;
    syncScrubberDom(playbackTimeRef.current);

    if (!isPlaying || !activeTrack) return;

    let rafId = 0;
    const tick = () => {
      const mediaTime =
        audioEngine.getPlaybackTimeSec() ?? playbackTimeRef.current;
      syncScrubberDom(mediaTime);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeTrack, durationSec, isPlaying, playbackTimeRef, seekVersion]);

  const repeatLabel =
    repeat === 'one'
      ? 'Repeat one track'
      : repeat === 'all'
      ? 'Repeat playlist'
      : 'Enable repeat';

  return (
    <footer
      aria-label="Now playing controls"
      className="relative soniq-glass-elevated soniq-dock-blur rounded-2xl px-3 sm:px-5 py-2.5 sm:py-3 shrink-0"
    >
      {/* Floating 5-Band EQ Popover anchored above the bottom bar */}
      <EqDrawer
        open={eqOpen}
        eq={eq}
        spatialEnabled={spatialEnabled}
        isPlaying={isPlaying}
        onChangeEq={onChangeEq}
        onToggleSpatial={onToggleSpatial}
        onClose={onCloseEq}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(240px,1.2fr)_auto] items-center gap-2.5 md:gap-3">
        {/* Left: Active Track Cover + Metadata + Like Toggle */}
        <div className="flex items-center gap-2.5 min-w-0">
          <TrackArtwork
            gradient={
              activeTrack?.coverGradient ??
              'linear-gradient(135deg, #064e3b 0%, #10b981 48%, #312e81 100%)'
            }
            artworkUrl={activeTrack?.artworkUrl}
            title={activeTrack?.title ?? 'No track selected'}
            size="sm"
            isActive={Boolean(activeTrack)}
            isPlaying={isPlaying}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-display font-semibold text-sm truncate">
                {activeTrack?.title ?? 'No Track Selected'}
              </span>
              {activeTrack && (
                <span
                  className="hidden xl:inline-block font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded border shrink-0"
                  style={{
                    borderColor: 'var(--accent-dynamic)',
                    color: 'var(--accent-dynamic)',
                    backgroundColor: 'var(--accent-dynamic-glow)',
                  }}
                >
                  {activeTrack.source === 'local'
                    ? 'LOCAL'
                    : activeTrack.durationSec <= 35 && activeTrack.source === 'itunes'
                    ? '30S PREVIEW'
                    : 'FULL AUDIO'}
                </span>
              )}
            </div>
            <div
              className="text-xs truncate"
              style={{ color: 'var(--text-secondary)' }}
            >
              {activeTrack?.artist ?? 'Select a stream or import local audio'}
            </div>
          </div>

          <button
            type="button"
            disabled={!activeTrack}
            onClick={onToggleLike}
            aria-pressed={isLiked}
            aria-label={
              activeTrack
                ? isLiked
                  ? `Unlike ${activeTrack.title}`
                  : `Like ${activeTrack.title}`
                : 'Like track'
            }
            className="focus-ring size-11 rounded-full flex items-center justify-center transition-transform active:scale-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
            style={{
              color: isLiked ? 'var(--accent-dynamic)' : 'var(--text-secondary)',
            }}
          >
            <Heart
              className={`size-4 ${isLiked ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Center: Transport Controls + Progress Scrubber */}
        <div className="min-w-0 w-full flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-pressed={shuffle}
              aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
              className="focus-ring size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{
                color: shuffle ? 'var(--accent-dynamic)' : 'var(--text-secondary)',
                backgroundColor: shuffle ? 'var(--accent-dynamic-glow)' : 'transparent',
              }}
            >
              <Shuffle className="size-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={!activeTrack}
              onClick={() => onStepTrack(-1)}
              aria-label="Previous track"
              className="focus-ring size-9 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <SkipBack className="size-4 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={!canPlay}
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="focus-ring size-10 rounded-full text-white flex items-center justify-center transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-dynamic) 0%, var(--accent-dynamic-secondary) 100%)',
                boxShadow: '0 6px 20px -4px var(--accent-dynamic-glow)',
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
              disabled={!activeTrack}
              onClick={() => onStepTrack(1)}
              aria-label="Next track"
              className="focus-ring size-9 rounded-full flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <SkipForward className="size-4 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-pressed={repeat !== 'off'}
              aria-label={repeatLabel}
              className="focus-ring size-9 rounded-full flex items-center justify-center transition-colors cursor-pointer"
              style={{
                color:
                  repeat !== 'off'
                    ? 'var(--accent-dynamic)'
                    : 'var(--text-secondary)',
                backgroundColor:
                  repeat !== 'off' ? 'var(--accent-dynamic-glow)' : 'transparent',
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
              ref={elapsedRef}
              className="font-mono-tabular text-[11px] w-9 text-right shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              0:00
            </span>
            <input
              ref={scrubberRef}
              type="range"
              disabled={!activeTrack}
              min={0}
              max={Math.max(1, durationSec)}
              defaultValue={0}
              onPointerDown={() => {
                isScrubbingRef.current = true;
              }}
              onPointerUp={() => {
                isScrubbingRef.current = false;
              }}
              onPointerCancel={() => {
                isScrubbingRef.current = false;
              }}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (elapsedRef.current) {
                  elapsedRef.current.textContent = formatTimeShort(next);
                }
                onScrub(next);
              }}
              aria-label="Seek track progress"
              className="focus-ring soniq-range flex-1 min-w-0 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                background:
                  'linear-gradient(90deg, var(--accent-dynamic) 0%, var(--border-strong) 0%)',
              }}
            />
            <span
              className="font-mono-tabular text-[11px] w-9 shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              {formatTimeShort(durationSec)}
            </span>
          </div>
        </div>

        {/* Right: Automix (3s) + EQ Popover + Lyrics + Queue + 3D Stage + Volume Slider */}
        <div className="flex items-center justify-between md:justify-end gap-1 lg:gap-1.5 min-w-0 pr-0.5">
          <button
            type="button"
            onClick={onToggleAutomix}
            aria-pressed={automixEnabled}
            aria-label="Automix (3s Crossfade)"
            title="Automix (3s Crossfade)"
            className="focus-ring h-9 px-2 lg:px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: automixEnabled
                ? 'var(--accent-dynamic-glow)'
                : 'var(--bg-pill)',
              borderColor: automixEnabled
                ? 'var(--accent-dynamic)'
                : 'var(--border-hairline)',
              color: automixEnabled
                ? 'var(--text-primary)'
                : 'var(--text-secondary)',
            }}
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            <span className="hidden 2xl:inline whitespace-nowrap">Automix</span>
            <span className="font-mono-tabular text-[10px]">3s</span>
          </button>

          <button
            type="button"
            onClick={onToggleEq}
            aria-pressed={eqOpen}
            aria-label={eqOpen ? 'Close EQ popover' : 'Open EQ popover'}
            title="5-Band Equalizer"
            className="focus-ring h-9 px-2 lg:px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: eqOpen
                ? 'var(--accent-dynamic-glow)'
                : 'var(--bg-pill)',
              borderColor: eqOpen
                ? 'var(--accent-dynamic)'
                : 'var(--border-hairline)',
              color: eqOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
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
            title="Synced Lyrics"
            className="focus-ring h-9 px-2 lg:px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: lyricsActive
                ? 'var(--accent-dynamic-glow)'
                : 'var(--bg-pill)',
              borderColor: lyricsActive
                ? 'var(--accent-dynamic)'
                : 'var(--border-hairline)',
              color: lyricsActive
                ? 'var(--text-primary)'
                : 'var(--text-secondary)',
            }}
          >
            <Mic2 className="size-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">Lyrics</span>
          </button>

          <button
            type="button"
            onClick={onToggleQueue}
            aria-pressed={queueOpen}
            aria-label={queueOpen ? 'Close play queue drawer' : 'Open play queue drawer'}
            title={`Play Queue (${queueCount})`}
            className="focus-ring h-9 px-2 lg:px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: queueOpen
                ? 'var(--accent-dynamic-glow)'
                : 'var(--bg-pill)',
              borderColor: queueOpen
                ? 'var(--accent-dynamic)'
                : 'var(--border-hairline)',
              color: queueOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            <ListMusic className="size-3.5" aria-hidden="true" />
            <span className="hidden 2xl:inline">Queue</span>
            {queueCount > 0 && (
              <span className="font-mono-tabular text-[10px] opacity-80">
                {queueCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleStageMode}
            aria-pressed={stageMode}
            aria-label={stageMode ? 'Exit 3D Stage Mode' : 'Enter 3D Stage Mode'}
            title="3D Stage Mode"
            className="focus-ring h-9 px-2 lg:px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
            style={{
              backgroundColor: stageMode
                ? 'rgba(139, 92, 246, 0.22)'
                : 'var(--bg-pill)',
              borderColor: stageMode
                ? 'var(--accent-dynamic-secondary)'
                : 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {stageMode ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
            <span className="hidden 2xl:inline whitespace-nowrap">
              3D Stage
            </span>
            <Disc3 className="size-3.5 2xl:hidden" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute volume' : 'Mute volume'}
              aria-pressed={isMuted}
              className="focus-ring size-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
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
              className="focus-ring soniq-range w-12 sm:w-14 xl:w-16"
              style={{
                background: `linear-gradient(90deg, var(--accent-dynamic) ${Math.round(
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
