import type { LyricsLookupResult } from './lyricsService';
import {
  buildLyricsRecordingIdentity,
  type LyricsRecordingIdentity,
  type LyricsRecordingIdentityInput,
} from './lyricsIdentity';

export const LYRICS_CACHE_SCHEMA_VERSION = 'lyrics-v2' as const;
export const MAX_LYRICS_CACHE_ENTRIES = 120;
export const POSITIVE_CACHE_TTL_MS = 30 * 60 * 1000;
export const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
export const DURATION_JITTER_TOLERANCE_SEC = 2;

export interface LyricsCacheEntry {
  key: string;
  baseKey: string;
  identity: LyricsRecordingIdentity;
  result: LyricsLookupResult;
  cachedAt: number;
}

/**
 * Builds the non-duration identity prefix used for jitter-safe lookup and
 * per-recording invalidation.
 */
export function buildBaseRecordingTupleKey(identity: LyricsRecordingIdentity): string {
  return JSON.stringify([
    LYRICS_CACHE_SCHEMA_VERSION,
    identity.provider || 'unknown',
    identity.providerTrackId,
    identity.recordingId,
    identity.trackId,
    identity.normalizedTitle,
    identity.normalizedPrimaryArtist,
    identity.normalizedAlbum,
    identity.versionKind,
  ]);
}

function durationIdentityToken(durationSec: number | null): string {
  if (durationSec === null || !Number.isFinite(durationSec) || durationSec <= 0) {
    return 'unknown';
  }
  return `dur:${Math.round(durationSec)}`;
}

/**
 * Builds an unambiguous, versioned JSON-tuple cache key encoding the full
 * recording identity. Never uses delimiter concatenation.
 */
export function buildVersionedLyricsCacheKey(
  input: LyricsRecordingIdentityInput | LyricsRecordingIdentity
): string {
  const identity: LyricsRecordingIdentity =
    'normalizedTitle' in input && 'normalizedPrimaryArtist' in input
      ? input
      : buildLyricsRecordingIdentity(input);

  return JSON.stringify([
    LYRICS_CACHE_SCHEMA_VERSION,
    identity.provider || 'unknown',
    identity.providerTrackId,
    identity.recordingId,
    identity.trackId,
    identity.normalizedTitle,
    identity.normalizedPrimaryArtist,
    identity.normalizedAlbum,
    identity.versionKind,
    durationIdentityToken(identity.durationSec),
  ]);
}

export function isCacheEntryCompatible(
  entry: LyricsCacheEntry,
  request: LyricsRecordingIdentity
): boolean {
  if (entry.identity.trackId !== request.trackId) return false;
  if (entry.identity.provider !== request.provider) return false;
  if (entry.identity.providerTrackId !== request.providerTrackId) return false;
  if (entry.identity.recordingId !== request.recordingId) return false;
  if (entry.identity.normalizedTitle !== request.normalizedTitle) return false;
  if (entry.identity.normalizedPrimaryArtist !== request.normalizedPrimaryArtist) return false;
  if (entry.identity.normalizedAlbum !== request.normalizedAlbum) return false;
  if (entry.identity.versionKind !== request.versionKind) return false;

  // Unknown <-> known duration MUST trigger revalidation
  if ((entry.identity.durationSec === null) !== (request.durationSec === null)) {
    return false;
  }
  if (entry.identity.durationSec !== null && request.durationSec !== null) {
    if (Math.abs(entry.identity.durationSec - request.durationSec) > DURATION_JITTER_TOLERANCE_SEC) {
      return false;
    }
  }
  return true;
}

/**
 * Bounded in-memory LRU cache for verified lyrics lookups.
 * - Positive entries expire after 30 minutes.
 * - Negative (`empty`) entries expire after 5 minutes.
 * - Never caches `error`, aborted, or malformed results.
 * - Never persists remotely fetched lyrics to disk/localStorage/IndexedDB.
 */
export class LyricsCache {
  private readonly entries = new Map<string, LyricsCacheEntry>();
  private readonly maxEntries: number;
  private readonly positiveTtlMs: number;
  private readonly negativeTtlMs: number;

  constructor(options?: {
    maxEntries?: number;
    positiveTtlMs?: number;
    negativeTtlMs?: number;
  }) {
    this.maxEntries = options?.maxEntries ?? MAX_LYRICS_CACHE_ENTRIES;
    this.positiveTtlMs = options?.positiveTtlMs ?? POSITIVE_CACHE_TTL_MS;
    this.negativeTtlMs = options?.negativeTtlMs ?? NEGATIVE_CACHE_TTL_MS;
  }

  private getTtl(result: LyricsLookupResult): number {
    return result.status === 'empty' ? this.negativeTtlMs : this.positiveTtlMs;
  }

  public prune(now = Date.now()): void {
    for (const [k, entry] of this.entries.entries()) {
      if (now - entry.cachedAt >= this.getTtl(entry.result)) {
        this.entries.delete(k);
      }
    }
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.entries.delete(oldestKey);
    }
  }

  public get(identity: LyricsRecordingIdentity, now = Date.now()): LyricsLookupResult | null {
    const exactKey = buildVersionedLyricsCacheKey(identity);
    const exactEntry = this.entries.get(exactKey);
    if (exactEntry) {
      if (
        now - exactEntry.cachedAt < this.getTtl(exactEntry.result) &&
        isCacheEntryCompatible(exactEntry, identity)
      ) {
        this.entries.delete(exactKey);
        this.entries.set(exactKey, exactEntry);
        return exactEntry.result;
      }
      this.entries.delete(exactKey);
      return null;
    }

    // Jitter-safe lookup: tolerate <= 2s rounding/padding differences ONLY when
    // every other recording identity field matches exactly.
    if (identity.durationSec !== null) {
      const baseKey = buildBaseRecordingTupleKey(identity);
      for (const [k, entry] of this.entries.entries()) {
        if (entry.baseKey !== baseKey) continue;
        if (now - entry.cachedAt >= this.getTtl(entry.result)) {
          this.entries.delete(k);
          continue;
        }
        if (isCacheEntryCompatible(entry, identity)) {
          this.entries.delete(k);
          this.entries.set(k, entry);
          return entry.result;
        }
      }
    }

    return null;
  }

  public set(
    identity: LyricsRecordingIdentity,
    result: LyricsLookupResult,
    now = Date.now()
  ): void {
    if (!result || result.status === 'error') return;
    if (!Array.isArray(result.lines)) return;

    const key = buildVersionedLyricsCacheKey(identity);
    const baseKey = buildBaseRecordingTupleKey(identity);
    this.entries.delete(key);
    this.entries.set(key, {
      key,
      baseKey,
      identity,
      result,
      cachedAt: now,
    });
    this.prune(now);
  }

  public delete(keyOrIdentity: string | LyricsRecordingIdentity): boolean {
    if (typeof keyOrIdentity === 'string') {
      const deleted = this.entries.delete(keyOrIdentity);
      // Also support deleting jitter siblings if the string is a v2 key tuple
      try {
        const parsed = JSON.parse(keyOrIdentity);
        if (Array.isArray(parsed) && parsed[0] === LYRICS_CACHE_SCHEMA_VERSION && parsed.length === 10) {
          const baseKey = JSON.stringify(parsed.slice(0, 9));
          const durTok = String(parsed[9]);
          if (durTok.startsWith('dur:')) {
            const targetDur = Number(durTok.slice(4));
            if (Number.isFinite(targetDur)) {
              for (const [k, entry] of this.entries.entries()) {
                if (
                  entry.baseKey === baseKey &&
                  entry.identity.durationSec !== null &&
                  Math.abs(entry.identity.durationSec - targetDur) <= DURATION_JITTER_TOLERANCE_SEC
                ) {
                  this.entries.delete(k);
                }
              }
            }
          }
        }
      } catch {
        // Non-JSON legacy key string; exact deletion already attempted
      }
      return deleted;
    }

    const exactKey = buildVersionedLyricsCacheKey(keyOrIdentity);
    const baseKey = buildBaseRecordingTupleKey(keyOrIdentity);
    let deletedAny = this.entries.delete(exactKey);
    for (const [k, entry] of this.entries.entries()) {
      if (entry.baseKey === baseKey && isCacheEntryCompatible(entry, keyOrIdentity)) {
        this.entries.delete(k);
        deletedAny = true;
      }
    }
    return deletedAny;
  }

  public clear(): void {
    this.entries.clear();
  }

  public get size(): number {
    return this.entries.size;
  }

  public get max(): number {
    return this.maxEntries;
  }
}
