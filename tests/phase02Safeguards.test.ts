import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyTrackProvenance,
  isExternalArtworkAllowed,
  isExternalEnrichmentAllowed,
} from '../src/lib/trackPrivacy';
import {
  clearLyricsCacheForTrack,
  buildLyricsCacheKey,
  fetchSyncedLyrics,
} from '../src/lib/lyricsService';
import { extractDominantAccent } from '../src/lib/colorExtractor';
import {
  browseYtMusicEntity,
  fetchYtMusicSuggestions,
  handleMusicEntityRequest,
  handleMusicSearchRequest,
  handleMusicSuggestionsRequest,
  searchYtMusicCatalog,
  YTMUSIC_CATALOG_AUTHORIZED,
  YTMUSIC_CATALOG_DISABLED_CODE,
} from '../server/ytMusicBackend';
import {
  fetchUnifiedSuggestions,
  unifiedCatalogSearch,
  YTMUSIC_CATALOG_ENABLED,
  ytMusicSearchProvider,
} from '../src/lib/searchProviders';
import {
  YOUTUBE_EMBED_RELEASE_ALLOWED,
  YouTubePlayerBridge,
} from '../src/lib/youtubePlayer';
import type { Track } from '../src/types/soniq';

describe('F04 — local media privacy & provenance guards', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('classifies local, conflicting, legacy, demo, unclassified, and remote tracks conservatively', () => {
    expect(classifyTrackProvenance({ id: 'local-abc', source: 'local', provider: 'local' })).toBe('local');
    expect(classifyTrackProvenance({ id: 'local-legacy-1' })).toBe('local');
    expect(classifyTrackProvenance({ id: 'audius-1', provider: 'audius', source: 'audius', audioUrl: 'blob:http://127.0.0.1/x' })).toBe('local');
    expect(classifyTrackProvenance({ id: 'file-url', provider: 'audius', audioUrl: 'file:///C:/Music/private.flac' })).toBe('local');
    // Conflicting markers err toward local
    expect(classifyTrackProvenance({ id: 'local-mix', provider: 'audius', source: 'ytmusic' })).toBe('local');
    expect(classifyTrackProvenance({ id: 'demo-1', provider: 'demo', isDemo: true })).toBe('unclassified');
    expect(classifyTrackProvenance({ id: 'mystery-1' })).toBe('unclassified');
    // Established remote track is eligible
    expect(classifyTrackProvenance({ id: 'audius-ok', provider: 'audius', source: 'audius' })).toBe('remote-eligible');
    expect(isExternalEnrichmentAllowed({ id: 'audius-ok', provider: 'audius' })).toBe(true);
    expect(isExternalEnrichmentAllowed({ id: 'local-1', provider: 'audius' })).toBe(false);
    expect(isExternalArtworkAllowed({ id: 'local-1', source: 'local' }, 'https://example.test/art.jpg')).toBe(false);
    expect(isExternalArtworkAllowed({ id: 'local-1', source: 'local' }, 'blob:http://127.0.0.1/cover')).toBe(true);
    expect(isExternalArtworkAllowed({ id: 'audius-ok', provider: 'audius' }, 'https://example.test/art.jpg')).toBe(true);
  });

  it('blocks all remote lyrics calls for local/legacy/Hindi/conflicting tracks even with bypassCache=true', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const cases = [
      { trackId: 'local-1', title: 'SecretLeakMarker991', artist: 'PrivateFictionalArtist', source: 'local' as const, provider: 'local' as const },
      { trackId: 'local-2', title: 'नमूना ट्रैक', artist: 'गोपनीय कलाकार', audioUrl: 'blob:http://127.0.0.1/h' },
      { trackId: 'conflict-1', title: 'Private Title', artist: 'Private Artist', provider: 'audius' as const, audioUrl: 'file:///private.wav' },
      { trackId: 'unclassified-1', title: 'Unknown Track', artist: 'Unknown Artist' },
    ];

    for (const c of cases) {
      const res = await fetchSyncedLyrics({ ...c, bypassCache: true });
      expect(res).toEqual({ lines: [], source: 'none', status: 'empty' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows eligible synthetic remote tracks to reach mocked lyrics provider (positive control)', async () => {
    const key = buildLyricsCacheKey({ trackId: 'audius-pos1', title: 'Online Track', artist: 'Fixture Artist' });
    clearLyricsCacheForTrack(key);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ instrumental: false, syncedLyrics: '[00:01.00] Online fixture line' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchSyncedLyrics({
      trackId: 'audius-pos1',
      title: 'Online Track',
      artist: 'Fixture Artist',
      provider: 'audius',
      source: 'audius',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe('ready');
    expect(res.source).toBe('lrclib-synced');
  });

  it('never loads external artwork image when allowExternal=false', async () => {
    const imageCtor = vi.fn();
    vi.stubGlobal('window', {});
    vi.stubGlobal('Image', imageCtor);

    const res = await extractDominantAccent('https://example.test/leak.jpg', '#111111', '#222222', false);
    expect(res).toEqual({ primaryHex: '#111111', secondaryHex: '#222222' });
    expect(imageCtor).not.toHaveBeenCalled();
  });
});

describe('F02 — YouTube Music catalog disabled on server and client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps server authorization constant false and blocks all 3 direct exports without upstream calls', async () => {
    expect(YTMUSIC_CATALOG_AUTHORIZED).toBe(false);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const sug = await fetchYtMusicSuggestions('PrivateQuery999', 'IN');
    const srch = await searchYtMusicCatalog('PrivateQuery999', 'all', 'ytc_cached', 'IN');
    const ent = await browseYtMusicEntity('album', 'MPRE_SECRET', 'IN');

    expect(sug.queries).toEqual([]);
    expect(sug.error).toContain('disabled');
    expect(srch.songs).toEqual([]);
    expect(srch.providerStatus.ytmusic).toBe('error');
    expect(srch.query).toBe(''); // no query echo
    expect(ent.tracks).toEqual([]);
    expect(ent.id).toBe(''); // no id echo
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('blocks all 3 HTTP handlers with 503, no-store, stable code, and zero query echo', async () => {
    const routes = [
      handleMusicSuggestionsRequest(new URL('http://127.0.0.1/api/music/suggestions?q=SecretMarker99&authorized=true')),
      handleMusicSearchRequest(new URL('http://127.0.0.1/api/music/search?q=SecretMarker99&type=song&cursor=c1')),
      handleMusicEntityRequest(new URL('http://127.0.0.1/api/music/entity?kind=album&id=MPRE_SECRET')),
    ];
    for (const p of routes) {
      const res = await p;
      expect(res.status).toBe(503);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      const bodyText = await res.text();
      expect(bodyText).not.toContain('SecretMarker99');
      expect(bodyText).not.toContain('MPRE_SECRET');
      const json = JSON.parse(bodyText);
      expect(json.code).toBe(YTMUSIC_CATALOG_DISABLED_CODE);
    }
  });

  it('blocks client YT Music requests and never forwards ytmusic-only scope to Audius', async () => {
    expect(YTMUSIC_CATALOG_ENABLED).toBe(false);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const s1 = await ytMusicSearchProvider.suggest('q1', 'US');
    const s2 = await ytMusicSearchProvider.search({ query: 'q1', type: 'all', region: 'US' });
    const s3 = await ytMusicSearchProvider.browseEntity!('artist', 'UC123', 'US');
    const u1 = await fetchUnifiedSuggestions('ytonly', 'ytmusic');
    const u2 = await unifiedCatalogSearch('ytonly', 'all', 'ytmusic');
    const u3 = await unifiedCatalogSearch('q', 'all', 'audius', 'cursor-1');

    expect(s1.error).toContain('disabled');
    expect(s2.providerStatus.ytmusic).toBe('error');
    expect(s3.error).toContain('disabled');
    expect(u1.provider).toBe('ytmusic');
    expect(u2.providerStatus.audius).toBe('skipped');
    expect(u3.songs).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('continues serving allowed Audius catalog in all scope (positive control)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'aud-allowed-1',
              title: 'Permitted Open Song',
              genre: 'Ambient',
              duration: 180,
              is_streamable: true,
              user: { name: 'Open Artist' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await unifiedCatalogSearch('Permitted Open Song', 'all', 'all');
    expect(res.songs).toHaveLength(1);
    expect(res.songs[0].provider).toBe('audius');
    expect(res.providerStatus.ytmusic).toBe('skipped');
    expect(res.providerStatus.audius).toBe('ok');
    expect(fetchMock.mock.calls.every((c) => !String(c[0]).includes('/api/music/'))).toBe(true);
  });
});

describe('F03 — YouTube embed release containment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps embedded playback disabled before script injection or player construction', async () => {
    expect(YOUTUBE_EMBED_RELEASE_ALLOWED).toBe(false);
    const appendChild = vi.fn();
    vi.stubGlobal('document', {
      createElement: vi.fn(),
      querySelector: vi.fn(() => null),
      head: { appendChild },
    });
    const playerCtor = vi.fn();
    vi.stubGlobal('window', {
      location: { origin: 'http://127.0.0.1:5173' },
      YT: { Player: playerCtor },
    });

    const bridge = YouTubePlayerBridge.getInstance();
    let lastState: string | null = null;
    let lastMsg: string | null = null;
    bridge.setOnStateChange((snap) => {
      lastState = snap.state;
      lastMsg = snap.errorMessage;
    });

    const ytTrack = {
      id: 'ytmusic-TEST1234567',
      provider: 'ytmusic',
      providerTrackId: 'TEST1234567',
      videoId: 'TEST1234567',
      title: 'Test YT',
      artist: 'YT Artist',
      album: 'Test',
      genre: 'YouTube Music',
      moodLabel: 'Test',
      bpm: 108,
      durationSec: 200,
      bitrate: 'YT MUSIC',
      spatialProfile: 'YT',
      accentHex: '#10B981',
      secondaryHex: '#8B5CF6',
      coverGradient: 'linear-gradient(#000,#111)',
      keySignature: 'C',
      moodAffinity: { 'deep-focus': 70, 'kinetic-drive': 70, 'analog-warmth': 70, 'spatial-drift': 70 },
      lyrics: [],
    } as Track;

    await bridge.loadTrack(ytTrack, 12, true);
    expect(lastState).toBe('error');
    expect(lastMsg).toContain('200x200');
    expect(appendChild).not.toHaveBeenCalled();
    expect(playerCtor).not.toHaveBeenCalled();
    expect(bridge.resume(ytTrack.id)).toBe(false);
    expect(bridge.replayCurrentTrack()).toBe(false);
    bridge.setOnStateChange(null);
  });
});
