import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildVersionedLyricsCacheKey,
  LyricsCache,
  NEGATIVE_CACHE_TTL_MS,
  POSITIVE_CACHE_TTL_MS,
} from '../src/lib/lyricsCache';
import { buildLyricsRecordingIdentity } from '../src/lib/lyricsIdentity';
import {
  buildLyricsCacheKey,
  clearAllLyricsCache,
  clearLyricsCacheForTrack,
  fetchSyncedLyrics,
  getLyricsCacheStats,
  parseLrcTimestamps,
} from '../src/lib/lyricsService';
import { mergeCatalogTracks } from '../src/lib/trackCatalog';
import type { Track } from '../src/types/soniq';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeTrack(overrides: Partial<Track> & { id: string }): Track {
  return {
    title: 'Meridian',
    artist: 'Mira Sen',
    album: 'Ocean',
    genre: 'Ambient',
    moodLabel: 'Calm',
    bpm: 90,
    durationSec: 180,
    bitrate: 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    provider: 'audius',
    source: 'audius',
    moodAffinity: {
      'deep-focus': 80,
      'kinetic-drive': 60,
      'analog-warmth': 70,
      'spatial-drift': 75,
    },
    lyrics: [],
    ...overrides,
  };
}

describe('Phase 12 — Group F: Recording-Aware Cache & F32 [F51-F60]', () => {
  afterEach(() => {
    clearAllLyricsCache();
    vi.unstubAllGlobals();
  });

  it('[F51-F56] F32 FIXED: changing album, duration, provider, versionKind, title, artist, or unknown->known triggers fresh lookup', async () => {
    let fetchCount = 0;
    let currentRespMeta = {
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: 180,
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      if (String(url).includes('/api/get?')) {
        fetchCount += 1;
        return jsonRes({
          ...currentRespMeta,
          syncedLyrics: `[00:01.00]FETCH_${fetchCount}`,
        });
      }
      return new Response('Not found', { status: 404 });
    }));

    const base = {
      trackId: 'syn-f32',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius' as const,
      source: 'audius' as const,
      versionKind: 'original' as const,
    };

    const first = await fetchSyncedLyrics(base);
    expect(first.lines[0]?.text).toBe('FETCH_1');

    // [F51] Album changed
    currentRespMeta = { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Desert', duration: 180 };
    const cAlbum = await fetchSyncedLyrics({ ...base, album: 'Desert' });
    expect(cAlbum.lines[0]?.text).toBe('FETCH_2');

    // [F52] Duration changed 180 -> 244
    currentRespMeta = { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 244 };
    const cDur = await fetchSyncedLyrics({ ...base, durationSec: 244 });
    expect(cDur.lines[0]?.text).toBe('FETCH_3');

    // [F53] Provider changed
    currentRespMeta = { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 180 };
    const cProv = await fetchSyncedLyrics({ ...base, provider: 'itunes', source: 'itunes' });
    expect(cProv.lines[0]?.text).toBe('FETCH_4');

    // [F54] Version changed
    currentRespMeta = { trackName: 'Meridian (Live)', artistName: 'Mira Sen', albumName: 'Ocean', duration: 180 };
    const cVer = await fetchSyncedLyrics({ ...base, versionKind: 'live' });
    expect(cVer.lines[0]?.text).toBe('FETCH_5');

    // [F55] Title and Artist changed
    currentRespMeta = { trackName: 'Horizon', artistName: 'Mira Sen', albumName: 'Ocean', duration: 180 };
    const cTitle = await fetchSyncedLyrics({ ...base, title: 'Horizon' });
    expect(cTitle.lines[0]?.text).toBe('FETCH_6');
    currentRespMeta = { trackName: 'Meridian', artistName: 'Mira Other', albumName: 'Ocean', duration: 180 };
    const cArtist = await fetchSyncedLyrics({ ...base, artist: 'Mira Other' });
    expect(cArtist.lines[0]?.text).toBe('FETCH_7');

    // [F56] Unknown duration -> known duration
    clearAllLyricsCache();
    fetchCount = 0;
    currentRespMeta = { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 180 };
    await fetchSyncedLyrics({ ...base, durationSec: 0 });
    await fetchSyncedLyrics({ ...base, durationSec: 180 });
    expect(fetchCount).toBe(2);
  });

  it('[F57] minor duration jitter (<=2s) reuses cache without hammering provider', async () => {
    let fetchCount = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      fetchCount += 1;
      return jsonRes({
        trackName: 'Meridian',
        artistName: 'Mira Sen',
        albumName: 'Ocean',
        duration: 180,
        syncedLyrics: '[00:01.00]JITTER_STABLE',
      });
    }));

    await fetchSyncedLyrics({
      trackId: 'syn-jitter',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
      source: 'audius',
    });
    const res2 = await fetchSyncedLyrics({
      trackId: 'syn-jitter',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 181.5,
      provider: 'audius',
      source: 'audius',
    });
    expect(fetchCount).toBe(1);
    expect(res2.lines[0]?.text).toBe('JITTER_STABLE');
  });

  it('[F58] versioned JSON-tuple keys prevent delimiter collisions', () => {
    const k1 = buildVersionedLyricsCacheKey({
      trackId: 'a::b',
      title: 'c',
      artist: 'Artist',
    });
    const k2 = buildVersionedLyricsCacheKey({
      trackId: 'a',
      title: 'b::c',
      artist: 'Artist',
    });
    expect(k1).not.toBe(k2);
    expect(JSON.parse(k1)[0]).toBe('lyrics-v2');
  });

  it('[F59] bounded LRU eviction (120) and positive (30m) / negative (5m) TTL expiration', () => {
    const cache = new LyricsCache();
    const t0 = 1_000_000;
    for (let i = 0; i < 130; i += 1) {
      const id = buildLyricsRecordingIdentity({
        trackId: `lru-${i}`,
        title: `Song ${i}`,
        artist: 'Artist',
        durationSec: 180,
        provider: 'audius',
      });
      cache.set(id, { lines: [{ time: 1, text: `L${i}` }], source: 'lrclib-synced', status: 'ready' }, t0 + i);
    }
    expect(cache.size).toBe(120);

    const negId = buildLyricsRecordingIdentity({
      trackId: 'neg-1',
      title: 'Missing',
      artist: 'Artist',
      durationSec: 180,
      provider: 'audius',
    });
    cache.set(negId, { lines: [], source: 'none', status: 'empty' }, t0);
    expect(cache.get(negId, t0 + NEGATIVE_CACHE_TTL_MS - 1)).not.toBeNull();
    expect(cache.get(negId, t0 + NEGATIVE_CACHE_TTL_MS + 1)).toBeNull();

    const posId = buildLyricsRecordingIdentity({
      trackId: 'pos-1',
      title: 'Found',
      artist: 'Artist',
      durationSec: 180,
      provider: 'audius',
    });
    cache.set(posId, { lines: [{ time: 1, text: 'OK' }], source: 'lrclib-synced', status: 'ready' }, t0);
    expect(cache.get(posId, t0 + POSITIVE_CACHE_TTL_MS - 1)).not.toBeNull();
    expect(cache.get(posId, t0 + POSITIVE_CACHE_TTL_MS + 1)).toBeNull();
  });

  it('[F60] mergeCatalogTracks drops stale lyrics when recording identity materially changes', () => {
    const existing = makeTrack({
      id: 'audius-m1',
      versionKind: 'original',
      album: 'Ocean',
      durationSec: 180,
      lyricsStatus: 'ready',
      lyricsSource: 'lrclib-synced',
      lyrics: [{ time: 1, text: 'ORIGINAL_LYRICS' }],
    });
    const updatedVersion = makeTrack({
      id: 'audius-m1',
      versionKind: 'live',
      album: 'Ocean',
      durationSec: 180,
      lyricsStatus: undefined,
      lyrics: [],
    });
    const merged = mergeCatalogTracks([existing], [updatedVersion], new Set(['audius-m1']));
    expect(merged[0].lyrics).toEqual([]);
    expect(merged[0].lyricsStatus).toBeUndefined();

    // Same identity (minor 1s jitter) keeps settled lyrics
    const minorUpdate = makeTrack({
      id: 'audius-m1',
      versionKind: 'original',
      album: 'Ocean',
      durationSec: 181,
      lyricsStatus: undefined,
      lyrics: [],
    });
    const mergedSame = mergeCatalogTracks([existing], [minorUpdate], new Set(['audius-m1']));
    expect(mergedSame[0].lyrics).toEqual([{ time: 1, text: 'ORIGINAL_LYRICS' }]);
    expect(mergedSame[0].lyricsStatus).toBe('ready');
  });
});

describe('Phase 12 — Group G: Async Intelligence & LRC Hardening [G61-G69]', () => {
  afterEach(() => {
    clearAllLyricsCache();
    vi.unstubAllGlobals();
  });

  it('[G61] deduplicates concurrent identical lookups to 1 HTTP pipeline', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 10));
      return jsonRes({
        trackName: 'Meridian',
        artistName: 'Mira Sen',
        duration: 180,
        syncedLyrics: '[00:01.00]SHARED',
      });
    }));

    const params = {
      trackId: 'g61',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius' as const,
      source: 'audius' as const,
    };
    const [r1, r2, r3] = await Promise.all([
      fetchSyncedLyrics(params),
      fetchSyncedLyrics(params),
      fetchSyncedLyrics(params),
    ]);
    expect(calls).toBe(1);
    expect(r1.lines[0]?.text).toBe('SHARED');
    expect(r2.lines).toEqual(r1.lines);
    expect(r3.lines).toEqual(r1.lines);
  });

  it('[G62-G63] aborting one subscriber preserves sibling; aborting all cancels underlying fetch', async () => {
    let underlyingAborted = false;
    vi.stubGlobal('fetch', vi.fn((_url: string | URL, init?: RequestInit) => {
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          underlyingAborted = true;
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
        setTimeout(() => {
          if (!underlyingAborted) {
            resolve(
              jsonRes({
                trackName: 'Meridian',
                artistName: 'Mira Sen',
                duration: 180,
                syncedLyrics: '[00:01.00]SURVIVED',
              })
            );
          }
        }, 30);
      });
    }));

    const params = {
      trackId: 'g62',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius' as const,
      source: 'audius' as const,
    };
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = fetchSyncedLyrics({ ...params, signal: c1.signal });
    const p2 = fetchSyncedLyrics({ ...params, signal: c2.signal });

    c1.abort();
    await expect(p1).rejects.toMatchObject({ name: 'AbortError' });
    expect(underlyingAborted).toBe(false);
    const res2 = await p2;
    expect(res2.lines[0]?.text).toBe('SURVIVED');

    // Now abort ALL subscribers
    clearAllLyricsCache();
    underlyingAborted = false;
    const c3 = new AbortController();
    const c4 = new AbortController();
    const p3 = fetchSyncedLyrics({ ...params, signal: c3.signal });
    const p4 = fetchSyncedLyrics({ ...params, signal: c4.signal });
    c3.abort();
    c4.abort();
    await expect(p3).rejects.toMatchObject({ name: 'AbortError' });
    await expect(p4).rejects.toMatchObject({ name: 'AbortError' });
    expect(underlyingAborted).toBe(true);
  });

  it('[G64-G65] manual retry and clearLyricsCacheForTrack advance generation preventing stale cache write', async () => {
    let callNum = 0;
    let resolveFirst!: (res: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => {
      callNum += 1;
      if (callNum === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve(
        jsonRes({
          trackName: 'Meridian',
          artistName: 'Mira Sen',
          duration: 180,
          syncedLyrics: '[00:01.00]FRESH_RETRY',
        })
      );
    }));

    const params = {
      trackId: 'g64',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius' as const,
      source: 'audius' as const,
    };

    const pSlow = fetchSyncedLyrics(params);
    clearLyricsCacheForTrack(buildLyricsCacheKey(params));
    const fresh = await fetchSyncedLyrics({ ...params, bypassCache: true });
    expect(fresh.lines[0]?.text).toBe('FRESH_RETRY');

    resolveFirst(
      jsonRes({
        trackName: 'Meridian',
        artistName: 'Mira Sen',
        duration: 180,
        syncedLyrics: '[00:01.00]STALE_FIRST',
      })
    );
    await pSlow;

    // Cache MUST still hold FRESH_RETRY
    const after = await fetchSyncedLyrics(params);
    expect(after.lines[0]?.text).toBe('FRESH_RETRY');
  });

  it('[G66-G67] LRC parser handles [mm:ss], fractions, duplicates, clamped offset, invalid sec & oversized input', () => {
    const parsed = parseLrcTimestamps(
      [
        '[offset:9999999]',
        '[00:01] First duplicate',
        '[00:01.000] Second duplicate',
        '[00:05.50][00:10.25] Hook',
        '[00:65.00] Invalid sec',
      ].join('\n')
    );
    expect(parsed.some((l) => l.text === 'Invalid sec')).toBe(false);
    // Offset clamped to +60s -> 1 + 60 = 61
    expect(parsed[0]).toEqual({ time: 61, text: 'First duplicate' });
    expect(parsed[1]).toEqual({ time: 61, text: 'Second duplicate' });

    const oversized = '[00:01.00] ' + 'a'.repeat(210_000);
    expect(parseLrcTimestamps(oversized)).toEqual([]);
  });

  it('[G68-G69] malformed JSON / non-array search / malformed synced falls back safely without poisoning cache', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('/api/get?')) {
        return jsonRes({
          trackName: 'Meridian',
          artistName: 'Mira Sen',
          duration: 180,
          syncedLyrics: 'NOT_REAL_LRC_TIMESTAMPS',
          plainLyrics: 'SAFE_PLAIN_FALLBACK',
        });
      }
      if (s.includes('/api/search?')) {
        return new Response('{broken-json', { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    }));

    const res = await fetchSyncedLyrics({
      trackId: 'g68',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius',
      source: 'audius',
      bypassCache: true,
    });
    expect(res.status).toBe('ready');
    expect(res.source).toBe('lrclib-plain');
    expect(res.lines[0]?.text).toBe('SAFE_PLAIN_FALLBACK');

    clearAllLyricsCache();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 200 })));
    const errRes = await fetchSyncedLyrics({
      trackId: 'g69',
      title: 'Broken',
      artist: 'Artist',
      durationSec: 180,
      provider: 'audius',
      source: 'audius',
    });
    expect(errRes.status).toBe('error');
    expect(getLyricsCacheStats().cacheSize).toBe(0);
  });
});

describe('Phase 12 — Group H: F04 Privacy Guard Isolation (16 Provenance Cases) [H70-H75]', () => {
  afterEach(() => {
    clearAllLyricsCache();
    vi.unstubAllGlobals();
  });

  it.each([
    ['[H70a] source local', { trackId: 't1', source: 'local' as const }],
    ['[H70b] provider local', { trackId: 't2', provider: 'local' as const }],
    ['[H71a] legacy local- prefix alone', { trackId: 'local-abc' }],
    ['[H71b] local- prefix overrides remote provider', { trackId: 'local-abc', provider: 'audius' as const, source: 'audius' as const }],
    ['[H71c] local- prefix with uppercase', { trackId: 'LOCAL-XYZ', provider: 'audius' as const }],
    ['[H72a] blob: scheme', { trackId: 't3', provider: 'audius' as const, audioUrl: 'blob:http://127.0.0.1/abc' }],
    ['[H72b] file: scheme', { trackId: 't4', provider: 'audius' as const, audioUrl: 'file:///C:/Music/private.flac' }],
    ['[H72c] filesystem: scheme', { trackId: 't5', provider: 'audius' as const, audioUrl: 'filesystem:http://127.0.0.1/x' }],
    ['[H72d] data: scheme', { trackId: 't6', provider: 'audius' as const, audioUrl: 'data:audio/wav;base64,AA==' }],
    ['[H73a] isDemo true', { trackId: 't7', provider: 'audius' as const, isDemo: true }],
    ['[H73b] provider demo', { trackId: 't8', provider: 'demo' as const }],
    ['[H74a] missing provenance', { trackId: 't9' }],
    ['[H74b] source studio without remote provider', { trackId: 't10', source: 'studio' as const }],
    ['[H75a] explicit provenance local overrides audius', { trackId: 't11', provider: 'audius' as const, provenance: 'local' as const }],
    ['[H75b] explicit provenance unclassified overrides audius', { trackId: 't12', provider: 'audius' as const, provenance: 'unclassified' as const }],
    ['[H75c] bypassCache=true still blocked for local', { trackId: 'local-bypass', provider: 'audius' as const, bypassCache: true }],
  ])('%s makes ZERO remote requests', async (_label, extra) => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await fetchSyncedLyrics({
      title: 'PrivateCanaryFile',
      artist: 'PrivateArtist',
      ...extra,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.status).toBe('empty');
    expect(res.lines).toEqual([]);
  });
});
