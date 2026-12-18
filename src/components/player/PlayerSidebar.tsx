import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  AudioLines,
  Disc3,
  Heart,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  LibraryFilter,
  PlayerNavView,
  Playlist,
  PlaylistId,
} from '../../types/soniq';
import { TrackArtwork } from './TrackArtwork';

interface PlayerSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeView: PlayerNavView;
  activePlaylistId: PlaylistId;
  libraryFilter: LibraryFilter;
  playlists: Playlist[];
  likedCount: number;
  isPlaying: boolean;
  stageMode: boolean;
  onSelectView: (view: PlayerNavView) => void;
  onSelectPlaylist: (id: PlaylistId) => void;
  onChangeFilter: (filter: LibraryFilter) => void;
  onCreatePlaylist: (name: string) => PlaylistId | null;
  onEnterStageMode: () => void;
  onBackToShowcase: () => void;
}

const FILTER_PILLS: { id: LibraryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'local-lossless', label: 'Local FLAC/WAV' },
  { id: 'ai-mixes', label: 'AI Moods' },
];

export function PlayerSidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  activeView,
  activePlaylistId,
  libraryFilter,
  playlists,
  likedCount,
  isPlaying,
  stageMode,
  onSelectView,
  onSelectPlaylist,
  onChangeFilter,
  onCreatePlaylist,
  onEnterStageMode,
  onBackToShowcase,
}: PlayerSidebarProps) {
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  const handleCreateSubmit = (e: FormEvent, isMobileDrawer: boolean) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    const createdId = onCreatePlaylist(trimmed);
    setNewPlaylistName('');
    setCreatingPlaylist(false);
    if (createdId) {
      onSelectPlaylist(createdId);
      if (isMobileDrawer) onCloseMobile();
    }
  };

  const filteredPlaylists = playlists.filter((pl) => {
    if (libraryFilter === 'all') return true;
    if (libraryFilter === 'local-lossless') return pl.isLossless;
    if (libraryFilter === 'ai-mixes') return pl.isAiMix;
    return pl.category === 'playlists' || !pl.isAiMix;
  });

  const navItems: { id: Exclude<PlayerNavView, 'playlist'>; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'library', label: 'Your Library', icon: Library },
  ];

  const sidebarContent = (isMobileDrawer: boolean) => {
    const isNarrow = collapsed && !isMobileDrawer;

    return (
      <div className="flex flex-col h-full gap-3">
        {/* Top Brand + Collapse / Back to Showcase */}
        <div className="soniq-glass rounded-2xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onSelectView('home');
                if (isMobileDrawer) onCloseMobile();
              }}
              className="focus-ring flex items-center gap-2.5 rounded-xl py-1 px-1.5 min-w-0 cursor-pointer"
              aria-label="SONIQ Web Player Home"
            >
              <span
                className="size-9 rounded-xl flex items-center justify-center border shrink-0"
                style={{
                  backgroundColor: 'rgba(16, 185, 129, 0.14)',
                  borderColor: 'rgba(16, 185, 129, 0.35)',
                }}
              >
                <AudioLines
                  className="size-4"
                  style={{ color: 'var(--accent-emerald)' }}
                  aria-hidden="true"
                />
              </span>
              {!isNarrow && (
                <div className="min-w-0 text-left">
                  <div className="font-display font-bold tracking-tight text-sm leading-none">
                    SONIQ
                  </div>
                  <div
                    className="font-mono-tabular text-[10px] uppercase tracking-wider mt-1 truncate"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    Spatial Audio
                  </div>
                </div>
              )}
            </button>

            {isMobileDrawer ? (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close sidebar menu"
                className="focus-ring size-11 rounded-xl border flex items-center justify-center cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-expanded={!collapsed}
                className="focus-ring size-10 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0"
                style={{
                  backgroundColor: 'var(--bg-pill)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {collapsed ? (
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="size-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onBackToShowcase}
            aria-label="Back to 3D Showcase"
            className={`focus-ring w-full min-h-11 px-3 rounded-xl border text-xs font-medium inline-flex items-center ${
              isNarrow ? 'justify-center' : 'justify-start gap-2'
            } transition-colors cursor-pointer`}
            style={{
              backgroundColor: 'var(--bg-pill)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
            {!isNarrow && <span className="truncate">← Showcase</span>}
          </button>
        </div>

        {/* Primary Navigation */}
        <nav
          aria-label="Web player primary navigation"
          className="soniq-glass rounded-2xl p-2 space-y-1"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              !stageMode &&
              (activeView === item.id ||
                (item.id === 'library' && activeView === 'playlist'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectView(item.id);
                  if (isMobileDrawer) onCloseMobile();
                }}
                aria-current={active ? 'page' : undefined}
                aria-label={isNarrow ? item.label : undefined}
                className={`focus-ring w-full min-h-11 px-3 rounded-xl text-sm font-medium flex items-center ${
                  isNarrow ? 'justify-center' : 'gap-3'
                } transition-colors cursor-pointer`}
                style={{
                  backgroundColor: active
                    ? 'rgba(16, 185, 129, 0.14)'
                    : 'transparent',
                  color: active
                    ? 'var(--accent-emerald-text)'
                    : 'var(--text-secondary)',
                }}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {!isNarrow && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onEnterStageMode();
              if (isMobileDrawer) onCloseMobile();
            }}
            aria-pressed={stageMode}
            aria-label={isNarrow ? '3D Stage Mode' : undefined}
            className={`focus-ring w-full min-h-11 px-3 rounded-xl text-sm font-medium flex items-center ${
              isNarrow ? 'justify-center' : 'gap-3'
            } transition-colors cursor-pointer`}
            style={{
              backgroundColor: stageMode
                ? 'rgba(139, 92, 246, 0.16)'
                : 'transparent',
              color: stageMode
                ? 'var(--accent-violet-text)'
                : 'var(--text-secondary)',
            }}
          >
            <Disc3 className="size-4 shrink-0" aria-hidden="true" />
            {!isNarrow && <span className="truncate">3D Stage Mode</span>}
          </button>
        </nav>

        {/* Quick Filter Pills + Playlists */}
        <div className="soniq-glass rounded-2xl p-3 flex-1 min-h-0 flex flex-col gap-3">
          {!isNarrow && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span
                  className="font-mono-tabular text-[11px] uppercase tracking-wider font-semibold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Playlists
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingPlaylist((prev) => !prev)}
                  aria-label="Create New Playlist"
                  aria-expanded={creatingPlaylist}
                  title="Create New Playlist"
                  className="focus-ring size-7 rounded-full border flex items-center justify-center transition-colors hover:bg-[var(--bg-pill)] cursor-pointer"
                  style={{
                    backgroundColor: creatingPlaylist
                      ? 'rgba(16, 185, 129, 0.16)'
                      : 'var(--bg-pill)',
                    borderColor: creatingPlaylist
                      ? 'var(--accent-emerald)'
                      : 'var(--border-hairline)',
                    color: creatingPlaylist
                      ? 'var(--accent-emerald-text)'
                      : 'var(--text-primary)',
                  }}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
              </div>

              {creatingPlaylist && (
                <form
                  onSubmit={(e) => handleCreateSubmit(e, isMobileDrawer)}
                  className="p-2 rounded-xl border space-y-2"
                  style={{
                    backgroundColor: 'var(--bg-pill)',
                    borderColor: 'var(--border-strong)',
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="New playlist title…"
                    maxLength={40}
                    aria-label="Playlist name"
                    className="focus-ring w-full h-8 px-2.5 rounded-lg border text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingPlaylist(false);
                        setNewPlaylistName('');
                      }}
                      className="focus-ring px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!newPlaylistName.trim()}
                      className="focus-ring px-2.5 py-1 rounded-lg text-[11px] font-semibold text-white disabled:opacity-45 cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-emerald)' }}
                    >
                      Create
                    </button>
                  </div>
                </form>
              )}

              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Library quick filters"
              >
                {FILTER_PILLS.map((pill) => {
                  const active = libraryFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => onChangeFilter(pill.id)}
                      aria-pressed={active}
                      className="focus-ring min-h-9 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: active
                          ? 'rgba(16, 185, 129, 0.16)'
                          : 'var(--bg-pill)',
                        borderColor: active
                          ? 'rgba(16, 185, 129, 0.45)'
                          : 'var(--border-hairline)',
                        color: active
                          ? 'var(--accent-emerald-text)'
                          : 'var(--text-secondary)',
                      }}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
            {/* Liked Songs Entry */}
            <button
              type="button"
              onClick={() => {
                onSelectPlaylist('liked-songs');
                if (isMobileDrawer) onCloseMobile();
              }}
              aria-current={
                activeView === 'playlist' && activePlaylistId === 'liked-songs'
                  ? 'page'
                  : undefined
              }
              aria-label={isNarrow ? `Liked Songs (${likedCount})` : undefined}
              className={`focus-ring w-full min-h-12 p-2 rounded-xl flex items-center ${
                isNarrow ? 'justify-center' : 'gap-3 text-left'
              } transition-colors cursor-pointer border`}
              style={{
                backgroundColor:
                  activeView === 'playlist' && activePlaylistId === 'liked-songs'
                    ? 'rgba(139, 92, 246, 0.14)'
                    : 'transparent',
                borderColor:
                  activeView === 'playlist' && activePlaylistId === 'liked-songs'
                    ? 'rgba(139, 92, 246, 0.4)'
                    : 'transparent',
              }}
            >
              <span
                className="size-10 rounded-lg shrink-0 flex items-center justify-center border"
                style={{
                  background:
                    'linear-gradient(135deg, #6d28d9 0%, #10b981 100%)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <Heart className="size-4 text-white fill-white" aria-hidden="true" />
              </span>
              {!isNarrow && (
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">
                    Liked Songs
                  </div>
                  <div
                    className="text-xs truncate"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {likedCount} {likedCount === 1 ? 'track' : 'tracks'}
                  </div>
                </div>
              )}
            </button>

            {/* 4 Curated Playlists */}
            {filteredPlaylists.map((playlist) => {
              const selected =
                activeView === 'playlist' && activePlaylistId === playlist.id;
              return (
                <button
                  key={playlist.id}
                  type="button"
                  onClick={() => {
                    onSelectPlaylist(playlist.id);
                    if (isMobileDrawer) onCloseMobile();
                  }}
                  aria-current={selected ? 'page' : undefined}
                  aria-label={isNarrow ? playlist.title : undefined}
                  className={`focus-ring w-full min-h-12 p-2 rounded-xl flex items-center ${
                    isNarrow ? 'justify-center' : 'gap-3 text-left'
                  } transition-colors cursor-pointer border`}
                  style={{
                    backgroundColor: selected
                      ? 'rgba(16, 185, 129, 0.13)'
                      : 'transparent',
                    borderColor: selected
                      ? 'rgba(16, 185, 129, 0.4)'
                      : 'transparent',
                  }}
                >
                  <TrackArtwork
                    gradient={playlist.coverGradient}
                    title={playlist.title}
                    size="xs"
                    isActive={selected}
                    isPlaying={isPlaying}
                  />
                  {!isNarrow && (
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate flex items-center gap-1.5">
                        <span className="truncate">{playlist.title}</span>
                        {playlist.isAiMix && (
                          <Sparkles
                            className="size-3 shrink-0"
                            style={{ color: 'var(--accent-violet-text)' }}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      <div
                        className="text-xs truncate"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {playlist.subtitle}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="Library sidebar"
        className={`hidden lg:block shrink-0 transition-[width] duration-250 ease-out h-full ${
          collapsed ? 'w-[84px]' : 'w-[280px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation drawer"
        >
          <div
            className="fixed inset-0 bg-black/65"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[300px] max-w-[85vw] h-full p-3">
            {sidebarContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
