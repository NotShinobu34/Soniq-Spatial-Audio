import { Pause, Play, Sparkles } from 'lucide-react';
import type {
  MoodPrompt,
  MoodPromptId,
  Playlist,
  PlaylistId,
  Track,
  TrackId,
} from '../../types/soniq';
import { TrackArtwork } from './TrackArtwork';

interface HomeViewProps {
  tracks: Track[];
  trendingTracks: Track[];
  isLoadingTrending: boolean;
  playlists: Playlist[];
  moodPrompts: MoodPrompt[];
  activeTrackId: TrackId | null;
  selectedMoodId: MoodPromptId;
  isPlaying: boolean;
  onPlayTrack: (trackId: TrackId, queueIds?: TrackId[]) => void;
  onTogglePlay: () => void;
  onOpenPlaylist: (playlistId: PlaylistId) => void;
  onSelectMoodMix: (moodId: MoodPromptId) => void;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function HomeView({
  tracks,
  trendingTracks,
  isLoadingTrending,
  playlists,
  moodPrompts,
  activeTrackId,
  selectedMoodId,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onOpenPlaylist,
  onSelectMoodMix,
}: HomeViewProps) {
  const greeting = getTimeGreeting();
  const jumpBackTracks = (
    trendingTracks.length >= 6
      ? trendingTracks
      : trendingTracks.length > 0
      ? [...trendingTracks, ...tracks]
      : tracks
  ).slice(0, 6);
  const jumpBackQueue = jumpBackTracks
    .filter((t) => Boolean(t.audioUrl))
    .map((t) => t.id);
  const trendingShelf = trendingTracks.slice(6, 16);

  return (
    <div className="space-y-8 pb-6">
      {/* Greeting Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div
            className="inline-flex items-center gap-2 text-xs font-mono-tabular uppercase tracking-widest"
            style={{ color: 'var(--accent-emerald-text)' }}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>SONIQ Spatial Home</span>
          </div>
          <h1 className="font-display font-bold tracking-tight text-2xl sm:text-3xl lg:text-4xl">
            {greeting}
          </h1>
        </div>
        <p className="text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
          Full-length Audius open audio streams &amp; local FLAC/WAV playback
        </p>
      </div>

      {/* 6-Card "Jump Back In" Quick-Play Grid */}
      <section aria-labelledby="jump-back-heading" className="space-y-3.5">
        <h2
          id="jump-back-heading"
          className="font-display font-semibold text-lg tracking-tight"
        >
          Jump Back In
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {jumpBackTracks.map((track) => {
            const isCurrent = track.id === activeTrackId;
            const showPause = isCurrent && isPlaying;

            return (
              <button
                key={track.id}
                type="button"
                onClick={() => {
                  if (isCurrent) {
                    onTogglePlay();
                  } else {
                    onPlayTrack(
                      track.id,
                      jumpBackQueue.length > 0 ? jumpBackQueue : [track.id]
                    );
                  }
                }}
                aria-label={`${showPause ? 'Pause' : 'Play'} ${track.title} by ${track.artist}`}
                className="focus-ring group soniq-glass rounded-xl p-2.5 flex items-center gap-3 text-left transition-all duration-200 hover:border-emerald-500/40 cursor-pointer"
                style={{
                  borderColor: isCurrent
                    ? 'rgba(16, 185, 129, 0.48)'
                    : 'var(--border-hairline)',
                  backgroundColor: isCurrent
                    ? 'rgba(16, 185, 129, 0.1)'
                    : 'var(--bg-surface)',
                }}
              >
                <TrackArtwork
                  gradient={track.coverGradient}
                  artworkUrl={track.artworkUrl}
                  title={track.title}
                  size="md"
                  isActive={isCurrent}
                  isPlaying={isPlaying}
                />

                <div className="min-w-0 flex-1">
                  <div className="font-medium text-sm truncate">
                    {track.title}
                  </div>
                  <div
                    className="text-xs truncate mt-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {track.artist}
                  </div>
                  <div
                    className="font-mono-tabular text-[11px] mt-1 truncate"
                    style={{
                      color: isCurrent
                        ? 'var(--accent-emerald-text)'
                        : 'var(--text-muted)',
                    }}
                  >
                    {track.bpm} BPM · {track.genre}
                  </div>
                </div>

                <span
                  className="size-10 rounded-full flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105"
                  style={{
                    backgroundColor: isCurrent
                      ? 'var(--accent-emerald)'
                      : 'var(--bg-pill)',
                    color: isCurrent ? '#ffffff' : 'var(--text-primary)',
                  }}
                >
                  {showPause ? (
                    <Pause className="size-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play
                      className="size-4 fill-current translate-x-[1px]"
                      aria-hidden="true"
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Horizontal "Trending & AI Curated" Shelf */}
      <section aria-labelledby="made-for-mood-heading" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="made-for-mood-heading"
            className="font-display font-semibold text-lg tracking-tight"
          >
            Trending &amp; AI Curated
          </h2>
          <span
            className="font-mono-tabular text-[11px] uppercase tracking-wider"
            style={{ color: 'var(--accent-violet-text)' }}
          >
            {isLoadingTrending
              ? 'Loading Catalog...'
              : trendingTracks.length > 0
              ? 'Official Catalog + AI Mixes'
              : 'AI Neural Mixes'}
          </span>
        </div>

        {trendingShelf.length > 0 && (
          <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
            {trendingShelf.map((track) => {
              const isCurrent = track.id === activeTrackId;
              const trendingQueue = trendingTracks.map((t) => t.id);

              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    if (isCurrent) {
                      onTogglePlay();
                    } else {
                      onPlayTrack(track.id, trendingQueue);
                    }
                  }}
                  className="focus-ring group snap-start shrink-0 w-[186px] sm:w-[200px] soniq-glass rounded-2xl p-3 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
                  style={{
                    borderColor: isCurrent
                      ? 'rgba(16, 185, 129, 0.5)'
                      : 'var(--border-hairline)',
                  }}
                >
                  <div className="relative mb-2.5">
                    <TrackArtwork
                      gradient={track.coverGradient}
                      artworkUrl={track.artworkUrl}
                      title={track.title}
                      size="lg"
                      isActive={isCurrent}
                      isPlaying={isPlaying}
                    />
                    <span
                      className="absolute bottom-2.5 right-2.5 size-10 rounded-full text-white flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-105"
                      style={{
                        background:
                          'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                      }}
                    >
                      {isCurrent && isPlaying ? (
                        <Pause className="size-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play
                          className="size-4 fill-current translate-x-[1px]"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </div>
                  <div className="font-display font-semibold text-sm truncate">
                    {track.title}
                  </div>
                  <div
                    className="text-xs truncate mt-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {track.artist}
                  </div>
                  <div
                    className="font-mono-tabular text-[10px] uppercase mt-1 truncate"
                    style={{ color: 'var(--accent-emerald-text)' }}
                  >
                    {track.genre}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
          {moodPrompts.map((mood, idx) => {
            const topTrack = [...tracks].sort(
              (a, b) => b.moodAffinity[mood.id] - a.moodAffinity[mood.id]
            )[0];
            const isSelected = selectedMoodId === mood.id;

            return (
              <button
                key={mood.id}
                type="button"
                onClick={() => onSelectMoodMix(mood.id)}
                className="focus-ring group snap-start shrink-0 w-[210px] sm:w-[228px] soniq-glass rounded-2xl p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
                style={{
                  borderColor: isSelected
                    ? 'rgba(139, 92, 246, 0.5)'
                    : 'var(--border-hairline)',
                }}
              >
                <div className="relative mb-3">
                  <TrackArtwork
                    gradient={topTrack.coverGradient}
                    title={mood.label}
                    size="lg"
                  />
                  <span
                    className="absolute bottom-2.5 right-2.5 size-10 rounded-full text-white flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-105"
                    style={{
                      background:
                        'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                    }}
                  >
                    <Play
                      className="size-4 fill-current translate-x-[1px]"
                      aria-hidden="true"
                    />
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span
                    className="font-mono-tabular text-[10px] uppercase tracking-wider"
                    style={{ color: 'var(--accent-violet-text)' }}
                  >
                    Mix 0{idx + 1} · {mood.confidence}%
                  </span>
                </div>
                <div className="font-display font-semibold text-sm mt-1 truncate">
                  {mood.label}
                </div>
                <p
                  className="text-xs mt-1 line-clamp-2 leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {mood.promptText}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Featured Spatial Playlists Shelf */}
      <section aria-labelledby="featured-playlists-heading" className="space-y-3.5">
        <h2
          id="featured-playlists-heading"
          className="font-display font-semibold text-lg tracking-tight"
        >
          Curated Spatial Playlists
        </h2>

        <div className="flex gap-4 overflow-x-auto pb-2 snap-x">
          {playlists.map((playlist) => (
            <button
              key={playlist.id}
              type="button"
              onClick={() => onOpenPlaylist(playlist.id)}
              className="focus-ring group snap-start shrink-0 w-[205px] sm:w-[220px] soniq-glass rounded-2xl p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
            >
              <div className="relative mb-3">
                <TrackArtwork
                  gradient={playlist.coverGradient}
                  title={playlist.title}
                  size="lg"
                />
                <span
                  className="absolute bottom-2.5 right-2.5 size-10 rounded-full text-white flex items-center justify-center shadow-lg transition-transform duration-150 group-hover:scale-105"
                  style={{
                    background:
                      'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
                  }}
                >
                  <Play
                    className="size-4 fill-current translate-x-[1px]"
                    aria-hidden="true"
                  />
                </span>
              </div>

              <div className="font-display font-semibold text-sm truncate">
                {playlist.title}
              </div>
              <p
                className="text-xs mt-1 line-clamp-2 leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {playlist.subtitle}
              </p>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
