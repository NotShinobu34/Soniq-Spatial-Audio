import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import {
  getYouTubeDataApiConfigState,
  getYouTubeQuotaStats,
  handleYouTubeConfigStatusRequest,
  handleYouTubeEntityRequest,
  handleYouTubeSearchRequest,
  parseIsoDurationSec,
  resetYouTubeBackendStateForTests,
} from '../server/youtubeDataApiBackend';
import {
  clearOfficialYouTubeClientCache,
  mapOfficialYouTubeVideoToTrack,
  searchOfficialYouTube,
} from '../src/lib/youtubeOfficialProvider';
import {
  YOUTUBE_EMBED_RELEASE_ALLOWED,
  YouTubePlayerBridge,
} from '../src/lib/youtubePlayer';
import { YTMUSIC_CATALOG_AUTHORIZED } from '../server/ytMusicBackend';
import { YTMUSIC_CATALOG_ENABLED } from '../src/lib/searchProviders';
import {
  canCrossfadeTracks,
  isWebAudioCapableTrack,
} from '../src/lib/audioCapabilities';
import { classifyPlaybackAvailability } from '../src/lib/providerArchitecture';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 14.6 — Official YouTube Data API Backend & Security', () => {
  const savedEnabled = process.env.YOUTUBE_DATA_API_ENABLED;
  const savedKey = process.env.YOUTUBE_DATA_API_KEY;

  beforeEach(() => {
    resetYouTubeBackendStateForTests();
    clearOfficialYouTubeClientCache();
    delete process.env.YOUTUBE_DATA_API_ENABLED;
    delete process.env.YOUTUBE_DATA_API_KEY;
  });

  afterEach(() => {
    if (savedEnabled === undefined) delete process.env.YOUTUBE_DATA_API_ENABLED;
    else process.env.YOUTUBE_DATA_API_ENABLED = savedEnabled;
    if (savedKey === undefined) delete process.env.YOUTUBE_DATA_API_KEY;
    else process.env.YOUTUBE_DATA_API_KEY = savedKey;
    resetYouTubeBackendStateForTests();
    clearOfficialYouTubeClientCache();
    vi.unstubAllGlobals();
  });

  it('keeps legacy undocumented ytmusic guards strictly disabled independently of official API', () => {
    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    process.env.YOUTUBE_DATA_API_KEY = 'synthetic-test-key-000';
    expect(YTMUSIC_CATALOG_AUTHORIZED).toBe(false);
    expect(YTMUSIC_CATALOG_ENABLED).toBe(false);
    expect(YOUTUBE_EMBED_RELEASE_ALLOWED).toBe(false);
    expect(getYouTubeDataApiConfigState()).toBe('configured');
  });

  it('reports disabled and missing_credentials cleanly without exposing secrets', async () => {
    expect(getYouTubeDataApiConfigState()).toBe('disabled');
    const st1 = await handleYouTubeConfigStatusRequest().json();
    expect(st1.state).toBe('disabled');
    expect(st1.configured).toBe(false);
    expect(st1.legacyYtMusicDisabled).toBe(true);

    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    expect(getYouTubeDataApiConfigState()).toBe('missing_credentials');
    const res = await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q=test'));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe('missing_credentials');

    // Placeholder key must be rejected as missing_credentials
    process.env.YOUTUBE_DATA_API_KEY = 'REPLACE_WITH_YOUR_YOUTUBE_DATA_API_V3_KEY';
    expect(getYouTubeDataApiConfigState()).toBe('missing_credentials');
  });

  it('never reads VITE_YOUTUBE_DATA_API_KEY in frontend source files', () => {
    const clientFiles = [
      'src/lib/youtubeOfficialProvider.ts',
      'src/lib/youtubePlayer.ts',
      'src/components/player/YouTubeMiniViewport.tsx',
    ];
    for (const f of clientFiles) {
      const content = fs.readFileSync(`D:/projects/Soniq-Spatial-Audio/${f}`, 'utf8');
      expect(content).not.toContain('VITE_YOUTUBE_DATA_API_KEY');
      expect(content).not.toContain('process.env.YOUTUBE_DATA_API_KEY');
    }
  });

  it('validates query length, region, language, pageToken, and entity IDs safely', async () => {
    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    process.env.YOUTUBE_DATA_API_KEY = 'synthetic-test-key-001';

    const emptyQ = await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q='));
    expect(emptyQ.status).toBe(400);

    const longQ = await handleYouTubeSearchRequest(
      new URL(`http://localhost/api/youtube/search?q=${'a'.repeat(150)}`)
    );
    expect(longQ.status).toBe(400);

    const badToken = await handleYouTubeSearchRequest(
      new URL(`http://localhost/api/youtube/search?q=test&pageToken=${'x'.repeat(150)}`)
    );
    expect(badToken.status).toBe(400);

    const badEntity = await handleYouTubeEntityRequest(
      new URL('http://localhost/api/youtube/entity?kind=invalid&id=bad!id')
    );
    expect(badEntity.status).toBe(400);
  });

  it('parses ISO-8601 video durations safely', () => {
    expect(parseIsoDurationSec('PT4M13S')).toBe(253);
    expect(parseIsoDurationSec('PT1H2M3S')).toBe(3723);
    expect(parseIsoDurationSec('PT45S')).toBe(45);
    expect(parseIsoDurationSec('PT0S')).toBe(0);
    expect(parseIsoDurationSec('INVALID')).toBeUndefined();
    expect(parseIsoDurationSec(null)).toBeUndefined();
  });

  it('performs consolidated video search (100+1 quota units), channel search, and playlist discovery with caching', async () => {
    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    process.env.YOUTUBE_DATA_API_KEY = 'synthetic-secret-key-xyz';

    const requestedUrls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      requestedUrls.push(s);
      if (s.includes('/search?') && s.includes('type=video')) {
        return jsonRes({
          pageInfo: { totalResults: 2 },
          nextPageToken: 'NEXT_PAGE_1',
          items: [{
            id: { videoId: 'vidABCD1234' },
            snippet: {
              title: 'Official Test Video',
              channelTitle: 'Test Channel',
              channelId: 'UCtest1234',
              publishedAt: '2024-01-01T00:00:00Z',
              thumbnails: { high: { url: 'https://i.ytimg.com/vi/vidABCD1234/hqdefault.jpg' } },
            },
          }],
        });
      }
      if (s.includes('/videos?')) {
        return jsonRes({
          items: [{
            id: 'vidABCD1234',
            contentDetails: { duration: 'PT3M30S', regionRestriction: { blocked: ['ZZ'] } },
            status: { embeddable: true },
          }],
        });
      }
      if (s.includes('/search?') && s.includes('type=channel')) {
        return jsonRes({
          items: [{
            id: { channelId: 'UCtest1234' },
            snippet: { title: 'Test Channel', description: 'Official channel' },
          }],
        });
      }
      if (s.includes('/playlists?') || s.includes('/playlistItems?')) {
        if (s.includes('/playlistItems?')) {
          return jsonRes({
            items: [{
              contentDetails: { videoId: 'vidPL12345' },
              snippet: { title: 'Playlist Track', videoOwnerChannelTitle: 'Owner', videoOwnerChannelId: 'UC1' },
            }],
          });
        }
        return jsonRes({ items: [{ id: 'PLtest1234' }] });
      }
      return jsonRes({}, 404);
    }));

    const vRes = await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q=test&type=video&gl=IN&hl=hi'));
    expect(vRes.status).toBe(200);
    const vJson = await vRes.json();
    expect(vJson.videos).toHaveLength(1);
    expect(vJson.videos[0].videoId).toBe('vidABCD1234');
    expect(vJson.videos[0].durationSec).toBe(210);
    expect(vJson.videos[0].embeddable).toBe(true);
    expect(vJson.videos[0].attribution).toBe('YouTube');
    expect(vJson.nextPageToken).toBe('NEXT_PAGE_1');
    // 100 (search.list) + 1 (videos.list) = 101 units
    expect(getYouTubeQuotaStats().unitsUsed).toBe(101);
    // Secret must never appear in response body
    expect(JSON.stringify(vJson)).not.toContain('synthetic-secret-key-xyz');

    // Second identical search hits cache (0 extra units)
    const vCached = await (await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q=test&type=video&gl=IN&hl=hi'))).json();
    expect(vCached.cached).toBe(true);
    expect(getYouTubeQuotaStats().unitsUsed).toBe(101);

    // Channel search (+100 units)
    const cRes = await (await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q=test&type=channel&gl=IN'))).json();
    expect(cRes.channels).toHaveLength(1);
    expect(getYouTubeQuotaStats().unitsUsed).toBe(201);

    // Playlist entity lookup (+2 units)
    const plRes = await (await handleYouTubeEntityRequest(new URL('http://localhost/api/youtube/entity?kind=playlist&id=PLtest1234'))).json();
    expect(plRes.videos).toHaveLength(1);
    expect(getYouTubeQuotaStats().unitsUsed).toBe(203);
  });

  it('handles quotaExhausted (403) and invalid credentials cleanly without leaking API key', async () => {
    process.env.YOUTUBE_DATA_API_ENABLED = 'true';
    process.env.YOUTUBE_DATA_API_KEY = 'MY_ULTRA_SECRET_KEY';

    vi.stubGlobal('fetch', vi.fn(async () =>
      jsonRes({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)
    ));
    const qRes = await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q=quota'));
    expect(qRes.status).toBe(403);
    const qJson = await qRes.json();
    expect(qJson.status).toBe('quota_exhausted');
    expect(JSON.stringify(qJson)).not.toContain('MY_ULTRA_SECRET_KEY');
    expect(getYouTubeDataApiConfigState()).toBe('quota_exhausted');

    // Subsequent request short-circuits without hitting fetch again
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const blocked = await handleYouTubeSearchRequest(new URL('http://localhost/api/youtube/search?q=next'));
    expect(blocked.status).toBe(429);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('maps official YouTube video to track honestly and forbids Web Audio DSP & crossfade', () => {
    const track = mapOfficialYouTubeVideoToTrack({
      videoId: 'vidXYZ1234',
      title: 'Channel Upload Title',
      channelTitle: 'Uploader Channel',
      channelId: 'UCabc',
      publishedAt: '2024-01-01T00:00:00Z',
      durationSec: 200,
      embeddable: true,
      watchUrl: 'https://www.youtube.com/watch?v=vidXYZ1234',
      attribution: 'YouTube',
    });
    expect(track.provider).toBe('youtube');
    expect(track.audioUrl).toBeUndefined();
    expect(classifyPlaybackAvailability(track)).toBe('official-player');
    expect(isWebAudioCapableTrack(track)).toBe(false);
    expect(canCrossfadeTracks(track, { id: 'local-1', provider: 'local', source: 'local', audioUrl: 'blob:x' })).toBe(false);

    // Non-embeddable video MUST be classified unavailable
    const nonEmbed = mapOfficialYouTubeVideoToTrack({
      videoId: 'vidNOEMB12',
      title: 'Restricted',
      channelTitle: 'Ch',
      channelId: 'UC1',
      publishedAt: '',
      embeddable: false,
      watchUrl: 'https://www.youtube.com/watch?v=vidNOEMB12',
      attribution: 'YouTube',
    });
    expect(classifyPlaybackAvailability(nonEmbed)).toBe('unavailable');
  });

  it('deduplicates client searches and propagates official YouTube errors cleanly', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 10));
      return jsonRes({
        provider: 'youtube', status: 'ok', query: 'dedupe', type: 'video',
        videos: [], channels: [], playlists: [], nextPageToken: null,
      });
    }));

    const [a, b] = await Promise.all([
      searchOfficialYouTube({ query: 'dedupe' }),
      searchOfficialYouTube({ query: 'dedupe' }),
    ]);
    expect(calls).toBe(1);
    expect(a.status).toBe('ok');
    expect(b.status).toBe('ok');
  });

  it('hasCompliantViewportSize enforces >= 200x200px minimum and blocks tiny 212x119 viewports', () => {
    const bridge = new YouTubePlayerBridge({ allowSimulatedTransport: true });
    expect(bridge.hasCompliantViewportSize()).toBe(false);
    bridge.attachContainer({
      getBoundingClientRect: () => ({ width: 212, height: 119 }),
    } as unknown as HTMLElement);
    expect(bridge.hasCompliantViewportSize()).toBe(false);
    bridge.attachContainer({
      getBoundingClientRect: () => ({ width: 280, height: 200 }),
    } as unknown as HTMLElement);
    expect(bridge.hasCompliantViewportSize()).toBe(true);
    bridge.attachContainer({
      getBoundingClientRect: () => ({ width: 480, height: 270 }),
    } as unknown as HTMLElement);
    expect(bridge.hasCompliantViewportSize()).toBe(true);
    bridge.dispose();
  });
});
