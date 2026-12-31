import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock3,
  Disc3,
  Heart,
  History,
  ListMusic,
  Loader2,
  Play,
  RotateCw,
  Search,
  Sparkles,
  User,
  Video,
  X,
} from 'lucide-react';
import {
  buildLocalSearchIndex,
  searchLocalIndex,
} from '../../lib/localSearch';
import {
  browseCatalogEntity,
  fetchUnifiedSuggestions,
  unifiedCatalogSearch,
} from '../../lib/searchProviders';
import type {
  AutocompleteEntitySuggestion,
  CatalogAlbum,
  CatalogArtist,
  CatalogEntityDetailsResponse,
  CatalogPlaylist,
  GenreTile,
  Playlist,
  PlaylistId,
  SearchCatalogResponse,
  SearchProviderScope,
  SearchResultTypeFilter,
  SearchSuggestionsResponse,
  Track,
  TrackId,
  TrackVersionKind,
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

const TYPE_TABS: Array<{ id: SearchResultTypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'song', label: 'Songs' },
  { id: 'video', label: 'Videos' },
  { id: 'artist', label: 'Artists' },
  { id: 'album', label: 'Albums' },
  { id: 'playlist', label: 'Playlists' },
];

const PROVIDER_SCOPES: Array<{ id: SearchProviderScope; label: string }> = [
  { id: 'all', label: 'All Catalogs' },
  { id: 'ytmusic', label: 'YouTube Music' },
  { id: 'audius', label: 'Audius' },
  { id: 'library', label: 'Your Library' },
];

const VERSION_BADGE_LABELS: Record<Exclude<TrackVersionKind, 'original'>, string> = {
  remix: 'Remix',
  cover: 'Cover',
  live: 'Live',
  'lyric-video': 'Lyric Video',
};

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

function getSourceLabel(track: Track, inLibrary: boolean): string {
  if (track.provider === 'local' || track.source === 'local') return 'Local File';
  if (track.provider === 'ytmusic' || track.source === 'ytmusic') {
    return inLibrary ? 'Library · YT Music' : 'YouTube Music';
  }
  return inLibrary ? 'Library · Audius' : 'Audius';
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
  const [searchType, setSearchType] = useState<SearchResultTypeFilter>('all');
  const [providerScope, setProviderScope] =
    useState<SearchProviderScope>('all');

  // Remote Autocomplete state
  const [suggestions, setSuggestions] =
    useState<SearchSuggestionsResponse | null>(null);
  const [isSuggesting, setIsSuggesting] = useState(false);

  // Remote Catalog Search state
  const [catalogResponse, setCatalogResponse] =
    useState<SearchCatalogResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    readRecentSearches()
  );

  // Entity Drill-down state (Artist / Album / Playlist)
  const [activeEntity, setActiveEntity] =
    useState<CatalogEntityDetailsResponse | null>(null);
  const [isLoadingEntity, setIsLoadingEntity] = useState(false);
  const [entityError, setEntityError] = useState<string | null>(null);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const suggestRequestIdRef = useRef(0);
  const searchRequestIdRef = useRef(0);
  const entityRequestIdRef = useRef(0);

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

  // Fast 170ms debounce for remote autocomplete suggestions
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || providerScope === 'library') {
      suggestRequestIdRef.current += 1;
      setSuggestions(null);
      setIsSuggesting(false);
      return;
    }

    const reqId = ++suggestRequestIdRef.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsSuggesting(true);
      fetchUnifiedSuggestions(q, providerScope, controller.signal)
        .then((res) => {
          if (controller.signal.aborted || suggestRequestIdRef.current !== reqId) {
            return;
          }
          setSuggestions(res);
          const suggestionTracks = res.entities
            .map((e) => e.track)
            .filter((t): t is Track => Boolean(t));
          if (suggestionTracks.length > 0) {
            onRegisterTracks(suggestionTracks);
          }
        })
        .catch(() => {
          if (controller.signal.aborted || suggestRequestIdRef.current !== reqId) {
            return;
          }
        })
        .finally(() => {
          if (!controller.signal.aborted && suggestRequestIdRef.current === reqId) {
            setIsSuggesting(false);
          }
        });
    }, 170);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [onRegisterTracks, providerScope, query]);

  // 280ms debounce for full remote catalog search
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Query Primary (YouTube Music InnerTube) + Secondary (Audius) catalog
  useEffect(() => {
    const q = debouncedQuery.trim();
    if (!q || providerScope === 'library') {
      searchRequestIdRef.current += 1;
      setCatalogResponse(null);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    const reqId = ++searchRequestIdRef.current;
    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(null);
    setActiveEntity(null);

    unifiedCatalogSearch(q, searchType, providerScope, null, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || searchRequestIdRef.current !== reqId) {
          return;
        }
        setCatalogResponse(res);

        const allPlayable = [
          ...res.songs,
          ...res.videos,
          ...(res.topResult?.track ? [res.topResult.track] : []),
        ];
        if (allPlayable.length > 0) {
          onRegisterTracks(allPlayable);
        }

        const ytErr = res.providerStatus.ytmusicError;
        const audiusErr = res.providerStatus.audiusError;
        const hasAny =
          res.songs.length > 0 ||
          res.videos.length > 0 ||
          res.artists.length > 0 ||
          res.albums.length > 0 ||
          res.playlists.length > 0;

        if (!hasAny && ytErr && providerScope !== 'audius') {
          setSearchError(ytErr);
        } else if (!hasAny && audiusErr && providerScope === 'audius') {
          setSearchError(audiusErr);
        } else {
          setSearchError(null);
        }
      })
      .catch(() => {
        if (controller.signal.aborted || searchRequestIdRef.current !== reqId) {
          return;
        }
        setCatalogResponse(null);
        setSearchError('Unable to reach music search backend.');
      })
      .finally(() => {
        if (!controller.signal.aborted && searchRequestIdRef.current === reqId) {
          setIsSearching(false);
        }
      });

    return () => controller.abort();
  }, [debouncedQuery, onRegisterTracks, providerScope, retryTick, searchType]);

  const handleLoadMore = async () => {
    if (!catalogResponse?.nextCursor || isLoadingMore) return;
    const q = debouncedQuery.trim();
    if (!q) return;

    const reqId = searchRequestIdRef.current;
    const controller = new AbortController();
    setIsLoadingMore(true);
    try {
      const nextPage = await unifiedCatalogSearch(
        q,
        searchType,
        providerScope,
        catalogResponse.nextCursor,
        controller.signal
      );
      if (controller.signal.aborted || searchRequestIdRef.current !== reqId) return;

      // F17: Keep existing page-1 results when continuation fails or expires
      const pageFailed =
        nextPage.providerStatus.ytmusic === 'error' &&
        nextPage.songs.length === 0 &&
        nextPage.videos.length === 0 &&
        nextPage.artists.length === 0 &&
        nextPage.albums.length === 0 &&
        nextPage.playlists.length === 0;
      if (pageFailed) {
        setSearchError(
          nextPage.providerStatus.ytmusicError ||
            'Pagination cursor expired. Restart search to continue.'
        );
        setCatalogResponse((prev) =>
          prev ? { ...prev, hasMore: false, nextCursor: null } : prev
        );
        return;
      }

      const newTracks = [...nextPage.songs, ...nextPage.videos];
      if (newTracks.length > 0) {
        onRegisterTracks(newTracks);
      }

      setCatalogResponse((prev) => {
        if (!prev) return nextPage;
        const dedupeById = <T extends { id: string }>(arr: T[]) => {
          const seen = new Set<string>();
          return arr.filter((item) => {
            if (seen.has(item.id)) return false;
            seen.add(item.id);
            return true;
          });
        };
        return {
          ...prev,
          songs: dedupeById([...prev.songs, ...nextPage.songs]),
          videos: dedupeById([...prev.videos, ...nextPage.videos]),
          artists: dedupeById([...prev.artists, ...nextPage.artists]),
          albums: dedupeById([...prev.albums, ...nextPage.albums]),
          playlists: dedupeById([...prev.playlists, ...nextPage.playlists]),
          hasMore: nextPage.hasMore,
          nextCursor: nextPage.nextCursor,
        };
      });
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleOpenEntity = (
    kind: 'artist' | 'album' | 'playlist',
    browseId: string
  ) => {
    const reqId = ++entityRequestIdRef.current;
    setDropdownOpen(false);
    setIsLoadingEntity(true);
    setEntityError(null);
    setActiveEntity(null);

    browseCatalogEntity(kind, browseId)
      .then((details) => {
        if (entityRequestIdRef.current !== reqId) return;
        if (details.error && details.tracks.length === 0) {
          setEntityError(details.error);
        } else {
          if (details.tracks.length > 0) {
            onRegisterTracks(details.tracks);
          }
          setActiveEntity(details);
        }
      })
      .catch(() => {
        if (entityRequestIdRef.current !== reqId) return;
        setEntityError(`Unable to load ${kind} details right now.`);
      })
      .finally(() => {
        if (entityRequestIdRef.current === reqId) {
          setIsLoadingEntity(false);
        }
      });
  };

  // Search local library separately (local files, liked songs, custom playlist tracks; never demo entries)
  const librarySavedIds = useMemo(() => {
    const ids = new Set<TrackId>(likedTrackIds);
    for (const pl of playlists) {
      for (const id of pl.trackIds) {
        ids.add(id);
      }
    }
    return ids;
  }, [likedTrackIds, playlists]);

  const eligibleLibraryTracks = useMemo(() => {
    return tracks.filter((t) => {
      if (t.isDemo || t.provider === 'demo') return false;
      const isPlayable =
        Boolean(t.audioUrl) || (t.provider === 'ytmusic' && Boolean(t.videoId));
      if (!isPlayable) return false;
      return (
        t.source === 'local' ||
        t.provider === 'local' ||
        librarySavedIds.has(t.id)
      );
    });
  }, [librarySavedIds, tracks]);

  const localSearchIndex = useMemo(
    () => buildLocalSearchIndex(eligibleLibraryTracks),
    [eligibleLibraryTracks]
  );

  const localLibraryMatches = useMemo(() => {
    if (!debouncedQuery.trim()) return eligibleLibraryTracks;
    return searchLocalIndex(localSearchIndex, debouncedQuery).map(
      (r) => r.track
    );
  }, [debouncedQuery, eligibleLibraryTracks, localSearchIndex]);

  const remoteTracks = useMemo(() => {
    if (!catalogResponse || providerScope === 'library') return [];
    const list =
      searchType === 'video'
        ? catalogResponse.videos
        : searchType === 'song'
          ? catalogResponse.songs
          : [...catalogResponse.songs, ...catalogResponse.videos];

    const seen = new Set<string>();
    return list.filter((t) => {
      if (seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
  }, [catalogResponse, providerScope, searchType]);

  const combinedTracks = useMemo(() => {
    if (!debouncedQuery.trim()) {
      return localLibraryMatches;
    }
    if (providerScope === 'library') {
      return localLibraryMatches;
    }
    if (
      searchType === 'artist' ||
      searchType === 'album' ||
      searchType === 'playlist'
    ) {
      return [];
    }

    const seen = new Set<string>();
    const merged: Track[] = [];
    for (const t of remoteTracks) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    if (providerScope === 'all') {
      for (const t of localLibraryMatches) {
        if (!seen.has(t.id)) {
          seen.add(t.id);
          merged.push(t);
        }
      }
    }
    return merged;
  }, [
    debouncedQuery,
    localLibraryMatches,
    providerScope,
    remoteTracks,
    searchType,
  ]);

  const artists = catalogResponse?.artists ?? [];
  const albums = catalogResponse?.albums ?? [];
  const catalogPlaylists = catalogResponse?.playlists ?? [];
  const queueIds = useMemo(
    () => combinedTracks.map((t) => t.id),
    [combinedTracks]
  );

  const handlePickTrack = (track: Track, customQueue?: TrackId[]) => {
    onRegisterTracks([track]);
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

  const handleSelectSuggestionQuery = (term: string) => {
    saveRecentSearch(term);
    setQuery(term);
    setDebouncedQuery(term);
    setDropdownOpen(false);
  };

  const handleSelectSuggestionEntity = (entity: AutocompleteEntitySuggestion) => {
    if (entity.track) {
      handlePickTrack(entity.track, [entity.track.id]);
      return;
    }
    if (
      entity.browseId &&
      (entity.kind === 'artist' ||
        entity.kind === 'album' ||
        entity.kind === 'playlist')
    ) {
      saveRecentSearch(entity.title);
      handleOpenEntity(entity.kind, entity.browseId);
      return;
    }
    handleSelectSuggestionQuery(entity.title);
  };

  const totalMatches =
    combinedTracks.length +
    artists.length +
    albums.length +
    catalogPlaylists.length;

  const showDropdown =
    dropdownOpen &&
    (query.trim().length >= 2 || recentSearches.length > 0);

  const partialWarning =
    catalogResponse?.providerStatus.ytmusic &&
    catalogResponse.providerStatus.ytmusic !== 'ok' &&
    catalogResponse.providerStatus.ytmusic !== 'skipped' &&
    totalMatches > 0
      ? catalogResponse.providerStatus.ytmusicError ||
        'YouTube Music timed out; showing secondary Audius & Library matches.'
      : null;

  return (
    <div className="space-y-6 pb-8">
      {/* Header + Search Input + Remote Autocomplete */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display font-bold tracking-tight text-2xl sm:text-3xl">
            Search Catalog
          </h1>
          {(isSearching || isLoadingEntity) && (
            <span
              className="inline-flex items-center gap-1.5 font-mono-tabular text-xs"
              style={{ color: 'var(--accent-dynamic)' }}
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>
                {isLoadingEntity
                  ? 'Loading collection...'
                  : 'Searching YouTube Music & Audius...'}
              </span>
            </span>
          )}
        </div>

        <div ref={searchContainerRef} className="relative max-w-2xl z-30">
          <label htmlFor="player-search-input" className="sr-only">
            Search YouTube Music, Audius, and your library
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
              setQuery(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim().length >= 2) {
                handleSelectSuggestionQuery(query.trim());
              }
            }}
            placeholder="Search Tamil, Hindi, English songs, artists, albums..."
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
                setSuggestions(null);
                setCatalogResponse(null);
                setActiveEntity(null);
                setSearchError(null);
                setEntityError(null);
                setDropdownOpen(false);
              }}
              aria-label="Clear search query"
              className="focus-ring size-9 rounded-full flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}

          {/* Remote Autocomplete Popover */}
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
                          onClick={() => handleSelectSuggestionQuery(term)}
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
              ) : (
                <>
                  {isSuggesting &&
                    (!suggestions ||
                      (suggestions.queries.length === 0 &&
                        suggestions.entities.length === 0)) && (
                      <div
                        className="flex items-center gap-2 py-2 px-2 text-xs font-mono-tabular"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Loader2
                          className="size-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Fetching live suggestions...</span>
                      </div>
                    )}

                  {suggestions && suggestions.queries.length > 0 && (
                    <div className="space-y-1">
                      <div
                        className="font-mono-tabular text-[10px] uppercase tracking-widest px-2"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Suggested Queries
                      </div>
                      <div className="space-y-0.5">
                        {suggestions.queries.map((qText) => (
                          <button
                            key={qText}
                            type="button"
                            onClick={() => handleSelectSuggestionQuery(qText)}
                            className="focus-ring w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left text-sm hover:bg-[var(--bg-pill)] cursor-pointer"
                          >
                            <Search
                              className="size-3.5 shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{qText}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {suggestions && suggestions.entities.length > 0 && (
                    <div className="space-y-1">
                      <div
                        className="font-mono-tabular text-[10px] uppercase tracking-widest px-2"
                        style={{ color: 'var(--accent-dynamic)' }}
                      >
                        Direct Catalog Matches
                      </div>
                      <div className="divide-y divide-[var(--border-hairline)]">
                        {suggestions.entities.map((ent) => (
                          <button
                            key={ent.id}
                            type="button"
                            onClick={() => handleSelectSuggestionEntity(ent)}
                            className="focus-ring w-full px-2 py-2 rounded-xl flex items-center gap-3 text-left hover:bg-[var(--bg-pill)] cursor-pointer"
                          >
                            <TrackArtwork
                              gradient="linear-gradient(135deg, #064e3b 0%, #3730a3 100%)"
                              artworkUrl={ent.artworkUrl}
                              title={ent.title}
                              size="xs"
                              isActive={ent.track?.id === activeTrackId}
                              isPlaying={isPlaying}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium truncate">
                                {ent.title}
                              </div>
                              <div
                                className="text-xs truncate"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                {ent.subtitle}
                              </div>
                            </div>
                            <span
                              className="font-mono-tabular text-[10px] uppercase px-2 py-0.5 rounded-full border shrink-0"
                              style={{
                                borderColor: 'var(--border-hairline)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {ent.kind}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!isSuggesting &&
                    (!suggestions ||
                      (suggestions.queries.length === 0 &&
                        suggestions.entities.length === 0)) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSelectSuggestionQuery(query.trim())
                        }
                        className="focus-ring w-full px-3 py-2 rounded-xl flex items-center gap-2 text-left text-xs hover:bg-[var(--bg-pill)] cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <Search className="size-3.5" aria-hidden="true" />
                        <span>Search remote catalog for “{query.trim()}”</span>
                      </button>
                    )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Result Type Tabs + Provider Scope */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap gap-1.5"
            role="tablist"
            aria-label="Search result type"
          >
            {TYPE_TABS.map((tab) => {
              const active = searchType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSearchType(tab.id)}
                  className="focus-ring min-h-9 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: active
                      ? 'var(--accent-dynamic-glow)'
                      : 'var(--bg-pill)',
                    borderColor: active
                      ? 'var(--accent-dynamic)'
                      : 'var(--border-hairline)',
                    color: active
                      ? 'var(--text-primary)'
                      : 'var(--text-secondary)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Catalog provider filter"
          >
            {PROVIDER_SCOPES.map((scope) => {
              const active = providerScope === scope.id;
              return (
                <button
                  key={scope.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setProviderScope(scope.id)}
                  className="focus-ring min-h-8 px-3 py-1 rounded-full font-mono-tabular text-[11px] border transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: active
                      ? 'var(--bg-surface-elevated)'
                      : 'transparent',
                    borderColor: active
                      ? 'var(--border-strong)'
                      : 'var(--border-hairline)',
                    color: active
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                  }}
                >
                  {scope.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Entity Drill-down View (Artist / Album / Playlist tracklist) */}
      {(activeEntity || entityError) && (
        <section className="soniq-glass rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveEntity(null);
                setEntityError(null);
              }}
              className="focus-ring h-9 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-pill)',
              }}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Back to Search Results</span>
            </button>

            {activeEntity && activeEntity.tracks.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  handlePickTrack(
                    activeEntity.tracks[0],
                    activeEntity.tracks.map((t) => t.id)
                  )
                }
                className="focus-ring h-9 px-4 rounded-full text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  background:
                    'linear-gradient(135deg, var(--accent-dynamic) 0%, var(--accent-dynamic-secondary) 100%)',
                }}
              >
                <Play className="size-3.5 fill-current" aria-hidden="true" />
                <span>Play All ({activeEntity.tracks.length})</span>
              </button>
            )}
          </div>

          {entityError ? (
            <div className="text-sm text-red-400">{entityError}</div>
          ) : activeEntity ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <TrackArtwork
                  gradient="linear-gradient(135deg, #064e3b 0%, #3730a3 100%)"
                  artworkUrl={activeEntity.artworkUrl}
                  title={activeEntity.title}
                  size="lg"
                />
                <div className="min-w-0">
                  <div
                    className="font-mono-tabular text-[11px] uppercase tracking-widest"
                    style={{ color: 'var(--accent-dynamic)' }}
                  >
                    {activeEntity.kind} · YouTube Music
                  </div>
                  <h2 className="font-display font-bold text-xl sm:text-2xl truncate">
                    {activeEntity.title}
                  </h2>
                  <p
                    className="text-xs sm:text-sm truncate mt-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {activeEntity.subtitle}
                  </p>
                </div>
              </div>

              {activeEntity.tracks.length > 0 && (
                <div className="divide-y divide-[var(--border-hairline)]">
                  {activeEntity.tracks.map((track, idx) => {
                    const isCurrent = track.id === activeTrackId;
                    const entityQueue = activeEntity.tracks.map((t) => t.id);
                    return (
                      <div
                        key={track.id}
                        className="py-2 px-2 flex items-center justify-between gap-3 rounded-xl hover:bg-[var(--bg-pill)]"
                      >
                        <button
                          type="button"
                          onClick={() => handlePickTrack(track, entityQueue)}
                          className="focus-ring flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span
                            className="w-6 text-center font-mono-tabular text-xs shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {idx + 1}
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
                        <span
                          className="font-mono-tabular text-xs shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {track.durationSec > 0
                            ? formatTimeShort(track.durationSec)
                            : '--:--'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeEntity.albums && activeEntity.albums.length > 0 && (
                <div className="space-y-2.5 pt-2">
                  <div
                    className="font-mono-tabular text-[11px] uppercase tracking-widest"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Albums & Singles
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {activeEntity.albums.slice(0, 8).map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => handleOpenEntity('album', alb.browseId)}
                        className="focus-ring p-2.5 rounded-xl border text-left hover:bg-[var(--bg-pill)] cursor-pointer space-y-2"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <TrackArtwork
                          gradient="linear-gradient(135deg, #312e81 0%, #0f172a 100%)"
                          artworkUrl={alb.artworkUrl}
                          title={alb.title}
                          size="md"
                        />
                        <div className="text-xs font-semibold truncate">
                          {alb.title}
                        </div>
                        <div
                          className="text-[11px] truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {alb.subtitle}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* Regional & Genre Quick-Discovery Tiles (when query is blank) */}
      {!debouncedQuery.trim() && !activeEntity && (
        <section aria-labelledby="browse-genres-heading" className="space-y-3.5">
          <h2
            id="browse-genres-heading"
            className="font-display font-semibold text-lg tracking-tight"
          >
            Discover Regional & Global Catalogs
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {genres.map((tile) => (
              <button
                key={tile.id}
                type="button"
                onClick={() => {
                  setQuery(tile.query);
                  setDebouncedQuery(tile.query);
                  setSearchType('all');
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

      {/* Main Search Results Area */}
      {!activeEntity && (
        <section aria-labelledby="search-results-heading" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="search-results-heading"
              className="font-display font-semibold text-lg tracking-tight"
            >
              {debouncedQuery.trim()
                ? `Results for “${debouncedQuery.trim()}” (${totalMatches})`
                : 'In Your Playable Library'}
            </h2>
            {debouncedQuery.trim() && (
              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
                {catalogResponse?.providerStatus.ytmusic === 'ok' && (
                  <span
                    className="px-2 py-0.5 rounded-full border"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--accent-emerald-text)',
                    }}
                  >
                    YouTube Music Connected
                  </span>
                )}
                {localLibraryMatches.length > 0 && (
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {localLibraryMatches.length} in Library
                  </span>
                )}
              </div>
            )}
          </div>

          {partialWarning && (
            <div
              role="status"
              className="px-4 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2"
              style={{
                borderColor: 'rgba(245, 158, 11, 0.45)',
                backgroundColor: 'rgba(245, 158, 11, 0.08)',
              }}
            >
              <span>{partialWarning}</span>
              <button
                type="button"
                onClick={() => setRetryTick((n) => n + 1)}
                className="underline font-semibold cursor-pointer"
              >
                Retry YouTube Music
              </button>
            </div>
          )}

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
                    Search Provider Issue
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

          {/* Top Result Spotlight */}
          {debouncedQuery.trim() &&
            searchType === 'all' &&
            catalogResponse?.topResult && (
              <div className="soniq-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                {catalogResponse.topResult.track ? (
                  <>
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <TrackArtwork
                        gradient={catalogResponse.topResult.track.coverGradient}
                        artworkUrl={catalogResponse.topResult.track.artworkUrl}
                        title={catalogResponse.topResult.track.title}
                        size="md"
                        isActive={
                          catalogResponse.topResult.track.id === activeTrackId
                        }
                        isPlaying={isPlaying}
                      />
                      <div className="min-w-0">
                        <div
                          className="inline-flex items-center gap-1 font-mono-tabular text-[10px] uppercase tracking-widest"
                          style={{ color: 'var(--accent-dynamic)' }}
                        >
                          <Sparkles className="size-3" aria-hidden="true" />
                          <span>Top Catalog Match</span>
                        </div>
                        <div className="font-display font-bold text-lg truncate">
                          {catalogResponse.topResult.track.title}
                        </div>
                        <div
                          className="text-xs truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {catalogResponse.topResult.track.artist} ·{' '}
                          {catalogResponse.topResult.track.album}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handlePickTrack(
                          catalogResponse.topResult!.track!,
                          queueIds
                        )
                      }
                      className="focus-ring h-10 px-5 rounded-full text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
                      style={{
                        background:
                          'linear-gradient(135deg, var(--accent-dynamic) 0%, var(--accent-dynamic-secondary) 100%)',
                      }}
                    >
                      <Play className="size-3.5 fill-current" aria-hidden="true" />
                      <span>Play Track</span>
                    </button>
                  </>
                ) : catalogResponse.topResult.entity ? (
                  <>
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <TrackArtwork
                        gradient="linear-gradient(135deg, #312e81 0%, #0f172a 100%)"
                        artworkUrl={catalogResponse.topResult.entity.artworkUrl}
                        title={
                          catalogResponse.topResult.entity.kind === 'artist'
                            ? catalogResponse.topResult.entity.name
                            : catalogResponse.topResult.entity.title
                        }
                        size="md"
                      />
                      <div className="min-w-0">
                        <div
                          className="inline-flex items-center gap-1 font-mono-tabular text-[10px] uppercase tracking-widest"
                          style={{ color: 'var(--accent-dynamic)' }}
                        >
                          <Sparkles className="size-3" aria-hidden="true" />
                          <span>
                            Top {catalogResponse.topResult.entity.kind} Match
                          </span>
                        </div>
                        <div className="font-display font-bold text-lg truncate">
                          {catalogResponse.topResult.entity.kind === 'artist'
                            ? catalogResponse.topResult.entity.name
                            : catalogResponse.topResult.entity.title}
                        </div>
                        <div
                          className="text-xs truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {catalogResponse.topResult.entity.subtitle}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleOpenEntity(
                          catalogResponse.topResult!.entity!.kind,
                          catalogResponse.topResult!.entity!.browseId
                        )
                      }
                      className="focus-ring h-10 px-5 rounded-full border text-xs font-semibold cursor-pointer"
                      style={{
                        borderColor: 'var(--border-strong)',
                        backgroundColor: 'var(--bg-pill)',
                      }}
                    >
                      Open {catalogResponse.topResult.entity.kind}
                    </button>
                  </>
                ) : null}
              </div>
            )}

          {/* Artists Shelf */}
          {artists.length > 0 &&
            (searchType === 'all' || searchType === 'artist') && (
              <div className="space-y-2.5">
                <div
                  className="font-mono-tabular text-[11px] uppercase tracking-widest flex items-center gap-1.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <User className="size-3.5" aria-hidden="true" />
                  <span>Artists</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {artists.slice(0, searchType === 'artist' ? 20 : 4).map((art: CatalogArtist) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => handleOpenEntity('artist', art.browseId)}
                      className="focus-ring soniq-glass rounded-2xl p-3 text-left flex items-center gap-3 hover:bg-[var(--bg-pill)] cursor-pointer"
                    >
                      <TrackArtwork
                        gradient="linear-gradient(135deg, #065f46 0%, #312e81 100%)"
                        artworkUrl={art.artworkUrl}
                        title={art.name}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {art.name}
                        </div>
                        <div
                          className="text-xs truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {art.subtitle}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

          {/* Albums Shelf */}
          {albums.length > 0 &&
            (searchType === 'all' || searchType === 'album') && (
              <div className="space-y-2.5">
                <div
                  className="font-mono-tabular text-[11px] uppercase tracking-widest flex items-center gap-1.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Disc3 className="size-3.5" aria-hidden="true" />
                  <span>Albums</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {albums.slice(0, searchType === 'album' ? 20 : 4).map((alb: CatalogAlbum) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => handleOpenEntity('album', alb.browseId)}
                      className="focus-ring soniq-glass rounded-2xl p-3 text-left space-y-2 hover:bg-[var(--bg-pill)] cursor-pointer"
                    >
                      <TrackArtwork
                        gradient="linear-gradient(135deg, #312e81 0%, #0e7490 100%)"
                        artworkUrl={alb.artworkUrl}
                        title={alb.title}
                        size="md"
                      />
                      <div className="text-sm font-semibold truncate">
                        {alb.title}
                      </div>
                      <div
                        className="text-xs truncate"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {alb.artist}
                        {alb.year ? ` · ${alb.year}` : ''}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

          {/* Playlists Shelf */}
          {catalogPlaylists.length > 0 &&
            (searchType === 'all' || searchType === 'playlist') && (
              <div className="space-y-2.5">
                <div
                  className="font-mono-tabular text-[11px] uppercase tracking-widest flex items-center gap-1.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <ListMusic className="size-3.5" aria-hidden="true" />
                  <span>Playlists</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {catalogPlaylists
                    .slice(0, searchType === 'playlist' ? 20 : 4)
                    .map((pl: CatalogPlaylist) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() =>
                          handleOpenEntity('playlist', pl.browseId)
                        }
                        className="focus-ring soniq-glass rounded-2xl p-3 text-left space-y-2 hover:bg-[var(--bg-pill)] cursor-pointer"
                      >
                        <TrackArtwork
                          gradient="linear-gradient(135deg, #78350f 0%, #831843 100%)"
                          artworkUrl={pl.artworkUrl}
                          title={pl.title}
                          size="md"
                        />
                        <div className="text-sm font-semibold truncate">
                          {pl.title}
                        </div>
                        <div
                          className="text-xs truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {pl.author}
                        </div>
                      </button>
                    ))}
                </div>
              </div>
            )}

          {/* Empty state */}
          {totalMatches === 0 && !isSearching && !searchError ? (
            <div className="soniq-glass rounded-2xl p-8 text-center space-y-3">
              <p className="font-display font-semibold text-base">
                {debouncedQuery.trim()
                  ? `No matching results for “${debouncedQuery.trim()}”`
                  : 'Your playable library is ready'}
              </p>
              <p
                className="text-sm max-w-lg mx-auto leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {debouncedQuery.trim()
                  ? 'Try alternate spellings, native scripts (Tamil, Hindi, English), or switch between YouTube Music and Audius catalogs.'
                  : 'Search above across YouTube Music & Audius or import local audio files in Your Library.'}
              </p>
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setDebouncedQuery('');
                    setCatalogResponse(null);
                    setSearchError(null);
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
          ) : combinedTracks.length > 0 ? (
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
                      <th className="py-3 px-2 hidden md:table-cell">
                        Catalog Source
                      </th>
                      <th className="py-3 px-2 hidden sm:table-cell">Version</th>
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
                    {combinedTracks.map((track, idx) => {
                      const isCurrent = track.id === activeTrackId;
                      const liked = likedTrackIds.has(track.id);
                      const inLibrary =
                        track.source === 'local' ||
                        librarySavedIds.has(track.id);
                      const versionTag =
                        track.versionKind && track.versionKind !== 'original'
                          ? VERSION_BADGE_LABELS[track.versionKind]
                          : 'Original';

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

                          <td className="py-2.5 px-2 max-w-[290px]">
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
                                  className="text-sm font-medium truncate flex items-center gap-1.5"
                                  style={{
                                    color: isCurrent
                                      ? 'var(--accent-dynamic)'
                                      : 'var(--text-primary)',
                                  }}
                                >
                                  <span className="truncate">{track.title}</span>
                                  {track.genre === 'Music Video' && (
                                    <Video
                                      className="size-3 shrink-0 opacity-75"
                                      aria-label="Video"
                                    />
                                  )}
                                </div>
                                <div
                                  className="text-xs truncate"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {track.artist}
                                  {track.album && track.album !== 'YouTube Music'
                                    ? ` · ${track.album}`
                                    : ''}
                                </div>
                              </div>
                            </button>
                          </td>

                          <td
                            className="py-2.5 px-2 text-xs hidden md:table-cell truncate max-w-[160px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {getSourceLabel(track, inLibrary)}
                          </td>

                          <td className="py-2.5 px-2 hidden sm:table-cell">
                            <span
                              className="font-mono-tabular text-[11px] px-2 py-0.5 rounded-md border whitespace-nowrap"
                              style={{
                                borderColor: 'var(--border-hairline)',
                                backgroundColor: 'var(--bg-pill)',
                                color:
                                  versionTag === 'Original'
                                    ? 'var(--accent-emerald-text)'
                                    : 'var(--text-secondary)',
                              }}
                            >
                              {versionTag}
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
                            {track.durationSec > 0
                              ? formatTimeShort(track.durationSec)
                              : '--:--'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {catalogResponse?.hasMore && catalogResponse.nextCursor && (
                <div
                  className="p-3 border-t flex justify-center"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={handleLoadMore}
                    className="focus-ring h-9 px-5 rounded-full border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-pill)',
                      borderColor: 'var(--border-strong)',
                    }}
                  >
                    {isLoadingMore && (
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                    )}
                    <span>
                      {isLoadingMore ? 'Loading more...' : 'Load More Results'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
}
