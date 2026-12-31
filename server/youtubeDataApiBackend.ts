/**
 * Official YouTube Data API v3 server-side discovery adapter.
 *
 * Completely independent from the legacy disabled `ytMusicBackend.ts` (InnerTube).
 * - Fixed approved upstream origin: https://www.googleapis.com/youtube/v3
 * - Server-side credentials ONLY (`YOUTUBE_DATA_API_KEY` + `YOUTUBE_DATA_API_ENABLED`).
 * - NEVER reads `VITE_YOUTUBE_DATA_API_KEY` and NEVER leaks keys in logs/errors.
 * - Does NOT extract, download, proxy, or reconstruct audiovisual streams.
 * - Official docs: https://developers.google.com/youtube/v3
 */

const YOUTUBE_API_ORIGIN = 'https://www.googleapis.com/youtube/v3';
const MAX_QUERY_LEN = 120;
const MAX_PAGE_TOKEN_LEN = 128;
const MAX_RESULTS_LIMIT = 20;
const DEFAULT_RESULTS_LIMIT = 10;
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_CONCURRENT_REQUESTS = 4;
const DAILY_QUOTA_BUDGET_UNITS = 10_000;
const DAILY_SEARCH_CALL_LIMIT = 100;
const SEARCH_LIST_QUOTA_COST = 100;
const METADATA_LIST_QUOTA_COST = 1;
const CACHE_MAX_ENTRIES = 80;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const METADATA_CACHE_TTL_MS = 10 * 60 * 1000;

const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const REGION_RE = /^[A-Z]{2}$/;
const LANG_RE = /^[a-z]{2}$/;
const ISO_DURATION_RE = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/;

export type YouTubeConfigState =
  | 'disabled'
  | 'missing_credentials'
  | 'configured'
  | 'invalid_credentials'
  | 'quota_exhausted'
  | 'temporarily_unavailable';

export interface YouTubeQuotaStats {
  dayPacific: string;
  unitsUsed: number;
  dailyBudget: number;
  remainingUnits: number;
  searchCalls: number;
  dailySearchLimit: number;
  remainingSearchCalls: number;
  metadataCalls: number;
  quotaExhausted: boolean;
}

export interface OfficialYouTubeVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  channelId: string;
  publishedAt: string;
  thumbnailUrl?: string;
  durationSec?: number;
  embeddable?: boolean;
  regionBlockedInRequested?: boolean;
  watchUrl: string;
  attribution: 'YouTube';
}

export interface OfficialYouTubeChannelItem {
  channelId: string;
  title: string;
  description: string;
  thumbnailUrl?: string;
  channelUrl: string;
  attribution: 'YouTube';
}

export interface OfficialYouTubePlaylistItem {
  playlistId: string;
  title: string;
  channelTitle: string;
  channelId: string;
  thumbnailUrl?: string;
  itemCount?: number;
  playlistUrl: string;
  attribution: 'YouTube';
}

export interface OfficialYouTubeSearchResponse {
  provider: 'youtube';
  status: 'ok' | 'empty' | YouTubeConfigState | 'rate_limited' | 'error';
  query: string;
  type: 'video' | 'channel' | 'playlist';
  videos: OfficialYouTubeVideoItem[];
  channels: OfficialYouTubeChannelItem[];
  playlists: OfficialYouTubePlaylistItem[];
  nextPageToken: string | null;
  totalResults?: number;
  cached?: boolean;
  error?: string | null;
  quota?: YouTubeQuotaStats;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<OfficialYouTubeSearchResponse>>();
const inFlightRequests = new Map<string, Promise<Response>>();
let activeRequests = 0;

function getPacificDayKey(now = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

let quotaDayPacific = getPacificDayKey();
let quotaUnitsUsed = 0;
let quotaSearchCalls = 0;
let quotaMetadataCalls = 0;
let quotaExhaustedFlag = false;

function rollQuotaDayIfNeeded(): void {
  const today = getPacificDayKey();
  if (today !== quotaDayPacific) {
    quotaDayPacific = today;
    quotaUnitsUsed = 0;
    quotaSearchCalls = 0;
    quotaMetadataCalls = 0;
    quotaExhaustedFlag = false;
  }
}

export function getYouTubeQuotaStats(): YouTubeQuotaStats {
  rollQuotaDayIfNeeded();
  return {
    dayPacific: quotaDayPacific,
    unitsUsed: quotaUnitsUsed,
    dailyBudget: DAILY_QUOTA_BUDGET_UNITS,
    remainingUnits: Math.max(0, DAILY_QUOTA_BUDGET_UNITS - quotaUnitsUsed),
    searchCalls: quotaSearchCalls,
    dailySearchLimit: DAILY_SEARCH_CALL_LIMIT,
    remainingSearchCalls: Math.max(0, DAILY_SEARCH_CALL_LIMIT - quotaSearchCalls),
    metadataCalls: quotaMetadataCalls,
    quotaExhausted: quotaExhaustedFlag,
  };
}

export function resetYouTubeBackendStateForTests(): void {
  searchCache.clear();
  inFlightRequests.clear();
  activeRequests = 0;
  quotaDayPacific = getPacificDayKey();
  quotaUnitsUsed = 0;
  quotaSearchCalls = 0;
  quotaMetadataCalls = 0;
  quotaExhaustedFlag = false;
}

function recordQuota(cost: number, kind: 'search' | 'metadata'): void {
  rollQuotaDayIfNeeded();
  quotaUnitsUsed += cost;
  if (kind === 'search') quotaSearchCalls += 1;
  else quotaMetadataCalls += 1;
}

function getEnv(name: string): string {
  if (typeof process === 'undefined' || !process.env) return '';
  return (process.env[name] ?? '').trim();
}

export function getYouTubeDataApiConfigState(): YouTubeConfigState {
  const enabledRaw = getEnv('YOUTUBE_DATA_API_ENABLED').toLowerCase();
  if (enabledRaw !== 'true' && enabledRaw !== '1') {
    return 'disabled';
  }
  const key = getEnv('YOUTUBE_DATA_API_KEY');
  if (!key || key.startsWith('REPLACE_WITH_')) {
    return 'missing_credentials';
  }
  rollQuotaDayIfNeeded();
  if (quotaExhaustedFlag) {
    return 'quota_exhausted';
  }
  return 'configured';
}

function pruneCache<T extends { expiresAt: number }>(map: Map<string, T>): void {
  const now = Date.now();
  for (const [k, entry] of map.entries()) {
    if (entry.expiresAt <= now) map.delete(k);
  }
  while (map.size > CACHE_MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

export function parseIsoDurationSec(raw?: string | null): number | undefined {
  if (typeof raw !== 'string') return undefined;
  const m = ISO_DURATION_RE.exec(raw.trim());
  if (!m) return undefined;
  const h = m[1] ? Number(m[1]) : 0;
  const min = m[2] ? Number(m[2]) : 0;
  const s = m[3] ? Number(m[3]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(min) || !Number.isFinite(s)) return undefined;
  const total = h * 3600 + min * 60 + s;
  return total >= 0 && total <= 86400 ? total : undefined;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function sanitizeErrorMessage(raw: string): string {
  const key = getEnv('YOUTUBE_DATA_API_KEY');
  if (key && raw.includes(key)) {
    return raw.split(key).join('[REDACTED]');
  }
  return raw.slice(0, 240);
}

function classifyGoogleApiError(
  status: number,
  body: unknown
): { state: YouTubeConfigState | 'rate_limited' | 'error'; message: string } {
  const reason =
    body &&
    typeof body === 'object' &&
    'error' in body &&
    body.error &&
    typeof body.error === 'object' &&
    'errors' in body.error &&
    Array.isArray((body.error as { errors?: Array<{ reason?: string }> }).errors)
      ? (body.error as { errors: Array<{ reason?: string }> }).errors[0]?.reason ?? ''
      : '';

  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
    quotaExhaustedFlag = true;
    return { state: 'quota_exhausted', message: 'YouTube Data API daily quota exhausted.' };
  }
  if (
    reason === 'keyInvalid' ||
    reason === 'forbidden' ||
    status === 401
  ) {
    return { state: 'invalid_credentials', message: 'YouTube Data API credentials rejected.' };
  }
  if (status === 429 || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') {
    return { state: 'rate_limited', message: 'YouTube Data API rate limit reached.' };
  }
  if (status === 403) {
    return { state: 'invalid_credentials', message: 'YouTube Data API access denied (HTTP 403).' };
  }
  if (status >= 500) {
    return { state: 'temporarily_unavailable', message: `YouTube Data API unavailable (HTTP ${status}).` };
  }
  return { state: 'error', message: `YouTube Data API request failed (HTTP ${status}).` };
}

async function fetchGoogleApiJson(
  endpointPath: '/search' | '/videos' | '/channels' | '/playlists' | '/playlistItems',
  params: Record<string, string>,
  cost: number,
  costKind: 'search' | 'metadata',
  outerSignal?: AbortSignal
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; httpStatus: number; state: YouTubeConfigState | 'rate_limited' | 'error'; message: string }> {
  const apiKey = getEnv('YOUTUBE_DATA_API_KEY');
  const qs = new URLSearchParams({ ...params, key: apiKey });
  const url = `${YOUTUBE_API_ORIGIN}${endpointPath}?${qs.toString()}`;

  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  if (outerSignal) {
    if (outerSignal.aborted) {
      return { ok: false, httpStatus: 499, state: 'error', message: 'Request aborted.' };
    }
    outerSignal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    recordQuota(cost, costKind);
    const res = await fetch(url, { signal: controller.signal });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }

    if (!res.ok) {
      const classified = classifyGoogleApiError(res.status, body);
      return {
        ok: false,
        httpStatus: res.status === 403 ? 403 : res.status === 429 ? 429 : res.status >= 500 ? 503 : res.status,
        state: classified.state,
        message: sanitizeErrorMessage(classified.message),
      };
    }

    if (!body || typeof body !== 'object') {
      return {
        ok: false,
        httpStatus: 502,
        state: 'temporarily_unavailable',
        message: 'Invalid response payload from YouTube Data API.',
      };
    }

    return { ok: true, data: body as Record<string, unknown> };
  } catch (err) {
    if (outerSignal?.aborted) {
      throw err;
    }
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      httpStatus: isTimeout ? 504 : 503,
      state: 'temporarily_unavailable',
      message: isTimeout ? 'YouTube Data API request timed out.' : 'Unable to reach YouTube Data API.',
    };
  } finally {
    clearTimeout(timer);
    if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
  }
}

function pickThumbnail(thumbnails: unknown): string | undefined {
  if (!thumbnails || typeof thumbnails !== 'object') return undefined;
  const t = thumbnails as Record<string, { url?: string } | undefined>;
  return t.high?.url || t.medium?.url || t.default?.url;
}

export function handleYouTubeConfigStatusRequest(): Response {
  const state = getYouTubeDataApiConfigState();
  return jsonResponse({
    provider: 'youtube',
    state,
    configured: state === 'configured',
    legacyYtMusicDisabled: true,
    quota: getYouTubeQuotaStats(),
  });
}

export async function handleYouTubeSearchRequest(
  url: URL,
  outerSignal?: AbortSignal
): Promise<Response> {
  const configState = getYouTubeDataApiConfigState();
  const rawQuery = (url.searchParams.get('q') ?? '').normalize('NFKC').trim();
  const rawType = (url.searchParams.get('type') ?? 'video').trim().toLowerCase();
  const type: 'video' | 'channel' | 'playlist' =
    rawType === 'channel' ? 'channel' : rawType === 'playlist' ? 'playlist' : 'video';

  if (configState !== 'configured') {
    const httpStatus = configState === 'quota_exhausted' ? 429 : 503;
    return jsonResponse(
      {
        provider: 'youtube',
        status: configState,
        query: rawQuery,
        type,
        videos: [],
        channels: [],
        playlists: [],
        nextPageToken: null,
        error:
          configState === 'disabled'
            ? 'Official YouTube Data API integration is disabled (set YOUTUBE_DATA_API_ENABLED=true).'
            : configState === 'missing_credentials'
            ? 'Missing server-side YOUTUBE_DATA_API_KEY configuration.'
            : 'YouTube Data API daily quota exhausted.',
        quota: getYouTubeQuotaStats(),
      } satisfies OfficialYouTubeSearchResponse,
      httpStatus
    );
  }

  if (!rawQuery || rawQuery.length > MAX_QUERY_LEN) {
    return jsonResponse(
      {
        provider: 'youtube',
        status: 'error',
        query: rawQuery.slice(0, MAX_QUERY_LEN),
        type,
        videos: [],
        channels: [],
        playlists: [],
        nextPageToken: null,
        error: !rawQuery
          ? 'Search query is required.'
          : `Search query exceeds maximum length of ${MAX_QUERY_LEN} characters.`,
      } satisfies OfficialYouTubeSearchResponse,
      400
    );
  }

  const rawRegion = (url.searchParams.get('gl') ?? 'IN').trim().toUpperCase();
  const region = REGION_RE.test(rawRegion) ? rawRegion : 'IN';
  const rawLang = (url.searchParams.get('hl') ?? '').trim().toLowerCase();
  const lang = LANG_RE.test(rawLang) ? rawLang : '';
  const rawPageToken = (url.searchParams.get('pageToken') ?? '').trim();
  if (rawPageToken.length > MAX_PAGE_TOKEN_LEN) {
    return jsonResponse(
      {
        provider: 'youtube',
        status: 'error',
        query: rawQuery,
        type,
        videos: [],
        channels: [],
        playlists: [],
        nextPageToken: null,
        error: 'Pagination token exceeds maximum length.',
      } satisfies OfficialYouTubeSearchResponse,
      400
    );
  }
  const rawLimit = Number(url.searchParams.get('limit') ?? DEFAULT_RESULTS_LIMIT);
  const maxResults = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_RESULTS_LIMIT, Math.floor(rawLimit)))
    : DEFAULT_RESULTS_LIMIT;

  const cacheKey = JSON.stringify(['yt-search-v1', type, region, lang, maxResults, rawPageToken, rawQuery.toLowerCase()]);
  pruneCache(searchCache);
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return jsonResponse({ ...cached.value, cached: true, quota: getYouTubeQuotaStats() });
  }

  const existingInFlight = inFlightRequests.get(cacheKey);
  if (existingInFlight && !outerSignal) {
    return (await existingInFlight).clone();
  }

  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    return jsonResponse(
      {
        provider: 'youtube',
        status: 'rate_limited',
        query: rawQuery,
        type,
        videos: [],
        channels: [],
        playlists: [],
        nextPageToken: null,
        error: 'Too many concurrent YouTube search requests.',
        quota: getYouTubeQuotaStats(),
      } satisfies OfficialYouTubeSearchResponse,
      429
    );
  }

  const exec = async (): Promise<Response> => {
    activeRequests += 1;
    try {
      // Enforce local daily search.list call ceiling (100 calls/day default) before dispatch
      rollQuotaDayIfNeeded();
      if (quotaSearchCalls >= DAILY_SEARCH_CALL_LIMIT) {
        quotaExhaustedFlag = true;
        return jsonResponse(
          {
            provider: 'youtube',
            status: 'quota_exhausted',
            query: rawQuery,
            type,
            videos: [],
            channels: [],
            playlists: [],
            nextPageToken: null,
            error: `Daily YouTube search.list limit (${DAILY_SEARCH_CALL_LIMIT}/day) reached; resets at midnight Pacific Time.`,
            quota: getYouTubeQuotaStats(),
          } satisfies OfficialYouTubeSearchResponse,
          429
        );
      }

      const searchParams: Record<string, string> = {
        part: 'snippet',
        q: rawQuery,
        type,
        maxResults: String(maxResults),
        regionCode: region,
      };
      if (type === 'video') {
        searchParams.videoEmbeddable = 'true';
        if (url.searchParams.get('musicOnly') === 'true') {
          searchParams.videoCategoryId = '10';
        }
      }
      if (lang) searchParams.relevanceLanguage = lang;
      if (rawPageToken) searchParams.pageToken = rawPageToken;

      const sRes = await fetchGoogleApiJson('/search', searchParams, SEARCH_LIST_QUOTA_COST, 'search', outerSignal);
      if (!sRes.ok) {
        return jsonResponse(
          {
            provider: 'youtube',
            status: sRes.state,
            query: rawQuery,
            type,
            videos: [],
            channels: [],
            playlists: [],
            nextPageToken: null,
            error: sRes.message,
            quota: getYouTubeQuotaStats(),
          } satisfies OfficialYouTubeSearchResponse,
          sRes.httpStatus
        );
      }

      const rawItems = Array.isArray(sRes.data.items)
        ? (sRes.data.items as Array<Record<string, unknown>>)
        : [];
      const nextPageToken =
        typeof sRes.data.nextPageToken === 'string' && sRes.data.nextPageToken
          ? sRes.data.nextPageToken
          : null;
      const totalResults =
        sRes.data.pageInfo && typeof sRes.data.pageInfo === 'object'
          ? (sRes.data.pageInfo as { totalResults?: number }).totalResults
          : undefined;

      const videos: OfficialYouTubeVideoItem[] = [];
      const channels: OfficialYouTubeChannelItem[] = [];
      const playlists: OfficialYouTubePlaylistItem[] = [];

      if (type === 'video') {
        const videoIds: string[] = [];
        for (const item of rawItems) {
          const idObj = item.id as { videoId?: string } | undefined;
          const vid = idObj?.videoId;
          if (vid && SAFE_ID_RE.test(vid)) videoIds.push(vid);
        }

        // Consolidated batched videos.list call (1 quota unit for up to 50 IDs)
        const detailsById = new Map<
          string,
          { durationSec?: number; embeddable?: boolean; regionBlocked?: boolean }
        >();
        if (videoIds.length > 0) {
          const vRes = await fetchGoogleApiJson(
            '/videos',
            {
              part: 'contentDetails,status',
              id: videoIds.join(','),
            },
            METADATA_LIST_QUOTA_COST,
            'metadata',
            outerSignal
          );
          if (vRes.ok && Array.isArray(vRes.data.items)) {
            for (const vi of vRes.data.items as Array<Record<string, unknown>>) {
              const id = typeof vi.id === 'string' ? vi.id : '';
              if (!id) continue;
              const cd = (vi.contentDetails ?? {}) as {
                duration?: string;
                regionRestriction?: { allowed?: string[]; blocked?: string[] };
              };
              const st = (vi.status ?? {}) as { embeddable?: boolean };
              const blocked = Array.isArray(cd.regionRestriction?.blocked)
                ? cd.regionRestriction!.blocked!.includes(region)
                : Array.isArray(cd.regionRestriction?.allowed)
                ? !cd.regionRestriction!.allowed!.includes(region)
                : false;
              detailsById.set(id, {
                durationSec: parseIsoDurationSec(cd.duration),
                embeddable: typeof st.embeddable === 'boolean' ? st.embeddable : undefined,
                regionBlocked: blocked,
              });
            }
          }
        }

        for (const item of rawItems) {
          const idObj = item.id as { videoId?: string } | undefined;
          const snippet = item.snippet as Record<string, unknown> | undefined;
          const vid = idObj?.videoId;
          if (!vid || !SAFE_ID_RE.test(vid) || !snippet) continue;
          const det = detailsById.get(vid);
          videos.push({
            videoId: vid,
            title: String(snippet.title ?? '').trim(),
            channelTitle: String(snippet.channelTitle ?? '').trim(),
            channelId: String(snippet.channelId ?? '').trim(),
            publishedAt: String(snippet.publishedAt ?? '').trim(),
            thumbnailUrl: pickThumbnail(snippet.thumbnails),
            durationSec: det?.durationSec,
            embeddable: det?.embeddable,
            regionBlockedInRequested: det?.regionBlocked,
            watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`,
            attribution: 'YouTube',
          });
        }
      } else if (type === 'channel') {
        for (const item of rawItems) {
          const idObj = item.id as { channelId?: string } | undefined;
          const snippet = item.snippet as Record<string, unknown> | undefined;
          const cid = idObj?.channelId;
          if (!cid || !SAFE_ID_RE.test(cid) || !snippet) continue;
          channels.push({
            channelId: cid,
            title: String(snippet.title ?? '').trim(),
            description: String(snippet.description ?? '').trim(),
            thumbnailUrl: pickThumbnail(snippet.thumbnails),
            channelUrl: `https://www.youtube.com/channel/${encodeURIComponent(cid)}`,
            attribution: 'YouTube',
          });
        }
      } else {
        for (const item of rawItems) {
          const idObj = item.id as { playlistId?: string } | undefined;
          const snippet = item.snippet as Record<string, unknown> | undefined;
          const pid = idObj?.playlistId;
          if (!pid || !SAFE_ID_RE.test(pid) || !snippet) continue;
          playlists.push({
            playlistId: pid,
            title: String(snippet.title ?? '').trim(),
            channelTitle: String(snippet.channelTitle ?? '').trim(),
            channelId: String(snippet.channelId ?? '').trim(),
            thumbnailUrl: pickThumbnail(snippet.thumbnails),
            playlistUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(pid)}`,
            attribution: 'YouTube',
          });
        }
      }

      const payload: OfficialYouTubeSearchResponse = {
        provider: 'youtube',
        status: videos.length > 0 || channels.length > 0 || playlists.length > 0 ? 'ok' : 'empty',
        query: rawQuery,
        type,
        videos,
        channels,
        playlists,
        nextPageToken,
        totalResults,
        error: null,
        quota: getYouTubeQuotaStats(),
      };

      searchCache.set(cacheKey, {
        value: payload,
        expiresAt: Date.now() + (type === 'video' ? SEARCH_CACHE_TTL_MS : METADATA_CACHE_TTL_MS),
      });
      pruneCache(searchCache);

      return jsonResponse(payload);
    } finally {
      activeRequests = Math.max(0, activeRequests - 1);
      inFlightRequests.delete(cacheKey);
    }
  };

  const promise = exec();
  if (!outerSignal) {
    inFlightRequests.set(cacheKey, promise);
    promise.catch(() => {});
  }
  return (await promise).clone();
}

export async function handleYouTubeEntityRequest(
  url: URL,
  outerSignal?: AbortSignal
): Promise<Response> {
  const configState = getYouTubeDataApiConfigState();
  const kind = (url.searchParams.get('kind') ?? '').trim().toLowerCase();
  const id = (url.searchParams.get('id') ?? '').trim();

  if (configState !== 'configured') {
    return jsonResponse(
      {
        provider: 'youtube',
        status: configState,
        kind,
        id,
        videos: [],
        error: 'Official YouTube Data API is not configured or disabled.',
      },
      configState === 'quota_exhausted' ? 429 : 503
    );
  }
  if ((kind !== 'channel' && kind !== 'playlist') || !SAFE_ID_RE.test(id)) {
    return jsonResponse(
      {
        provider: 'youtube',
        status: 'error',
        kind,
        id,
        videos: [],
        error: 'Valid entity kind (channel|playlist) and safe id are required.',
      },
      400
    );
  }

  if (kind === 'channel') {
    const chRes = await fetchGoogleApiJson(
      '/channels',
      { part: 'snippet,statistics', id },
      METADATA_LIST_QUOTA_COST,
      'metadata',
      outerSignal
    );
    if (!chRes.ok) {
      return jsonResponse({ provider: 'youtube', status: chRes.state, kind, id, error: chRes.message }, chRes.httpStatus);
    }
    const items = Array.isArray(chRes.data.items) ? (chRes.data.items as Array<Record<string, unknown>>) : [];
    const ch = items[0];
    if (!ch) {
      return jsonResponse({ provider: 'youtube', status: 'empty', kind, id, error: 'Channel not found.' }, 404);
    }
    const snippet = (ch.snippet ?? {}) as Record<string, unknown>;
    return jsonResponse({
      provider: 'youtube',
      status: 'ok',
      kind: 'channel',
      id,
      title: String(snippet.title ?? ''),
      description: String(snippet.description ?? ''),
      thumbnailUrl: pickThumbnail(snippet.thumbnails),
      channelUrl: `https://www.youtube.com/channel/${encodeURIComponent(id)}`,
      attribution: 'YouTube',
      quota: getYouTubeQuotaStats(),
    });
  }

  // Playlist metadata + items
  const [plRes, itemsRes] = await Promise.all([
    fetchGoogleApiJson('/playlists', { part: 'snippet,contentDetails', id }, METADATA_LIST_QUOTA_COST, 'metadata', outerSignal),
    fetchGoogleApiJson(
      '/playlistItems',
      { part: 'snippet,contentDetails', playlistId: id, maxResults: '20' },
      METADATA_LIST_QUOTA_COST,
      'metadata',
      outerSignal
    ),
  ]);
  if (!plRes.ok) {
    return jsonResponse({ provider: 'youtube', status: plRes.state, kind, id, videos: [], error: plRes.message }, plRes.httpStatus);
  }
  const plItems = Array.isArray(itemsRes.ok ? itemsRes.data.items : null)
    ? ((itemsRes as { ok: true; data: Record<string, unknown> }).data.items as Array<Record<string, unknown>>)
    : [];
  const videos: OfficialYouTubeVideoItem[] = [];
  for (const entry of plItems) {
    const snippet = entry.snippet as Record<string, unknown> | undefined;
    const cd = entry.contentDetails as { videoId?: string } | undefined;
    const vid = cd?.videoId;
    if (!vid || !SAFE_ID_RE.test(vid) || !snippet) continue;
    videos.push({
      videoId: vid,
      title: String(snippet.title ?? '').trim(),
      channelTitle: String(snippet.videoOwnerChannelTitle ?? snippet.channelTitle ?? '').trim(),
      channelId: String(snippet.videoOwnerChannelId ?? snippet.channelId ?? '').trim(),
      publishedAt: String(snippet.publishedAt ?? '').trim(),
      thumbnailUrl: pickThumbnail(snippet.thumbnails),
      watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(vid)}`,
      attribution: 'YouTube',
    });
  }
  return jsonResponse({
    provider: 'youtube',
    status: 'ok',
    kind: 'playlist',
    id,
    videos,
    playlistUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`,
    attribution: 'YouTube',
    quota: getYouTubeQuotaStats(),
  });
}
