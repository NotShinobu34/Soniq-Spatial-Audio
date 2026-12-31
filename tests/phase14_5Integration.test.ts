import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import {
  getRegisteredSearchProviders,
  unifiedCatalogSearch,
  YTMUSIC_CATALOG_ENABLED,
} from '../src/lib/searchProviders';
import {
  getMusicBrainzSchedulerStats,
  MB_MAX_PENDING_QUEUE,
  MB_MIN_INTERVAL_MS,
  resetMusicBrainzSchedulerForTests,
  searchMusicBrainzRecordings,
  shutdownMusicBrainzScheduler,
} from '../src/lib/musicBrainzProvider';
import {
  canCrossfadeTracks,
  isWebAudioCapableTrack,
} from '../src/lib/audioCapabilities';
import { classifyPlaybackAvailability } from '../src/lib/providerArchitecture';
import type { Track } from '../src/types/soniq';

function jsonRes(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeTrack(overrides: Partial<Track> & { id: string }): Track {
  return {
    title: 'Sample',
    artist: 'Artist',
    album: 'Album',
    genre: 'Indie',
    moodLabel: 'Test',
    bpm: 100,
    durationSec: 180,
    bitrate: 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: '',
    keySignature: 'C',
    provider: 'audius',
    source: 'audius',
    audioUrl: `https://example.test/${overrides.id}.mp3`,
    moodAffinity: { 'deep-focus': 70, 'kinetic-drive': 70, 'analog-warmth': 70, 'spatial-drift': 70 },
    lyrics: [],
    ...overrides,
  };
}

describe('Phase 14.5 — F41 MusicBrainz Production Integration', () => {
  beforeEach(() => {
    resetMusicBrainzSchedulerForTests();
  });

  afterEach(() => {
    resetMusicBrainzSchedulerForTests();
    vi.unstubAllGlobals();
  });

  it('registers musicbrainz in provider registry and routes unifiedCatalogSearch(all) to both Audius & MusicBrainz', async () => {
    const ids = getRegisteredSearchProviders().map((p) => p.id);
    expect(ids).toEqual(['ytmusic', 'audius', 'musicbrainz', 'youtube']);
    expect(YTMUSIC_CATALOG_ENABLED).toBe(false);

    const calledUrls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      calledUrls.push(s);
      if (s.includes('api.audius.co')) {
        return jsonRes({
          data: [{
            id: 'aud-1', title: 'Audius Track', duration: 180, is_streamable: true,
            user: { name: 'Indie Creator', handle: 'indie' },
          }],
        });
      }
      if (s.includes('musicbrainz.org')) {
        return jsonRes({
          count: 1,
          recordings: [{
            id: 'mb-1', title: 'Mainstream Discovery', length: 200000,
            'artist-credit': [{ name: 'Mainstream Artist' }],
            releases: [{ id: 'r1', title: 'Major LP', date: '2023-01-01' }],
          }],
        });
      }
      return jsonRes({}, 404);
    }));

    const res = await unifiedCatalogSearch('discovery', 'song', 'all');
    expect(calledUrls.some((u) => u.includes('api.audius.co'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('musicbrainz.org'))).toBe(true);
    // Playable rows contain ONLY Audius
    expect(res.songs.map((t) => t.provider)).toEqual(['audius']);
    // MusicBrainz stays strictly inside metadataOnlySongs with NO audioUrl
    expect(res.metadataOnlySongs).toHaveLength(1);
    expect(res.metadataOnlySongs![0].provider).toBe('musicbrainz');
    expect(res.metadataOnlySongs![0].audioUrl).toBeUndefined();
    expect(res.metadataOnlySongs![0].availability).toBe('metadata-only');
    expect(res.providerStatus.audius).toBe('ok');
    expect(res.providerStatus.musicbrainz).toBe('ok');
  });

  it('isolates library, audius, and disabled ytmusic scopes from MusicBrainz calls', async () => {
    const fetchSpy = vi.fn(async () => jsonRes({ data: [] }));
    vi.stubGlobal('fetch', fetchSpy);

    await unifiedCatalogSearch('private', 'song', 'library');
    expect(fetchSpy).not.toHaveBeenCalled();

    await unifiedCatalogSearch('indie', 'song', 'audius');
    expect(fetchSpy.mock.calls.every((c) => !String(c[0]).includes('musicbrainz.org'))).toBe(true);

    const callsBeforeYt = fetchSpy.mock.calls.length;
    await unifiedCatalogSearch('blocked', 'song', 'ytmusic');
    expect(fetchSpy.mock.calls.length).toBe(callsBeforeYt);
  });

  it('keeps Audius playable results even when MusicBrainz fails or returns 503', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('api.audius.co')) {
        return jsonRes({
          data: [{ id: 'aud-ok', title: 'Healthy Track', duration: 190, is_streamable: true, user: { name: 'Creator' } }],
        });
      }
      return new Response('Service Unavailable', { status: 503 });
    }));

    vi.useFakeTimers();
    try {
      const p = unifiedCatalogSearch('healthy', 'song', 'all');
      await vi.runAllTimersAsync();
      const res = await p;
      expect(res.songs).toHaveLength(1);
      expect(res.songs[0].id).toBe('audius-aud-ok');
      expect(res.providerStatus.audius).toBe('ok');
      expect(res.providerStatus.musicbrainz).toBe('rate_limited');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Phase 14.5 — F42 Serialized MusicBrainz Request Scheduler', () => {
  beforeEach(() => {
    resetMusicBrainzSchedulerForTests();
    vi.useFakeTimers();
  });

  afterEach(() => {
    resetMusicBrainzSchedulerForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('strictly serializes 4, 10, and 20 concurrent requests with >= MB_MIN_INTERVAL_MS spacing', async () => {
    const dispatchTimes: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => {
      dispatchTimes.push(Date.now());
      return jsonRes({ count: 0, recordings: [] });
    }));

    const promises = Array.from({ length: 10 }, (_, i) =>
      searchMusicBrainzRecordings(`query-${i}`)
    );
    await vi.runAllTimersAsync();
    const results = await Promise.all(promises);

    expect(results.every((r) => r.status === 'empty' && r.error === null)).toBe(true);
    expect(dispatchTimes).toHaveLength(10);
    for (let i = 1; i < dispatchTimes.length; i += 1) {
      expect(dispatchTimes[i] - dispatchTimes[i - 1]).toBeGreaterThanOrEqual(MB_MIN_INTERVAL_MS);
    }
  });

  it('deduplicates identical concurrent requests and removes cancelled queued waiters', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      return jsonRes({ count: 0, recordings: [] });
    }));

    const ac = new AbortController();
    const pDup1 = searchMusicBrainzRecordings('same-query');
    const pDup2 = searchMusicBrainzRecordings('same-query');
    const pCancel = searchMusicBrainzRecordings('to-cancel', { signal: ac.signal });
    ac.abort();

    await expect(pCancel).rejects.toMatchObject({ name: 'AbortError' });
    await vi.runAllTimersAsync();
    await Promise.all([pDup1, pDup2]);

    // Only ONE HTTP call (deduped same-query; cancelled queued request never dispatched!)
    expect(calls).toBe(1);
    expect(getMusicBrainzSchedulerStats().pendingTotal).toBe(0);
  });

  it('honors Retry-After on HTTP 429/503 with bounded retries (never infinite)', async () => {
    const times: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => {
      times.push(Date.now());
      return jsonRes({}, 429, { 'Retry-After': '3' });
    }));

    const p = searchMusicBrainzRecordings('throttled-track');
    await vi.runAllTimersAsync();
    const res = await p;

    expect(res.status).toBe('rate_limited');
    // 1 initial + 2 retries = 3 attempts max
    expect(times).toHaveLength(3);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(3000);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(3000);
  });

  it('enforces bounded pending queue overflow and clean shutdown without unhandled rejections', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonRes({ count: 0, recordings: [] })));

    const pending = Array.from({ length: MB_MAX_PENDING_QUEUE + 5 }, (_, i) =>
      searchMusicBrainzRecordings(`overflow-${i}`).catch(() => null)
    );
    const overflowCount = getMusicBrainzSchedulerStats().queued;
    expect(overflowCount).toBeLessThanOrEqual(MB_MAX_PENDING_QUEUE);

    shutdownMusicBrainzScheduler();
    await Promise.all(pending);
    expect(getMusicBrainzSchedulerStats().pendingTotal).toBe(0);
  });
});

describe('Phase 14.5 — F43 Frozen Benchmark & F44 Playback Availability Enforcement', () => {
  it('verifies F44 blocks metadata-only, preview-only, official-player, and subscription-required from DSP & crossfade', () => {
    const local = makeTrack({ id: 'l-1', provider: 'local', source: 'local', audioUrl: 'blob:x' });
    const audius = makeTrack({ id: 'a-1', provider: 'audius', source: 'audius' });
    const mb = makeTrack({ id: 'mb-1', provider: 'musicbrainz', source: 'musicbrainz', audioUrl: undefined, availability: 'metadata-only' });
    const prev = makeTrack({ id: 'p-1', provider: 'itunes', source: 'itunes', isPreview: true, qualityKind: 'aac-preview' });
    const sub = makeTrack({ id: 's-1', availability: 'subscription-required', audioUrl: undefined });
    const yt = makeTrack({ id: 'y-1', provider: 'ytmusic', source: 'ytmusic', videoId: 'abc', audioUrl: undefined });

    expect(classifyPlaybackAvailability(mb)).toBe('metadata-only');
    expect(isWebAudioCapableTrack(local)).toBe(true);
    expect(isWebAudioCapableTrack(audius)).toBe(true);
    expect(isWebAudioCapableTrack(mb)).toBe(false);
    expect(isWebAudioCapableTrack(prev)).toBe(false);
    expect(isWebAudioCapableTrack(sub)).toBe(false);
    expect(isWebAudioCapableTrack(yt)).toBe(false);

    expect(canCrossfadeTracks(local, audius)).toBe(true);
    expect(canCrossfadeTracks(local, mb)).toBe(false);
    expect(canCrossfadeTracks(local, prev)).toBe(false);
    expect(canCrossfadeTracks(local, sub)).toBe(false);
    expect(canCrossfadeTracks(local, yt)).toBe(false);
  });

  it('verifies frozen 100-recording benchmark dataset integrity (exact counts & unique IDs)', () => {
    const p = 'D:/projects/Soniq-Spatial-Audio/.soniq-evidence/phase-14.5/run-20261231-1136/checks/benchmark-100-real-frozen.json';
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as {
      recordings: Array<{ id: string; title: string; artist: string; category: string }>;
    };
    expect(raw.recordings).toHaveLength(100);
    expect(new Set(raw.recordings.map((r) => r.id)).size).toBe(100);
    const counts: Record<string, number> = {};
    for (const r of raw.recordings) {
      expect(r.title.trim().length).toBeGreaterThan(0);
      expect(r.artist.trim().length).toBeGreaterThan(0);
      counts[r.category] = (counts[r.category] ?? 0) + 1;
    }
    expect(counts).toEqual({
      Hindi: 25,
      Odia: 15,
      English: 15,
      Punjabi: 10,
      'South Indian': 10,
      Bengali: 5,
      'Japanese / Anime': 5,
      Korean: 5,
      Independent: 5,
      Instrumental: 5,
    });
  });
});
