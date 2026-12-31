import type {
  AutocompleteEntitySuggestion,
  CatalogArtist,
  CatalogAlbum,
  CatalogEntityDetailsResponse,
  CatalogPlaylist,
  SearchCatalogResponse,
  SearchProviderScope,
  SearchResultTypeFilter,
  SearchSuggestionsResponse,
  Track,
  TrackVersionKind,
} from '../types/soniq';
import {
  audiusProviderAdapter,
  normalizeSearchText,
  scoreSearchTrack,
} from './musicService';
import {
  buildEntityCacheKey,
  buildSearchCacheKey,
  buildSuggestionCacheKey,
  normalizeLocaleCode,
} from './searchContracts';

export interface ProviderSearchParams {
  query: string;
  type: SearchResultTypeFilter;
  cursor?: string | null;
  region?: string;
  signal?: AbortSignal;
}

export interface SearchCatalogProvider {
  readonly id: 'ytmusic' | 'audius';
  readonly label: string;
  readonly priority: number;
  suggest(
    query: string,
    region: string,
    signal?: AbortSignal
  ): Promise<SearchSuggestionsResponse>;
  search(params: ProviderSearchParams): Promise<SearchCatalogResponse>;
  browseEntity?: (
    kind: 'artist' | 'album' | 'playlist',
    id: string,
    region: string,
    signal?: AbortSignal
  ) => Promise<CatalogEntityDetailsResponse>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const suggestCache = new Map<string, CacheEntry<SearchSuggestionsResponse>>();
const searchCache = new Map<string, CacheEntry<SearchCatalogResponse>>();
const entityCache = new Map<string, CacheEntry<CatalogEntityDetailsResponse>>();

function pruneCache<T extends { expiresAt: number }>(
  map: Map<string, T>,
  maxEntries: number
): void {
  const now = Date.now();
  for (const [k, entry] of map.entries()) {
    if (entry.expiresAt <= now) map.delete(k);
  }
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

function linkTimeoutSignal(
  timeoutMs: number,
  outerSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const onOuterAbort = () => {
    controller.abort(outerSignal?.reason);
  };

  if (outerSignal) {
    if (outerSignal.aborted) {
      controller.abort(outerSignal.reason);
    } else {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true });
    }
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException('Request timeout', 'TimeoutError'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      window.clearTimeout(timer);
      if (outerSignal) {
        outerSignal.removeEventListener('abort', onOuterAbort);
      }
    },
  };
}

export function detectClientRegion(query = ''): string {
  const hasIndianText =
    /[\u0900-\u097F\u0B80-\u0BFF\u0C00-\u0C7F\u0C80-\u0CFF\u0D00-\u0D7F]/.test(
      query
    ) ||
    /\b(tamil|hindi|telugu|malayalam|kannada|punjabi|kollywood|bollywood|tollywood|anirudh|rahman|yuvan|ilayaraja|arijit|monica|coolie)\b/i.test(
      query
    );

  if (hasIndianText) return 'IN';

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz.includes('Kolkata') || tz.includes('Calcutta')) {
      return 'IN';
    }
  } catch {
    // ignore Intl error
  }
  return 'US';
}

export function classifyVersionKind(
  title: string,
  subtitle = ''
): TrackVersionKind {
  const text = `${title} ${subtitle}`.normalize('NFKC');
  if (
    /\b(remix|rework|sped\s*up|slowed(?:\s*(?:&|\+|and)\s*reverb)?|mashup|8d|dj\s*mix|bootleg|club\s*mix|lofi\s*flip|lo-?fi\s*mix|trap\s*mix)\b/i.test(
      text
    )
  ) {
    return 'remix';
  }
  if (
    /\b(cover|karaoke|tribute|piano\s*version|violin\s*cover|guitar\s*cover)\b/i.test(
      text
    )
  ) {
    return 'cover';
  }
  if (
    /\b(live(?:\s+(?:at|in|from|on|performance|version|session))?|unplugged|in\s+concert)\b/i.test(
      text
    )
  ) {
    return 'live';
  }
  if (
    /\b(lyric(?:s|al)?\s*(?:video|audio)?|full\s*song\s*with\s*lyrics)\b/i.test(
      text
    )
  ) {
    return 'lyric-video';
  }
  return 'original';
}

function transliterationFold(value: string): string {
  return normalizeSearchText(value)
    .replace(/ph/g, 'f')
    .replace(/ck|c(?=[aou])/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/aa+/g, 'a')
    .replace(/ee+|ii+/g, 'i')
    .replace(/oo+|uu+/g, 'u')
    .replace(/sh/g, 's')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/([a-z])\1+/g, '$1');
}

function levenshteinBounded(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const prev = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    let currPrev = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(
        prev[j] + 1,
        currPrev + 1,
        prev[j - 1] + cost
      );
      prev[j - 1] = currPrev;
      currPrev = val;
      if (val < rowMin) rowMin = val;
    }
    prev[b.length] = currPrev;
    if (rowMin > maxDist) return maxDist + 1;
  }
  return prev[b.length];
}

/**
 * Multi-script, spelling-tolerant relevance scorer that preserves original
 * studio versions unless the listener explicitly searches for remixes/covers/live.
 */
export function scoreMultiScriptTrack(track: Track, rawQuery: string): number {
  let score = scoreSearchTrack(track, rawQuery);

  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return 0;

  const qFold = transliterationFold(rawQuery);
  const titleFold = transliterationFold(track.title);
  const artistFold = transliterationFold(track.artist);
  const qFoldTokens = qFold.split(' ').filter(Boolean);
  const titleFoldTokens = titleFold.split(' ').filter(Boolean);

  // Transliteration / phonetic spelling boost
  if (titleFold === qFold) {
    score += 360;
  } else if (titleFold.startsWith(qFold)) {
    score += 200;
  } else {
    let phoneticMatches = 0;
    for (const qt of qFoldTokens) {
      if (
        titleFold.includes(qt) ||
        artistFold.includes(qt) ||
        titleFoldTokens.some(
          (tt) => qt.length >= 4 && tt.length >= 4 && levenshteinBounded(qt, tt, 1) <= 1
        )
      ) {
        phoneticMatches += 1;
      }
    }
    if (qFoldTokens.length > 0) {
      score += Math.round((phoneticMatches / qFoldTokens.length) * 180);
    }
  }

  // Regional qualifier tokens like "tamil song" / "hindi" boost matching metadata
  const strippedQuery = qNorm
    .replace(/\b(song|songs|music|audio|video|full|official|lyrics)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (strippedQuery && normalizeSearchText(track.title).includes(strippedQuery)) {
    score += 240;
  }

  // Preserve original studio versions above remixes/covers/live unless requested
  const version =
    track.versionKind ?? classifyVersionKind(track.title, track.album);
  const wantsRemix = /\b(remix|slowed|sped up|mashup|8d|lofi|dj)\b/i.test(qNorm);
  const wantsCover = /\b(cover|karaoke|tribute)\b/i.test(qNorm);
  const wantsLive = /\b(live|unplugged|concert)\b/i.test(qNorm);

  if (version === 'original') {
    score += 180;
  } else if (version === 'lyric-video') {
    score += 40;
  } else if (version === 'remix' && !wantsRemix) {
    score -= 140;
  } else if (version === 'cover' && !wantsCover) {
    score -= 160;
  } else if (version === 'live' && !wantsLive) {
    score -= 120;
  } else {
    score += 140;
  }

  // Official studio songs outrank generic video uploads slightly on ties
  if (track.provider === 'ytmusic') {
    score += track.genre === 'YouTube Music' ? 45 : 15;
  }

  return score;
}

function normalizeServerTrack(track: Track): Track {
  return {
    ...track,
    versionKind:
      track.versionKind ?? classifyVersionKind(track.title, track.album),
  };
}

/**
 * F02 Catalog Authorization Gate (independent of embed eligibility).
 * Keeps undocumented YouTube Music catalog requests disabled on the client
 * so neither /api/music/* nor stale caches are queried without authorization.
 */
export const YTMUSIC_CATALOG_ENABLED = false as const;

export const YTMUSIC_CATALOG_DISABLED_MESSAGE =
  'YouTube Music catalog access is disabled pending documented authorization.';

function disabledYtSuggestionsResponse(): SearchSuggestionsResponse {
  return {
    query: '',
    queries: [],
    entities: [],
    provider: 'ytmusic',
    error: YTMUSIC_CATALOG_DISABLED_MESSAGE,
  };
}

function disabledYtSearchResponse(type: SearchResultTypeFilter): SearchCatalogResponse {
  return {
    query: '',
    type,
    songs: [],
    videos: [],
    artists: [],
    albums: [],
    playlists: [],
    topResult: null,
    hasMore: false,
    nextCursor: null,
    providerStatus: {
      ytmusic: 'error',
      audius: 'skipped',
      ytmusicError: YTMUSIC_CATALOG_DISABLED_MESSAGE,
    },
  };
}

export const ytMusicSearchProvider: SearchCatalogProvider = {
  id: 'ytmusic',
  label: 'YouTube Music (InnerTube)',
  priority: 1,

  async suggest(
    query: string,
    region: string,
    outerSignal?: AbortSignal
  ): Promise<SearchSuggestionsResponse> {
    if (!YTMUSIC_CATALOG_ENABLED) {
      return disabledYtSuggestionsResponse();
    }
    const cleaned = query.normalize('NFKC').trim();
    if (!cleaned) {
      return {
        query: '',
        queries: [],
        entities: [],
        provider: 'ytmusic',
      };
    }

    const locale = normalizeLocaleCode('en');
    const cacheKey = buildSuggestionCacheKey({
      provider: 'ytmusic',
      query: cleaned,
      region,
      locale,
    });
    pruneCache(suggestCache, 160);
    const cached = suggestCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, cached: true };
    }

    const { signal, cleanup, didTimeout } = linkTimeoutSignal(4500, outerSignal);
    try {
      const url = `/api/music/suggestions?q=${encodeURIComponent(
        cleaned
      )}&gl=${encodeURIComponent(region)}`;
      const res = await fetch(url, { signal });
      const data = (await res.json()) as SearchSuggestionsResponse;
      if (!res.ok) {
        return {
          query: cleaned,
          queries: [],
          entities: [],
          provider: 'ytmusic',
          error: data.error || `Suggestions failed (HTTP ${res.status})`,
        };
      }

      const normalized: SearchSuggestionsResponse = {
        ...data,
        entities: (data.entities ?? []).map((ent) => ({
          ...ent,
          track: ent.track ? normalizeServerTrack(ent.track) : undefined,
        })),
      };

      suggestCache.set(cacheKey, {
        value: normalized,
        expiresAt: Date.now() + 45_000,
      });

      return normalized;
    } catch (err) {
      if (outerSignal?.aborted) throw err;
      return {
        query: cleaned,
        queries: [],
        entities: [],
        provider: 'ytmusic',
        error: didTimeout()
          ? 'Autocomplete timed out.'
          : 'Unable to fetch remote suggestions.',
      };
    } finally {
      cleanup();
    }
  },

  async search({
    query,
    type,
    cursor,
    region = 'IN',
    signal: outerSignal,
  }): Promise<SearchCatalogResponse> {
    if (!YTMUSIC_CATALOG_ENABLED) {
      return disabledYtSearchResponse(type);
    }
    const cleaned = query.normalize('NFKC').trim();
    if (!cleaned && !cursor) {
      return {
        query: '',
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: { ytmusic: 'ok', audius: 'skipped' },
      };
    }

    const locale = normalizeLocaleCode('en');
    const cacheKey = buildSearchCacheKey({
      provider: 'ytmusic',
      query: cleaned,
      type,
      cursor,
      region,
      locale,
    });
    pruneCache(searchCache, 120);
    if (!cursor) {
      const hit = searchCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        return { ...hit.value, cached: true };
      }
    }

    const { signal, cleanup, didTimeout } = linkTimeoutSignal(9000, outerSignal);
    try {
      const qs = new URLSearchParams({
        q: cleaned,
        type,
        gl: region,
      });
      if (cursor) qs.set('cursor', cursor);

      const res = await fetch(`/api/music/search?${qs.toString()}`, { signal });
      const raw = (await res.json()) as Partial<SearchCatalogResponse>;

      if (!res.ok) {
        return {
          query: cleaned,
          type,
          songs: [],
          videos: [],
          artists: [],
          albums: [],
          playlists: [],
          topResult: null,
          hasMore: false,
          nextCursor: null,
          providerStatus: {
            ytmusic: raw.providerStatus?.ytmusic ?? (res.status === 504 ? 'timeout' : 'error'),
            audius: 'skipped',
            ytmusicError:
              raw.providerStatus?.ytmusicError ||
              `YouTube Music returned HTTP ${res.status}`,
          },
        };
      }

      const payload: SearchCatalogResponse = {
        query: raw.query ?? cleaned,
        type: raw.type ?? type,
        songs: (raw.songs ?? []).map(normalizeServerTrack),
        videos: (raw.videos ?? []).map(normalizeServerTrack),
        artists: raw.artists ?? [],
        albums: raw.albums ?? [],
        playlists: raw.playlists ?? [],
        topResult: raw.topResult
          ? {
              ...raw.topResult,
              track: raw.topResult.track
                ? normalizeServerTrack(raw.topResult.track)
                : undefined,
            }
          : null,
        hasMore: Boolean(raw.hasMore),
        nextCursor: raw.nextCursor ?? null,
        providerStatus: {
          ytmusic: raw.providerStatus?.ytmusic ?? 'ok',
          audius: 'skipped',
          ytmusicError: raw.providerStatus?.ytmusicError ?? null,
        },
        cached: Boolean(raw.cached),
      };

      if (!cursor) {
        searchCache.set(cacheKey, {
          value: payload,
          expiresAt: Date.now() + 90_000,
        });
      }

      return payload;
    } catch (err) {
      if (outerSignal?.aborted) throw err;
      return {
        query: cleaned,
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: {
          ytmusic: didTimeout() ? 'timeout' : 'error',
          audius: 'skipped',
          ytmusicError: didTimeout()
            ? 'YouTube Music search timed out.'
            : 'Network error reaching YouTube Music search backend.',
        },
      };
    } finally {
      cleanup();
    }
  },

  async browseEntity(
    kind: 'artist' | 'album' | 'playlist',
    id: string,
    region: string,
    outerSignal?: AbortSignal
  ): Promise<CatalogEntityDetailsResponse> {
    if (!YTMUSIC_CATALOG_ENABLED) {
      return {
        kind,
        id: '',
        title: '',
        subtitle: '',
        tracks: [],
        error: YTMUSIC_CATALOG_DISABLED_MESSAGE,
      };
    }
    const locale = normalizeLocaleCode('en');
    const cacheKey = buildEntityCacheKey({
      provider: 'ytmusic',
      kind,
      id,
      region,
      locale,
    });
    pruneCache(entityCache, 80);
    const hit = entityCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.value;
    }

    const { signal, cleanup, didTimeout } = linkTimeoutSignal(9000, outerSignal);
    try {
      const url = `/api/music/entity?kind=${encodeURIComponent(
        kind
      )}&id=${encodeURIComponent(id)}&gl=${encodeURIComponent(region)}`;
      const res = await fetch(url, { signal });
      const data = (await res.json()) as CatalogEntityDetailsResponse;
      if (!res.ok) {
        return {
          kind,
          id,
          title: id,
          subtitle: '',
          tracks: [],
          error: data.error || `Failed to load ${kind} (${res.status})`,
        };
      }
      const normalized: CatalogEntityDetailsResponse = {
        ...data,
        tracks: (data.tracks ?? []).map(normalizeServerTrack),
      };
      entityCache.set(cacheKey, {
        value: normalized,
        expiresAt: Date.now() + 180_000,
      });
      return normalized;
    } catch (err) {
      if (outerSignal?.aborted) throw err;
      return {
        kind,
        id,
        title: id,
        subtitle: '',
        tracks: [],
        error: didTimeout()
          ? 'Loading details timed out.'
          : 'Unable to load catalog details.',
      };
    } finally {
      cleanup();
    }
  },
};

export const audiusSearchProvider: SearchCatalogProvider = {
  id: 'audius',
  label: 'Audius Open Audio',
  priority: 2,

  async suggest(
    query: string,
    _region: string,
    signal?: AbortSignal
  ): Promise<SearchSuggestionsResponse> {
    const { tracks, error } = await audiusProviderAdapter.searchTracks(query, {
      limit: 6,
      signal,
    });
    const entities: AutocompleteEntitySuggestion[] = tracks.map((track) => ({
      id: track.id,
      kind: 'song',
      provider: 'audius',
      title: track.title,
      subtitle: track.artist,
      artworkUrl: track.artworkUrl,
      track: {
        ...track,
        versionKind: classifyVersionKind(track.title, track.album),
      },
    }));
    return {
      query,
      queries: [],
      entities,
      provider: 'audius',
      error,
    };
  },

  async search({
    query,
    type,
    signal,
  }): Promise<SearchCatalogResponse> {
    if (type === 'album' || type === 'artist' || type === 'playlist' || type === 'video') {
      return {
        query,
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: { ytmusic: 'skipped', audius: 'ok' },
      };
    }

    const { tracks, error } = await audiusProviderAdapter.searchTracks(query, {
      limit: 16,
      signal,
    });
    const normalized = tracks.map((t) => ({
      ...t,
      versionKind: classifyVersionKind(t.title, t.album),
    }));

    return {
      query,
      type,
      songs: normalized,
      videos: [],
      artists: [],
      albums: [],
      playlists: [],
      topResult: normalized[0]
        ? { kind: 'track', track: normalized[0] }
        : null,
      hasMore: false,
      nextCursor: null,
      providerStatus: {
        ytmusic: 'skipped',
        audius: error ? 'error' : 'ok',
        audiusError: error,
      },
    };
  },
};

const providerRegistry: SearchCatalogProvider[] = [
  ytMusicSearchProvider,
  audiusSearchProvider,
];

export function registerSearchProvider(provider: SearchCatalogProvider): void {
  const idx = providerRegistry.findIndex((p) => p.id === provider.id);
  if (idx >= 0) providerRegistry[idx] = provider;
  else providerRegistry.push(provider);
  providerRegistry.sort((a, b) => a.priority - b.priority);
}

export function getRegisteredSearchProviders(): readonly SearchCatalogProvider[] {
  return providerRegistry;
}

export async function fetchUnifiedSuggestions(
  query: string,
  scope: SearchProviderScope = 'all',
  signal?: AbortSignal
): Promise<SearchSuggestionsResponse> {
  const region = detectClientRegion(query);
  if (scope === 'audius') {
    return audiusSearchProvider.suggest(query, region, signal);
  }
  if (scope === 'library') {
    return {
      query,
      queries: [],
      entities: [],
      provider: 'fallback',
    };
  }
  if (scope === 'ytmusic') {
    // Do NOT forward YT-only requests to Audius when YT catalog is disabled
    return ytMusicSearchProvider.suggest(query, region, signal);
  }
  if (!YTMUSIC_CATALOG_ENABLED) {
    return audiusSearchProvider.suggest(query, region, signal);
  }
  const ytRes = await ytMusicSearchProvider.suggest(query, region, signal);
  if (ytRes.queries.length > 0 || ytRes.entities.length > 0) {
    return ytRes;
  }
  // Fall back gracefully to secondary provider suggestions if YT Music fails or returns empty
  const audiusRes = await audiusSearchProvider.suggest(query, region, signal);
  return {
    ...audiusRes,
    queries: ytRes.queries,
    error: ytRes.error,
  };
}

export async function unifiedCatalogSearch(
  query: string,
  type: SearchResultTypeFilter,
  scope: SearchProviderScope = 'all',
  cursor?: string | null,
  signal?: AbortSignal
): Promise<SearchCatalogResponse> {
  const region = detectClientRegion(query);

  if (scope === 'library') {
    return {
      query,
      type,
      songs: [],
      videos: [],
      artists: [],
      albums: [],
      playlists: [],
      topResult: null,
      hasMore: false,
      nextCursor: null,
      providerStatus: { ytmusic: 'skipped', audius: 'skipped' },
    };
  }

  if (cursor) {
    if (scope === 'audius' || !YTMUSIC_CATALOG_ENABLED) {
      return {
        query: '',
        type,
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        topResult: null,
        hasMore: false,
        nextCursor: null,
        providerStatus: {
          ytmusic: YTMUSIC_CATALOG_ENABLED ? 'skipped' : 'error',
          audius: 'skipped',
          ytmusicError: YTMUSIC_CATALOG_ENABLED ? null : YTMUSIC_CATALOG_DISABLED_MESSAGE,
        },
      };
    }
    return ytMusicSearchProvider.search({
      query,
      type,
      cursor,
      region,
      signal,
    });
  }

  if (scope === 'ytmusic') {
    return ytMusicSearchProvider.search({ query, type, region, signal });
  }

  if (scope === 'audius') {
    return audiusSearchProvider.search({ query, type, region, signal });
  }

  if (!YTMUSIC_CATALOG_ENABLED) {
    const audiusRes = await audiusSearchProvider.search({ query, type, region, signal });
    return {
      ...audiusRes,
      providerStatus: {
        ytmusic: 'skipped',
        audius: audiusRes.providerStatus.audius,
        ytmusicError: YTMUSIC_CATALOG_DISABLED_MESSAGE,
        audiusError: audiusRes.providerStatus.audiusError,
      },
    };
  }

  // Primary: YouTube Music (InnerTube) + Secondary: Audius in parallel (F18: isolate failures)
  const [ytSettled, audiusSettled] = await Promise.allSettled([
    ytMusicSearchProvider.search({ query, type, region, signal }),
    audiusSearchProvider.search({ query, type, region, signal }),
  ]);

  const ytRes: SearchCatalogResponse =
    ytSettled.status === 'fulfilled'
      ? ytSettled.value
      : {
          query,
          type,
          songs: [],
          videos: [],
          artists: [],
          albums: [],
          playlists: [],
          topResult: null,
          hasMore: false,
          nextCursor: null,
          providerStatus: {
            ytmusic: 'error',
            audius: 'skipped',
            ytmusicError: 'YouTube Music search failed.',
          },
        };
  const audiusRes: SearchCatalogResponse =
    audiusSettled.status === 'fulfilled'
      ? audiusSettled.value
      : {
          query,
          type,
          songs: [],
          videos: [],
          artists: [],
          albums: [],
          playlists: [],
          topResult: null,
          hasMore: false,
          nextCursor: null,
          providerStatus: {
            ytmusic: 'skipped',
            audius: 'error',
            audiusError: 'Audius search failed.',
          },
        };

  const seenSongs = new Set<string>();
  const combinedSongs: Track[] = [];
  for (const t of [...ytRes.songs, ...audiusRes.songs]) {
    const key = t.videoId ? `yt:${t.videoId}` : t.id;
    if (!seenSongs.has(key)) {
      seenSongs.add(key);
      combinedSongs.push(t);
    }
  }

  // Sort combined songs preserving original versions and multi-script accuracy
  combinedSongs.sort(
    (a, b) => scoreMultiScriptTrack(b, query) - scoreMultiScriptTrack(a, query)
  );

  const combinedVideos = [...ytRes.videos].sort(
    (a, b) => scoreMultiScriptTrack(b, query) - scoreMultiScriptTrack(a, query)
  );

  const dedupeArtists = (list: CatalogArtist[]) => {
    const seen = new Set<string>();
    return list.filter((a) => {
      if (seen.has(a.browseId)) return false;
      seen.add(a.browseId);
      return true;
    });
  };
  const dedupeAlbums = (list: CatalogAlbum[]) => {
    const seen = new Set<string>();
    return list.filter((a) => {
      if (seen.has(a.browseId)) return false;
      seen.add(a.browseId);
      return true;
    });
  };
  const dedupePlaylists = (list: CatalogPlaylist[]) => {
    const seen = new Set<string>();
    return list.filter((a) => {
      if (seen.has(a.browseId)) return false;
      seen.add(a.browseId);
      return true;
    });
  };

  return {
    query,
    type,
    songs: combinedSongs,
    videos: combinedVideos,
    artists: dedupeArtists(ytRes.artists),
    albums: dedupeAlbums(ytRes.albums),
    playlists: dedupePlaylists(ytRes.playlists),
    topResult:
      ytRes.topResult ??
      (combinedSongs[0] ? { kind: 'track', track: combinedSongs[0] } : null),
    hasMore: ytRes.hasMore,
    nextCursor: ytRes.nextCursor,
    providerStatus: {
      ytmusic: ytRes.providerStatus.ytmusic,
      audius: audiusRes.providerStatus.audius,
      ytmusicError: ytRes.providerStatus.ytmusicError,
      audiusError: audiusRes.providerStatus.audiusError,
    },
    cached: Boolean(ytRes.cached),
  };
}

export async function browseCatalogEntity(
  kind: 'artist' | 'album' | 'playlist',
  browseId: string,
  signal?: AbortSignal
): Promise<CatalogEntityDetailsResponse> {
  if (!ytMusicSearchProvider.browseEntity) {
    return {
      kind,
      id: browseId,
      title: browseId,
      subtitle: '',
      tracks: [],
      error: 'Entity browsing unavailable.',
    };
  }
  return ytMusicSearchProvider.browseEntity(
    kind,
    browseId,
    detectClientRegion(browseId),
    signal
  );
}
