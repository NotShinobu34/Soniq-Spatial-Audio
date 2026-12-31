import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDurableLocalTrack,
  computeLocalTrackIdentity,
  ObjectUrlRegistry,
} from '../src/lib/localIdentity';
import {
  extractPersistedLocalMetadata,
  hydrateLocalTrackFromMetadata,
  LocalLibraryStore,
} from '../src/lib/localLibraryStore';
import {
  isDurableLocalId,
  isLegacyRandomLocalId,
  validateCustomPlaylists,
  validateIdArray,
  validatePersistedPlayerState,
  validatePlaylistOverrides,
  validateRecoveryRecord,
  validateSavedTracks,
} from '../src/lib/storageSchema';
import { createQueueState } from '../src/lib/queueController';

const PALETTE = {
  accentHex: '#10B981',
  secondaryHex: '#8B5CF6',
  gradient: 'linear-gradient(#000,#111)',
};

describe('Phase 06 — F13 durable local identity & object URL lifecycle', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('produces 3 identical durable IDs when importing the same 3 files twice (and survives renaming)', async () => {
    const f1 = new File([new Uint8Array([1, 2, 3, 4])], 'Track One.wav', { type: 'audio/wav' });
    const f2 = new File([new Uint8Array([5, 6, 7, 8])], 'Track Two.flac', { type: 'audio/flac' });
    const f3 = new File([new Uint8Array([9, 10, 11, 12])], 'Track Three.mp3', { type: 'audio/mpeg' });
    const f1Renamed = new File([new Uint8Array([1, 2, 3, 4])], 'Renamed Copy.wav', { type: 'audio/wav' });

    const run1 = await Promise.all([f1, f2, f3].map((f) => computeLocalTrackIdentity(f)));
    const run2 = await Promise.all([f1, f2, f3].map((f) => computeLocalTrackIdentity(f)));
    const renamed = await computeLocalTrackIdentity(f1Renamed);

    expect(run1.map((r) => r.id)).toEqual(run2.map((r) => r.id));
    expect(new Set([...run1, ...run2].map((r) => r.id)).size).toBe(3);
    expect(renamed.id).toBe(run1[0].id);
    expect(run1.every((r) => isDurableLocalId(r.id))).toBe(true);
  });

  it('assigns distinct IDs to two different recordings with the SAME filename & size', async () => {
    const take1 = new File([new Uint8Array([1, 1, 1, 1])], 'SameName.wav', { type: 'audio/wav' });
    const take2 = new File([new Uint8Array([2, 2, 2, 2])], 'SameName.wav', { type: 'audio/wav' });

    const id1 = await computeLocalTrackIdentity(take1);
    const id2 = await computeLocalTrackIdentity(take2);
    expect(id1.id).not.toBe(id2.id);
  });

  it('supports bounded AbortSignal cancellation', async () => {
    const controller = new AbortController();
    controller.abort();
    const f = new File([new Uint8Array([1, 2])], 'Abort.wav', { type: 'audio/wav' });
    await expect(computeLocalTrackIdentity(f, controller.signal)).rejects.toThrow(/aborted/i);
  });

  it('revokes object URLs on replace, release, and revokeAll with zero leaks', () => {
    let seq = 0;
    const createObjectURL = vi.fn(() => `blob:test/${++seq}`);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const reg = new ObjectUrlRegistry();
    const blob = new Blob([new Uint8Array([1, 2, 3])]);

    const u1 = reg.acquire('local-v1-abc', blob);
    expect(reg.acquire('local-v1-abc', blob)).toBe(u1);
    expect(reg.getStats()).toEqual({ created: 1, revoked: 0, active: 1 });

    // Replace revokes old URL immediately
    const u2 = reg.replace('local-v1-abc', blob);
    expect(u2).not.toBe(u1);
    expect(revokeObjectURL).toHaveBeenCalledWith(u1);

    reg.release('local-v1-abc');
    expect(reg.getStats()).toEqual({ created: 2, revoked: 2, active: 0 });

    reg.acquire('local-v1-def', blob);
    reg.revokeAll();
    expect(reg.getStats()).toEqual({ created: 3, revoked: 3, active: 0 });
  });
});

describe('Phase 06 — F13 minimal metadata store & memory fallback', () => {
  it('strips blob URLs / paths and degrades cleanly to memory fallback when IndexedDB is unavailable', async () => {
    const store = new LocalLibraryStore({ indexedDB: null });
    const status = await store.init();
    expect(status.backend).toBe('memory');
    expect(status.degradedReason).toBeTruthy();

    const file = new File([new Uint8Array([42, 43])], 'Artist - Cut.flac', { type: 'audio/flac' });
    const identity = await computeLocalTrackIdentity(file);
    const track = buildDurableLocalTrack(file, identity, 'blob:http://127.0.0.1/secret-blob', PALETTE);
    const meta = extractPersistedLocalMetadata(track, file.size, file.lastModified);

    expect('audioUrl' in (meta as unknown as Record<string, unknown>)).toBe(false);
    await store.putMany([meta]);

    const loaded = await store.getAll();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].id).toBe(identity.id);

    const hydrated = hydrateLocalTrackFromMetadata(loaded[0]);
    expect(hydrated.audioUrl).toBeUndefined();
    expect(hydrated.moodLabel).toContain('Relink to play');
  });

  it('handles blocked/erroring IndexedDB open without crashing', async () => {
    const brokenIdb = {
      open: () => {
        const req: Record<string, unknown> = {};
        setTimeout(() => {
          (req.onerror as (() => void) | undefined)?.();
        }, 0);
        return req;
      },
    } as unknown as IDBFactory;

    const store = new LocalLibraryStore({ indexedDB: brokenIdb });
    const status = await store.init();
    expect(status.backend).toBe('memory');
  });
});

describe('Phase 06 — F14 & F15 schema validation, corruption recovery & legacy ID reporting', () => {
  it('preserves durable local-v1-* IDs and reports legacy random IDs as unresolved', () => {
    expect(isDurableLocalId('local-v1-a1b2c3d4e5f6')).toBe(true);
    expect(isLegacyRandomLocalId('local-1735600000000-ab12c')).toBe(true);

    const res = validateIdArray([
      'audius-1',
      'local-v1-deadbeef1234',
      'local-1735600000000-ab12c',
      123,
      null,
    ]);
    expect(res.value).toEqual(['audius-1', 'local-v1-deadbeef1234']);
    expect(res.unresolvedLegacyIds).toEqual(['local-1735600000000-ab12c']);
    expect(res.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('clamps/recovers malformed player state fields independently without losing valid QueueState', () => {
    const qs = createQueueState({
      queueIds: ['local-v1-aaa', 'audius-2', 'local-v1-bbb'],
      activeTrackId: 'local-v1-aaa',
      shuffle: true,
      repeat: 'one',
      rng: () => 0.3,
    });

    const res = validatePersistedPlayerState({
      activePlaylistId: 'custom-1',
      queueState: qs,
      volume: Number.NaN,
      repeat: 'bogus',
      shuffle: 'not-a-bool',
      eq: { subBass60: 999, bass230: -999, mid910: Number.POSITIVE_INFINITY, presence3k6: 3 },
    });

    expect(res.value.activePlaylistId).toBe('custom-1');
    expect(res.value.volume).toBe(0.72);
    expect(res.value.repeat).toBeUndefined();
    expect(res.value.eq).toEqual({
      subBass60: 12,
      bass230: -12,
      mid910: 0,
      presence3k6: 3,
      brilliance14k: 0,
    });
    expect(res.value.queueState?.queueIds).toEqual(['local-v1-aaa', 'audius-2', 'local-v1-bbb']);
    expect(res.value.queueState?.shuffle).toBe(true);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('validates custom playlists, overrides, saved tracks (stripping blob URLs), and recovery', () => {
    const playlists = validateCustomPlaylists([
      { id: 'cp-1', title: 'Local Mix', trackIds: ['local-v1-aaa', 'local-1735600000000-xyz12'] },
      { bad: true },
    ]);
    expect(playlists.value).toHaveLength(1);
    expect(playlists.value[0].trackIds).toEqual(['local-v1-aaa']);
    expect(playlists.unresolvedLegacyIds).toEqual(['local-1735600000000-xyz12']);

    const overrides = validatePlaylistOverrides({
      'midnight-coding': ['local-v1-aaa', 42],
    });
    expect(overrides.value['midnight-coding']).toEqual(['local-v1-aaa']);

    const saved = validateSavedTracks([
      { id: 'local-v1-aaa', title: 'Saved Cut', audioUrl: 'blob:http://127.0.0.1/old', durationSec: Number.NaN },
      { id: 'local-1735600000000-abcde', title: 'Legacy' },
    ]);
    expect(saved.value).toHaveLength(1);
    expect(saved.value[0].audioUrl).toBeUndefined();
    expect(saved.value[0].durationSec).toBe(0);

    expect(
      validateRecoveryRecord({
        track: { id: 'local-v1-aaa', title: 'Cut', audioUrl: 'blob:x' },
        currentTimeSec: 12.5,
        savedAt: 1000,
      })?.track.audioUrl
    ).toBeUndefined();
    expect(
      validateRecoveryRecord({
        track: { id: 'local-v1-aaa', title: 'Cut' },
        currentTimeSec: -5,
      })
    ).toBeNull();
  });
});

describe('Phase 06 — F25 trustworthy local metadata', () => {
  it('marks unmeasured duration, BPM, key, and lossless quality as unknown/unverified', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'Test - Short.flac', { type: 'audio/flac' });
    const identity = await computeLocalTrackIdentity(file);
    const track = buildDurableLocalTrack(file, identity, 'blob:test/1', PALETTE);

    expect(track.durationSec).toBe(0);
    expect(track.bpm).toBe(0);
    expect(track.keySignature).toBe('Unknown');
    expect(track.qualityKind).toBe('unknown');
    expect(track.bitrate).toBe('LOCAL · FLAC');
    expect(track.codecLabel).toContain('unverified');
  });
});
