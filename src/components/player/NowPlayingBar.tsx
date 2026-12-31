import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  ArrowLeftRight,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { type EqSettings } from '../../lib/audioEngine';
import { getActivePlaybackTimeSec } from '../../lib/playbackClock';
import type { PlaybackState, RepeatMode, Track } from '../../types/soniq';
import { EqDrawer } from './EqDrawer';
import { TrackArtwork } from './TrackArtwork';

interface NowPlayingBarProps {
  activeTrack: Track | null;
  canPlay: boolean;
  playbackState: PlaybackState;
  playbackTimeRef: RefObject<number>;
  bufferedPctRef: RefObject<number>;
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
  onReplayTrack: () => void;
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
  playbackState,
  playbackTimeRef,
  bufferedPctRef,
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
  onReplayTrack,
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
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);

  const durationSec = activeTrack?.durationSec ?? 0;
  const effectiveVolume = isMuted ? 0 : volume;
  const isPlaying = playbackState === 'playing';
  const isEnded = playbackState === 'ended';
  const isLoadingAudio =
    playbackState === 'resolving-source' ||
    playbackState === 'loading-metadata' ||
    playbackState === 'buffering' ||
    playbackState === 'seeking';

  const scrubberRef = useRef<HTMLInputElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const isPointerDraggingRef = useRef(false);
  const dragPreviewSecRef = useRef(0);
  const lastShownSecRef = useRef(-1);

  // Close Tools popover on outside click or Escape
  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setToolsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [toolsOpen]);

  useEffect(() => {
    const safeDuration = Math.max(1, durationSec);

    const paintTimeline = (sec: number) => {
      const clamped = activeTrack
        ? Math.max(0, Math.min(sec, safeDuration))
        : 0;
      const whole = Math.floor(clamped);
      const playPct =
        activeTrack && durationSec > 0
          ? Math.min(100, Math.max(0, (clamped / durationSec) * 100))
          : 0;
      const bufPct =
        activeTrack && durationSec > 0
          ? Math.min(100, Math.max(playPct, bufferedPctRef.current))
          : 0;

      if (elapsedRef.current && lastShownSecRef.current !== whole) {
        lastShownSecRef.current = whole;
        elapsedRef.current.textContent = formatTimeShort(clamped);
      }

      if (scrubberRef.current) {
        scrubberRef.current.style.background = `linear-gradient(90deg, var(--accent-dynamic) 0%, var(--accent-dynamic) ${playPct.toFixed(
          2
        )}%, rgba(148, 163, 184, 0.42) ${playPct.toFixed(
          2
        )}%, rgba(148, 163, 184, 0.42) ${bufPct.toFixed(
          2
        )}%, var(--border-strong) ${bufPct.toFixed(2)}%)`;

        if (!isPointerDraggingRef.current) {
          scrubberRef.current.value = String(whole);
        }
      }
    };

    lastShownSecRef.current = -1;
    paintTimeline(
      isPointerDraggingRef.current
        ? dragPreviewSecRef.current
        : playbackTimeRef.current
    );

    if (!isPlaying && !isLoadingAudio) return;

    let rafId = 0;
    const tick = () => {
      const sec = isPointerDraggingRef.current
        ? dragPreviewSecRef.current
        : getActivePlaybackTimeSec(activeTrack, playbackTimeRef.current);
      paintTimeline(sec);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeTrack,
    bufferedPctRef,
    durationSec,
    isLoadingAudio,
    isPlaying,
    playbackTimeRef,
    seekVersion,
  ]);

  const commitPointerDrag = () => {
    if (!isPointerDraggingRef.current) return;
    isPointerDraggingRef.current = false;
    onScrub(dragPreviewSecRef.current);
  };

  const stateHint =
    playbackState === 'resolving-source'
      ? 'Resolving stream…'
      : playbackState === 'loading-metadata'
      ? 'Loading…'
      : playbackState === 'buffering'
      ? 'Buffering…'
      : playbackState === 'seeking'
      ? 'Seeking…'
      : playbackState === 'error'
      ? 'Playback error'
      : null;

  const activeToolsCount =
    (lyricsActive ? 1 : 0) +
    (queueOpen ? 1 : 0) +
    (eqOpen ? 1 : 0) +
    (spatialEnabled ? 1 : 0) +
    (automixEnabled ? 1 : 0) +
    (stageMode ? 1 : 0);

  return (
    <footer
      aria-label="Now playing controls"
      className="relative soniq-glass-elevated soniq-dock-blur rounded-2xl px-3 sm:px-5 py-2.5 sm:py-3 shrink-0"
    >
      {/* Floating 5-Band EQ Popover */}
      <EqDrawer
        open={eqOpen}
        eq={eq}
        spatialEnabled={spatialEnabled}
        isPlaying={isPlaying}
        onChangeEq={onChangeEq}
        onToggleSpatial={onToggleSpatial}
        onClose={onCloseEq}
      />

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(240px,1.25fr)_auto] items-center gap-2.5 md:gap-4">
        {/* Left: Active Track Cover + Metadata + Like */}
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
                  className="hidden lg:inline-block font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded border shrink-0"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'var(--bg-pill)',
                  }}
                >
                  {activeTrack.bitrate}
                </span>
              )}
            </div>
            <div
              className="text-xs truncate flex items-center gap-1.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span className="truncate">
                {activeTrack?.artist ?? 'Search catalog or select a track'}
              </span>
              {stateHint && (
                <span
                  className="font-mono-tabular text-[10px] shrink-0"
                  style={{ color: 'var(--accent-emerald-text)' }}
                >
                  · {stateHint}
                </span>
              )}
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
            className="focus-ring size-10 rounded-full flex items-center justify-center transition-transform active:scale-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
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

        {/* Center: Core Transport + Progressive Seek Bar */}
        <div className="min-w-0 w-full flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-1.5 sm:gap-2">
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
              onClick={isEnded ? onReplayTrack : onTogglePlay}
              aria-label={
                isEnded
                  ? 'Replay track'
                  : isPlaying
                  ? 'Pause'
                  : playbackState === 'paused'
                  ? 'Resume'
                  : 'Play'
              }
              className="focus-ring size-10 rounded-full text-white flex items-center justify-center transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-dynamic) 0%, var(--accent-dynamic-secondary) 100%)',
                boxShadow: '0 6px 20px -4px var(--accent-dynamic-glow)',
              }}
            >
              {isLoadingAudio ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : isEnded ? (
                <RotateCcw className="size-4" aria-hidden="true" />
              ) : isPlaying ? (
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
                isPointerDraggingRef.current = true;
                dragPreviewSecRef.current = playbackTimeRef.current;
              }}
              onPointerUp={commitPointerDrag}
              onPointerCancel={commitPointerDrag}
              onChange={(e) => {
                const next = Number(e.target.value);
                dragPreviewSecRef.current = next;
                if (elapsedRef.current) {
                  elapsedRef.current.textContent = formatTimeShort(next);
                }
                if (!isPointerDraggingRef.current) {
                  onScrub(next);
                }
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

        {/* Right: Quick Queue/Lyrics + Volume + Clean Tools Popover */}
        <div className="flex items-center justify-between md:justify-end gap-1.5 min-w-0 pr-0.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleLyrics}
              aria-pressed={lyricsActive}
              aria-label={lyricsActive ? 'Close lyrics view' : 'Open lyrics view'}
              className="focus-ring h-9 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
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
              <span className="hidden lg:inline">Lyrics</span>
            </button>

            <button
              type="button"
              onClick={onToggleQueue}
              aria-pressed={queueOpen}
              aria-label={queueOpen ? 'Close play queue' : 'Open play queue'}
              className="focus-ring h-9 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              style={{
                backgroundColor: queueOpen
                  ? 'var(--accent-dynamic-glow)'
                  : 'var(--bg-pill)',
                borderColor: queueOpen
                  ? 'var(--accent-dynamic)'
                  : 'var(--border-hairline)',
                color: queueOpen
                  ? 'var(--text-primary)'
                  : 'var(--text-secondary)',
              }}
            >
              <ListMusic className="size-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Queue</span>
              {queueCount > 0 && (
                <span className="font-mono-tabular text-[10px] opacity-80">
                  {queueCount}
                </span>
              )}
            </button>

            {/* Secondary Features Grouped Inside Tools Popover */}
            <div ref={toolsRef} className="relative">
              <button
                type="button"
                onClick={() => setToolsOpen((prev) => !prev)}
                aria-expanded={toolsOpen}
                aria-haspopup="menu"
                aria-label="Audio tools and stage options"
                className="focus-ring h-9 px-2.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                style={{
                  backgroundColor: toolsOpen
                    ? 'var(--accent-dynamic-glow)'
                    : 'var(--bg-pill)',
                  borderColor: toolsOpen
                    ? 'var(--accent-dynamic)'
                    : 'var(--border-hairline)',
                  color: toolsOpen
                    ? 'var(--text-primary)'
                    : 'var(--text-secondary)',
                }}
              >
                <Wrench className="size-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Tools</span>
                {activeToolsCount > 0 && (
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--accent-emerald)' }}
                    aria-hidden="true"
                  />
                )}
              </button>

              {toolsOpen && (
                <div
                  role="menu"
                  aria-label="Player tools"
                  className="absolute bottom-full right-0 mb-3 z-50 w-60 soniq-popover rounded-2xl p-2 space-y-1"
                >
                  <div
                    className="px-2.5 py-1 font-mono-tabular text-[10px] uppercase tracking-wider"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Playback &amp; Audio Tools
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsOpen(false);
                      onToggleEq();
                    }}
                    className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between hover:bg-[var(--bg-pill)] cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                      <span>Equalizer (5-Band)</span>
                    </span>
                    <span
                      className="font-mono-tabular text-[10px]"
                      style={{
                        color: eqOpen
                          ? 'var(--accent-emerald-text)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {eqOpen ? 'OPEN' : 'FLAT'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={spatialEnabled}
                    onClick={onToggleSpatial}
                    className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between hover:bg-[var(--bg-pill)] cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Disc3 className="size-3.5" aria-hidden="true" />
                      <span>Spatial Orbit Effect</span>
                    </span>
                    <span
                      className="font-mono-tabular text-[10px]"
                      style={{
                        color: spatialEnabled
                          ? 'var(--accent-emerald-text)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {spatialEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={automixEnabled}
                    onClick={onToggleAutomix}
                    className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between hover:bg-[var(--bg-pill)] cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ArrowLeftRight className="size-3.5" aria-hidden="true" />
                      <span>Automix Crossfade (3s)</span>
                    </span>
                    <span
                      className="font-mono-tabular text-[10px]"
                      style={{
                        color: automixEnabled
                          ? 'var(--accent-emerald-text)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {automixEnabled ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setToolsOpen(false);
                      onToggleStageMode();
                    }}
                    className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between hover:bg-[var(--bg-pill)] cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Disc3 className="size-3.5" aria-hidden="true" />
                      <span>3D Stage Mode</span>
                    </span>
                    <span
                      className="font-mono-tabular text-[10px]"
                      style={{
                        color: stageMode
                          ? 'var(--accent-violet-text)'
                          : 'var(--text-muted)',
                      }}
                    >
                      {stageMode ? 'ON' : 'OFF'}
                    </span>
                  </button>

                  <div
                    className="h-px my-1"
                    style={{ backgroundColor: 'var(--border-hairline)' }}
                  />

                  <div className="flex items-center gap-1.5 px-1">
                    <button
                      type="button"
                      onClick={onToggleShuffle}
                      aria-pressed={shuffle}
                      className="focus-ring flex-1 h-8 rounded-lg border text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor: shuffle
                          ? 'var(--accent-dynamic-glow)'
                          : 'var(--bg-pill)',
                        borderColor: shuffle
                          ? 'var(--accent-dynamic)'
                          : 'var(--border-hairline)',
                      }}
                    >
                      Shuffle: {shuffle ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onCycleRepeat}
                      className="focus-ring flex-1 h-8 rounded-lg border text-[11px] font-medium cursor-pointer"
                      style={{
                        backgroundColor:
                          repeat !== 'off'
                            ? 'var(--accent-dynamic-glow)'
                            : 'var(--bg-pill)',
                        borderColor:
                          repeat !== 'off'
                            ? 'var(--accent-dynamic)'
                            : 'var(--border-hairline)',
                      }}
                    >
                      Repeat: {repeat.toUpperCase()}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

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
              className="focus-ring soniq-range w-14 sm:w-16"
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
