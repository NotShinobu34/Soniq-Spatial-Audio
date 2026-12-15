import { useEffect, useMemo, useState } from 'react';
import { Clock3, Heart, Loader2, Play, Search, X } from 'lucide-react';
import { searchAudiusTracks } from '../../lib/musicService';
import type { GenreTile, Track, TrackId } from '../../types/soniq';
import { EqualizerBars } from './EqualizerBars';
import { formatTimeShort } from './NowPlayingBar';
import { TrackArtwork } from './TrackArtwork';

interface SearchViewProps {
  tracks: Track[];
  genres: GenreTile[];
  activeTrackId: TrackId | null;
  likedTrackIds: Set<TrackId>;
  isPlaying: boolean;
  reducedMotion: boolean;
  onRegisterTracks: (incoming: Track[]) => void;
  onPlayTrack: (trackId: TrackId, queueIds?: TrackId[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: TrackId) => void;
}

const GENRE_FILTER_CHIPS = [
  'All',
  'Electronic',
  'Lo-Fi Tape',
  'Synthwave',
  'Spatial Ambient',
  'Acoustic Ambient',
  'Hip-Hop/Rap',
] as const;

export function SearchView({
  tracks,
  genres,
  activeTrackId,
  likedTrackIds,
  isPlaying,
  reducedMotion,
  onRegisterTracks,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
}: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [remoteResults, setRemoteResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  // Debounce live search query (220ms)
  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 220);
    return () => window.clearTimeout(id);
  }, [query]);

  // Query Audius Open Audio Search API when user types a search term
  useEffect(() => {
    const q = debouncedQuery.trim();
    if (!q) {
      setRemoteResults([]);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);

    searchAudiusTracks(q, 24, controller.signal)
      .then((results) => {
        if (controller.signal.aborted) return;
        setRemoteResults(results);
        if (results.length > 0) {
          onRegisterTracks(results);
        }
      })
      .catch(() => {
        // Ignore abort / network errors; local filter remains active
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      });

    return () => controller.abort();
  }, [debouncedQuery, onRegisterTracks]);

  const filteredTracks = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();

    const localMatches = tracks.filter((t) => {
      if (
        selectedGenre !== 'All' &&
        !t.genre.toLowerCase().includes(selectedGenre.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      const bpmText = `${t.bpm} bpm ${t.bpm}`;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.genre.toLowerCase().includes(q) ||
        t.moodLabel.toLowerCase().includes(q) ||
        bpmText.includes(q)
      );
    });

    if (!q || remoteResults.length === 0) {
      return localMatches;
    }

    const seen = new Set<string>();
    const combined: Track[] = [];
    for (const item of remoteResults) {
      if (
        selectedGenre !== 'All' &&
        !item.genre.toLowerCase().includes(selectedGenre.toLowerCase())
      ) {
        continue;
      }
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    for (const item of localMatches) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    return combined;
  }, [debouncedQuery, remoteResults, selectedGenre, tracks]);

  const queueIds = useMemo(
    () => filteredTracks.map((t) => t.id),
    [filteredTracks]
  );

  return (
    <div className="space-y-7 pb-6">
      {/* Search Bar & Genre Filter Chips */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display font-bold tracking-tight text-2xl sm:text-3xl">
            Search Audius &amp; Studio Catalog
          </h1>
          {isSearching && (
            <span
              className="inline-flex items-center gap-1.5 font-mono-tabular text-xs"
              style={{ color: 'var(--accent-emerald-text)' }}
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>Searching Audius...</span>
            </span>
          )}
        </div>

        <div className="relative max-w-2xl">
          <label htmlFor="player-search-input" className="sr-only">
            Search tracks by title, artist, album, genre, or BPM
          </label>
          <Search
            className="size-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
            aria-hidden="true"
          />
          <input
            id="player-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any song, Audius artist, genre, or BPM..."
            className="focus-ring w-full h-12 pl-11 pr-11 rounded-2xl border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDebouncedQuery('');
                setRemoteResults([]);
              }}
              aria-label="Clear search query"
              className="focus-ring size-9 rounded-full flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Genre Filter Chips */}
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Filter results by genre"
        >
          {GENRE_FILTER_CHIPS.map((chip) => {
            const active = selectedGenre === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => setSelectedGenre(chip)}
                aria-pressed={active}
                className="focus-ring min-h-9 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active
                    ? 'rgba(16, 185, 129, 0.16)'
                    : 'var(--bg-pill)',
                  borderColor: active
                    ? 'rgba(16, 185, 129, 0.48)'
                    : 'var(--border-hairline)',
                  color: active
                    ? 'var(--accent-emerald-text)'
                    : 'var(--text-secondary)',
                }}
              >
                {chip}
              </button>
            );
          })}
        </div>
      </div>

      {/* Colorful Genre Browse Tiles */}
      <section aria-labelledby="browse-genres-heading" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="browse-genres-heading"
            className="font-display font-semibold text-lg tracking-tight"
          >
            Browse Soundscapes
          </h2>
          {(query || selectedGenre !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDebouncedQuery('');
                setRemoteResults([]);
                setSelectedGenre('All');
              }}
              className="focus-ring text-xs font-medium px-3 py-1 rounded-full border cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--accent-emerald-text)',
                backgroundColor: 'var(--bg-pill)',
              }}
            >
              Reset filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {genres.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={() => {
                setQuery(tile.query);
                setDebouncedQuery(tile.query);
                setSelectedGenre('All');
              }}
              className="focus-ring relative overflow-hidden rounded-2xl p-4 sm:p-5 text-left text-white min-h-[96px] flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer shadow-md"
              style={{ background: tile.gradient }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-4 -bottom-4 size-24 rounded-full bg-white/15 blur-md"
              />
              <div className="font-display font-bold text-lg tracking-tight relative z-10">
                {tile.label}
              </div>
              <div className="font-mono-tabular text-xs text-white/90 relative z-10">
                {tile.subtitle}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Instant Track Results Table */}
      <section aria-labelledby="search-results-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="search-results-heading"
            className="font-display font-semibold text-lg tracking-tight"
          >
            {debouncedQuery.trim() || selectedGenre !== 'All'
              ? `Results (${filteredTracks.length})`
              : 'Trending & Studio Catalog'}
          </h2>
        </div>

        {filteredTracks.length === 0 && !isSearching ? (
          <div className="soniq-glass rounded-2xl p-8 text-center space-y-3">
            <p className="font-display font-semibold text-base">
              No tracks matched your filter
            </p>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              Try another artist or keyword, switch genre chips, or reset
              filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setDebouncedQuery('');
                setRemoteResults([]);
                setSelectedGenre('All');
              }}
              className="focus-ring h-11 px-5 rounded-full text-xs font-semibold text-white cursor-pointer"
              style={{
                background:
                  'linear-gradient(135deg, var(--accent-emerald) 0%, var(--accent-emerald-deep) 100%)',
              }}
            >
              Show All Tracks
            </button>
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
                    <th className="py-3 px-2 w-12 text-center">
                      <span className="sr-only">Like</span>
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
                  {filteredTracks.map((track, idx) => {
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
                                {track.artist} · {track.genre}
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
                        </td>

                        <td className="py-2.5 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => onToggleLike(track.id)}
                            aria-pressed={liked}
                            aria-label={
                              liked
                                ? `Unlike ${track.title}`
                                : `Like ${track.title}`
                            }
                            className="focus-ring size-10 rounded-full inline-flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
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
      </section>
    </div>
  );
}
