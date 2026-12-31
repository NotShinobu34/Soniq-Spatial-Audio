import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLocalSearchIndex,
  normalizeLocalText,
  removeLocalSearchEntry,
  searchLocalIndex,
  upsertLocalSearchEntry,
} from '../src/lib/localSearch';
import {
  buildLyricsCacheKey,
  clearAllLyricsCache,
  clearLyricsCacheForTrack,
  fetchSyncedLyrics,
  getLyricsCacheStats,
} from '../src/lib/lyricsService';
import type { Track } from '../src/types/soniq';

function makeTrack(overrides: Partial<Track> & { id: string; title: string; artist: string }): Track {
  return {
    album: 'Test Album',
    genre: 'Pop',
    moodLabel: 'Test',
    bpm: 100,
    durationSec: 200,
    bitrate: 'LOCAL · WAV',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    provider: 'local',
    source: 'local',
    audioUrl: `blob:http://127.0.0.1/${overrides.id}`,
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

describe('Phase 07 — F21 lyrics lifecycle, bounded cache, dedupe & local privacy', () => {
  afterEach(() => {
    clearAllLyricsCache();
    vi.unstubAllGlobals();
  });

  it('local canary makes ZERO remote lyrics requests even with bypassCache=true', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await fetchSyncedLyrics({
      trackId: 'local-canary-991',
      title: 'PrivateCanary991',
      artist: 'SecretLocalArtist',
      provider: 'local',
      source: 'local',
      audioUrl: 'blob:http://127.0.0.1/canary',
      bypassCache: true,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.status).toBe('empty');
    expect(res.lines).toEqual([]);
  });

  it('deduplicates concurrent identical eligible remote lookups to ONE pipeline', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      await Promise.resolve();
      return new Response(
        JSON.stringify({ syncedLyrics: '[00:01.00] Synthetic line one' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const params = {
      trackId: 'audius-dedupe-1',
      title: 'Fixture Signal',
      artist: 'Test Artist',
      provider: 'audius' as const,
      source: 'audius' as const,
      audioUrl: 'https://example.test/signal.mp3',
    };

    const [r1, r2, r3] = await Promise.all([
      fetchSyncedLyrics(params),
      fetchSyncedLyrics(params),
      fetchSyncedLyrics(params),
    ]);

    expect(calls).toBe(1);
    expect(r1.status).toBe('ready');
    expect(r2.lines).toEqual(r1.lines);
    expect(r3.lines).toEqual(r1.lines);
  });

  it('clears ONLY the retried track cache key and never invalidates unrelated tracks', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('Track+A')) {
        return new Response(
          JSON.stringify({ syncedLyrics: '[00:01.00] Line A' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ syncedLyrics: '[00:01.00] Line B' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const a = {
      trackId: 'audius-a',
      title: 'Track A',
      artist: 'Artist A',
      provider: 'audius' as const,
      source: 'audius' as const,
    };
    const b = {
      trackId: 'audius-b',
      title: 'Track B',
      artist: 'Artist B',
      provider: 'audius' as const,
      source: 'audius' as const,
    };

    await fetchSyncedLyrics(a);
    await fetchSyncedLyrics(b);
    const countAfterBoth = fetchMock.mock.calls.length;

    clearLyricsCacheForTrack(buildLyricsCacheKey(a));
    // Track B must still hit cache (0 new fetches)
    await fetchSyncedLyrics(b);
    expect(fetchMock.mock.calls.length).toBe(countAfterBoth);

    // Track A fetches cleanly once after explicit invalidation
    await fetchSyncedLyrics(a);
    expect(fetchMock.mock.calls.length).toBe(countAfterBoth + 1);
  });

  it('settles provider failure as error without caching it as empty', async () => {
    const fetchMock = vi.fn(async () => new Response('Server error', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchSyncedLyrics({
      trackId: 'audius-err-1',
      title: 'Down Song',
      artist: 'Test Artist',
      provider: 'audius',
      source: 'audius',
    });

    expect(res.status).toBe('error');
    expect(getLyricsCacheStats().cacheSize).toBe(0);
  });

  it('bounds cache size at maxEntries (120) and handles plain AbortError without poisoning', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ instrumental: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    for (let i = 0; i < 135; i++) {
      await fetchSyncedLyrics({
        trackId: `audius-cap-${i}`,
        title: `Cap ${i}`,
        artist: 'Test Artist',
        provider: 'audius',
        source: 'audius',
      });
    }
    const stats = getLyricsCacheStats();
    expect(stats.cacheSize).toBeLessThanOrEqual(stats.maxEntries);

    // Plain Error named AbortError must propagate and NOT poison cache
    const abortErr = new Error('Aborted');
    abortErr.name = 'AbortError';
    vi.stubGlobal('fetch', vi.fn(async () => { throw abortErr; }));
    await expect(
      fetchSyncedLyrics({
        trackId: 'audius-abort',
        title: 'Abort Test',
        artist: 'Test Artist',
        provider: 'audius',
        source: 'audius',
      })
    ).rejects.toThrow('Aborted');
  });
});

describe('Phase 07 — F28 multilingual, fuzzy & version-aware local search', () => {
  const fixtures: Track[] = [
    makeTrack({ id: 't1', title: 'Tum Hi Ho', artist: 'Arijit Singh', album: 'Aashiqui 2', genre: 'Hindi' }),
    makeTrack({ id: 't2', title: 'Kesariya', artist: 'Arijit Singh', album: 'Brahmastra', genre: 'Hindi' }),
    makeTrack({ id: 't3', title: 'Kesariya (Remix)', artist: 'DJ Nova', album: 'Club Mix', genre: 'Remix' }),
    makeTrack({ id: 't4', title: 'Kesariya (Live)', artist: 'Arijit Singh', album: 'Concert', genre: 'Live' }),
    makeTrack({ id: 't5', title: 'केसरिया', artist: 'अरिजीत सिंह', album: 'ब्रह्मास्त्र', genre: 'Hindi' }),
    makeTrack({ id: 't6', title: 'Glass Meridian', artist: 'Fixture Lab', album: 'Sessions', genre: 'Ambient' }),
    makeTrack({ id: 't7', title: 'Blue Horizon', artist: 'Beta Echo', album: 'Sky', genre: 'Electronic' }),
    makeTrack({ id: 't8', title: 'Blue Horizon', artist: 'Alpha Echo', album: 'Sky', genre: 'Electronic' }),
  ];

  it('preserves Devanagari combining marks during normalization', () => {
    const norm = normalizeLocalText('केसरिया — अरिजीत सिंह!');
    expect(norm).toContain('केसरिया');
    expect(norm).toContain('अरिजीत');
  });

  it('matches mixed fields, spelling variants, Hindi script, and typos without strict substring gate', () => {
    const index = buildLocalSearchIndex(fixtures);

    const mixed = searchLocalIndex(index, 'tum hi arijit');
    expect(mixed.length).toBeGreaterThan(0);
    expect(mixed[0].track.id).toBe('t1');

    const variant = searchLocalIndex(index, 'keshariya');
    expect(variant.length).toBeGreaterThan(0);
    expect(variant.map((r) => r.track.id)).toContain('t2');
    expect(variant.map((r) => r.track.id)).toContain('t5');

    const hindiExact = searchLocalIndex(index, 'केसरिया');
    expect(hindiExact.length).toBeGreaterThan(0);
    expect(hindiExact[0].track.id).toBe('t5');

    const typo = searchLocalIndex(index, 'meridain');
    expect(typo.length).toBeGreaterThan(0);
    expect(typo[0].track.id).toBe('t6');

    const twoEditTypo = searchLocalIndex(index, 'mridain');
    expect(twoEditTypo.length).toBeGreaterThan(0);
    expect(twoEditTypo[0].track.id).toBe('t6');

    const none = searchLocalIndex(index, 'zzqxjklmnop');
    expect(none).toEqual([]);
  });

  it('penalizes remix/live/cover unless requested and keeps competing versions visible', () => {
    const index = buildLocalSearchIndex(fixtures);

    const plain = searchLocalIndex(index, 'kesariya');
    expect(plain[0].track.id).toBe('t2');
    expect(plain.map((r) => r.track.id)).toContain('t3');
    expect(plain.map((r) => r.track.id)).toContain('t4');

    const remix = searchLocalIndex(index, 'kesariya remix');
    expect(remix[0].track.id).toBe('t3');
  });

  it('tie-breaks deterministically and supports incremental upsert/remove', () => {
    const index = buildLocalSearchIndex(fixtures);
    const tied = searchLocalIndex(index, 'blue horizon');
    expect(tied.map((r) => r.track.id)).toEqual(['t7', 't8']);

    const added = makeTrack({ id: 't9', title: 'Quantum Pulse', artist: 'Lab' });
    upsertLocalSearchEntry(index, added);
    expect(searchLocalIndex(index, 'quantum')[0].track.id).toBe('t9');

    removeLocalSearchEntry(index, 't9');
    expect(searchLocalIndex(index, 'quantum')).toEqual([]);
  });

  it('handles a 500-track synthetic library accurately with bounded latency', () => {
    const bigLibrary: Track[] = [];
    for (let i = 0; i < 500; i++) {
      bigLibrary.push(
        makeTrack({
          id: `lib-${i}`,
          title: i === 333 ? 'Starlight Sonata' : `Synthetic Track ${i}`,
          artist: i === 333 ? 'Composer Nova' : `Artist ${i % 25}`,
          album: `Album ${i % 40}`,
        })
      );
    }
    const index = buildLocalSearchIndex(bigLibrary);
    const start = performance.now();
    const res = searchLocalIndex(index, 'starlight sonata nova');
    const elapsedMs = performance.now() - start;

    expect(res.length).toBeGreaterThan(0);
    expect(res[0].track.id).toBe('lib-333');
    expect(elapsedMs).toBeLessThan(1000);
  });
});
