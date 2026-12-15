import { useEffect, useState } from 'react';
import { ArrowLeft, Maximize2, Menu, Moon, Sun } from 'lucide-react';
import { GENRE_TILES, MOOD_PROMPTS, PLAYLISTS } from '../../data/tracks';
import type { EqSettings } from '../../lib/audioEngine';
import type {
  LibraryFilter,
  MoodPromptId,
  PlayerNavView,
  PlaylistId,
  RepeatMode,
  ThemeMode,
  Track,
  TrackId,
} from '../../types/soniq';
import { HomeView } from './HomeView';
import { LyricsView } from './LyricsView';
import { NowPlayingBar } from './NowPlayingBar';
import { PlayerSidebar } from './PlayerSidebar';
import { PlaylistView } from './PlaylistView';
import { SearchView } from './SearchView';
import { StageModeOverlay } from './StageModeOverlay';

interface WebPlayerShellProps {
  theme: ThemeMode;
  allTracks: Track[];
  trendingTracks: Track[];
  localTracks: Track[];
  isLoadingTrending: boolean;
  lyricsLoading: boolean;
  activeTrack: Track | null;
  canPlay: boolean;
  playbackNotice: string | null;
  isPlaying: boolean;
  currentTimeSec: number;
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
  isLoadingTrending,
  lyricsLoading,
  activeTrack,
  canPlay,
  playbackNotice,
  isPlaying,
  currentTimeSec,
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

  const isLight = theme === 'light';
  const lyricsActive = !stageMode && activeView === 'lyrics';

  // Escape exits 3D Stage Mode or closes EQ drawer; Space toggles playback outside inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (stageMode) {
          onSetStageMode(false);
          return;
        }
        if (eqOpen) {
          setEqOpen(false);
          return;
        }
      }

      if (e.code === 'Space') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'BUTTON' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        onTogglePlay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [eqOpen, onSetStageMode, onTogglePlay, stageMode]);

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
          currentTimeSec={currentTimeSec}
          isPlaying={isPlaying}
          spatialEnabled={spatialEnabled}
          lyricsLoading={lyricsLoading}
          theme={theme}
          reducedMotion={reducedMotion}
          onSeek={onScrub}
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
            playlists={PLAYLISTS}
            likedCount={likedTrackIds.size}
            isPlaying={isPlaying}
            stageMode={stageMode}
            onSelectView={handleSelectView}
            onSelectPlaylist={handleOpenPlaylist}
            onChangeFilter={(filter) => setLibraryFilter(filter)}
            onEnterStageMode={() => onSetStageMode(true)}
            onBackToShowcase={onBackToShowcase}
          />

          {/* Zone 2: Main Center Scrollable View */}
          <div className="flex-1 min-w-0 soniq-glass rounded-2xl flex flex-col overflow-hidden">
            {/* Workspace Top Utility Bar */}
            <div
              className="shrink-0 px-4 sm:px-6 py-3 border-b flex items-center justify-between gap-3"
              style={{ borderColor: 'var(--border-hairline)' }}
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
                        : PLAYLISTS.find((p) => p.id === activePlaylistId)?.title ??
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
                  onClick={onToggleStageMode}
                  className="focus-ring h-10 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  style={{
                    backgroundColor: 'rgba(139, 92, 246, 0.14)',
                    borderColor: 'rgba(139, 92, 246, 0.42)',
                    color: 'var(--accent-violet-text)',
                  }}
                >
                  <Maximize2 className="size-3.5" aria-hidden="true" />
                  <span className="whitespace-nowrap">3D Stage Mode</span>
                </button>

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
                  playlists={PLAYLISTS}
                  moodPrompts={MOOD_PROMPTS}
                  activeTrackId={activeTrack?.id ?? null}
                  selectedMoodId={selectedMoodId}
                  isPlaying={isPlaying}
                  onPlayTrack={onPlayTrack}
                  onTogglePlay={onTogglePlay}
                  onOpenPlaylist={handleOpenPlaylist}
                  onSelectMoodMix={(moodId) => {
                    onSelectMoodMix(moodId);
                    const matching = PLAYLISTS.find((p) =>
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
                  activeTrackId={activeTrack?.id ?? null}
                  likedTrackIds={likedTrackIds}
                  isPlaying={isPlaying}
                  reducedMotion={reducedMotion}
                  onRegisterTracks={onRegisterTracks}
                  onPlayTrack={onPlayTrack}
                  onTogglePlay={onTogglePlay}
                  onToggleLike={onToggleLike}
                />
              )}

              {(activeView === 'library' || activeView === 'playlist') && (
                <PlaylistView
                  mode={activeView === 'library' ? 'library' : 'playlist'}
                  playlistId={activePlaylistId}
                  playlists={PLAYLISTS}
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
                />
              )}

              {activeView === 'lyrics' && (
                <LyricsView
                  track={activeTrack}
                  currentTimeSec={currentTimeSec}
                  isPlaying={isPlaying}
                  isLiked={activeTrack ? likedTrackIds.has(activeTrack.id) : false}
                  lyricsLoading={lyricsLoading}
                  reducedMotion={reducedMotion}
                  onTogglePlay={onTogglePlay}
                  onToggleLike={() => activeTrack && onToggleLike(activeTrack.id)}
                  onSeek={onScrub}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Zone 3: Persistent Bottom Player Dock (includes floating 5-Band EQ Popover) */}
      <NowPlayingBar
        activeTrack={activeTrack}
        canPlay={canPlay}
        isPlaying={isPlaying}
        currentTimeSec={currentTimeSec}
        isLiked={activeTrack ? likedTrackIds.has(activeTrack.id) : false}
        shuffle={shuffle}
        repeat={repeat}
        automixEnabled={automixEnabled}
        eqOpen={eqOpen && !stageMode}
        eq={eq}
        spatialEnabled={spatialEnabled}
        lyricsActive={lyricsActive}
        stageMode={stageMode}
        volume={volume}
        isMuted={isMuted}
        onTogglePlay={onTogglePlay}
        onStepTrack={onStepTrack}
        onScrub={onScrub}
        onToggleLike={() => activeTrack && onToggleLike(activeTrack.id)}
        onToggleShuffle={onToggleShuffle}
        onCycleRepeat={onCycleRepeat}
        onToggleAutomix={onToggleAutomix}
        onToggleEq={() => {
          if (stageMode) onSetStageMode(false);
          setEqOpen((prev) => !prev);
        }}
        onCloseEq={() => setEqOpen(false)}
        onChangeEq={onChangeEq}
        onToggleSpatial={onToggleSpatial}
        onToggleLyrics={handleToggleLyrics}
        onToggleStageMode={onToggleStageMode}
        onChangeVolume={onChangeVolume}
        onToggleMute={onToggleMute}
      />
    </div>
  );
}
