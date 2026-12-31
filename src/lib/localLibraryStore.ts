import type { Track, TrackId } from '../types/soniq';

export const LOCAL_LIBRARY_DB_NAME = 'soniq-local-library';
export const LOCAL_LIBRARY_DB_VERSION = 1;
export const LOCAL_LIBRARY_STORE_NAME = 'tracks';

/**
 * Approved minimal local metadata persisted in IndexedDB.
 * NEVER persists blob URLs, absolute file paths, raw audio bytes, credentials,
 * or volatile remote stream URLs.
 */
export interface PersistedLocalTrackMetadata {
  id: TrackId;
  fingerprint: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  ext: string;
  sizeBytes: number;
  durationSec: number;
  codecLabel: string;
  lastModified: number;
  addedAt: number;
}

export interface LocalStoreStatus {
  backend: 'indexeddb' | 'memory';
  degradedReason?: string;
}

export function extractPersistedLocalMetadata(
  track: Track,
  sizeBytes = 0,
  lastModified = 0
): PersistedLocalTrackMetadata {
  const extMatch = track.genre?.match(/^Local\s+([A-Z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toUpperCase() : 'AUDIO';
  return {
    id: track.id,
    fingerprint: track.providerTrackId ?? track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    genre: track.genre,
    ext,
    sizeBytes: Number.isFinite(sizeBytes) && sizeBytes >= 0 ? sizeBytes : 0,
    durationSec:
      Number.isFinite(track.durationSec) && track.durationSec >= 0
        ? track.durationSec
        : 0,
    codecLabel: track.codecLabel ?? `${ext} (unverified container)`,
    lastModified: Number.isFinite(lastModified) && lastModified >= 0 ? lastModified : 0,
    addedAt: Date.now(),
  };
}

export function hydrateLocalTrackFromMetadata(
  meta: PersistedLocalTrackMetadata
): Track {
  return {
    id: meta.id,
    provider: 'local',
    providerTrackId: meta.fingerprint,
    title: meta.title,
    artist: meta.artist,
    album: meta.album,
    genre: meta.genre,
    moodLabel: `${meta.ext} · Relink to play`,
    bpm: 0,
    durationSec: Number.isFinite(meta.durationSec) && meta.durationSec >= 0 ? meta.durationSec : 0,
    bitrate: `LOCAL · ${meta.ext}`,
    qualityKind: 'unknown',
    codecLabel: meta.codecLabel,
    isPreview: false,
    isDemo: false,
    spatialProfile: 'Stereo / Local File',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(135deg, #064e3b 0%, #10b981 48%, #312e81 100%)',
    source: 'local',
    keySignature: 'Unknown',
    // Explicitly undefined: browser reload does NOT guarantee readable File access
    audioUrl: undefined,
    moodAffinity: {
      'deep-focus': 90,
      'analog-warmth': 90,
      'spatial-drift': 90,
      'kinetic-drive': 80,
    },
    lyrics: [],
  };
}

function openLibraryDatabase(
  idbFactory: IDBFactory,
  timeoutMs = 2500
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB open timed out.'));
      }
    }, timeoutMs);

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      fn();
    };

    try {
      const req = idbFactory.open(LOCAL_LIBRARY_DB_NAME, LOCAL_LIBRARY_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LOCAL_LIBRARY_STORE_NAME)) {
          db.createObjectStore(LOCAL_LIBRARY_STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onblocked = () => {
        finish(() => reject(new Error('IndexedDB upgrade blocked by another tab.')));
      };
      req.onerror = () => {
        finish(() => reject(req.error ?? new Error('IndexedDB open failed.')));
      };
      req.onsuccess = () => {
        finish(() => resolve(req.result));
      };
    } catch (err) {
      finish(() => reject(err));
    }
  });
}

export class LocalLibraryStore {
  private memory = new Map<TrackId, PersistedLocalTrackMetadata>();
  private db: IDBDatabase | null = null;
  private status: LocalStoreStatus = { backend: 'memory' };
  private initPromise: Promise<LocalStoreStatus> | null = null;
  private readonly customIdb?: IDBFactory | null;

  constructor(options?: { indexedDB?: IDBFactory | null }) {
    this.customIdb = options?.indexedDB;
  }

  public getStatus(): LocalStoreStatus {
    return this.status;
  }

  public init(): Promise<LocalStoreStatus> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const idb =
        this.customIdb !== undefined
          ? this.customIdb
          : typeof globalThis !== 'undefined' && 'indexedDB' in globalThis
          ? globalThis.indexedDB
          : null;

      if (!idb) {
        this.status = {
          backend: 'memory',
          degradedReason: 'IndexedDB unavailable; using session memory fallback.',
        };
        return this.status;
      }

      try {
        this.db = await openLibraryDatabase(idb);
        this.status = { backend: 'indexeddb' };
      } catch (err) {
        this.db = null;
        this.status = {
          backend: 'memory',
          degradedReason:
            err instanceof Error
              ? err.message
              : 'IndexedDB access denied; using session memory fallback.',
        };
      }
      return this.status;
    })();

    return this.initPromise;
  }

  public async putMany(records: readonly PersistedLocalTrackMetadata[]): Promise<void> {
    for (const r of records) {
      this.memory.set(r.id, { ...r });
    }
    await this.init();
    if (!this.db || records.length === 0) return;

    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.db!.transaction(LOCAL_LIBRARY_STORE_NAME, 'readwrite');
        const store = tx.objectStore(LOCAL_LIBRARY_STORE_NAME);
        for (const r of records) {
          store.put({ ...r });
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
      });
    } catch (err) {
      this.status = {
        backend: 'memory',
        degradedReason:
          err instanceof Error ? err.message : 'IndexedDB write quota/permission error.',
      };
    }
  }

  public async getAll(): Promise<PersistedLocalTrackMetadata[]> {
    await this.init();
    if (!this.db) {
      return Array.from(this.memory.values());
    }

    try {
      return await new Promise<PersistedLocalTrackMetadata[]>((resolve, reject) => {
        const tx = this.db!.transaction(LOCAL_LIBRARY_STORE_NAME, 'readonly');
        const store = tx.objectStore(LOCAL_LIBRARY_STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result)
            ? (req.result as PersistedLocalTrackMetadata[]).filter(
                (r) =>
                  r &&
                  typeof r.id === 'string' &&
                  typeof r.title === 'string' &&
                  !('audioUrl' in (r as unknown as Record<string, unknown>))
              )
            : [];
          for (const row of rows) {
            this.memory.set(row.id, row);
          }
          resolve(rows);
        };
        req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed.'));
      });
    } catch {
      return Array.from(this.memory.values());
    }
  }

  public async delete(id: TrackId): Promise<void> {
    this.memory.delete(id);
    await this.init();
    if (!this.db) return;

    try {
      await new Promise<void>((resolve, reject) => {
        const tx = this.db!.transaction(LOCAL_LIBRARY_STORE_NAME, 'readwrite');
        const store = tx.objectStore(LOCAL_LIBRARY_STORE_NAME);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed.'));
      });
    } catch {
      // memory copy already removed
    }
  }

  public close(): void {
    try {
      this.db?.close();
    } catch {
      // ignore
    }
    this.db = null;
  }
}

export const localLibraryStore = new LocalLibraryStore();
