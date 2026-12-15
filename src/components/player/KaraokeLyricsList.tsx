import { useEffect, useMemo, useRef } from 'react';
import { Loader2, Music2 } from 'lucide-react';
import type { LyricLine, LyricsSource } from '../../types/soniq';

interface KaraokeLyricsListProps {
  trackId: string;
  lyrics: LyricLine[];
  lyricsSource?: LyricsSource;
  currentTimeSec: number;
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
  currentTimeSec,
  lyricsLoading = false,
  reducedMotion,
  onSeek,
  compact = false,
  emptyLabel = 'No synced lyrics available for this track.',
}: KaraokeLyricsListProps) {
  const activeLineRef = useRef<HTMLButtonElement>(null);

  const isSynced =
    lyricsSource !== 'lrclib-plain' && lyricsSource !== 'clashgram-plain';

  const activeLineIndex = useMemo(() => {
    if (!isSynced || lyrics.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (currentTimeSec >= lyrics[i].time) {
        idx = i;
      }
    }
    return idx;
  }, [currentTimeSec, isSynced, lyrics]);

  useEffect(() => {
    if (activeLineIndex < 0) return;
    const el = activeLineRef.current;
    if (!el) return;
    el.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });
  }, [activeLineIndex, reducedMotion]);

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
      className="flex-1 overflow-y-auto py-4 space-y-2 pr-1"
      aria-label={
        isSynced ? 'Synced karaoke track lyrics' : 'Unsynced track lyrics'
      }
    >
      {lyrics.map((line, i) => {
        const isActive = isSynced && i === activeLineIndex;

        if (!isSynced) {
          return (
            <p
              key={`${trackId}-plain-${i}`}
              className={`font-display leading-relaxed px-3 py-1.5 ${
                compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
              } font-medium`}
              style={{ color: 'var(--text-secondary)' }}
            >
              {line.text}
            </p>
          );
        }

        return (
          <button
            key={`${trackId}-${i}-${line.time}`}
            ref={isActive ? activeLineRef : undefined}
            type="button"
            onClick={() => onSeek(line.time)}
            aria-current={isActive ? 'true' : undefined}
            className={`focus-ring w-full text-left px-4 py-2.5 rounded-2xl transition-all duration-300 cursor-pointer flex items-center gap-3 ${
              isActive
                ? 'opacity-100 blur-none'
                : 'opacity-40 blur-[0.6px] hover:opacity-85 hover:blur-none focus-visible:opacity-95 focus-visible:blur-none'
            }`}
            style={{
              backgroundColor: isActive
                ? 'rgba(16, 185, 129, 0.16)'
                : 'transparent',
              border: isActive
                ? '1px solid rgba(16, 185, 129, 0.38)'
                : '1px solid transparent',
            }}
          >
            <span
              className={`font-display leading-snug transition-all duration-300 ${
                isActive
                  ? compact
                    ? 'text-lg sm:text-xl font-bold'
                    : 'text-xl sm:text-2xl font-bold'
                  : compact
                  ? 'text-sm sm:text-base font-medium'
                  : 'text-base sm:text-lg font-medium'
              }`}
              style={{
                color: isActive
                  ? 'var(--text-primary)'
                  : 'var(--text-secondary)',
                textShadow: isActive
                  ? '0 0 24px rgba(16, 185, 129, 0.45)'
                  : undefined,
              }}
            >
              {line.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}
