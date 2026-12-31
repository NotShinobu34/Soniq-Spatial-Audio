import type { RefObject } from 'react';
import { Disc3, Heart, Pause, Play, Sparkles } from 'lucide-react';
import type { Track } from '../../types/soniq';
import { KaraokeLyricsList } from './KaraokeLyricsList';
import { TrackArtwork } from './TrackArtwork';

interface LyricsViewProps {
  track: Track | null;
  playbackTimeRef: RefObject<number>;
  seekVersion: number;
  isPlaying: boolean;
  isLiked: boolean;
  lyricsLoading?: boolean;
  reducedMotion: boolean;
  onTogglePlay: () => void;
  onToggleLike: () => void;
  onSeek: (sec: number) => void;
  onRetryLyrics?: () => void;
}

export function LyricsView({
  track,
  playbackTimeRef,
  seekVersion,
  isPlaying,
  isLiked,
  lyricsLoading = false,
  reducedMotion,
  onTogglePlay,
  onToggleLike,
  onSeek,
  onRetryLyrics,
}: LyricsViewProps) {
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
          Select a song from Home or Search, or import a local MP3, WAV, or FLAC
          file in Your Library to view synced karaoke lyrics.
        </p>
      </div>
    );
  }

  const isPreviewClip = track.durationSec <= 35 && track.source === 'itunes';
  const isSyncedSource =
    !isPreviewClip &&
    (track.lyricsSource === 'lrclib-synced' ||
      track.lyricsSource === 'clashgram-synced');

  const headerTitle = lyricsLoading
    ? 'Searching Synced Lyrics…'
    : track.lyricsSource === 'lrclib-synced'
    ? 'Karaoke Lyrics · LRCLIB'
    : track.lyricsSource === 'clashgram-synced'
    ? 'Karaoke Lyrics · LastWave'
    : track.lyricsSource === 'lrclib-plain' ||
      track.lyricsSource === 'clashgram-plain'
    ? 'Lyrics · Plain Text'
    : 'Karaoke Lyrics';

  const statusBadge = lyricsLoading
    ? 'MATCHING'
    : track.lyricsStatus === 'instrumental' || track.lyricsSource === 'instrumental'
    ? 'INSTRUMENTAL'
    : track.lyricsStatus === 'error'
    ? 'ERROR'
    : track.lyrics.length === 0
    ? 'NO LYRICS'
    : isPreviewClip
    ? '30S PREVIEW'
    : isSyncedSource
    ? 'TIME-SYNCED'
    : 'PLAIN LYRICS';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-6 items-start">
      {/* Left: Album Art (compact below lg so lyrics stay above the fold) + Controls */}
      <div className="lg:col-span-5 soniq-glass rounded-3xl p-4 sm:p-5 lg:p-6 relative overflow-hidden">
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

        <div className="relative z-10 flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-stretch gap-4 sm:gap-5">
          <div
            className="rounded-2xl p-1 shadow-2xl w-36 sm:w-44 lg:w-full shrink-0"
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

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1.5">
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

              <h1 className="font-display font-bold text-xl sm:text-2xl lg:text-3xl tracking-tight">
                {track.title}
              </h1>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                {track.artist} · {track.album}
              </p>
              <p
                className="font-mono-tabular text-xs hidden sm:block"
                style={{ color: 'var(--text-muted)' }}
              >
                {track.spatialProfile}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onTogglePlay}
                className="focus-ring h-11 px-5 rounded-full text-sm font-semibold text-white inline-flex items-center gap-2 transition-transform active:scale-95 cursor-pointer"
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
                className="focus-ring size-11 rounded-full border inline-flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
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
      </div>

      {/* Right: Clean Spotify/LastWave Karaoke Lyrics Panel */}
      <div className="lg:col-span-7 soniq-glass rounded-3xl p-5 sm:p-6 flex flex-col min-h-[38vh] max-h-[62vh]">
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
              {headerTitle}
            </span>
          </div>

          <div
            className="inline-flex items-center gap-1.5 font-mono-tabular text-[11px] uppercase tracking-wider px-2.5 py-1 rounded-full border"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-pill)',
              color:
                isSyncedSource && track.lyrics.length > 0
                  ? 'var(--accent-emerald-text)'
                  : 'var(--text-secondary)',
            }}
          >
            <Disc3
              className={`size-3.5 ${
                isPlaying ? 'animate-spin motion-reduce:animate-none' : ''
              }`}
              aria-hidden="true"
            />
            <span>{statusBadge}</span>
          </div>
        </div>

        <KaraokeLyricsList
          trackId={track.id}
          trackProvider={track.provider}
          lyrics={track.lyrics}
          lyricsSource={track.lyricsSource}
          lyricsStatus={track.lyricsStatus}
          playbackTimeRef={playbackTimeRef}
          seekVersion={seekVersion}
          isPlaying={isPlaying}
          isPreviewClip={isPreviewClip}
          lyricsLoading={lyricsLoading}
          reducedMotion={reducedMotion}
          onSeek={onSeek}
          onRetryLyrics={onRetryLyrics}
        />
      </div>
    </div>
  );
}
