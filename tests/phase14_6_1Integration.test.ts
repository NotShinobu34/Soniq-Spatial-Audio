import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Track } from '../src/types/soniq';
import {
  getRegisteredSearchProviders,
  officialYouTubeSearchProvider,
  YTMUSIC_CATALOG_ENABLED,
} from '../src/lib/searchProviders';
import {
  clearOfficialYouTubeClientCache,
  mapOfficialYouTubeVideoToTrack,
} from '../src/lib/youtubeOfficialProvider';
import {
  OFFICIAL_YOUTUBE_EMBED_ENABLED,
  YOUTUBE_EMBED_RELEASE_ALLOWED,
  YOUTUBE_EMBED_DISABLED_MESSAGE,
  YOUTUBE_VIEWPORT_TOO_SMALL_MESSAGE,
  YouTubePlayerBridge,
} from '../src/lib/youtubePlayer';
import {
  canCrossfadeTracks,
  isWebAudioCapableTrack,
} from '../src/lib/audioCapabilities';
import {
  getActivePlaybackTimeSec,
  resolveRecoveryTimeSec,
} from '../src/lib/playbackClock';
import {
  getYouTubeQuotaStats,
  handleYouTubeConfigStatusRequest,
  handleYouTubeSearchRequest,
  resetYouTubeBackendStateForTests,
} from '../server/youtubeDataApiBackend';
import { YTMUSIC_CATALOG_AUTHORIZED } from '../server/ytMusicBackend';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'youtube-abc123456',
    provider: 'youtube',
    providerTrackId: 'abc123456',
    videoId: 'abc123456',
    title: 'Synthetic Official Test Track',
    artist: 'Synthetic Official Channel',
    album: 'YouTube',
    genre: 'YouTube Video',
    moodLabel: 'YouTube · Official Player',
    bpm: 0,
    durationSec: 210,
    bitrate: 'YOUTUBE EMBED',
    qualityKind: 'yt-embed',
    isPreview: false,
    isDemo: false,
    availability: 'official-player',
    spatialProfile: 'Official YouTube Player (No Custom DSP)',
    accentHex: '#EF4444',
    secondaryHex: '#991B1B',
    coverGradient: 'linear-gradient(135deg, #450a0a 0%, #991b1b 100%)',
    permalinkUrl: 'https://www.youtube.com/watch?v=abc123456',
    source: 'youtube',
    keySignature: 'Unknown',
    moodAffinity: {
      'deep-focus': 0,
      'kinetic-drive': 0,
      'analog-warmth': 0,
      'spatial-drift': 0,
    },
    lyrics: [],
    ...overrides,
  };
}

describe('Phase 14.6.1 — Official YouTube Integration, Quota & Legacy Isolation', () => {
  const originalEnabled = process.env.YOUTUBE_DATA_API_ENABLED;
  const originalKey = process.env.YOUTUBE_DATA_API_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetYouTubeBackendStateForTests();
    clearOfficialYouTubeClientCache();
  });

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.YOUTUBE_DATA_API_ENABLED;
    else process.env.YOUTUBE_DATA_API_ENABLED = originalEnabled;
    if (originalKey === undefined) delete process.env.YOUTUBE_DATA_API_KEY;
    else process.env.YOUTUBE_DATA_API_KEY = originalKey;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('keeps all legacy undocumented YouTube Music guards permanently false', () => {
    expect(YTMUSIC_CATALOG_AUTHORIZED).toBe(false);
    expect(YTMUSIC_CATALOG_ENABLED).toBe(false);
    expect(YOUTUBE_EMBED_RELEASE_ALLOWED).toBe(false);
    expect(OFFICIAL_YOUTUBE_EMBED_ENABLED).toBe(true);
  });

  it('loads only server-side YOUTUBE_DATA_API_ prefix in vite.config.ts without touching VITE_*', () => {
    const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain("loadEnv(mode, process.cwd(), ['YOUTUBE_DATA_API_'])");
    expect(viteCfg).toContain('if (!process.env[k]');
    expect(viteCfg).not.toContain('VITE_YOUTUBE_DATA_API_KEY');
    expect(viteCfg).toContain('configurePreviewServer');
  });

  it('registers officialYouTubeSearchProvider in production provider registry', () => {
    const ids = getRegisteredSearchProviders().map((p) => p.id);
    expect(ids).toContain('youtube');
    expect(ids).toContain('audius');
    expect(ids).toContain('musicbrainz');
    expect(ids).toContain('ytmusic');
  });

  it('never fires YouTube requests from autocomplete suggest() (quota safety)', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    const res = await officialYouTubeSearchProvider.suggest('synthetic query', 'IN');
    expect(res.queries).toEqual([]);
    expect(res.entities).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('routes officialYouTubeSearchProvider.search() through /api/youtube/search without inventing audioUrl', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          provider: 'youtube',
          status: 'ok',
          query: 'synthetic song',
          type: 'video',
          videos: [
            {
              videoId: 'synVid00001',
              title: 'Synthetic Song Official',
              channelTitle: 'Synthetic Label',
              channelId: 'ch001',
              publishedAt: '2026-01-01T00:00:00Z',
              durationSec: 205,
              embeddable: true,
              regionBlockedInRequested: false,
              watchUrl: 'https://www.youtube.com/watch?v=synVid00001',
              attribution: 'YouTube',
            },
          ],
          channels: [],
          playlists: [],
          nextPageToken: 'NEXT_TOK_1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const res = await officialYouTubeSearchProvider.search({
      query: 'synthetic song',
      type: 'song',
      region: 'IN',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain('/api/youtube/search?');
    expect(calledUrl).toContain('musicOnly=true');
    expect(res.songs).toEqual([]);
    expect(res.videos).toHaveLength(1);
    expect(res.videos[0].provider).toBe('youtube');
    expect(res.videos[0].audioUrl).toBeUndefined();
    expect(res.videos[0].availability).toBe('official-player');
    expect(res.nextCursor).toBe('NEXT_TOK_1');
  });

  it('wires explicit-submit YouTube search in SearchView.tsx without keystroke auto-queries', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/player/SearchView.tsx'),
      'utf8'
    );
    expect(src).toContain('fetchOfficialYouTubeConfigStatus');
    expect(src).toContain('searchOfficialYouTube');
    expect(src).toContain('submittedYtQuery');
    expect(src).toContain('submitOfficialYouTubeSearch');
    // YouTube provider must be recognized in source label and saved-library checks
    expect(src).toContain("track.provider === 'youtube'");
  });

  it('maps embed-blocked YouTube items as unavailable without fabricating streams', () => {
    const blocked = mapOfficialYouTubeVideoToTrack({
      videoId: 'blkVid00001',
      title: 'Blocked Upload',
      channelTitle: 'Channel',
      channelId: 'ch002',
      publishedAt: '2026-01-01T00:00:00Z',
      embeddable: false,
      regionBlockedInRequested: false,
      watchUrl: 'https://www.youtube.com/watch?v=blkVid00001',
      attribution: 'YouTube',
    });
    expect(blocked.availability).toBe('unavailable');
    expect(blocked.audioUrl).toBeUndefined();
  });

  it('blocks legacy ytmusic embeds while permitting official youtube only with >=200x200 viewport', async () => {
    const bridge = new YouTubePlayerBridge();
    const emitted: Array<{ state: string; errorMessage: string | null }> = [];
    bridge.setOnStateChange((snap) =>
      emitted.push({ state: snap.state, errorMessage: snap.errorMessage })
    );

    // Attach compliant 320x200 container
    bridge.attachContainer({
      getBoundingClientRect: () => ({ width: 320, height: 200 } as DOMRect),
    } as HTMLElement);

    // Legacy ytmusic MUST stay blocked even with compliant container
    await bridge.loadTrack(makeTrack({ id: 'ytm-1', provider: 'ytmusic', source: 'ytmusic' }));
    expect(emitted[emitted.length - 1].state).toBe('error');
    expect(emitted[emitted.length - 1].errorMessage).toBe(YOUTUBE_EMBED_DISABLED_MESSAGE);

    // Official youtube MUST be blocked when viewport is < 200x200
    bridge.attachContainer({
      getBoundingClientRect: () => ({ width: 199, height: 150 } as DOMRect),
    } as HTMLElement);
    await bridge.loadTrack(makeTrack({ id: 'youtube-small', provider: 'youtube', source: 'youtube' }));
    expect(emitted[emitted.length - 1].state).toBe('error');
    expect(emitted[emitted.length - 1].errorMessage).toBe(YOUTUBE_VIEWPORT_TOO_SMALL_MESSAGE);
    bridge.dispose();
  });

  it('excludes official youtube tracks from Web Audio EQ, spatial DSP, and crossfade', () => {
    const ytTrack = makeTrack();
    const localTrack = makeTrack({
      id: 'local-1',
      provider: 'local',
      source: 'local',
      availability: 'full-playable',
      audioUrl: 'blob:http://localhost/audio',
    });
    expect(isWebAudioCapableTrack(ytTrack)).toBe(false);
    expect(isWebAudioCapableTrack(localTrack)).toBe(true);
    expect(canCrossfadeTracks(localTrack, ytTrack)).toBe(false);
    expect(canCrossfadeTracks(ytTrack, localTrack)).toBe(false);
  });

  it('tracks playback clock & recovery time for provider === youtube identically to ytmusic', () => {
    const ytTrack = makeTrack({ id: 'youtube-clk' });
    expect(getActivePlaybackTimeSec(ytTrack, 42.5)).toBe(42.5);
    expect(resolveRecoveryTimeSec(ytTrack, 19.25)).toBe(19.25);
  });

  it('uses Pacific Time daily search limit (100/day), caches repeats, and never leaks credentials', async () => {
    const fakeKey = 'FAKE_TEST_KEY_9876543210_SECRET';
    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    process.env.YOUTUBE_DATA_API_KEY = fakeKey;

    const statusRes = handleYouTubeConfigStatusRequest();
    const statusText = await statusRes.text();
    const statusJson = JSON.parse(statusText) as {
      state: string;
      configured: boolean;
      legacyYtMusicDisabled: boolean;
      quota: { dayPacific: string; dailySearchLimit: number; remainingSearchCalls: number };
    };

    expect(statusRes.status).toBe(200);
    expect(statusJson.state).toBe('configured');
    expect(statusJson.configured).toBe(true);
    expect(statusJson.legacyYtMusicDisabled).toBe(true);
    expect(statusJson.quota.dayPacific).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(statusJson.quota.dailySearchLimit).toBe(100);
    expect(statusJson.quota.remainingSearchCalls).toBe(100);
    expect(statusText).not.toContain(fakeKey);

    let googleCalls = 0;
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      const u = String(input);
      googleCalls += 1;
      if (u.includes('/search?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: { videoId: 'synQuota001' },
                snippet: {
                  title: 'Quota Test Video',
                  channelTitle: 'Quota Channel',
                  channelId: 'chQ',
                  publishedAt: '2026-01-01T00:00:00Z',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'synQuota001',
              contentDetails: { duration: 'PT3M15S' },
              status: { embeddable: true },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const first = await handleYouTubeSearchRequest(
      new URL('http://localhost/api/youtube/search?q=quota+test&type=video&gl=IN')
    );
    const firstText = await first.text();
    expect(first.status).toBe(200);
    expect(firstText).not.toContain(fakeKey);
    expect(googleCalls).toBe(2); // 1 search + 1 batched videos.list

    const q1 = getYouTubeQuotaStats();
    expect(q1.searchCalls).toBe(1);
    expect(q1.metadataCalls).toBe(1);
    expect(q1.remainingSearchCalls).toBe(99);
    expect(q1.unitsUsed).toBe(101);

    // Repeat identical query -> served from bounded cache (0 extra upstream calls)
    const second = await handleYouTubeSearchRequest(
      new URL('http://localhost/api/youtube/search?q=quota+test&type=video&gl=IN')
    );
    const secondJson = (await second.json()) as { cached?: boolean };
    expect(secondJson.cached).toBe(true);
    expect(googleCalls).toBe(2);
    expect(getYouTubeQuotaStats().searchCalls).toBe(1);
  });

  it('enforces the 100/day search.list limit locally before dispatching upstream requests', async () => {
    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    process.env.YOUTUBE_DATA_API_KEY = 'FAKE_CAP_KEY_123456789';

    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    for (let i = 0; i < 100; i += 1) {
      const res = await handleYouTubeSearchRequest(
        new URL(`http://localhost/api/youtube/search?q=cap+query+${i}&type=video&gl=IN`)
      );
      expect(res.status).toBe(200);
    }
    expect(calls).toBe(100);
    expect(getYouTubeQuotaStats().remainingSearchCalls).toBe(0);

    // 101st search MUST be blocked locally without calling Google API
    const blocked = await handleYouTubeSearchRequest(
      new URL('http://localhost/api/youtube/search?q=cap+query+101&type=video&gl=IN')
    );
    expect(blocked.status).toBe(429);
    const blockedJson = (await blocked.json()) as { status: string };
    expect(blockedJson.status).toBe('quota_exhausted');
    expect(calls).toBe(100);
  });
});
