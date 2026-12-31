/**
 * MusicBrainz WS/2 free, documented metadata-only discovery provider.
 *
 * Official docs: https://musicbrainz.org/doc/MusicBrainz_API
 * - No API key required.
 * - F42 FIX: Centralized, strictly serialized FIFO request scheduler enforcing
 *   >= 1,100 ms spacing between dispatches, bounded pending queue, ref-counted
 *   in-flight deduplication, cancellable queued waiters, HTTP Retry-After &
 *   bounded exponential backoff (<= 2 retries), bounded response cache, and
 *   clean shutdown.
 * - Browser runtime note: `User-Agent` is a forbidden Fetch request header in
 *   browsers (ignored per Fetch spec). It is attached only in Node/server mode.
 * - Returns strictly METADATA-ONLY records (`availability: 'metadata-only'`,
 *   NO audioUrl, ZERO fabricated streams).
 */

import type { CatalogAlbum, CatalogArtist, Track } from '../types/soniq';
import type { ProviderOperationStatus } from './providerArchitecture';

const MUSICBRAINZ_API_BASE = 'https://musicbrainz.org/ws/2';
const MUSICBRAINZ_USER_AGENT =
  'SoniqSpatialAudio/1.0.0 (https://github.com/NotShinobu34/Soniq-Spatial-Audio)';
export const MB_MIN_INTERVAL_MS = 1100;
export const MB_MAX_PENDING_QUEUE = 40;
export const MB_MAX_RETRIES = 2;
const MB_CACHE_TTL_MS = 5 * 60 * 1000;
const MB_MAX_CACHE_ENTRIES = 80;
const MB_MIN_BACKOFF_MS = 1100;
const MB_MAX_BACKOFF_MS = 15_000;

interface FetchOutcome<T> {
  ok: true;
  data: T;
}
interface FetchFailure {
  ok: false;
  status: ProviderOperationStatus;
  error: string;
}
type RawMbResult = FetchOutcome<unknown> | FetchFailure;

interface QueuedTask {
  key: string;
  url: string;
  controller: AbortController;
  subscribers: number;
  cancelled: boolean;
  promise: Promise<RawMbResult>;
  resolve: (value: RawMbResult) => void;
  reject: (reason: unknown) => void;
  attempt: number;
  enqueuedAt: number;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const mbResponseCache = new Map<string, CacheEntry>();
const mbPendingByKey = new Map<string, QueuedTask>();
const mbQueue: QueuedTask[] = [];
let mbDraining = false;
let mbNextDispatchAtMs = 0;
let mbActiveTimer: ReturnType<typeof setTimeout> | null = null;
let mbShutdownFlag = false;

function createAbortErr(message = 'Aborted'): Error {
  if (typeof DOMException === 'function') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function pruneMbCache(now = Date.now()): void {
  for (const [k, entry] of mbResponseCache.entries()) {
    if (entry.expiresAt <= now) mbResponseCache.delete(k);
  }
  while (mbResponseCache.size > MB_MAX_CACHE_ENTRIES) {
    const oldest = mbResponseCache.keys().next().value;
    if (!oldest) break;
    mbResponseCache.delete(oldest);
  }
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  const secNum = Number(trimmed);
  if (Number.isFinite(secNum) && secNum >= 0) {
    return Math.min(MB_MAX_BACKOFF_MS, Math.max(MB_MIN_BACKOFF_MS, Math.ceil(secNum * 1000)));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    return Math.min(MB_MAX_BACKOFF_MS, Math.max(MB_MIN_BACKOFF_MS, delta));
  }
  return null;
}

function sleepWithAbort(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      mbActiveTimer = null;
      resolve();
    }, ms);
    mbActiveTimer = timer;
  });
}

function buildRequestHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  // In browsers `User-Agent` is a forbidden Fetch header (Fetch spec).
  // Attach it strictly in non-browser runtimes (Node / server).
  if (typeof window === 'undefined') {
    headers['User-Agent'] = MUSICBRAINZ_USER_AGENT;
  }
  return headers;
}

async function executeScheduledTask(task: QueuedTask): Promise<void> {
  if (task.cancelled || mbShutdownFlag) {
    mbPendingByKey.delete(task.key);
    task.reject(createAbortErr('MusicBrainz request cancelled.'));
    return;
  }

  let finished = false;
  while (!finished) {
    if (task.cancelled || mbShutdownFlag) {
      mbPendingByKey.delete(task.key);
      task.reject(createAbortErr('MusicBrainz request cancelled.'));
      return;
    }

    const waitMs = Math.max(0, mbNextDispatchAtMs - Date.now());
    if (waitMs > 0) {
      await sleepWithAbort(waitMs);
      if (task.cancelled || mbShutdownFlag) {
        mbPendingByKey.delete(task.key);
        task.reject(createAbortErr('MusicBrainz request cancelled.'));
        return;
      }
    }

    // Reserve next dispatch slot BEFORE awaiting fetch so no sibling can ever burst
    mbNextDispatchAtMs = Date.now() + MB_MIN_INTERVAL_MS;

    try {
      const res = await fetch(task.url, {
        signal: task.controller.signal,
        headers: buildRequestHeaders(),
      });

      if (res.status === 429 || res.status === 503) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
        const backoffMs =
          retryAfterMs ??
          Math.min(
            MB_MAX_BACKOFF_MS,
            MB_MIN_BACKOFF_MS * Math.pow(2, task.attempt)
          );
        // Push global dispatch window forward so concurrent queued tasks respect backoff
        mbNextDispatchAtMs = Math.max(mbNextDispatchAtMs, Date.now() + backoffMs);

        if (task.attempt < MB_MAX_RETRIES && !task.cancelled && !mbShutdownFlag) {
          task.attempt += 1;
          continue;
        }
        mbPendingByKey.delete(task.key);
        task.resolve({
          ok: false,
          status: 'rate_limited',
          error: `MusicBrainz rate limit / busy (HTTP ${res.status}).`,
        });
        finished = true;
        return;
      }

      if (!res.ok) {
        mbPendingByKey.delete(task.key);
        task.resolve({
          ok: false,
          status: 'error',
          error: `MusicBrainz returned HTTP ${res.status}.`,
        });
        finished = true;
        return;
      }

      const data: unknown = await res.json();
      mbResponseCache.set(task.key, {
        value: data,
        expiresAt: Date.now() + MB_CACHE_TTL_MS,
      });
      pruneMbCache();
      mbPendingByKey.delete(task.key);
      task.resolve({ ok: true, data });
      finished = true;
      return;
    } catch (err) {
      if (task.cancelled || (err instanceof Error && err.name === 'AbortError')) {
        mbPendingByKey.delete(task.key);
        task.reject(createAbortErr('MusicBrainz request aborted.'));
        finished = true;
        return;
      }
      mbPendingByKey.delete(task.key);
      task.resolve({
        ok: false,
        status: 'temporarily_unavailable',
        error: 'Unable to reach MusicBrainz metadata service.',
      });
      finished = true;
      return;
    }
  }
}

async function drainQueue(): Promise<void> {
  if (mbDraining) return;
  mbDraining = true;
  try {
    while (mbQueue.length > 0 && !mbShutdownFlag) {
      const next = mbQueue.shift();
      if (!next) continue;
      if (next.cancelled) {
        mbPendingByKey.delete(next.key);
        next.reject(createAbortErr('Cancelled while queued.'));
        continue;
      }
      await executeScheduledTask(next);
    }
  } finally {
    mbDraining = false;
  }
}

function attachTaskSubscriber(
  task: QueuedTask,
  signal?: AbortSignal
): Promise<RawMbResult> {
  if (signal?.aborted) {
    return Promise.reject(createAbortErr());
  }

  task.subscribers += 1;
  let released = false;

  const release = (wasAborted: boolean) => {
    if (released) return;
    released = true;
    task.subscribers = Math.max(0, task.subscribers - 1);
    if (wasAborted && task.subscribers === 0 && !task.cancelled) {
      task.cancelled = true;
      const qIdx = mbQueue.indexOf(task);
      if (qIdx >= 0) {
        mbQueue.splice(qIdx, 1);
        mbPendingByKey.delete(task.key);
        task.reject(createAbortErr('Cancelled while queued.'));
      } else {
        task.controller.abort();
      }
    }
  };

  if (!signal) {
    return task.promise.finally(() => release(false));
  }

  return new Promise<RawMbResult>((resolve, reject) => {
    const onAbort = () => {
      release(true);
      reject(createAbortErr());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    task.promise.then(
      (res) => {
        signal.removeEventListener('abort', onAbort);
        release(false);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        release(false);
        reject(err);
      }
    );
  });
}

function scheduleMbRequest<T>(
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal
): Promise<FetchOutcome<T> | FetchFailure> {
  if (signal?.aborted) {
    return Promise.reject(createAbortErr());
  }
  if (mbShutdownFlag) {
    mbShutdownFlag = false;
  }

  const qs = new URLSearchParams({ ...params, fmt: 'json' });
  const url = `${MUSICBRAINZ_API_BASE}${path}?${qs.toString()}`;
  const key = JSON.stringify([path, params.query ?? '', params.limit ?? '', params.offset ?? '']);

  // 1. Bounded response cache hit
  pruneMbCache();
  const hit = mbResponseCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return Promise.resolve({ ok: true, data: hit.value as T });
  }

  // 2. Deduplicate identical pending queued/in-flight request
  const existing = mbPendingByKey.get(key);
  if (existing && !existing.cancelled) {
    return attachTaskSubscriber(existing, signal) as Promise<FetchOutcome<T> | FetchFailure>;
  }

  // 3. Bound pending queue size
  if (mbQueue.length >= MB_MAX_PENDING_QUEUE) {
    return Promise.resolve({
      ok: false,
      status: 'rate_limited',
      error: 'MusicBrainz request queue full. Please retry shortly.',
    });
  }

  let resolveFn!: (v: RawMbResult) => void;
  let rejectFn!: (r: unknown) => void;
  const promise = new Promise<RawMbResult>((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  // Attach no-op handler so internal cancellation before subscriber attach never triggers unhandledRejection
  promise.catch(() => {});

  const task: QueuedTask = {
    key,
    url,
    controller: new AbortController(),
    subscribers: 0,
    cancelled: false,
    promise,
    resolve: resolveFn,
    reject: rejectFn,
    attempt: 0,
    enqueuedAt: Date.now(),
  };

  mbPendingByKey.set(key, task);
  mbQueue.push(task);

  const subPromise = attachTaskSubscriber(task, signal) as Promise<FetchOutcome<T> | FetchFailure>;
  void drainQueue();
  return subPromise;
}

export function getMusicBrainzSchedulerStats(): {
  queued: number;
  pendingTotal: number;
  cacheSize: number;
  draining: boolean;
  nextDispatchAtMs: number;
} {
  return {
    queued: mbQueue.length,
    pendingTotal: mbPendingByKey.size,
    cacheSize: mbResponseCache.size,
    draining: mbDraining,
    nextDispatchAtMs: mbNextDispatchAtMs,
  };
}

export function shutdownMusicBrainzScheduler(): void {
  mbShutdownFlag = true;
  if (mbActiveTimer !== null) {
    clearTimeout(mbActiveTimer);
    mbActiveTimer = null;
  }
  while (mbQueue.length > 0) {
    const task = mbQueue.shift();
    if (task) {
      task.cancelled = true;
      mbPendingByKey.delete(task.key);
      task.reject(createAbortErr('MusicBrainz scheduler shut down.'));
    }
  }
  for (const task of mbPendingByKey.values()) {
    task.cancelled = true;
    task.controller.abort();
  }
  mbPendingByKey.clear();
}

export function resetMusicBrainzSchedulerForTests(): void {
  shutdownMusicBrainzScheduler();
  mbResponseCache.clear();
  mbNextDispatchAtMs = 0;
  mbDraining = false;
  mbShutdownFlag = false;
}

interface MbArtistCredit {
  name?: string;
  artist?: { id?: string; name?: string };
}

interface MbRelease {
  id?: string;
  title?: string;
  date?: string;
}

interface MbRecording {
  id?: string;
  title?: string;
  length?: number;
  disambiguation?: string;
  'artist-credit'?: MbArtistCredit[];
  releases?: MbRelease[];
  isrcs?: string[];
}

interface MbRecordingSearchResponse {
  count?: number;
  offset?: number;
  recordings?: MbRecording[];
}

interface MbArtist {
  id?: string;
  name?: string;
  disambiguation?: string;
  country?: string;
  type?: string;
}

interface MbReleaseGroup {
  id?: string;
  title?: string;
  'first-release-date'?: string;
  'primary-type'?: string;
  'artist-credit'?: MbArtistCredit[];
}

export interface MusicBrainzSearchOutcome<T> {
  items: T[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number | null;
  status: ProviderOperationStatus;
  error: string | null;
}

function formatArtistCredits(credits?: MbArtistCredit[]): string {
  if (!Array.isArray(credits) || credits.length === 0) return 'Unknown Artist';
  return credits
    .map((c) => c.name || c.artist?.name || '')
    .filter(Boolean)
    .join(', ');
}

function mapMbRecordingToMetadataTrack(rec: MbRecording): Track | null {
  if (!rec.id || !rec.title) return null;
  const artist = formatArtistCredits(rec['artist-credit']);
  const firstRelease = Array.isArray(rec.releases) ? rec.releases[0] : undefined;
  const releaseDate = firstRelease?.date ?? '';
  const yearNum = /^\d{4}/.test(releaseDate) ? Number(releaseDate.slice(0, 4)) : undefined;
  const durationSec =
    typeof rec.length === 'number' && Number.isFinite(rec.length) && rec.length > 0
      ? Math.round(rec.length / 1000)
      : 0;
  const isrc = Array.isArray(rec.isrcs) && rec.isrcs.length > 0 ? rec.isrcs[0] : undefined;

  return {
    id: `musicbrainz-${rec.id}`,
    provider: 'musicbrainz',
    providerTrackId: rec.id,
    recordingId: rec.id,
    isrc,
    releaseYear: yearNum,
    title: rec.title.trim(),
    artist,
    album: firstRelease?.title?.trim() || 'MusicBrainz Recording',
    genre: 'Metadata Only',
    moodLabel: 'Discovery · No Stream',
    bpm: 0,
    durationSec,
    bitrate: 'METADATA ONLY',
    qualityKind: 'unknown',
    isPreview: false,
    isDemo: false,
    availability: 'metadata-only',
    spatialProfile: 'Metadata Only (Not Playable)',
    accentHex: '#64748B',
    secondaryHex: '#475569',
    coverGradient: 'linear-gradient(135deg, #1e293b 0%, #334155 100%)',
    permalinkUrl: `https://musicbrainz.org/recording/${encodeURIComponent(rec.id)}`,
    source: 'musicbrainz',
    keySignature: 'Unknown',
    // Strictly NO audioUrl fabricated for metadata-only recordings
    audioUrl: undefined,
    moodAffinity: {
      'deep-focus': 0,
      'kinetic-drive': 0,
      'analog-warmth': 0,
      'spatial-drift': 0,
    },
    lyrics: [],
  };
}

export async function searchMusicBrainzRecordings(
  query: string,
  options?: { limit?: number; offset?: number; signal?: AbortSignal }
): Promise<MusicBrainzSearchOutcome<Track>> {
  const cleaned = query.trim();
  if (!cleaned) {
    return { items: [], totalCount: 0, hasMore: false, nextOffset: null, status: 'empty', error: null };
  }
  const limit = Math.max(1, Math.min(25, options?.limit ?? 10));
  const offset = Math.max(0, options?.offset ?? 0);

  const res = await scheduleMbRequest<MbRecordingSearchResponse>(
    '/recording',
    { query: cleaned, limit: String(limit), offset: String(offset) },
    options?.signal
  );

  if (!res.ok) {
    return { items: [], totalCount: 0, hasMore: false, nextOffset: null, status: res.status, error: res.error };
  }

  const rawRecs = Array.isArray(res.data.recordings) ? res.data.recordings : [];
  const items = rawRecs
    .map(mapMbRecordingToMetadataTrack)
    .filter((t): t is Track => Boolean(t));
  const totalCount = typeof res.data.count === 'number' ? res.data.count : items.length;
  const nextOffset = offset + rawRecs.length < totalCount && rawRecs.length > 0 ? offset + rawRecs.length : null;

  return {
    items,
    totalCount,
    hasMore: nextOffset !== null,
    nextOffset,
    status: items.length > 0 ? 'available' : 'empty',
    error: null,
  };
}

export async function searchMusicBrainzArtists(
  query: string,
  options?: { limit?: number; offset?: number; signal?: AbortSignal }
): Promise<MusicBrainzSearchOutcome<CatalogArtist>> {
  const cleaned = query.trim();
  if (!cleaned) {
    return { items: [], totalCount: 0, hasMore: false, nextOffset: null, status: 'empty', error: null };
  }
  const limit = Math.max(1, Math.min(25, options?.limit ?? 10));
  const offset = Math.max(0, options?.offset ?? 0);

  const res = await scheduleMbRequest<{ count?: number; artists?: MbArtist[] }>(
    '/artist',
    { query: cleaned, limit: String(limit), offset: String(offset) },
    options?.signal
  );

  if (!res.ok) {
    return { items: [], totalCount: 0, hasMore: false, nextOffset: null, status: res.status, error: res.error };
  }

  const raw = Array.isArray(res.data.artists) ? res.data.artists : [];
  const items: CatalogArtist[] = raw
    .filter((a): a is MbArtist & { id: string; name: string } => Boolean(a.id && a.name))
    .map((a) => ({
      id: `musicbrainz-artist-${a.id}`,
      kind: 'artist',
      provider: 'musicbrainz',
      browseId: `mb:artist:${a.id}`,
      name: a.name.trim(),
      subtitle: [a.type, a.country, a.disambiguation].filter(Boolean).join(' · ') || 'Artist (Metadata Only)',
      permalinkUrl: `https://musicbrainz.org/artist/${encodeURIComponent(a.id)}`,
    }));
  const totalCount = typeof res.data.count === 'number' ? res.data.count : items.length;
  const nextOffset = offset + raw.length < totalCount && raw.length > 0 ? offset + raw.length : null;

  return {
    items,
    totalCount,
    hasMore: nextOffset !== null,
    nextOffset,
    status: items.length > 0 ? 'available' : 'empty',
    error: null,
  };
}

export async function searchMusicBrainzAlbums(
  query: string,
  options?: { limit?: number; offset?: number; signal?: AbortSignal }
): Promise<MusicBrainzSearchOutcome<CatalogAlbum>> {
  const cleaned = query.trim();
  if (!cleaned) {
    return { items: [], totalCount: 0, hasMore: false, nextOffset: null, status: 'empty', error: null };
  }
  const limit = Math.max(1, Math.min(25, options?.limit ?? 10));
  const offset = Math.max(0, options?.offset ?? 0);

  const res = await scheduleMbRequest<{ count?: number; 'release-groups'?: MbReleaseGroup[] }>(
    '/release-group',
    { query: cleaned, limit: String(limit), offset: String(offset) },
    options?.signal
  );

  if (!res.ok) {
    return { items: [], totalCount: 0, hasMore: false, nextOffset: null, status: res.status, error: res.error };
  }

  const raw = Array.isArray(res.data['release-groups']) ? res.data['release-groups'] : [];
  const items: CatalogAlbum[] = raw
    .filter((rg): rg is MbReleaseGroup & { id: string; title: string } => Boolean(rg.id && rg.title))
    .map((rg) => {
      const year = rg['first-release-date']?.slice(0, 4);
      const artist = formatArtistCredits(rg['artist-credit']);
      return {
        id: `musicbrainz-album-${rg.id}`,
        kind: 'album',
        provider: 'musicbrainz',
        browseId: `mb:album:${rg.id}`,
        title: rg.title.trim(),
        artist,
        year,
        subtitle: [rg['primary-type'], year, artist].filter(Boolean).join(' · '),
        permalinkUrl: `https://musicbrainz.org/release-group/${encodeURIComponent(rg.id)}`,
      };
    });
  const totalCount = typeof res.data.count === 'number' ? res.data.count : items.length;
  const nextOffset = offset + raw.length < totalCount && raw.length > 0 ? offset + raw.length : null;

  return {
    items,
    totalCount,
    hasMore: nextOffset !== null,
    nextOffset,
    status: items.length > 0 ? 'available' : 'empty',
    error: null,
  };
}
