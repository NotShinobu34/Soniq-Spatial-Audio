import { useEffect, useRef, useState, type RefObject } from 'react';
import { AlertCircle, Disc3, Loader2, Music2, RotateCw } from 'lucide-react';
import { getActivePlaybackTimeSec } from '../../lib/playbackClock';
import type { LyricLine, LyricsSource, LyricsStatus, Track } from '../../types/soniq';

interface KaraokeLyricsListProps {
  trackId: string;
  trackProvider?: Track['provider'];
  lyrics: LyricLine[];
  lyricsSource?: LyricsSource;
  lyricsStatus?: LyricsStatus;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  isPlaying: boolean;
  isPreviewClip?: boolean;
  lyricsLoading?: boolean;
  reducedMotion: boolean;
  onSeek: (sec: number) => void;
  onRetryLyrics?: () => void;
  compact?: boolean;
}

export function KaraokeLyricsList({
  trackId,
  trackProvider,
  lyrics,
  lyricsSource,
  lyricsStatus = 'idle',
  playbackTimeRef,
  seekVersion,
  isPlaying,
  isPreviewClip = false,
  lyricsLoading = false,
  reducedMotion,
  onSeek,
  onRetryLyrics,
  compact = false,
}: KaraokeLyricsListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prevActiveIdxRef = useRef<number>(-1);
  const manualScrollUntilRef = useRef<number>(0);
  const [userScrolledAway, setUserScrolledAway] = useState(false);

  const isSynced =
    !isPreviewClip &&
    (lyricsSource === 'lrclib-synced' || lyricsSource === 'clashgram-synced');

  const isPlain =
    lyricsSource === 'lrclib-plain' || lyricsSource === 'clashgram-plain';

  // Reset active highlight and scroll pause when track changes
  useEffect(() => {
    const prevIdx = prevActiveIdxRef.current;
    if (prevIdx >= 0 && lineRefs.current[prevIdx]) {
      lineRefs.current[prevIdx]?.setAttribute('data-active', 'false');
      lineRefs.current[prevIdx]?.removeAttribute('aria-current');
    }
    prevActiveIdxRef.current = -1;
    manualScrollUntilRef.current = 0;
    setUserScrolledAway(false);
  }, [trackId, lyrics]);

  // Zero-re-render requestAnimationFrame loop driving active lyric highlight & scroll
  useEffect(() => {
    if (!isSynced || lyrics.length === 0) return;

    const syncActiveLine = (forceScroll = false) => {
      const currentTime = isPlaying
        ? getActivePlaybackTimeSec(
            { id: trackId, provider: trackProvider },
            playbackTimeRef.current
          )
        : playbackTimeRef.current;

      let nextIdx = -1;
      for (let i = 0; i < lyrics.length; i++) {
        if (currentTime >= lyrics[i].time) {
          nextIdx = i;
        }
      }

      const prevIdx = prevActiveIdxRef.current;
      if (nextIdx === prevIdx && !forceScroll) return;

      if (prevIdx >= 0) {
        const prevEl = lineRefs.current[prevIdx];
        if (prevEl) {
          prevEl.setAttribute('data-active', 'false');
          prevEl.removeAttribute('aria-current');
        }
      }

      if (nextIdx >= 0) {
        const nextEl = lineRefs.current[nextIdx];
        if (nextEl) {
          nextEl.setAttribute('data-active', 'true');
          nextEl.setAttribute('aria-current', 'true');
          if (forceScroll || performance.now() > manualScrollUntilRef.current) {
            nextEl.scrollIntoView({
              behavior: reducedMotion ? 'auto' : 'smooth',
              block: 'center',
            });
            if (userScrolledAway && performance.now() > manualScrollUntilRef.current) {
              setUserScrolledAway(false);
            }
          }
        }
      }

      prevActiveIdxRef.current = nextIdx;
    };

    syncActiveLine(true);

    if (!isPlaying) return;

    let rafId = 0;
    const tick = () => {
      syncActiveLine(false);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    isSynced,
    lyrics,
    playbackTimeRef,
    reducedMotion,
    seekVersion,
    trackId,
    userScrolledAway,
  ]);

  const handleManualScroll = () => {
    if (!isSynced || lyrics.length === 0) return;
    manualScrollUntilRef.current = performance.now() + 4500;
    if (!userScrolledAway) {
      setUserScrolledAway(true);
    }
  };

  if (lyricsLoading) {
    return (
      <div
        className="flex-1 flex flex-col items-center justify-center py-12 text-center gap-3"
        aria-live="polite"
      >
        <Loader2
          className="size-6 animate-spin motion-reduce:animate-none"
          style={{ color: 'var(--accent-emerald-text)' }}
          aria-hidden="true"
        />
        <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
          Matching lyrics…
        </p>
      </div>
    );
  }

  if (lyricsStatus === 'error') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-12 text-center gap-3 px-4">
        <AlertCircle className="size-6 text-red-400" aria-hidden="true" />
        <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
          Lyrics provider temporarily unavailable.
        </p>
        {onRetryLyrics && (
          <button
            type="button"
            onClick={onRetryLyrics}
            className="focus-ring h-9 px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <RotateCw className="size-3.5" aria-hidden="true" />
            <span>Retry Lyrics</span>
          </button>
        )}
      </div>
    );
  }

  if (lyricsStatus === 'instrumental' || lyricsSource === 'instrumental') {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-12 text-center gap-3 px-4">
        <div
          className="size-11 rounded-full flex items-center justify-center border"
          style={{
            backgroundColor: 'var(--bg-pill)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <Disc3
            className="size-5"
            style={{ color: 'var(--accent-emerald-text)' }}
            aria-hidden="true"
          />
        </div>
        <p className="text-sm sm:text-base font-medium" style={{ color: 'var(--text-secondary)' }}>
          This track is instrumental.
        </p>
      </div>
    );
  }

  if (lyrics.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-12 text-center gap-3 px-4">
        <div
          className="size-11 rounded-full flex items-center justify-center border"
          style={{
            backgroundColor: 'var(--bg-pill)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <Music2
            className="size-5"
            style={{ color: 'var(--text-muted)' }}
            aria-hidden="true"
          />
        </div>
        <p
          className="text-sm sm:text-base font-medium max-w-xs"
          style={{ color: 'var(--text-secondary)' }}
        >
          No lyrics found for this track.
        </p>
        {onRetryLyrics && (
          <button
            type="button"
            onClick={onRetryLyrics}
            className="focus-ring h-8 px-3 rounded-full border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <RotateCw className="size-3" aria-hidden="true" />
            <span>Check again</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col relative">
      {userScrolledAway && isSynced && (
        <div className="absolute bottom-3 right-3 z-20">
          <button
            type="button"
            onClick={() => {
              manualScrollUntilRef.current = 0;
              setUserScrolledAway(false);
              const idx = prevActiveIdxRef.current;
              if (idx >= 0) {
                lineRefs.current[idx]?.scrollIntoView({
                  behavior: reducedMotion ? 'auto' : 'smooth',
                  block: 'center',
                });
              }
            }}
            className="focus-ring h-8 px-3 rounded-full text-xs font-semibold text-white shadow-lg cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-emerald)',
            }}
          >
            Sync to current line
          </button>
        </div>
      )}

      <div
        ref={containerRef}
        onWheel={handleManualScroll}
        onTouchMove={handleManualScroll}
        className="flex-1 overflow-y-auto py-3 space-y-2 pr-1"
        aria-label={isSynced ? 'Time-synced track lyrics' : 'Plain track lyrics'}
      >
        {isPreviewClip && (
          <div
            className="mb-2 px-3 py-2 rounded-xl border text-xs font-medium"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            Preview clip mode · Plain lyrics view shown without intro timestamp lock.
          </div>
        )}

        {isPlain && !isPreviewClip && (
          <div
            className="mb-2 px-3 py-1.5 rounded-xl border text-[11px] font-mono-tabular uppercase tracking-wider"
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            Plain lyrics (no synced timestamps available)
          </div>
        )}

        {lyrics.map((line, i) => {
          if (!isSynced) {
            return (
              <p
                key={`${trackId}-plain-${i}`}
                className={`leading-relaxed px-3 py-1.5 ${
                  compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
                } font-medium`}
                style={{ color: 'var(--text-primary)', opacity: 0.88 }}
              >
                {line.text}
              </p>
            );
          }

          return (
            <button
              key={`${trackId}-${i}-${line.time}`}
              ref={(el) => {
                lineRefs.current[i] = el;
              }}
              data-active="false"
              data-compact={compact ? 'true' : 'false'}
              type="button"
              onClick={() => onSeek(line.time)}
              className="focus-ring karaoke-lyric-row w-full text-left px-4 py-2.5 rounded-2xl cursor-pointer flex items-center gap-3"
            >
              <span
                className={`karaoke-lyric-text leading-snug font-medium ${
                  compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
                }`}
              >
                {line.text}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
