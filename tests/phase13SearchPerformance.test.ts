import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import {
  buildLocalSearchIndex,
  removeLocalSearchEntry,
  searchLocalIndex,
  syncLocalSearchIndex,
  upsertLocalSearchEntry,
} from '../src/lib/localSearch';
import type { Track } from '../src/types/soniq';

function makeTrack(id: string, title: string, artist: string, album = 'Album', genre = 'Pop'): Track {
  return {
    id,
    provider: 'local',
    source: 'local',
    providerTrackId: id,
    title,
    artist,
    album,
    genre,
    moodLabel: 'Test',
    bpm: 100,
    durationSec: 180,
    bitrate: 'LOCAL · WAV',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    audioUrl: `blob:http://127.0.0.1/${id}`,
    moodAffinity: {
      'deep-focus': 70,
      'kinetic-drive': 70,
      'analog-warmth': 70,
      'spatial-drift': 70,
    },
    lyrics: [],
  };
}

describe('Phase 13 — Incremental Index & Performance', () => {
  it('supports incremental upsert, signature-skip on irrelevant changes, and clean removal', () => {
    const t1 = makeTrack('t1', 'Meridian', 'Mira Sen', 'Ocean', 'Indie');
    const idx = buildLocalSearchIndex([t1]);

    const initialHits = searchLocalIndex(idx, 'Meridian');
    expect(initialHits).toHaveLength(1);
    const revBefore = idx.revision;

    // Non-searchable metadata update (lyrics/duration) must NOT invalidate cache/revision
    const t1Patched = { ...t1, durationSec: 205, lyrics: [{ time: 1, text: 'line' }] };
    upsertLocalSearchEntry(idx, t1Patched);
    expect(idx.revision).toBe(revBefore);
    expect(searchLocalIndex(idx, 'Meridian')[0]?.track.durationSec).toBe(205);

    // Searchable metadata update invalidates cache and updates inverted postings
    upsertLocalSearchEntry(idx, { ...t1Patched, title: 'Horizon' });
    expect(idx.revision).toBe(revBefore + 1);
    expect(searchLocalIndex(idx, 'Meridian')).toHaveLength(0);
    expect(searchLocalIndex(idx, 'Horizon')[0]?.track.id).toBe('t1');

    // Removal cleans postings so deleted track never appears via stale cache
    removeLocalSearchEntry(idx, 't1');
    expect(searchLocalIndex(idx, 'Horizon')).toHaveLength(0);
    expect(idx.entries.size).toBe(0);
  });

  it('bounds query LRU cache at 64 entries during rapid query storms', () => {
    const idx = buildLocalSearchIndex([
      makeTrack('t1', 'Meridian', 'Mira Sen', 'Ocean', 'Indie'),
    ]);
    for (let i = 0; i < 200; i += 1) {
      searchLocalIndex(idx, `query-${i}`);
    }
    expect(idx.queryCache.size).toBeLessThanOrEqual(64);
  });

  it('syncLocalSearchIndex handles 500 adds, 500 updates, 500 removals deterministically', () => {
    const base = Array.from({ length: 500 }, (_, i) =>
      makeTrack(`b-${i}`, `Track ${i}`, `Artist ${i % 20}`)
    );
    const idx = buildLocalSearchIndex(base);
    expect(idx.entries.size).toBe(500);

    // Add 500 new tracks
    const added = Array.from({ length: 500 }, (_, i) =>
      makeTrack(`n-${i}`, `Added ${i}`, `Composer ${i % 15}`)
    );
    syncLocalSearchIndex(idx, [...base, ...added]);
    expect(idx.entries.size).toBe(1000);
    expect(searchLocalIndex(idx, 'Added 42')[0]?.track.id).toBe('n-42');

    // Update 500 tracks + remove original 500
    const updated = added.map((t, i) => ({ ...t, title: `Updated ${i}` }));
    syncLocalSearchIndex(idx, updated);
    expect(idx.entries.size).toBe(500);
    // Original "Track 10" must be completely absent (only "Updated ..." matches containing "10" prefix may appear)
    const afterRemove = searchLocalIndex(idx, 'Track 10');
    expect(afterRemove.every((r) => !r.track.title.startsWith('Track '))).toBe(true);
    expect(afterRemove.every((r) => !r.track.id.startsWith('b-'))).toBe(true);
    expect(searchLocalIndex(idx, 'Updated 42')[0]?.track.id).toBe('n-42');
  });

  it('meets fast warm p95 ranking latency on a 5,000-track library', () => {
    const lib = Array.from({ length: 5000 }, (_, i) =>
      i === 2500
        ? makeTrack('target-1', 'Meridian', 'Mira Sen', 'Ocean', 'Indie')
        : makeTrack(`s-${i}`, `Synthetic Song ${i}`, `Artist ${i % 100}`, `Album ${i % 200}`, 'Pop')
    );
    const idx = buildLocalSearchIndex(lib);
    // Warm up
    searchLocalIndex(idx, 'Meridian');
    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      const res = searchLocalIndex(idx, 'Meridian');
      samples.push(performance.now() - t0);
      expect(res[0]?.track.id).toBe('target-1');
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(50);
  });
});
