import { useEffect, useRef, type RefObject } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import { audioEngine } from '../../lib/audioEngine';
import type { LyricLine, LyricsSource } from '../../types/soniq';

interface KaraokeLyricsListProps {
  trackId: string;
  lyrics: LyricLine[];
  lyricsSource?: LyricsSource;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  isPlaying: boolean;
  isPreviewClip?: boolean;
  lyricsLoading?: boolean;
  reducedMotion: boolean;
  onSeek: (sec: number) => void;
  compact?: boolean;
  emptyLabel?: string;
}

export function KaraokeLyricsList({
  trackId,
  lyrics,
  lyricsSource,
  playbackTimeRef,
  seekVersion,
  isPlaying,
  isPreviewClip = false,
  lyricsLoading = false,
  reducedMotion,
  onSeek,
  compact = false,
  emptyLabel = 'No synced lyrics available for this track.',
}: KaraokeLyricsListProps) {
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prevActiveIdxRef = useRef<number>(-1);

  const isSynced =
    !isPreviewClip &&
    lyricsSource !== 'lrclib-plain' &&
    lyricsSource !== 'clashgram-plain';

  // Reset cached active row index when track or lyrics change
  useEffect(() => {
    const prevIdx = prevActiveIdxRef.current;
    if (prevIdx >= 0 && lineRefs.current[prevIdx]) {
      lineRefs.current[prevIdx]?.setAttribute('data-active', 'false');
      lineRefs.current[prevIdx]?.removeAttribute('aria-current');
    }
    prevActiveIdxRef.current = -1;
  }, [trackId, lyrics]);

  // Zero-re-render requestAnimationFrame loop driving active lyric highlight & scroll
  useEffect(() => {
    if (!isSynced || lyrics.length === 0) return;

    const syncActiveLine = () => {
      const currentTime = isPlaying
        ? audioEngine.getPlaybackTimeSec() ?? playbackTimeRef.current
        : playbackTimeRef.current;

      let nextIdx = -1;
      for (let i = 0; i < lyrics.length; i++) {
        if (currentTime >= lyrics[i].time) {
          nextIdx = i;
        }
      }

      const prevIdx = prevActiveIdxRef.current;
      if (nextIdx === prevIdx) return;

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
          nextEl.scrollIntoView({
            behavior: reducedMotion ? 'auto' : 'smooth',
            block: 'center',
          });
        }
      }

      prevActiveIdxRef.current = nextIdx;
    };

    syncActiveLine();

    if (!isPlaying) return;

    let rafId = 0;
    const tick = () => {
      syncActiveLine();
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
  ]);

  if (lyricsLoading && lyrics.length === 0) {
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
          Matching synced lyrics…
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
          {emptyLabel}
        </p>
      </div>
    );
  }

  return (
    <div
      className="flex-1 overflow-y-auto py-3 space-y-2 pr-1"
      aria-label={
        isSynced ? 'Synced karaoke track lyrics' : 'Full track lyrics'
      }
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
          Playing 30s official preview clip · Full lyrics shown below without intro offset lock.
        </div>
      )}
      {lyrics.map((line, i) => {
        if (!isSynced) {
          return (
            <p
              key={`${trackId}-plain-${i}`}
              className={`font-display leading-relaxed px-3 py-1.5 ${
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
              className={`karaoke-lyric-text font-display leading-snug font-medium ${
                compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
              }`}
            >
              {line.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}
