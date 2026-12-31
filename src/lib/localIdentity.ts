import type { Track, TrackId } from '../types/soniq';

const SAMPLE_SLICE_BYTES = 64 * 1024;
const FULL_HASH_THRESHOLD_BYTES = SAMPLE_SLICE_BYTES * 3;

export const DURABLE_LOCAL_ID_PREFIX = 'local-v1-';

export interface LocalFileIdentity {
  /** Durable content-derived ID independent of Date.now(), Math.random(), filename, and blob URLs. */
  id: TrackId;
  /** Hex digest over bounded content slices + exact byte size. */
  fingerprint: string;
  sizeBytes: number;
  method: 'sha256-subtle' | 'fnv64-fallback';
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function fallbackDoubleHashHex(data: Uint8Array, sizeBytes: number): string {
  // Two independent 32-bit FNV-1a lanes mixed with exact byte length (deterministic fallback)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < data.length; i += 1) {
    const b = data[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (b + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  const sz = sizeBytes >>> 0;
  const s1 = (h1 ^ sz) >>> 0;
  const s2 = (h2 ^ Math.imul(sz, 0xc2b2ae35)) >>> 0;
  const s3 = (Math.imul(s1, 0x27d4eb2d) ^ s2) >>> 0;
  return (
    s1.toString(16).padStart(8, '0') +
    s2.toString(16).padStart(8, '0') +
    s3.toString(16).padStart(8, '0')
  );
}

async function readBoundedBytes(
  file: Blob,
  signal?: AbortSignal
): Promise<Uint8Array<ArrayBuffer>> {
  if (signal?.aborted) {
    const err = new Error('Local identity hashing aborted');
    err.name = 'AbortError';
    throw err;
  }

  const size = file.size;
  let chunks: Uint8Array[];

  if (size <= FULL_HASH_THRESHOLD_BYTES) {
    const buf = await file.arrayBuffer();
    chunks = [new Uint8Array(buf)];
  } else {
    const midStart = Math.floor(size / 2) - Math.floor(SAMPLE_SLICE_BYTES / 2);
    const tailStart = size - SAMPLE_SLICE_BYTES;
    const [headBuf, midBuf, tailBuf] = await Promise.all([
      file.slice(0, SAMPLE_SLICE_BYTES).arrayBuffer(),
      file.slice(midStart, midStart + SAMPLE_SLICE_BYTES).arrayBuffer(),
      file.slice(tailStart, size).arrayBuffer(),
    ]);
    chunks = [
      new Uint8Array(headBuf),
      new Uint8Array(midBuf),
      new Uint8Array(tailBuf),
    ];
  }

  if (signal?.aborted) {
    const err = new Error('Local identity hashing aborted');
    err.name = 'AbortError';
    throw err;
  }

  // Append exact 8-byte size header so differing lengths cannot collide silently
  const totalLen = 8 + chunks.reduce((sum, c) => sum + c.length, 0);
  const combined = new Uint8Array(new ArrayBuffer(totalLen));
  const view = new DataView(combined.buffer);
  view.setUint32(0, Math.floor(size / 0x100000000) >>> 0, false);
  view.setUint32(4, size >>> 0, false);

  let offset = 8;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.length;
  }
  return combined;
}

/**
 * F13: Computes a bounded, cancellable, content-based durable local track ID.
 * - Same bytes (even renamed) -> identical ID.
 * - Different bytes (even same filename & size) -> distinct IDs.
 * - Files > 192 KB sample head + mid + tail (64 KB each) + exact byte size
 *   to keep RAM bounded on 8 GB devices.
 */
export async function computeLocalTrackIdentity(
  file: Blob,
  signal?: AbortSignal
): Promise<LocalFileIdentity> {
  const bytes = await readBoundedBytes(file, signal);

  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof globalThis.crypto.subtle.digest === 'function'
  ) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    const fullHex = toHex(new Uint8Array(digest));
    const shortHex = fullHex.slice(0, 24);
    return {
      id: `${DURABLE_LOCAL_ID_PREFIX}${shortHex}`,
      fingerprint: fullHex,
      sizeBytes: file.size,
      method: 'sha256-subtle',
    };
  }

  const fallbackHex = fallbackDoubleHashHex(bytes, file.size);
  return {
    id: `${DURABLE_LOCAL_ID_PREFIX}${fallbackHex}`,
    fingerprint: fallbackHex,
    sizeBytes: file.size,
    method: 'fnv64-fallback',
  };
}

/**
 * Parses basic display fields from a local filename without claiming unverified
 * duration, BPM, key signature, or lossless provenance (F25).
 */
export function parseLocalFileDisplayInfo(fileName: string): {
  title: string;
  artist: string;
  ext: string;
} {
  const baseName = fileName.replace(/\.[^.]+$/, '').trim() || 'Local Track';
  const extMatch = fileName.match(/\.([^.]+)$/);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';

  let artist = 'Local File';
  let title = baseName;
  const separatorIdx = baseName.indexOf(' - ');
  if (separatorIdx > 0) {
    artist = baseName.slice(0, separatorIdx).trim() || artist;
    title = baseName.slice(separatorIdx + 3).trim() || title;
  }
  return { title, artist, ext };
}

/**
 * F25: Builds a trustworthy local Track object with unknown unmeasured fields
 * explicitly marked (durationSec = 0 until decoded metadata arrives, qualityKind = 'unknown',
 * never claiming extension alone verifies losslessness).
 */
export function buildDurableLocalTrack(
  file: Pick<File, 'name' | 'type' | 'size' | 'lastModified'>,
  identity: LocalFileIdentity,
  audioUrl: string | undefined,
  palette: { accentHex: string; secondaryHex: string; gradient: string }
): Track {
  const { title, artist, ext } = parseLocalFileDisplayInfo(file.name);
  return {
    id: identity.id,
    provider: 'local',
    providerTrackId: identity.fingerprint,
    title,
    artist,
    album: 'Local Device Library',
    genre: `Local ${ext}`,
    moodLabel: `${ext} · Local Audio`,
    bpm: 0,
    durationSec: 0,
    bitrate: `LOCAL · ${ext}`,
    qualityKind: 'unknown',
    codecLabel: `${ext} (unverified container)`,
    isPreview: false,
    isDemo: false,
    spatialProfile: 'Stereo / Local File',
    accentHex: palette.accentHex,
    secondaryHex: palette.secondaryHex,
    coverGradient: palette.gradient,
    source: 'local',
    keySignature: 'Unknown',
    audioUrl,
    moodAffinity: {
      'deep-focus': 90,
      'analog-warmth': 90,
      'spatial-drift': 90,
      'kinetic-drive': 80,
    },
    lyrics: [],
  };
}

/**
 * Reference-counted registry ensuring blob object URLs are reused per active
 * track and reliably revoked when replaced or torn down.
 */
export class ObjectUrlRegistry {
  private entries = new Map<TrackId, { url: string; refs: number }>();
  private createdCount = 0;
  private revokedCount = 0;

  public acquire(trackId: TrackId, blob: Blob): string {
    const existing = this.entries.get(trackId);
    if (existing) {
      existing.refs += 1;
      return existing.url;
    }
    const url = URL.createObjectURL(blob);
    this.createdCount += 1;
    this.entries.set(trackId, { url, refs: 1 });
    return url;
  }

  public replace(trackId: TrackId, blob: Blob): string {
    const existing = this.entries.get(trackId);
    if (existing) {
      URL.revokeObjectURL(existing.url);
      this.revokedCount += 1;
      this.entries.delete(trackId);
    }
    return this.acquire(trackId, blob);
  }

  public get(trackId: TrackId): string | undefined {
    return this.entries.get(trackId)?.url;
  }

  public release(trackId: TrackId): void {
    const existing = this.entries.get(trackId);
    if (!existing) return;
    existing.refs -= 1;
    if (existing.refs <= 0) {
      URL.revokeObjectURL(existing.url);
      this.revokedCount += 1;
      this.entries.delete(trackId);
    }
  }

  public revokeAll(): void {
    for (const entry of this.entries.values()) {
      URL.revokeObjectURL(entry.url);
      this.revokedCount += 1;
    }
    this.entries.clear();
  }

  public getStats(): { created: number; revoked: number; active: number } {
    return {
      created: this.createdCount,
      revoked: this.revokedCount,
      active: this.entries.size,
    };
  }
}
