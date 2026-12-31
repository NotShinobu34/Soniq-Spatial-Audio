import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  areCatalogRecordingsEquivalent,
  buildCatalogRecordingIdentity,
  CatalogPaginationManager,
  classifyPlaybackAvailability,
  dedupeCatalogTracksConservative,
  inferEntityProvider,
  PROVIDER_DESCRIPTORS,
} from '../src/lib/providerArchitecture';
import {
  searchMusicBrainzAlbums,
  searchMusicBrainzArtists,
  searchMusicBrainzRecordings,
} from '../src/lib/musicBrainzProvider';
import {
  browseCatalogEntity,
  getRegisteredSearchProviders,
  unifiedCatalogSearch,
  YTMUSIC_CATALOG_ENABLED,
} from '../src/lib/searchProviders';
import { YTMUSIC_CATALOG_AUTHORIZED } from '../server/ytMusicBackend';
import { YOUTUBE_EMBED_RELEASE_ALLOWED } from '../src/lib/youtubePlayer';
import type { Track } from '../src/types/soniq';

function makeTrack(overrides: Partial<Track> & { id: string; title: string; artist: string }): Track {
  return {
    album: 'Synthetic Album',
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

describe('Phase 14 — Universal Provider Architecture & Availability', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves all 3 disabled provider authorization guards strictly false', () => {
    expect(YTMUSIC_CATALOG_AUTHORIZED).toBe(false);
    expect(YTMUSIC_CATALOG_ENABLED).toBe(false);
    expect(YOUTUBE_EMBED_RELEASE_ALLOWED).toBe(false);
    expect(getRegisteredSearchProviders().map((p) => p.id)).toContain('audius');
  });

  it('exposes honest provider capability descriptors without marking unconfigured providers available', () => {
    const byId = new Map(PROVIDER_DESCRIPTORS.map((d) => [d.id, d]));
    expect(byId.get('local')?.status).toBe('available');
    expect(byId.get('audius')?.status).toBe('available');
    expect(byId.get('audius')?.capabilities.searchVideos).toBe(false);
    expect(byId.get('audius')?.capabilities.searchArtists).toBe(true);
    expect(byId.get('audius')?.capabilities.searchAlbums).toBe(true);
    expect(byId.get('audius')?.capabilities.searchPlaylists).toBe(true);
    expect(byId.get('musicbrainz')?.capabilities.directPlayback).toBe(false);
    expect(byId.get('ytmusic')?.status).toBe('disabled');
    expect(byId.get('spotify')?.status).toBe('authentication_required');
    expect(byId.get('apple-musickit')?.status).toBe('authentication_required');
    expect(byId.get('jamendo')?.status).toBe('authentication_required');
    expect(byId.get('soundcloud')?.status).toBe('authentication_required');
  });

  it('classifies playback availability honestly (never counts previews or metadata-only as full playback)', () => {
    expect(classifyPlaybackAvailability(makeTrack({ id: 'l1', title: 'Local', artist: 'A', provider: 'local', source: 'local', audioUrl: 'blob:x' }))).toBe('full-playable');
    expect(classifyPlaybackAvailability(makeTrack({ id: 'a1', title: 'Aud', artist: 'A', provider: 'audius', source: 'audius' }))).toBe('full-playable');
    expect(classifyPlaybackAvailability(makeTrack({ id: 'mb1', title: 'MB', artist: 'A', provider: 'musicbrainz', source: 'musicbrainz', audioUrl: undefined }))).toBe('metadata-only');
    expect(classifyPlaybackAvailability(makeTrack({ id: 'p1', title: 'Prev', artist: 'A', provider: 'itunes', source: 'itunes', isPreview: true, qualityKind: 'aac-preview', audioUrl: 'https://example.test/p.m4a' }))).toBe('preview-only');
    expect(classifyPlaybackAvailability(makeTrack({ id: 'y1', title: 'YT', artist: 'A', provider: 'ytmusic', source: 'ytmusic', videoId: 'abc123', audioUrl: undefined }))).toBe('official-player');
    expect(classifyPlaybackAvailability(makeTrack({ id: 's1', title: 'Sub', artist: 'A', availability: 'subscription-required', audioUrl: undefined }))).toBe('subscription-required');
    expect(classifyPlaybackAvailability(makeTrack({ id: 'u1', title: 'NoUrl', artist: 'A', provider: 'audius', source: 'audius', audioUrl: undefined }))).toBe('unavailable');
  });

  it('enforces conservative recording identity and prevents merging distinct artists, versions, scripts, or durations', () => {
    const orig = buildCatalogRecordingIdentity(makeTrack({ id: 'a-1', title: 'Meridian', artist: 'Mira Sen', durationSec: 180, versionKind: 'original', isrc: 'INAB12345678' }));
    const sameRemote = buildCatalogRecordingIdentity(makeTrack({ id: 'mb-1', provider: 'musicbrainz', title: 'Meridian', artist: 'Mira Sen', durationSec: 181, versionKind: 'original', isrc: 'INAB12345678', audioUrl: undefined }));
    const diffArtist = buildCatalogRecordingIdentity(makeTrack({ id: 'a-2', title: 'Meridian', artist: 'Mira Other', durationSec: 180, versionKind: 'original' }));
    const liveVer = buildCatalogRecordingIdentity(makeTrack({ id: 'a-3', title: 'Meridian (Live)', artist: 'Mira Sen', durationSec: 180, versionKind: 'live' }));
    const diffDur = buildCatalogRecordingIdentity(makeTrack({ id: 'a-4', title: 'Meridian', artist: 'Mira Sen', durationSec: 210, versionKind: 'original' }));
    const diffScript = buildCatalogRecordingIdentity(makeTrack({ id: 'a-5', title: 'ଆକାଶ', artist: 'Artist', durationSec: 180, versionKind: 'original' }));
    const bnScript = buildCatalogRecordingIdentity(makeTrack({ id: 'a-6', title: 'আকাশ', artist: 'Artist', durationSec: 180, versionKind: 'original' }));

    expect(areCatalogRecordingsEquivalent(orig, sameRemote)).toBe(true);
    expect(areCatalogRecordingsEquivalent(orig, diffArtist)).toBe(false);
    expect(areCatalogRecordingsEquivalent(orig, liveVer)).toBe(false);
    expect(areCatalogRecordingsEquivalent(orig, diffDur)).toBe(false);
    expect(areCatalogRecordingsEquivalent(diffScript, bnScript)).toBe(false);

    // Local track must ALWAYS win over remote duplicate; distinct version MUST survive
    const localOrig = makeTrack({ id: 'local-1', provider: 'local', source: 'local', audioUrl: 'blob:local', title: 'Meridian', artist: 'Mira Sen', durationSec: 180, versionKind: 'original' });
    const audOrig = makeTrack({ id: 'aud-1', provider: 'audius', source: 'audius', title: 'Meridian', artist: 'Mira Sen', durationSec: 180, versionKind: 'original' });
    const audLive = makeTrack({ id: 'aud-2', provider: 'audius', source: 'audius', title: 'Meridian (Live)', artist: 'Mira Sen', durationSec: 180, versionKind: 'live' });
    const deduped = dedupeCatalogTracksConservative([audOrig, localOrig, audLive]);
    expect(deduped.map((t) => t.id)).toEqual(['local-1', 'aud-2']);
  });

  it('bounds CatalogPaginationManager and prevents cursor reuse and repeated-cursor loops', () => {
    const pm = new CatalogPaginationManager();
    const r1 = pm.recordPage({
      provider: 'audius', query: 'synth', type: 'song', region: 'IN', locale: 'en',
      cursorUsed: null, nextCursor: 'audius:off:20', itemIds: ['1', '2'],
    });
    expect(r1.acceptedNextCursor).toBe('audius:off:20');
    expect(pm.validateCursor({ provider: 'audius', query: 'synth', type: 'song', region: 'IN', locale: 'en', cursor: 'audius:off:20' })).toBe(true);
    // Different query MUST reject cursor reuse
    expect(pm.validateCursor({ provider: 'audius', query: 'other', type: 'song', region: 'IN', locale: 'en', cursor: 'audius:off:20' })).toBe(false);
    // Different provider MUST reject cursor reuse
    expect(pm.validateCursor({ provider: 'ytmusic', query: 'synth', type: 'song', region: 'IN', locale: 'en', cursor: 'audius:off:20' })).toBe(false);
    // Repeated cursor MUST halt pagination loop
    const loop = pm.recordPage({
      provider: 'audius', query: 'synth', type: 'song', region: 'IN', locale: 'en',
      cursorUsed: 'audius:off:20', nextCursor: 'audius:off:20', itemIds: ['1', '2'],
    });
    expect(loop.duplicateLoopDetected).toBe(true);
    expect(loop.acceptedNextCursor).toBeNull();
  });

  it('routes browseCatalogEntity strictly by provider identity (never leaks Audius/MB/unknown to disabled YT)', async () => {
    expect(inferEntityProvider('audius:artist:u1')).toBe('audius');
    expect(inferEntityProvider('mb:album:rg1')).toBe('musicbrainz');
    expect(inferEntityProvider('UC12345')).toBe('ytmusic');
    expect(inferEntityProvider('unknown-xyz')).toBe('unknown');

    const mbRes = await browseCatalogEntity('album', 'mb:album:rg1');
    expect(mbRes.error).toContain('metadata discovery only');
    const unkRes = await browseCatalogEntity('playlist', 'mystery-999');
    expect(unkRes.error).toContain('Unsupported or unknown provider');
    const ytRes = await unifiedCatalogSearch('test', 'song', 'ytmusic');
    expect(ytRes.providerStatus.ytmusic).toBe('error');
  });

  it('MusicBrainz WS/2 metadata provider strictly emits metadata-only items with zero fabricated audioUrl', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('/recording?')) {
        return new Response(JSON.stringify({
          count: 1,
          offset: 0,
          recordings: [{
            id: 'mb-rec-1',
            title: 'Synthetic Mainstream Song',
            length: 215000,
            'artist-credit': [{ name: 'Real Metadata Artist' }],
            releases: [{ id: 'rel-1', title: 'Test LP', date: '2024-05-01' }],
            isrcs: ['USRC12345678'],
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (s.includes('/artist?')) {
        return new Response(JSON.stringify({
          count: 1,
          artists: [{ id: 'mb-art-1', name: 'Real Metadata Artist', type: 'Person', country: 'IN' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        count: 1,
        'release-groups': [{ id: 'mb-rg-1', title: 'Test LP', 'primary-type': 'Album', 'first-release-date': '2024-05-01', 'artist-credit': [{ name: 'Real Metadata Artist' }] }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));

    const recs = await searchMusicBrainzRecordings('Synthetic Mainstream Song');
    expect(recs.status).toBe('available');
    expect(recs.items[0].availability).toBe('metadata-only');
    expect(recs.items[0].audioUrl).toBeUndefined();
    expect(recs.items[0].isrc).toBe('USRC12345678');
    expect(recs.items[0].releaseYear).toBe(2024);

    const arts = await searchMusicBrainzArtists('Real Metadata Artist');
    expect(arts.items[0].provider).toBe('musicbrainz');

    const albs = await searchMusicBrainzAlbums('Test LP');
    expect(albs.items[0].provider).toBe('musicbrainz');
    expect(albs.items[0].year).toBe('2024');
  });
});
