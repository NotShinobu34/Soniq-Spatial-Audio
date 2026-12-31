import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_UNREFERENCED_TRACKS,
  mergeCatalogTracks,
} from '../src/lib/trackCatalog';
import type { Track } from '../src/types/soniq';

function makeTrack(id: string, overrides: Partial<Track> = {}): Track {
  return {
    id,
    provider: 'audius',
    providerTrackId: id,
    title: `Track ${id}`,
    artist: 'Artist',
    album: 'Album',
    genre: 'Ambient',
    moodLabel: 'Test',
    bpm: 100,
    durationSec: 180,
    bitrate: 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    moodAffinity: {
      'deep-focus': 70,
      'kinetic-drive': 70,
      'analog-warmth': 70,
      'spatial-drift': 70,
    },
    lyrics: [],
    ...overrides,
  };
}

describe('Phase 09 — F29 catalog deduplication, safe merge & bounded retention', () => {
  it('deduplicates duplicate IDs within the SAME incoming batch and against prev', () => {
    const prev = [makeTrack('t-1')];
    const incoming = [makeTrack('t-2'), makeTrack('t-2'), makeTrack('t-3'), makeTrack('t-1')];
    const merged = mergeCatalogTracks(prev, incoming, new Set(['t-1']));
    const ids = merged.map((t) => t.id);

    expect(ids).toEqual(['t-1', 't-2', 't-3']);
    expect(new Set(ids).size).toBe(3);
  });

  it('preserves local ownership, settled lyrics, and decoded duration during metadata merge', () => {
    const prev = [
      makeTrack('loc-1', {
        provider: 'local',
        source: 'local',
        title: 'Local Original',
        durationSec: 215,
      }),
      makeTrack('aud-1', {
        durationSec: 194,
        lyricsStatus: 'ready',
        lyricsSource: 'lrclib-synced',
        lyrics: [{ time: 1, text: 'Synced line' }],
      }),
    ];
    const incoming = [
      makeTrack('loc-1', { provider: 'audius', title: 'Remote Spoof', durationSec: 99 }),
      makeTrack('aud-1', { durationSec: 0, lyrics: [], lyricsStatus: 'idle' }),
    ];

    const merged = mergeCatalogTracks(prev, incoming, new Set());
    const loc = merged.find((t) => t.id === 'loc-1')!;
    const aud = merged.find((t) => t.id === 'aud-1')!;

    expect(loc.provider).toBe('local');
    expect(loc.title).toBe('Local Original');
    expect(aud.durationSec).toBe(194);
    expect(aud.lyricsStatus).toBe('ready');
    expect(aud.lyrics).toEqual([{ time: 1, text: 'Synced line' }]);
  });

  it('bounds unreferenced transient tracks while NEVER evicting protected or local tracks', () => {
    const protectedIds = new Set(['active-1', 'liked-1', 'queue-1']);
    const prev = [
      makeTrack('active-1'),
      makeTrack('liked-1'),
      makeTrack('queue-1'),
      makeTrack('local-v1-keep', { provider: 'local', source: 'local' }),
    ];
    const flood: Track[] = [];
    for (let i = 0; i < DEFAULT_MAX_UNREFERENCED_TRACKS + 80; i += 1) {
      flood.push(makeTrack(`transient-${i}`));
    }

    const merged = mergeCatalogTracks(prev, flood, protectedIds);
    const ids = new Set(merged.map((t) => t.id));

    expect(ids.has('active-1')).toBe(true);
    expect(ids.has('liked-1')).toBe(true);
    expect(ids.has('queue-1')).toBe(true);
    expect(ids.has('local-v1-keep')).toBe(true);

    const unreferencedCount = merged.filter(
      (t) => !protectedIds.has(t.id) && t.provider !== 'local'
    ).length;
    expect(unreferencedCount).toBe(DEFAULT_MAX_UNREFERENCED_TRACKS);
  });

  it('returns the exact same array reference when incoming batch causes zero changes', () => {
    const prev = [makeTrack('stable-1', { durationSec: 180 })];
    const same = mergeCatalogTracks(prev, [makeTrack('stable-1', { durationSec: 180 })], new Set());
    expect(same).toBe(prev);
  });
});
