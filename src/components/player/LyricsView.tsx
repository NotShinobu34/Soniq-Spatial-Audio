import { useEffect, useMemo, useRef } from 'react';
import { Disc3, Heart, Pause, Play, Sparkles } from 'lucide-react';
import type { Track } from '../../types/soniq';
import { TrackArtwork } from './TrackArtwork';

interface LyricsViewProps {
  track: Track | null;
  currentTimeSec: number;
  isPlaying: boolean;
  isLiked: boolean;
  lyricsLoading?: boolean;
  reducedMotion: boolean;
  onTogglePlay: () => void;
  onToggleLike: () => void;
  onSeek: (sec: number) => void;
}

function formatLyricMs(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const wholeSec = Math.floor(clamped % 60);
  const millis = Math.floor((clamped % 1) * 1000);
  return `${mins}:${String(wholeSec).padStart(2, '0')}.${String(millis).padStart(
    3,
    '0'
  )}`;
}

export function LyricsView({
  track,
  currentTimeSec,
  isPlaying,
  isLiked,
  lyricsLoading = false,
  reducedMotion,
  onTogglePlay,
  onToggleLike,
  onSeek,
}: LyricsViewProps) {
  const activeLineRef = useRef<HTMLButtonElement>(null);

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

  if (!track) {
    return (
      <div className="soniq-glass rounded-3xl p-8 sm:p-12 text-center space-y-3">
        <Sparkles
          className="size-6 mx-auto"
          style={{ color: 'var(--accent-emerald-text)' }}
          aria-hidden="true"
        />
        <h1 className="font-display font-bold text-2xl tracking-tight">
          No Track Playing
        </h1>
        <p
          className="text-sm max-w-md mx-auto"
          style={{ color: 'var(--text-secondary)' }}
        >
          Select a stream from Home or Search, or import a local MP3, WAV, or
          FLAC file in Your Library to view millisecond-synced LRCLIB lyrics.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-6 items-start">
      {/* Left: High-Res Album Art + Dynamic Color Glow + Controls */}
      <div className="lg:col-span-5 soniq-glass rounded-3xl p-5 sm:p-6 relative overflow-hidden">
        {/* Dynamic Track Color Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -left-20 size-72 rounded-full blur-3xl opacity-35 transition-colors duration-700"
          style={{ backgroundColor: 'var(--accent-dynamic)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -right-16 size-64 rounded-full blur-3xl opacity-25 transition-colors duration-700"
          style={{ backgroundColor: 'var(--accent-dynamic-secondary)' }}
        />

        <div className="relative z-10 space-y-5">
          <div
            className="rounded-2xl p-1 shadow-2xl"
            style={{
              boxShadow: '0 24px 60px -16px var(--accent-dynamic-glow)',
            }}
          >
            <TrackArtwork
              gradient={track.coverGradient}
              artworkUrl={track.artworkUrl}
              title={track.title}
              size="lg"
              isActive
              isPlaying={isPlaying}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="font-mono-tabular text-[11px] uppercase px-2.5 py-0.5 rounded-full border"
                style={{
                  borderColor: 'rgba(16, 185, 129, 0.35)',
                  backgroundColor: 'rgba(16, 185, 129, 0.12)',
                  color: 'var(--accent-emerald-text)',
                }}
              >
                {track.bitrate}
              </span>
              <span
                className="font-mono-tabular text-[11px] uppercase px-2.5 py-0.5 rounded-full border"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-pill)',
                  color: 'var(--text-secondary)',
                }}
              >
                {track.bpm} BPM · {track.keySignature}
              </span>
            </div>

            <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
              {track.title}
            </h1>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {track.artist} · {track.album}
            </p>
            <p
              className="font-mono-tabular text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              {track.spatialProfile}
            </p>
          </div>

          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onTogglePlay}
              className="focus-ring h-12 px-6 rounded-full text-sm font-semibold text-white inline-flex items-center gap-2.5 transition-transform active:scale-95 cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                boxShadow: '0 8px 24px -6px var(--accent-emerald-glow)',
              }}
            >
              {isPlaying ? (
                <>
                  <Pause className="size-4 fill-current" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play
                    className="size-4 fill-current translate-x-[1px]"
                    aria-hidden="true"
                  />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleLike}
              aria-pressed={isLiked}
              aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
              className="focus-ring size-12 rounded-full border inline-flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-hairline)',
                color: isLiked ? 'var(--accent-emerald)' : 'var(--text-primary)',
              }}
            >
              <Heart
                className={`size-5 ${isLiked ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </div>

      {/* Right: Scrollable Millisecond-Synced Lyrics Panel */}
      <div className="lg:col-span-7 soniq-glass rounded-3xl p-5 sm:p-7 flex flex-col max-h-[64vh]">
        <div
          className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="inline-flex items-center gap-2">
            <Sparkles
              className="size-4"
              style={{ color: 'var(--accent-emerald-text)' }}
              aria-hidden="true"
            />
            <span className="font-display font-semibold text-base">
              Now Playing ·{' '}
              {lyricsLoading
                ? 'Fetching LRCLIB Lyrics...'
                : track.lyricsSource === 'lrclib-synced'
                ? 'LRCLIB Synced'
                : track.lyricsSource === 'lrclib-plain'
                ? 'LRCLIB Lyrics'
                : 'Synced Lyrics'}
            </span>
          </div>

          <div
            className="inline-flex items-center gap-1.5 font-mono-tabular text-xs px-2.5 py-1 rounded-full border"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-pill)',
              color: 'var(--accent-emerald-text)',
            }}
          >
            <Disc3
              className={`size-3.5 ${
                isPlaying ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
              aria-hidden="true"
            />
            <span>{formatLyricMs(currentTimeSec)}</span>
          </div>
        </div>

        <div
          className="flex-1 overflow-y-auto py-4 space-y-2.5 pr-1"
          aria-label="Millisecond-synced track lyrics"
        >
          {track.lyrics.map((line, i) => {
            const isActive = i === activeLineIndex;
            const isPast = i < activeLineIndex;

            return (
              <button
                key={`${track.id}-${i}-${line.time}`}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                onClick={() => onSeek(line.time)}
                className="focus-ring w-full text-left px-3.5 py-3 rounded-2xl transition-all duration-200 flex items-baseline gap-3.5 cursor-pointer"
                style={{
                  backgroundColor: isActive
                    ? 'rgba(16, 185, 129, 0.14)'
                    : 'transparent',
                  border: isActive
                    ? '1px solid rgba(16, 185, 129, 0.35)'
                    : '1px solid transparent',
                  opacity: isActive ? 1 : isPast ? 0.68 : 0.48,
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
                  {formatLyricMs(line.time)}
                </span>
                <span
                  className={`font-display leading-snug transition-all duration-200 ${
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
          })}
        </div>
      </div>
    </div>
  );
}
