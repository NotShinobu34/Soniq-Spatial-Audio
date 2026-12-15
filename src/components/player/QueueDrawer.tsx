import { useEffect } from 'react';
import { ListMusic, Play, Trash2, X } from 'lucide-react';
import type { Track, TrackId } from '../../types/soniq';
import { EqualizerBars } from './EqualizerBars';
import { formatTimeShort } from './NowPlayingBar';
import { TrackArtwork } from './TrackArtwork';

interface QueueDrawerProps {
  open: boolean;
  activeTrack: Track | null;
  upNextTracks: Track[];
  isPlaying: boolean;
  reducedMotion: boolean;
  onPlayTrack: (trackId: TrackId) => void;
  onRemoveFromQueue: (trackId: TrackId) => void;
  onClearQueue: () => void;
  onClose: () => void;
}

export function QueueDrawer({
  open,
  activeTrack,
  upNextTracks,
  isPlaying,
  reducedMotion,
  onPlayTrack,
  onRemoveFromQueue,
  onClearQueue,
  onClose,
}: QueueDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Play Queue Drawer"
    >
      {/* Solid translucent scrim (no GPU backdrop-blur) */}
      <div
        className="fixed inset-0 bg-black/45"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className="relative z-10 w-[min(92vw,376px)] h-full p-3 flex flex-col"
        aria-label="Play Queue"
      >
        <div
          className="soniq-glass-elevated rounded-3xl flex-1 min-h-0 flex flex-col overflow-hidden border shadow-2xl"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          {/* Drawer Header with Now Playing Accent Glow */}
          <div
            className="px-4 py-3.5 border-b flex items-center justify-between gap-2 relative overflow-hidden"
            style={{
              borderColor: 'var(--border-hairline)',
              background: activeTrack
                ? 'linear-gradient(135deg, var(--accent-dynamic-glow), transparent 72%)'
                : undefined,
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic
                className="size-4 shrink-0"
                style={{ color: 'var(--accent-dynamic)' }}
                aria-hidden="true"
              />
              <h2 className="font-display font-bold text-base truncate">
                Play Queue
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={upNextTracks.length === 0}
                onClick={onClearQueue}
                aria-label="Clear Queue"
                className="focus-ring h-8 px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Trash2 className="size-3" aria-hidden="true" />
                <span>Clear Queue</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close play queue"
                className="focus-ring size-8 rounded-full border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {/* Now Playing */}
            <section className="space-y-2" aria-label="Now Playing">
              <div
                className="font-mono-tabular text-[11px] uppercase tracking-wider"
                style={{ color: 'var(--accent-dynamic)' }}
              >
                Now Playing
              </div>

              {activeTrack ? (
                <div
                  className="rounded-2xl p-2.5 border flex items-center gap-3"
                  style={{
                    backgroundColor: 'var(--accent-dynamic-glow)',
                    borderColor: 'var(--accent-dynamic)',
                  }}
                >
                  <TrackArtwork
                    gradient={activeTrack.coverGradient}
                    artworkUrl={activeTrack.artworkUrl}
                    title={activeTrack.title}
                    size="sm"
                    isActive
                    isPlaying={isPlaying}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-semibold text-sm truncate">
                      {activeTrack.title}
                    </div>
                    <div
                      className="text-xs truncate mt-0.5"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {activeTrack.artist}
                    </div>
                  </div>
                  <EqualizerBars
                    isPlaying={isPlaying}
                    reducedMotion={reducedMotion}
                  />
                </div>
              ) : (
                <div
                  className="rounded-2xl p-3 border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  No track playing. Select any song to start your queue.
                </div>
              )}
            </section>

            {/* Up Next */}
            <section className="space-y-2" aria-label="Up Next">
              <div className="flex items-center justify-between">
                <span
                  className="font-mono-tabular text-[11px] uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Up Next ({upNextTracks.length})
                </span>
              </div>

              {upNextTracks.length === 0 ? (
                <div
                  className="rounded-2xl p-5 border text-center text-xs leading-relaxed"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Up Next is empty. Pick a playlist, Home shelf, or Search track to queue upcoming music.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {upNextTracks.map((track, idx) => (
                    <div
                      key={`${track.id}-${idx}`}
                      className="group rounded-xl p-2 flex items-center gap-2.5 hover:bg-[var(--bg-pill)] transition-colors border border-transparent hover:border-[var(--border-hairline)]"
                    >
                      <button
                        type="button"
                        onClick={() => onPlayTrack(track.id)}
                        aria-label={`Play ${track.title} next`}
                        className="focus-ring flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer rounded-lg"
                      >
                        <TrackArtwork
                          gradient={track.coverGradient}
                          artworkUrl={track.artworkUrl}
                          title={track.title}
                          size="xs"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium truncate">
                            {track.title}
                          </div>
                          <div
                            className="text-[11px] truncate"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {track.artist}
                          </div>
                        </div>
                        <span
                          className="font-mono-tabular text-[11px] shrink-0 group-hover:hidden"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {formatTimeShort(track.durationSec)}
                        </span>
                        <Play
                          className="size-3.5 fill-current hidden group-hover:block shrink-0"
                          style={{ color: 'var(--accent-dynamic)' }}
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveFromQueue(track.id)}
                        aria-label={`Remove ${track.title} from queue`}
                        className="focus-ring size-7 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </aside>
    </div>
  );
}
