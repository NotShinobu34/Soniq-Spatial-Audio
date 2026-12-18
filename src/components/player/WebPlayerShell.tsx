import { useEffect, useState, type RefObject } from 'react';
import { ArrowLeft, Menu, Moon, Play, Sun, X } from 'lucide-react';
import { GENRE_TILES, MOOD_PROMPTS } from '../../data/tracks';
import type { EqSettings } from '../../lib/audioEngine';
import type {
  LibraryFilter,
  MoodPromptId,
  PlaybackState,
  PlayerNavView,
  Playlist,
  PlaylistId,
  RepeatMode,
  ThemeMode,
  Track,
  TrackId,
} from '../../types/soniq';
import { HomeView } from './HomeView';
import { LyricsView } from './LyricsView';
import { formatTimeShort, NowPlayingBar } from './NowPlayingBar';
import { PlayerSidebar } from './PlayerSidebar';
import { PlaylistView } from './PlaylistView';
import { QueueDrawer } from './QueueDrawer';
import { SearchView } from './SearchView';
import { StageModeOverlay } from './StageModeOverlay';

interface WebPlayerShellProps {
  theme: ThemeMode;
  allTracks: Track[];
  trendingTracks: Track[];
  localTracks: Track[];
  playlists: Playlist[];
  upNextTracks: Track[];
  isLoadingTrending: boolean;
  lyricsLoading: boolean;
  activeTrack: Track | null;
  canPlay: boolean;
  playbackNotice: string | null;
  playbackState: PlaybackState;
  isPlaying: boolean;
  playbackTimeRef: RefObject<number>;
  bufferedPctRef: RefObject<number>;
  seekVersion: number;
  recoveryResumeSec: number | null;
  onDismissRecovery: () => void;
  onResumeRecovery: () => void;
  onReplayTrack: () => void;
  onRetryLyrics: () => void;
  spatialEnabled: boolean;
  isMuted: boolean;
  volume: number;
  eq: EqSettings;
  shuffle: boolean;
  repeat: RepeatMode;
  automixEnabled: boolean;
  stageMode: boolean;
  selectedMoodId: MoodPromptId;
  activePlaylistId: PlaylistId;
  likedTrackIds: Set<TrackId>;
  reducedMotion: boolean;
  onToggleTheme: () => void;
  onBackToShowcase: () => void;
  onTogglePlay: () => void;
  onRegisterTracks: (incoming: Track[]) => void;
  onImportLocalFiles: (files: FileList | File[]) => void;
  onPlayTrack: (trackId: TrackId, queueIds?: TrackId[]) => void;
  onStepTrack: (dir: 1 | -1) => void;
  onScrub: (sec: number) => void;
  onToggleLike: (trackId: TrackId) => void;
  onToggleTrackInPlaylist: (playlistId: PlaylistId, track: Track) => void;
  onCreatePlaylist: (name: string, initialTrack?: Track) => PlaylistId | null;
  onDeletePlaylist: (playlistId: PlaylistId) => void;
  onRemoveFromQueue: (trackId: TrackId) => void;
  onClearQueue: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleAutomix: () => void;
  onToggleSpatial: () => void;
  onToggleStageMode: () => void;
  onSetStageMode: (next: boolean) => void;
  onChangeVolume: (vol: number) => void;
  onChangeEq: (next: EqSettings) => void;
  onToggleMute: () => void;
  onSelectMoodMix: (moodId: MoodPromptId) => void;
  onSelectPlaylistId: (playlistId: PlaylistId) => void;
}

export function WebPlayerShell({
  theme,
  allTracks,
  trendingTracks,
  localTracks,
  playlists,
  upNextTracks,
  isLoadingTrending,
  lyricsLoading,
  activeTrack,
  canPlay,
  playbackNotice,
  playbackState,
  isPlaying,
  playbackTimeRef,
  bufferedPctRef,
  seekVersion,
  recoveryResumeSec,
  onDismissRecovery,
  onResumeRecovery,
  onReplayTrack,
  onRetryLyrics,
  spatialEnabled,
  isMuted,
  volume,
  eq,
  shuffle,
  repeat,
  automixEnabled,
  stageMode,
  selectedMoodId,
  activePlaylistId,
  likedTrackIds,
  reducedMotion,
  onToggleTheme,
  onBackToShowcase,
  onTogglePlay,
  onRegisterTracks,
  onImportLocalFiles,
  onPlayTrack,
  onStepTrack,
  onScrub,
  onToggleLike,
  onToggleTrackInPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onRemoveFromQueue,
  onClearQueue,
  onToggleShuffle,
  onCycleRepeat,
  onToggleAutomix,
  onToggleSpatial,
  onToggleStageMode,
  onSetStageMode,
  onChangeVolume,
  onChangeEq,
  onToggleMute,
  onSelectMoodMix,
  onSelectPlaylistId,
}: WebPlayerShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeView, setActiveView] = useState<PlayerNavView>('home');
  const [lastBrowseView, setLastBrowseView] =
    useState<Exclude<PlayerNavView, 'lyrics'>>('home');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [eqOpen, setEqOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  const isLight = theme === 'light';
  const lyricsActive = !stageMode && activeView === 'lyrics';

  // Escape closes Queue, EQ, or exits 3D Stage Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (queueOpen) {
        setQueueOpen(false);
        return;
      }
      if (eqOpen) {
        setEqOpen(false);
        return;
      }
      if (stageMode) {
        onSetStageMode(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [eqOpen, onSetStageMode, queueOpen, stageMode]);

  const handleSelectView = (view: PlayerNavView) => {
    if (stageMode) {
      onSetStageMode(false);
    }
    if (view !== 'lyrics') {
      setLastBrowseView(view);
    }
    setActiveView(view);
  };

  const handleOpenPlaylist = (playlistId: PlaylistId) => {
    onSelectPlaylistId(playlistId);
    handleSelectView('playlist');
  };

  const handleToggleLyrics = () => {
    if (stageMode) {
      onSetStageMode(false);
      setActiveView('lyrics');
      return;
    }
    if (activeView === 'lyrics') {
      setActiveView(lastBrowseView);
    } else {
      setActiveView('lyrics');
    }
  };

  return (
    <div className="relative z-10 h-[100dvh] flex flex-col p-2 sm:p-3 gap-2 sm:gap-3 overflow-hidden">
      {stageMode ? (
        <StageModeOverlay
          track={activeTrack}
          playbackTimeRef={playbackTimeRef}
          seekVersion={seekVersion}
          isPlaying={isPlaying}
          spatialEnabled={spatialEnabled}
          lyricsLoading={lyricsLoading}
          theme={theme}
          reducedMotion={reducedMotion}
          onSeek={onScrub}
          onRetryLyrics={onRetryLyrics}
          onExitStageMode={() => onSetStageMode(false)}
          onToggleTheme={onToggleTheme}
        />
      ) : (
        <div className="flex-1 min-h-0 flex gap-3">
          {/* Zone 1: Left Collapsible Sidebar */}
          <PlayerSidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
            activeView={activeView}
            activePlaylistId={activePlaylistId}
            libraryFilter={libraryFilter}
            playlists={playlists}
            likedCount={likedTrackIds.size}
            isPlaying={isPlaying}
            stageMode={stageMode}
            onSelectView={handleSelectView}
            onSelectPlaylist={handleOpenPlaylist}
            onChangeFilter={(filter) => setLibraryFilter(filter)}
            onCreatePlaylist={(name) => onCreatePlaylist(name)}
            onEnterStageMode={() => onSetStageMode(true)}
            onBackToShowcase={onBackToShowcase}
          />

          {/* Zone 2: Main Center Scrollable View */}
          <div className="flex-1 min-w-0 soniq-glass rounded-2xl flex flex-col overflow-hidden">
            {/* Workspace Top Utility Bar with Dynamic Album-Art Header Glow */}
            <div
              className="shrink-0 px-4 sm:px-6 py-3 border-b flex items-center justify-between gap-3 transition-[background] duration-500"
              style={{
                borderColor: 'var(--border-hairline)',
                background: activeTrack
                  ? 'linear-gradient(90deg, var(--accent-dynamic-glow) 0%, transparent 62%)'
                  : undefined,
              }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Open player navigation menu"
                  className="focus-ring size-11 rounded-xl border flex items-center justify-center lg:hidden cursor-pointer shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                  }}
                >
                  <Menu className="size-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onBackToShowcase}
                  className="focus-ring h-10 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 lg:hidden cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                  <span>Showcase</span>
                </button>

                <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono-tabular uppercase tracking-wider truncate">
                  <span style={{ color: 'var(--text-muted)' }}>SONIQ</span>
                  <span style={{ color: 'var(--text-muted)' }}>/</span>
                  <span style={{ color: 'var(--accent-emerald-text)' }}>
                    {activeView === 'playlist'
                      ? activePlaylistId === 'liked-songs'
                        ? 'Liked Songs'
                        : playlists.find((p) => p.id === activePlaylistId)?.title ??
                          'Playlist'
                      : activeView === 'lyrics'
                      ? 'Now Playing · Synced Lyrics'
                      : activeView}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={
                    isLight
                      ? 'Switch to Midnight Studio dark mode'
                      : 'Switch to Alabaster Vinyl light mode'
                  }
                  className="focus-ring h-10 min-w-[44px] px-3 rounded-full border inline-flex items-center justify-center gap-2 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {isLight ? (
                    <Sun
                      className="size-4"
                      style={{ color: 'var(--accent-emerald-text)' }}
                      aria-hidden="true"
                    />
                  ) : (
                    <Moon
                      className="size-4"
                      style={{ color: 'var(--accent-emerald-text)' }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="hidden md:inline text-xs font-medium">
                    {isLight ? 'Alabaster' : 'Midnight'}
                  </span>
                </button>
              </div>
            </div>

            {/* Scrollable Center Content */}
            <div
              id="player-main-scroll"
              tabIndex={-1}
              className="flex-1 overflow-y-auto px-4 sm:px-6 pt-5 pb-4 focus:outline-none"
            >
              {recoveryResumeSec !== null && activeTrack && !isPlaying && (
                <div
                  role="region"
                  aria-label="Resume last playback session"
                  className="mb-4 px-4 py-2.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3"
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    borderColor: 'rgba(16, 185, 129, 0.42)',
                  }}
                >
                  <div className="text-xs sm:text-sm min-w-0">
                    <span className="font-semibold">
                      {activeTrack.title}
                    </span>{' '}
                    <span style={{ color: 'var(--text-secondary)' }}>
                      paused at {formatTimeShort(recoveryResumeSec)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onResumeRecovery}
                      className="focus-ring h-8 px-3.5 rounded-full text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-emerald)' }}
                    >
                      <Play className="size-3 fill-current" aria-hidden="true" />
                      <span>Resume</span>
                    </button>
                    <button
                      type="button"
                      onClick={onDismissRecovery}
                      aria-label="Dismiss resume banner"
                      className="focus-ring size-8 rounded-full flex items-center justify-center cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {playbackNotice && (
                <div
                  role="status"
                  aria-live="polite"
                  className="mb-4 px-4 py-2.5 rounded-xl border text-xs font-medium"
                  style={{
                    backgroundColor: 'rgba(139, 92, 246, 0.14)',
                    borderColor: 'rgba(139, 92, 246, 0.42)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {playbackNotice}
                </div>
              )}

              {activeView === 'home' && (
                <HomeView
                  tracks={allTracks}
                  trendingTracks={trendingTracks}
                  isLoadingTrending={isLoadingTrending}
                  playlists={playlists}
                  moodPrompts={MOOD_PROMPTS}
                  activeTrackId={activeTrack?.id ?? null}
                  selectedMoodId={selectedMoodId}
                  isPlaying={isPlaying}
                  onPlayTrack={onPlayTrack}
                  onTogglePlay={onTogglePlay}
                  onOpenPlaylist={handleOpenPlaylist}
                  onSelectMoodMix={(moodId) => {
                    onSelectMoodMix(moodId);
                    const matching = playlists.find((p) =>
                      moodId === 'kinetic-drive'
                        ? p.id === 'neon-drift'
                        : moodId === 'analog-warmth'
                        ? p.id === 'acoustic-rain'
                        : moodId === 'spatial-drift'
                        ? p.id === 'deep-focus-24bit'
                        : p.id === 'midnight-coding'
                    );
                    if (matching) {
                      onSelectPlaylistId(matching.id);
                    }
                  }}
                />
              )}

              {activeView === 'search' && (
                <SearchView
                  tracks={allTracks}
                  genres={GENRE_TILES}
                  playlists={playlists}
                  activeTrackId={activeTrack?.id ?? null}
                  likedTrackIds={likedTrackIds}
                  isPlaying={isPlaying}
                  reducedMotion={reducedMotion}
                  onRegisterTracks={onRegisterTracks}
                  onPlayTrack={onPlayTrack}
                  onTogglePlay={onTogglePlay}
                  onToggleLike={onToggleLike}
                  onToggleTrackInPlaylist={onToggleTrackInPlaylist}
                  onCreatePlaylist={onCreatePlaylist}
                />
              )}

              {(activeView === 'library' || activeView === 'playlist') && (
                <PlaylistView
                  mode={activeView === 'library' ? 'library' : 'playlist'}
                  playlistId={activePlaylistId}
                  playlists={playlists}
                  allTracks={allTracks}
                  trendingTracks={trendingTracks}
                  localTracks={localTracks}
                  moodPrompts={MOOD_PROMPTS}
                  selectedMoodId={selectedMoodId}
                  libraryFilter={libraryFilter}
                  activeTrackId={activeTrack?.id ?? null}
                  likedTrackIds={likedTrackIds}
                  isPlaying={isPlaying}
                  reducedMotion={reducedMotion}
                  onPlayTrack={onPlayTrack}
                  onTogglePlay={onTogglePlay}
                  onToggleLike={onToggleLike}
                  onOpenPlaylist={handleOpenPlaylist}
                  onSelectMood={onSelectMoodMix}
                  onImportLocalFiles={onImportLocalFiles}
                  onToggleTrackInPlaylist={onToggleTrackInPlaylist}
                  onCreatePlaylist={onCreatePlaylist}
                  onDeletePlaylist={(id) => {
                    onDeletePlaylist(id);
                    setActiveView('library');
                  }}
                />
              )}

              {activeView === 'lyrics' && (
                <LyricsView
                  track={activeTrack}
                  playbackTimeRef={playbackTimeRef}
                  seekVersion={seekVersion}
                  isPlaying={isPlaying}
                  isLiked={activeTrack ? likedTrackIds.has(activeTrack.id) : false}
                  lyricsLoading={lyricsLoading}
                  reducedMotion={reducedMotion}
                  onTogglePlay={onTogglePlay}
                  onToggleLike={() => activeTrack && onToggleLike(activeTrack.id)}
                  onSeek={onScrub}
                  onRetryLyrics={onRetryLyrics}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Slide-out Play Queue Drawer */}
      <QueueDrawer
        open={queueOpen}
        activeTrack={activeTrack}
        upNextTracks={upNextTracks}
        isPlaying={isPlaying}
        reducedMotion={reducedMotion}
        onPlayTrack={(id) => onPlayTrack(id)}
        onRemoveFromQueue={onRemoveFromQueue}
        onClearQueue={onClearQueue}
        onClose={() => setQueueOpen(false)}
      />

      {/* Zone 3: Persistent Bottom Player Dock (includes floating 5-Band EQ Popover) */}
      <NowPlayingBar
        activeTrack={activeTrack}
        canPlay={canPlay}
        playbackState={playbackState}
        playbackTimeRef={playbackTimeRef}
        bufferedPctRef={bufferedPctRef}
        seekVersion={seekVersion}
        isLiked={activeTrack ? likedTrackIds.has(activeTrack.id) : false}
        shuffle={shuffle}
        repeat={repeat}
        automixEnabled={automixEnabled}
        eqOpen={eqOpen && !stageMode}
        eq={eq}
        spatialEnabled={spatialEnabled}
        lyricsActive={lyricsActive}
        queueOpen={queueOpen}
        queueCount={upNextTracks.length}
        stageMode={stageMode}
        volume={volume}
        isMuted={isMuted}
        onTogglePlay={onTogglePlay}
        onReplayTrack={onReplayTrack}
        onStepTrack={onStepTrack}
        onScrub={onScrub}
        onToggleLike={() => activeTrack && onToggleLike(activeTrack.id)}
        onToggleShuffle={onToggleShuffle}
        onCycleRepeat={onCycleRepeat}
        onToggleAutomix={onToggleAutomix}
        onToggleEq={() => {
          if (stageMode) onSetStageMode(false);
          setQueueOpen(false);
          setEqOpen((prev) => !prev);
        }}
        onCloseEq={() => setEqOpen(false)}
        onChangeEq={onChangeEq}
        onToggleSpatial={onToggleSpatial}
        onToggleLyrics={handleToggleLyrics}
        onToggleQueue={() => {
          setEqOpen(false);
          setQueueOpen((prev) => !prev);
        }}
        onToggleStageMode={onToggleStageMode}
        onChangeVolume={onChangeVolume}
        onToggleMute={onToggleMute}
      />
    </div>
  );
}
