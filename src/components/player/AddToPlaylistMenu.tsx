import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, FolderPlus, Heart, ListPlus, Plus } from 'lucide-react';
import type { Playlist, PlaylistId, Track, TrackId } from '../../types/soniq';

interface AddToPlaylistMenuProps {
  track: Track;
  playlists: Playlist[];
  isLiked: boolean;
  onToggleLike: (trackId: TrackId) => void;
  onToggleTrackInPlaylist: (playlistId: PlaylistId, track: Track) => void;
  onCreatePlaylist: (name: string, initialTrack?: Track) => PlaylistId | null;
}

export function AddToPlaylistMenu({
  track,
  playlists,
  isLiked,
  onToggleLike,
  onToggleTrackInPlaylist,
  onCreatePlaylist,
}: AddToPlaylistMenuProps) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    right: number;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const right = Math.max(8, window.innerWidth - rect.right);
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow < 290 && rect.top > 290) {
        setMenuPos({ bottom: window.innerHeight - rect.top + 6, right });
      } else {
        setMenuPos({ top: rect.bottom + 6, right });
      }
    };

    updatePosition();

    const onPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setCreating(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setCreating(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (creating) {
      inputRef.current?.focus();
    }
  }, [creating]);

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed, track);
    setNewName('');
    setCreating(false);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
          setCreating(false);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Add ${track.title} to playlist`}
        title="Add to playlist"
        className="focus-ring size-9 rounded-full inline-flex items-center justify-center transition-colors hover:bg-[var(--bg-pill)] cursor-pointer"
        style={{
          color: open ? 'var(--accent-dynamic)' : 'var(--text-muted)',
        }}
      >
        <ListPlus className="size-4" aria-hidden="true" />
      </button>

      {open && menuPos && (
        <div
          role="menu"
          aria-label={`Save ${track.title} to playlist`}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-60 soniq-glass-elevated rounded-2xl p-2 border shadow-2xl space-y-1"
          style={{
            top: menuPos.top,
            bottom: menuPos.bottom,
            right: menuPos.right,
            borderColor: 'var(--border-strong)',
          }}
        >
          <div
            className="px-2.5 py-1 font-mono-tabular text-[10px] uppercase tracking-wider truncate"
            style={{ color: 'var(--text-muted)' }}
          >
            Add to Playlist
          </div>

          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={isLiked}
            onClick={() => onToggleLike(track.id)}
            className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 hover:bg-[var(--bg-pill)] cursor-pointer text-left"
            style={{ color: 'var(--text-primary)' }}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Heart
                className={`size-3.5 shrink-0 ${isLiked ? 'fill-current' : ''}`}
                style={{
                  color: isLiked
                    ? 'var(--accent-emerald)'
                    : 'var(--text-secondary)',
                }}
                aria-hidden="true"
              />
              <span className="truncate">Liked Songs</span>
            </span>
            {isLiked && (
              <Check
                className="size-3.5 shrink-0"
                style={{ color: 'var(--accent-emerald)' }}
                aria-hidden="true"
              />
            )}
          </button>

          <div
            className="h-px my-1"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          <div className="max-h-44 overflow-y-auto space-y-0.5 pr-0.5">
            {playlists.map((playlist) => {
              const saved = playlist.trackIds.includes(track.id);
              return (
                <button
                  key={playlist.id}
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={saved}
                  onClick={() => onToggleTrackInPlaylist(playlist.id, track)}
                  className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center justify-between gap-2 hover:bg-[var(--bg-pill)] cursor-pointer text-left"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span className="truncate">{playlist.title}</span>
                  {saved && (
                    <Check
                      className="size-3.5 shrink-0"
                      style={{ color: 'var(--accent-emerald)' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div
            className="h-px my-1"
            style={{ backgroundColor: 'var(--border-hairline)' }}
          />

          {creating ? (
            <form onSubmit={handleCreateSubmit} className="p-1 space-y-1.5">
              <input
                ref={inputRef}
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Playlist name…"
                maxLength={40}
                aria-label="New playlist name"
                className="focus-ring w-full h-8 px-2.5 rounded-lg border text-xs"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setNewName('');
                  }}
                  className="focus-ring px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  className="focus-ring px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white disabled:opacity-45 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-emerald)' }}
                >
                  Create &amp; Add
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="focus-ring w-full px-2.5 py-2 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-[var(--bg-pill)] cursor-pointer text-left"
              style={{ color: 'var(--accent-emerald-text)' }}
            >
              {track ? (
                <FolderPlus className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Plus className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>Create New Playlist</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
