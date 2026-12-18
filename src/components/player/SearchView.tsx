import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock3,
  Heart,
  History,
  Loader2,
  Play,
  RotateCw,
  Search,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import {
  audiusProviderAdapter,
  normalizeSearchText,
  scoreSearchTrack,
  searchCatalogWithStatus,
} from '../../lib/musicService';
import type {
  GenreTile,
  Playlist,
  PlaylistId,
  Track,
  TrackId,
} from '../../types/soniq';
import { AddToPlaylistMenu } from './AddToPlaylistMenu';
import { EqualizerBars } from './EqualizerBars';
import { formatTimeShort } from './NowPlayingBar';
import { TrackArtwork } from './TrackArtwork';

interface SearchViewProps {
  tracks: Track[];
  genres: GenreTile[];
  playlists: Playlist[];
  activeTrackId: TrackId | null;
  likedTrackIds: Set<TrackId>;
  isPlaying: boolean;
  reducedMotion: boolean;
  onRegisterTracks: (incoming: Track[]) => void;
  onPlayTrack: (trackId: TrackId, queueIds?: TrackId[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: TrackId) => void;
  onToggleTrackInPlaylist: (playlistId: PlaylistId, track: Track) => void;
  onCreatePlaylist: (name: string, initialTrack?: Track) => PlaylistId | null;
}

const RECENT_SEARCHES_KEY = 'soniq-recent-searches';
const GENRE_FILTER_CHIPS = [
  'All',
  'Electronic',
  'Pop',
  'Hip-Hop',
  'R&B/Soul',
  'Ambient',
  'Rock',
] as const;

function readRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export function SearchView({
  tracks,
  genres,
  playlists,
  activeTrackId,
  likedTrackIds,
  isPlaying,
  reducedMotion,
  onRegisterTracks,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onToggleTrackInPlaylist,
  onCreatePlaylist,
}: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [remoteResults, setRemoteResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    readRecentSearches()
  );

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchRequestIdRef = useRef(0);

  const saveRecentSearch = (term: string) => {
    const cleaned = term.trim();
    if (cleaned.length < 2) return;
    setRecentSearches((prev) => {
      const next = [
        cleaned,
        ...prev.filter((q) => q.toLowerCase() !== cleaned.toLowerCase()),
      ].slice(0, 6);
      try {
        window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  // Close floating autocomplete dropdown on outside click or Escape
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Debounce input at 280ms
  useEffect(() => {
    const id = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 280);
    return () => window.clearTimeout(id);
  }, [query]);

  // Query remote Audius catalog with AbortController + monotonic request ID
  useEffect(() => {
    const q = debouncedQuery.trim();
    if (!q) {
      searchRequestIdRef.current += 1;
      setRemoteResults([]);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    const reqId = ++searchRequestIdRef.current;
    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(null);

    searchCatalogWithStatus(q, 20, controller.signal)
      .then(({ tracks: fetched, error }) => {
        if (controller.signal.aborted || searchRequestIdRef.current !== reqId) {
          return;
        }
        setRemoteResults(fetched);
        setSearchError(error);
        if (fetched.length > 0) {
          onRegisterTracks(fetched);
        }
      })
      .catch(() => {
        if (controller.signal.aborted || searchRequestIdRef.current !== reqId) {
          return;
        }
        setRemoteResults([]);
        setSearchError('Unable to reach the online catalog right now.');
      })
      .finally(() => {
        if (!controller.signal.aborted && searchRequestIdRef.current === reqId) {
          setIsSearching(false);
        }
      });

    return () => controller.abort();
  }, [debouncedQuery, onRegisterTracks, retryTick]);

  // Search local library tracks separately (local imports, liked tracks, user playlist items; never demo placeholders)
  const librarySavedIds = useMemo(() => {
    const ids = new Set<TrackId>(likedTrackIds);
    for (const pl of playlists) {
      for (const id of pl.trackIds) {
        ids.add(id);
      }
    }
    return ids;
  }, [likedTrackIds, playlists]);

  const localLibraryMatches = useMemo(() => {
    const q = normalizeSearchText(debouncedQuery);
    const matches = tracks.filter((t) => {
      if (t.isDemo || t.provider === 'demo' || !t.audioUrl) return false;
      if (t.source === 'itunes' && t.durationSec <= 35) return false;
      const isInLibrary =
        t.source === 'local' || t.provider === 'local' || librarySavedIds.has(t.id);
      if (q && !isInLibrary && !t.audioUrl) return false;
      if (
        selectedGenre !== 'All' &&
        !t.genre.toLowerCase().includes(selectedGenre.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      return (
        isInLibrary &&
        (normalizeSearchText(t.title).includes(q) ||
          normalizeSearchText(t.artist).includes(q) ||
          normalizeSearchText(t.album).includes(q) ||
          normalizeSearchText(t.genre).includes(q))
      );
    });

    if (!q) return matches;
    return [...matches].sort(
      (a, b) => scoreSearchTrack(b, q) - scoreSearchTrack(a, q)
    );
  }, [debouncedQuery, librarySavedIds, selectedGenre, tracks]);

  const remoteFiltered = useMemo(() => {
    if (!debouncedQuery.trim()) return [];
    return remoteResults.filter((item) => {
      if (selectedGenre === 'All') return true;
      return item.genre.toLowerCase().includes(selectedGenre.toLowerCase());
    });
  }, [debouncedQuery, remoteResults, selectedGenre]);

  const combinedResults = useMemo(() => {
    if (!debouncedQuery.trim()) {
      return localLibraryMatches;
    }
    const seen = new Set<string>();
    const merged: Track[] = [];
    for (const t of remoteFiltered) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    for (const t of localLibraryMatches) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    return merged;
  }, [debouncedQuery, localLibraryMatches, remoteFiltered]);

  const bestMatch = combinedResults[0] ?? null;
  const quickSuggestions = useMemo(
    () => combinedResults.slice(1, 7),
    [combinedResults]
  );

  const matchingArtists = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of combinedResults) {
      if (!seen.has(item.artist)) {
        seen.add(item.artist);
        list.push(item.artist);
      }
      if (list.length >= 5) break;
    }
    return list;
  }, [combinedResults]);

  const queueIds = useMemo(
    () => combinedResults.map((t) => t.id),
    [combinedResults]
  );

  const handlePickTrack = (track: Track, customQueue?: TrackId[]) => {
    setDropdownOpen(false);
    if (query.trim().length >= 2) {
      saveRecentSearch(query);
    }
    if (track.id === activeTrackId) {
      onTogglePlay();
    } else {
      onPlayTrack(track.id, customQueue ?? queueIds);
    }
  };

  const capabilities = audiusProviderAdapter.getProviderCapabilities();
  const showDropdown =
    dropdownOpen &&
    (query.trim().length >= 2 || recentSearches.length > 0);

  return (
    <div className="space-y-7 pb-6">
      {/* Search Bar + Floating Suggestions */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display font-bold tracking-tight text-2xl sm:text-3xl">
            Search Catalog
          </h1>
          {isSearching && (
            <span
              className="inline-flex items-center gap-1.5 font-mono-tabular text-xs"
              style={{ color: 'var(--accent-dynamic)' }}
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>Searching remote catalog...</span>
            </span>
          )}
        </div>

        <div ref={searchContainerRef} className="relative max-w-2xl z-30">
          <label htmlFor="player-search-input" className="sr-only">
            Search remote catalog and your library
          </label>
          <Search
            className="size-4 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
            aria-hidden="true"
          />
          <input
            id="player-search-input"
            type="text"
            autoComplete="off"
            value={query}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              setDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim().length >= 2) {
                saveRecentSearch(query);
                setDebouncedQuery(query);
                setDropdownOpen(false);
              }
            }}
            placeholder='Search songs, artists, or Tamil/global tracks...'
            aria-expanded={showDropdown}
            aria-controls="search-autocomplete-listbox"
            className="focus-ring w-full h-12 pl-11 pr-11 rounded-2xl border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface-elevated)',
              borderColor: showDropdown
                ? 'var(--accent-dynamic)'
                : 'var(--border-strong)',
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
                setSearchError(null);
                setDropdownOpen(false);
              }}
              aria-label="Clear search query"
              className="focus-ring size-9 rounded-full flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}

          {/* Structured Suggestions Popover */}
          {showDropdown && (
            <div
              id="search-autocomplete-listbox"
              role="region"
              aria-label="Search suggestions"
              className="absolute left-0 right-0 top-full mt-2 soniq-popover rounded-2xl p-3 sm:p-4 space-y-3 max-h-[70vh] overflow-y-auto"
            >
              {query.trim().length < 2 ? (
                recentSearches.length > 0 ? (
                  <div className="space-y-1.5">
                    <div
                      className="font-mono-tabular text-[10px] uppercase tracking-widest px-2"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Recent Searches
                    </div>
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {recentSearches.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => {
                            setQuery(term);
                            setDebouncedQuery(term);
                            setDropdownOpen(false);
                          }}
                          className="focus-ring min-h-8 px-2.5 py-1 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-pill-hover)] cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-pill)',
                            borderColor: 'var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <History className="size-3" aria-hidden="true" />
                          <span>{term}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null
              ) : isSearching && combinedResults.length === 0 ? (
                <div
                  className="flex items-center gap-2.5 py-4 px-2 text-xs font-mono-tabular"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Querying Audius catalog for “{query.trim()}”...</span>
                </div>
              ) : combinedResults.length === 0 ? (
                <div
                  className="py-3 px-2 text-xs space-y-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    No matches for “{query.trim()}”
                  </div>
                  <div>{capabilities.coverageNote}</div>
                </div>
              ) : (
                <>
                  {bestMatch && (
                    <div className="space-y-1.5">
                      <div
                        className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] uppercase tracking-widest px-2"
                        style={{ color: 'var(--accent-dynamic)' }}
                      >
                        <Sparkles className="size-3" aria-hidden="true" />
                        <span>Best Match</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handlePickTrack(bestMatch, queueIds)}
                        className="focus-ring w-full p-2.5 rounded-2xl border flex items-center gap-3.5 text-left transition-colors hover:bg-[var(--bg-pill)] cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-pill)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <TrackArtwork
                          gradient={bestMatch.coverGradient}
                          artworkUrl={bestMatch.artworkUrl}
                          title={bestMatch.title}
                          size="md"
                          isActive={bestMatch.id === activeTrackId}
                          isPlaying={isPlaying}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-display font-bold text-base truncate">
                            {bestMatch.title}
                          </div>
                          <div
                            className="text-xs truncate mt-0.5"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {bestMatch.artist} · {bestMatch.bitrate}
                          </div>
                        </div>
                        <span
                          className="size-10 rounded-full text-white flex items-center justify-center shrink-0 shadow-md"
                          style={{
                            background:
                              'linear-gradient(135deg, var(--accent-dynamic) 0%, var(--accent-dynamic-secondary) 100%)',
                          }}
                        >
                          <Play
                            className="size-4 fill-current translate-x-[1px]"
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    </div>
                  )}

                  {matchingArtists.length > 0 && (
                    <div className="space-y-1.5">
                      <div
                        className="font-mono-tabular text-[10px] uppercase tracking-widest px-2"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Artists
                      </div>
                      <div className="flex flex-wrap gap-1.5 px-1">
                        {matchingArtists.map((artist) => (
                          <button
                            key={artist}
                            type="button"
                            onClick={() => {
                              setQuery(artist);
                              setDebouncedQuery(artist);
                            }}
                            className="focus-ring min-h-8 px-2.5 py-1 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-pill-hover)] cursor-pointer"
                            style={{
                              backgroundColor: 'var(--bg-pill)',
                              borderColor: 'var(--border-hairline)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <User className="size-3" aria-hidden="true" />
                            <span className="truncate max-w-[180px]">
                              {artist}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {quickSuggestions.length > 0 && (
                    <div className="space-y-1">
                      <div
                        className="font-mono-tabular text-[10px] uppercase tracking-widest px-2"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Songs From Online Catalog &amp; Library
                      </div>
                      <div className="divide-y divide-[var(--border-hairline)]">
                        {quickSuggestions.map((track) => {
                          const isCurrent = track.id === activeTrackId;
                          return (
                            <button
                              key={track.id}
                              type="button"
                              onClick={() => handlePickTrack(track, queueIds)}
                              className="focus-ring w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[var(--bg-pill)] cursor-pointer"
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
                                      ? 'var(--accent-dynamic)'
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
                              <span
                                className="font-mono-tabular text-xs shrink-0"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {formatTimeShort(track.durationSec)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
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
                    ? 'var(--accent-dynamic-glow)'
                    : 'var(--bg-pill)',
                  borderColor: active
                    ? 'var(--accent-dynamic)'
                    : 'var(--border-hairline)',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {chip}
              </button>
            );
          })}
        </div>
      </div>

      {/* Browse Tiles (when search is blank) */}
      {!debouncedQuery.trim() && (
        <section aria-labelledby="browse-genres-heading" className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="browse-genres-heading"
              className="font-display font-semibold text-lg tracking-tight"
            >
              Browse Soundscapes
            </h2>
            {selectedGenre !== 'All' && (
              <button
                type="button"
                onClick={() => setSelectedGenre('All')}
                className="focus-ring text-xs font-medium px-3 py-1 rounded-full border cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--accent-dynamic)',
                  backgroundColor: 'var(--bg-pill)',
                }}
              >
                Reset filter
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
                  setDropdownOpen(false);
                }}
                className="focus-ring relative overflow-hidden rounded-2xl p-4 sm:p-5 text-left text-white min-h-[92px] flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer shadow-md"
                style={{ background: tile.gradient }}
              >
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
      )}

      {/* Search Results / Library Merge Table */}
      <section aria-labelledby="search-results-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="search-results-heading"
            className="font-display font-semibold text-lg tracking-tight"
          >
            {debouncedQuery.trim()
              ? `Results for “${debouncedQuery.trim()}” (${combinedResults.length})`
              : 'Available Full Tracks'}
          </h2>
          {debouncedQuery.trim() && localLibraryMatches.length > 0 && (
            <span
              className="font-mono-tabular text-[11px] uppercase tracking-wider"
              style={{ color: 'var(--accent-emerald-text)' }}
            >
              {remoteFiltered.length} remote · {localLibraryMatches.length} in library
            </span>
          )}
        </div>

        {searchError && (
          <div
            role="alert"
            className="soniq-glass rounded-2xl p-5 border flex flex-wrap items-center justify-between gap-4"
            style={{ borderColor: 'rgba(248, 113, 113, 0.45)' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <AlertCircle
                className="size-5 shrink-0 text-red-400"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="text-sm font-semibold">
                  Remote Search Unavailable
                </div>
                <div
                  className="text-xs mt-0.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {searchError}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRetryTick((n) => n + 1)}
              className="focus-ring h-9 px-4 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-pill)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <RotateCw className="size-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {combinedResults.length === 0 && !isSearching && !searchError ? (
          <div className="soniq-glass rounded-2xl p-8 text-center space-y-3">
            <p className="font-display font-semibold text-base">
              {debouncedQuery.trim()
                ? `No matching track found for “${debouncedQuery.trim()}”`
                : 'No tracks matched your filter'}
            </p>
            <p
              className="text-sm max-w-lg mx-auto leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {debouncedQuery.trim()
                ? `${capabilities.coverageNote} Try another query or import your own audio file in Your Library.`
                : 'Reset genre filters or search the online catalog above.'}
            </p>
            {(query || selectedGenre !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setDebouncedQuery('');
                  setRemoteResults([]);
                  setSearchError(null);
                  setSelectedGenre('All');
                }}
                className="focus-ring h-11 px-5 rounded-full text-xs font-semibold text-white cursor-pointer"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-dynamic) 0%, var(--accent-dynamic-secondary) 100%)',
                }}
              >
                Reset Search
              </button>
            )}
          </div>
        ) : combinedResults.length > 0 ? (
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
                    <th className="py-3 px-2">Track</th>
                    <th className="py-3 px-2 hidden md:table-cell">Source</th>
                    <th className="py-3 px-2 hidden sm:table-cell">Format</th>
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
                  {combinedResults.map((track, idx) => {
                    const isCurrent = track.id === activeTrackId;
                    const liked = likedTrackIds.has(track.id);
                    const inLibrary =
                      track.source === 'local' || librarySavedIds.has(track.id);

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
                            onClick={() => handlePickTrack(track, queueIds)}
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
                                style={{ color: 'var(--accent-dynamic)' }}
                                aria-hidden="true"
                              />
                            ) : (
                              <span style={{ color: 'var(--text-muted)' }}>
                                {idx + 1}
                              </span>
                            )}
                          </button>
                        </td>

                        <td className="py-2.5 px-2 max-w-[280px]">
                          <button
                            type="button"
                            onClick={() => handlePickTrack(track, queueIds)}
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
                                    ? 'var(--accent-dynamic)'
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
                          className="py-2.5 px-2 text-xs hidden md:table-cell truncate max-w-[160px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {track.source === 'local'
                            ? 'Local File'
                            : inLibrary
                            ? 'Library · Audius'
                            : 'Audius Catalog'}
                        </td>

                        <td className="py-2.5 px-2 hidden sm:table-cell">
                          <span
                            className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-md border whitespace-nowrap"
                            style={{
                              borderColor: 'var(--border-hairline)',
                              backgroundColor: 'var(--bg-pill)',
                              color: isCurrent
                                ? 'var(--accent-dynamic)'
                                : 'var(--text-secondary)',
                            }}
                          >
                            {track.bitrate}
                          </span>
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
                                  ? `Unlike ${track.title}`
                                  : `Like ${track.title}`
                              }
                              className="focus-ring size-9 rounded-full inline-flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                              style={{
                                color: liked
                                  ? 'var(--accent-dynamic)'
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
        ) : null}
      </section>
    </div>
  );
}
