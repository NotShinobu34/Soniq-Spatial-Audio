import { useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  Clock3,
  FolderPlus,
  HardDriveUpload,
  Heart,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  LibraryFilter,
  MoodPrompt,
  MoodPromptId,
  Playlist,
  PlaylistId,
  Track,
  TrackId,
} from '../../types/soniq';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';
import { EqualizerBars } from './EqualizerBars';
import { formatTimeShort } from './NowPlayingBar';
import { TrackArtwork } from './TrackArtwork';

interface PlaylistViewProps {
  mode: 'library' | 'playlist';
  playlistId: PlaylistId;
  playlists: Playlist[];
  allTracks: Track[];
  trendingTracks: Track[];
  localTracks: Track[];
  moodPrompts: MoodPrompt[];
  selectedMoodId: MoodPromptId;
  libraryFilter: LibraryFilter;
  activeTrackId: TrackId | null;
  likedTrackIds: Set<TrackId>;
  isPlaying: boolean;
  reducedMotion: boolean;
  onPlayTrack: (trackId: TrackId, queueIds?: TrackId[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: TrackId) => void;
  onOpenPlaylist: (playlistId: PlaylistId) => void;
  onSelectMood: (moodId: MoodPromptId) => void;
  onImportLocalFiles: (files: FileList | File[]) => void;
  onToggleTrackInPlaylist: (playlistId: PlaylistId, track: Track) => void;
  onCreatePlaylist: (name: string, initialTrack?: Track) => PlaylistId | null;
  onDeletePlaylist: (playlistId: PlaylistId) => void;
}

export function PlaylistView({
  mode,
  playlistId,
  playlists,
  allTracks,
  trendingTracks,
  localTracks,
  moodPrompts,
  selectedMoodId,
  libraryFilter,
  activeTrackId,
  likedTrackIds,
  isPlaying,
  reducedMotion,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onOpenPlaylist,
  onSelectMood,
  onImportLocalFiles,
  onToggleTrackInPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
}: PlaylistViewProps) {
  const [aiReorder, setAiReorder] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleLibraryCreatePlaylist = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    const createdId = onCreatePlaylist(trimmed);
    setNewPlaylistName('');
    setCreatingPlaylist(false);
    if (createdId) {
      onOpenPlaylist(createdId);
    }
  };

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === playlistId) ?? null,
    [playlistId, playlists]
  );

  const activeMood = useMemo(
    () => moodPrompts.find((m) => m.id === selectedMoodId) ?? moodPrompts[0],
    [moodPrompts, selectedMoodId]
  );

  const baseTracks = useMemo(() => {
    if (playlistId === 'liked-songs') {
      return allTracks.filter((t) => likedTrackIds.has(t.id));
    }
    if (activePlaylist) {
      const map = new Map(allTracks.map((t) => [t.id, t]));
      const resolved = activePlaylist.trackIds
        .map((id) => map.get(id))
        .filter((t): t is Track => Boolean(t));

      if (activePlaylist.isCustom) {
        return resolved;
      }

      // Built-in playlists: preserve playable/user-added tracks & backfill with trending streams
      const playableResolved = resolved.filter((t) => Boolean(t.audioUrl));
      if (playableResolved.length > 0) {
        return playableResolved;
      }
      if (trendingTracks.length === 0) {
        return resolved;
      }

      const idx = playlists.findIndex((p) => p.id === activePlaylist.id);
      const start = Math.max(0, idx) * 4;
      const slice = trendingTracks.slice(start, start + 5);
      return slice.length > 0 ? slice : trendingTracks.slice(0, 5);
    }
    return allTracks;
  }, [activePlaylist, allTracks, likedTrackIds, playlistId, playlists, trendingTracks]);

  const displayedTracks = useMemo(() => {
    if (!aiReorder) return baseTracks;
    return [...baseTracks].sort(
      (a, b) => b.moodAffinity[selectedMoodId] - a.moodAffinity[selectedMoodId]
    );
  }, [aiReorder, baseTracks, selectedMoodId]);

  const queueIds = useMemo(
    () => displayedTracks.map((t) => t.id),
    [displayedTracks]
  );

  const totalDurationSec = useMemo(
    () => displayedTracks.reduce((sum, t) => sum + t.durationSec, 0),
    [displayedTracks]
  );

  const filteredLibraryPlaylists = useMemo(() => {
    return playlists.filter((pl) => {
      if (libraryFilter === 'all') return true;
      if (libraryFilter === 'local-lossless') {
        return (
          pl.isLossless ||
          pl.trackIds.some((id) =>
            localTracks.some(
              (lt) => lt.id === id && lt.qualityKind === 'lossless-local'
            )
          )
        );
      }
      if (libraryFilter === 'ai-mixes') return pl.isAiMix;
      return pl.category === 'playlists' || !pl.isAiMix;
    });
  }, [libraryFilter, localTracks, playlists]);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportLocalFiles(e.dataTransfer.files);
    }
  };

  if (mode === 'library') {
    const localQueueIds = localTracks.map((t) => t.id);

    return (
      <div className="space-y-7 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display font-bold tracking-tight text-2xl sm:text-3xl">
              Your Library
            </h1>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Saved playlists, liked tracks, and local MP3 / WAV / FLAC device imports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCreatingPlaylist((prev) => !prev)}
              aria-expanded={creatingPlaylist}
              className="focus-ring h-11 px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              style={{
                backgroundColor: creatingPlaylist
                  ? 'rgba(139, 92, 246, 0.16)'
                  : 'var(--bg-surface-elevated)',
                borderColor: creatingPlaylist
                  ? 'rgba(139, 92, 246, 0.45)'
                  : 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>Create New Playlist</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".mp3,.wav,.flac,audio/mpeg,audio/wav,audio/flac,audio/*"
              multiple
              className="sr-only"
              aria-label="Import local MP3, WAV, or FLAC audio files"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportLocalFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="focus-ring h-11 px-4 rounded-full text-xs font-semibold text-white inline-flex items-center gap-2 transition-transform active:scale-95 cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                boxShadow: '0 8px 22px -6px var(--accent-emerald-glow)',
              }}
            >
              <FolderPlus className="size-4" aria-hidden="true" />
              <span>Import Local Audio</span>
            </button>
          </div>
        </div>

        {creatingPlaylist && (
          <form
            onSubmit={handleLibraryCreatePlaylist}
            className="soniq-glass rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
          >
            <input
              type="text"
              autoFocus
              value={newPlaylistName}
              onChange={(e) => setNewPlaylistName(e.target.value)}
              placeholder="Name your new playlist (e.g., Late Night Synths)…"
              maxLength={40}
              aria-label="New playlist title"
              className="focus-ring flex-1 h-10 px-3.5 rounded-xl border text-sm"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCreatingPlaylist(false);
                  setNewPlaylistName('');
                }}
                className="focus-ring h-10 px-4 rounded-xl border text-xs font-medium cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newPlaylistName.trim()}
                className="focus-ring h-10 px-5 rounded-xl text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                }}
              >
                Create Playlist
              </button>
            </div>
          </form>
        )}

        {/* Drag-and-Drop Local MP3 / WAV / FLAC Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragActive(true);
          }}
          onDragLeave={() => setIsDragActive(false)}
          onDrop={handleDrop}
          className="soniq-glass rounded-2xl p-5 border-2 border-dashed transition-colors flex flex-col sm:flex-row items-center justify-between gap-4"
          style={{
            borderColor: isDragActive
              ? 'var(--accent-emerald)'
              : 'var(--border-strong)',
            backgroundColor: isDragActive
              ? 'rgba(16, 185, 129, 0.1)'
              : 'var(--bg-pill)',
          }}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <span
              className="size-11 rounded-xl flex items-center justify-center border shrink-0"
              style={{
                backgroundColor: 'rgba(16, 185, 129, 0.14)',
                borderColor: 'rgba(16, 185, 129, 0.35)',
              }}
            >
              <HardDriveUpload
                className="size-5"
                style={{ color: 'var(--accent-emerald-text)' }}
                aria-hidden="true"
              />
            </span>
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm">
                Drag &amp; Drop Local MP3, WAV, or FLAC Files
              </div>
              <div
                className="text-xs mt-0.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Zero-latency local object URL playback routed directly through Web Audio FFT &amp; 3D shaders.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="focus-ring h-10 px-4 rounded-full border text-xs font-medium shrink-0 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            Choose Files
          </button>
        </div>

        {localTracks.length > 0 && (
          <section aria-labelledby="local-imports-heading" className="space-y-3">
            <h2
              id="local-imports-heading"
              className="font-display font-semibold text-lg tracking-tight"
            >
              Local Device Audio ({localTracks.length})
            </h2>
            <div className="soniq-glass rounded-2xl divide-y divide-[var(--border-hairline)] overflow-hidden">
              {localTracks.map((track, idx) => {
                const isCurrent = track.id === activeTrackId;
                const liked = likedTrackIds.has(track.id);
                return (
                  <div
                    key={track.id}
                    className="flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--bg-pill)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) {
                          onTogglePlay();
                        } else {
                          onPlayTrack(track.id, localQueueIds);
                        }
                      }}
                      className="focus-ring flex items-center gap-3 flex-1 min-w-0 text-left py-1 rounded-xl cursor-pointer"
                    >
                      <span className="w-6 flex items-center justify-center shrink-0 font-mono-tabular text-xs">
                        {isCurrent && isPlaying ? (
                          <EqualizerBars
                            isPlaying={isPlaying}
                            reducedMotion={reducedMotion}
                          />
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>
                            {idx + 1}
                          </span>
                        )}
                      </span>
                      <TrackArtwork
                        gradient={track.coverGradient}
                        artworkUrl={track.artworkUrl}
                        title={track.title}
                        size="xs"
                        isActive={isCurrent}
                        isPlaying={isPlaying}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className="text-sm font-medium truncate"
                          style={{
                            color: isCurrent
                              ? 'var(--accent-emerald-text)'
                              : 'var(--text-primary)',
                          }}
                        >
                          {track.title}
                        </div>
                        <div
                          className="text-xs truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {track.artist} · {track.bitrate}
                        </div>
                      </div>
                    </button>

                    <AddToPlaylistMenu
                      track={track}
                      playlists={playlists}
                      isLiked={liked}
                      onToggleLike={onToggleLike}
                      onToggleTrackInPlaylist={onToggleTrackInPlaylist}
                      onCreatePlaylist={onCreatePlaylist}
                    />

                    <button
                      type="button"
                      onClick={() => onToggleLike(track.id)}
                      aria-pressed={liked}
                      aria-label={
                        liked ? `Unlike ${track.title}` : `Like ${track.title}`
                      }
                      className="focus-ring size-10 rounded-full inline-flex items-center justify-center cursor-pointer shrink-0"
                      style={{
                        color: liked
                          ? 'var(--accent-emerald)'
                          : 'var(--text-muted)',
                      }}
                    >
                      <Heart
                        className={`size-4 ${liked ? 'fill-current' : ''}`}
                        aria-hidden="true"
                      />
                    </button>

                    <span
                      className="font-mono-tabular text-xs w-11 text-right shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {formatTimeShort(track.durationSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Liked Songs Featured Card */}
          <button
            type="button"
            onClick={() => onOpenPlaylist('liked-songs')}
            className="focus-ring sm:col-span-2 lg:col-span-1 rounded-2xl p-5 text-left text-white flex flex-col justify-between min-h-[180px] transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer shadow-lg"
            style={{
              background:
                'linear-gradient(135deg, #4c1d95 0%, #6d28d9 45%, #10b981 100%)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-tabular text-[11px] uppercase tracking-wider bg-white/15 px-2.5 py-1 rounded-full">
                Collection
              </span>
              <Heart className="size-5 fill-white" aria-hidden="true" />
            </div>

            <div>
              <h2 className="font-display font-bold text-2xl">Liked Songs</h2>
              <p className="text-sm text-white/85 mt-1">
                {likedTrackIds.size}{' '}
                {likedTrackIds.size === 1 ? 'saved track' : 'saved tracks'}
              </p>
            </div>
          </button>

          {filteredLibraryPlaylists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              onClick={() => onOpenPlaylist(playlist.id)}
              className="focus-ring soniq-glass rounded-2xl p-4 text-left flex flex-col justify-between gap-4 transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer"
            >
              <div className="flex items-start gap-3.5">
                <TrackArtwork
                  gradient={playlist.coverGradient}
                  title={playlist.title}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="font-display font-semibold text-base truncate">
                      {playlist.title}
                    </h2>
                    {playlist.isAiMix && (
                      <Sparkles
                        className="size-3.5 shrink-0"
                        style={{ color: 'var(--accent-violet-text)' }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p
                    className="text-xs mt-1 line-clamp-2"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {playlist.description}
                  </p>
                </div>
              </div>

              <div
                className="flex items-center justify-between text-xs font-mono-tabular pt-2 border-t"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <span>{playlist.trackIds.length} tracks</span>
                <span style={{ color: 'var(--accent-emerald-text)' }}>
                  {playlist.isCustom ? 'CUSTOM' : playlist.isAiMix ? 'AI MIX' : 'OPEN AUDIO'}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const headerTitle =
    playlistId === 'liked-songs'
      ? 'Liked Songs'
      : activePlaylist?.title ?? 'Studio Queue';
  const headerSubtitle =
    playlistId === 'liked-songs'
      ? 'Your personally starred 24-bit spatial favorites, synced to local storage.'
      : activePlaylist?.description ?? '';
  const headerGradient =
    playlistId === 'liked-songs'
      ? 'linear-gradient(135deg, #4c1d95 0%, #6d28d9 52%, #10b981 100%)'
      : activePlaylist?.coverGradient ??
        'linear-gradient(135deg, #064e3b 0%, #10b981 100%)';

  const isPlaylistPlaying =
    isPlaying && displayedTracks.some((t) => t.id === activeTrackId);

  return (
    <div className="space-y-6 pb-6">
      {/* Gradient Playlist Header */}
      <header
        className="relative overflow-hidden rounded-3xl p-5 sm:p-7 border"
        style={{
          borderColor: 'var(--border-hairline)',
          background: `${headerGradient}`,
        }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-linear-to-t from-black/75 via-black/40 to-black/20"
        />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end gap-5 sm:gap-6 text-white">
          <TrackArtwork
            gradient={headerGradient}
            title={headerTitle}
            size="xl"
            className="shadow-2xl"
          />

          <div className="space-y-2.5 min-w-0 flex-1">
            <div className="inline-flex items-center gap-2 font-mono-tabular text-[11px] uppercase tracking-widest bg-white/20 px-3 py-1 rounded-full">
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>
                {playlistId === 'liked-songs'
                  ? 'Personal Vault'
                  : activePlaylist?.isAiMix
                  ? 'AI Curated Mix · Open Audio'
                  : 'Open Audio Playlist'}
              </span>
            </div>

            <h1 className="font-display font-bold tracking-tight text-3xl sm:text-4xl lg:text-5xl text-balance">
              {headerTitle}
            </h1>

            <p className="text-sm text-white/85 max-w-2xl leading-relaxed">
              {headerSubtitle}
            </p>

            <div className="font-mono-tabular text-xs text-white/80 pt-1">
              {displayedTracks.length}{' '}
              {displayedTracks.length === 1 ? 'track' : 'tracks'} ·{' '}
              {Math.max(1, Math.round(totalDurationSec / 60))} min total
            </div>
          </div>
        </div>
      </header>

      {/* Action Bar: Play-All + AI Mood Reorder Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={displayedTracks.length === 0}
            onClick={() => {
              if (displayedTracks.length === 0) return;
              if (isPlaylistPlaying) {
                onTogglePlay();
              } else {
                onPlayTrack(displayedTracks[0].id, queueIds);
              }
            }}
            aria-label={isPlaylistPlaying ? 'Pause playlist' : 'Play all tracks'}
            className="focus-ring h-12 px-6 rounded-full text-sm font-semibold text-white inline-flex items-center gap-2.5 transition-transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            style={{
              background:
                'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
              boxShadow: '0 8px 24px -6px var(--accent-emerald-glow)',
            }}
          >
            {isPlaylistPlaying ? (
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
                <span>Play All</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setAiReorder((prev) => !prev)}
            aria-pressed={aiReorder}
            className="focus-ring h-11 px-4 rounded-full border text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
            style={{
              backgroundColor: aiReorder
                ? 'rgba(139, 92, 246, 0.16)'
                : 'var(--bg-pill)',
              borderColor: aiReorder
                ? 'rgba(139, 92, 246, 0.5)'
                : 'var(--border-hairline)',
              color: aiReorder
                ? 'var(--accent-violet-text)'
                : 'var(--text-primary)',
            }}
          >
            <Wand2 className="size-3.5" aria-hidden="true" />
            <span>
              AI Mood Reorder: {aiReorder ? activeMood.label : 'OFF'}
            </span>
          </button>

          {activePlaylist?.isCustom && (
            <button
              type="button"
              onClick={() => onDeletePlaylist(activePlaylist.id)}
              aria-label={`Delete playlist ${activePlaylist.title}`}
              className="focus-ring h-11 px-4 rounded-full border text-xs font-medium inline-flex items-center gap-2 transition-colors hover:bg-red-500/15 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-hairline)',
                color: '#f87171',
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Delete Playlist</span>
            </button>
          )}
        </div>

        {aiReorder && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Target mood for AI reorder">
            {moodPrompts.map((m) => {
              const selected = m.id === selectedMoodId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMood(m.id)}
                  aria-pressed={selected}
                  className="focus-ring min-h-9 px-3 py-1 rounded-full text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: selected
                      ? 'rgba(139, 92, 246, 0.16)'
                      : 'var(--bg-pill)',
                    borderColor: selected
                      ? 'rgba(139, 92, 246, 0.45)'
                      : 'var(--border-hairline)',
                    color: selected
                      ? 'var(--accent-violet-text)'
                      : 'var(--text-secondary)',
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Interactive Tracklist Table */}
      {displayedTracks.length === 0 ? (
        <div className="soniq-glass rounded-2xl p-8 text-center space-y-2">
          <p className="font-display font-semibold text-base">
            {playlistId === 'liked-songs'
              ? 'No liked tracks yet'
              : 'This playlist is empty'}
          </p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {playlistId === 'liked-songs'
              ? 'Tap the heart icon on any track or inside the Now Playing bar to save it here.'
              : 'Use the Add to Playlist button on any track in Search or Library to add songs.'}
          </p>
        </div>
      ) : (
        <div className="soniq-glass rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-[11px] font-mono-tabular uppercase tracking-wider"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <th className="py-3 pl-4 pr-2 w-12 text-center">#</th>
                  <th className="py-3 px-2">Title</th>
                  <th className="py-3 px-2 hidden md:table-cell">Album</th>
                  <th className="py-3 px-2 hidden sm:table-cell">BPM</th>
                  <th className="py-3 px-2 w-24 text-center">
                    <span className="sr-only">Save or add to playlist</span>
                  </th>
                  <th className="py-3 pl-2 pr-4 w-16 text-right">
                    <Clock3
                      className="size-3.5 inline-block"
                      aria-label="Duration"
                    />
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {displayedTracks.map((track, idx) => {
                  const isCurrent = track.id === activeTrackId;
                  const liked = likedTrackIds.has(track.id);

                  return (
                    <tr
                      key={track.id}
                      className="group transition-colors hover:bg-[var(--bg-pill)]"
                      style={{
                        backgroundColor: isCurrent
                          ? 'rgba(16, 185, 129, 0.08)'
                          : undefined,
                      }}
                    >
                      <td className="py-2.5 pl-4 pr-2 text-center font-mono-tabular text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            if (isCurrent) {
                              onTogglePlay();
                            } else {
                              onPlayTrack(track.id, queueIds);
                            }
                          }}
                          aria-label={
                            isCurrent && isPlaying
                              ? `Pause ${track.title}`
                              : `Play ${track.title}`
                          }
                          className="focus-ring size-9 rounded-lg inline-flex items-center justify-center cursor-pointer"
                        >
                          {isCurrent && isPlaying ? (
                            <EqualizerBars
                              isPlaying={isPlaying}
                              reducedMotion={reducedMotion}
                            />
                          ) : isCurrent ? (
                            <Play
                              className="size-3.5 fill-current"
                              style={{ color: 'var(--accent-emerald)' }}
                              aria-hidden="true"
                            />
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>
                              {idx + 1}
                            </span>
                          )}
                        </button>
                      </td>

                      <td className="py-2.5 px-2 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => {
                            if (isCurrent) {
                              onTogglePlay();
                            } else {
                              onPlayTrack(track.id, queueIds);
                            }
                          }}
                          className="focus-ring w-full flex items-center gap-3 text-left rounded-xl py-0.5 cursor-pointer min-w-0"
                        >
                          <TrackArtwork
                            gradient={track.coverGradient}
                            artworkUrl={track.artworkUrl}
                            title={track.title}
                            size="xs"
                            isActive={isCurrent}
                            isPlaying={isPlaying}
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className="text-sm font-medium truncate"
                              style={{
                                color: isCurrent
                                  ? 'var(--accent-emerald-text)'
                                  : 'var(--text-primary)',
                              }}
                            >
                              {track.title}
                            </div>
                            <div
                              className="text-xs truncate"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {track.artist}
                            </div>
                          </div>
                        </button>
                      </td>

                      <td
                        className="py-2.5 px-2 text-xs hidden md:table-cell truncate max-w-[180px]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {track.album}
                      </td>

                      <td className="py-2.5 px-2 hidden sm:table-cell">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-md border whitespace-nowrap"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              backgroundColor: 'var(--bg-pill)',
                              color: isCurrent
                                ? 'var(--accent-emerald-text)'
                                : 'var(--text-secondary)',
                            }}
                          >
                            {track.bpm} BPM
                          </span>
                          {aiReorder && (
                            <span
                              className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-md border whitespace-nowrap"
                              style={{
                                borderColor: 'rgba(139, 92, 246, 0.35)',
                                backgroundColor: 'rgba(139, 92, 246, 0.12)',
                                color: 'var(--accent-violet-text)',
                              }}
                            >
                              {track.moodAffinity[selectedMoodId]}% match
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-2 text-center">
                        <div className="inline-flex items-center justify-center gap-0.5">
                          <AddToPlaylistMenu
                            track={track}
                            playlists={playlists}
                            isLiked={liked}
                            onToggleLike={onToggleLike}
                            onToggleTrackInPlaylist={onToggleTrackInPlaylist}
                            onCreatePlaylist={onCreatePlaylist}
                          />
                          <button
                            type="button"
                            onClick={() => onToggleLike(track.id)}
                            aria-pressed={liked}
                            aria-label={
                              liked
                                ? `Remove ${track.title} from Liked Songs`
                                : `Save ${track.title} to Liked Songs`
                            }
                            className="focus-ring size-9 rounded-full inline-flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                            style={{
                              color: liked
                                ? 'var(--accent-emerald)'
                                : 'var(--text-muted)',
                            }}
                          >
                            <Heart
                              className={`size-4 ${liked ? 'fill-current' : ''}`}
                              aria-hidden="true"
                            />
                          </button>
                        </div>
                      </td>

                      <td
                        className="py-2.5 pl-2 pr-4 text-right font-mono-tabular text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {formatTimeShort(track.durationSec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
