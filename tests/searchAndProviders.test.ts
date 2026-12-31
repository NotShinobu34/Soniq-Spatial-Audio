import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeSearchText } from '../src/lib/musicService';
import {
  classifyVersionKind,
  scoreMultiScriptTrack,
  unifiedCatalogSearch,
} from '../src/lib/searchProviders';
import type { Track } from '../src/types/soniq';

function makeTrack(overrides: Partial<Track>): Track {
  return {
    id: overrides.id ?? 't-1',
    provider: overrides.provider ?? 'ytmusic',
    providerTrackId: overrides.providerTrackId ?? 'vid12345678',
    videoId: overrides.videoId ?? 'vid12345678',
    title: overrides.title ?? 'Meridian Pulse',
    artist: overrides.artist ?? 'Fixture Artist',
    album: overrides.album ?? 'Test Album',
    genre: overrides.genre ?? 'YouTube Music',
    moodLabel: overrides.moodLabel ?? 'Catalog Track',
    bpm: 110,
    durationSec: 200,
    bitrate: 'YT MUSIC',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(135deg,#000,#111)',
    keySignature: 'C Minor',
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

describe('musicService — normalizeSearchText', () => {
  it('preserves Hindi, Tamil, and NFKC Unicode while cleaning punctuation and whitespace', () => {
    expect(normalizeSearchText('  Hello,   World!  ')).toBe('hello world');
    expect(normalizeSearchText('तुम ही हो — Official!')).toBe('तुम ही हो official');
    expect(normalizeSearchText('காதல்   (2025)')).toBe('காதல் 2025');
    expect(normalizeSearchText('ＡＢＣ  123')).toBe('abc 123');
  });
});

describe('searchProviders — classifyVersionKind', () => {
  it('classifies original, remix, cover, live, and lyric-video accurately', () => {
    expect(classifyVersionKind('Midnight Pulse', 'Album')).toBe('original');
    expect(classifyVersionKind('Midnight Pulse (Slowed & Reverb)', '')).toBe('remix');
    expect(classifyVersionKind('Midnight Pulse', 'DJ Mix')).toBe('remix');
    expect(classifyVersionKind('Midnight Pulse Piano Cover', '')).toBe('cover');
    expect(classifyVersionKind('Midnight Pulse Live at Arena', '')).toBe('live');
    expect(classifyVersionKind('Midnight Pulse (Lyric Video)', '')).toBe('lyric-video');
  });
});

describe('searchProviders — scoreMultiScriptTrack', () => {
  it('ranks original studio versions above remix/cover/live for neutral queries', () => {
    const orig = makeTrack({ title: 'Neon Echo', versionKind: 'original' });
    const remix = makeTrack({ title: 'Neon Echo (Remix)', versionKind: 'remix' });
    const cover = makeTrack({ title: 'Neon Echo (Cover)', versionKind: 'cover' });
    const live = makeTrack({ title: 'Neon Echo (Live)', versionKind: 'live' });

    const sOrig = scoreMultiScriptTrack(orig, 'Neon Echo');
    const sRemix = scoreMultiScriptTrack(remix, 'Neon Echo');
    const sCover = scoreMultiScriptTrack(cover, 'Neon Echo');
    const sLive = scoreMultiScriptTrack(live, 'Neon Echo');

    expect(sOrig).toBeGreaterThan(sRemix);
    expect(sOrig).toBeGreaterThan(sCover);
    expect(sOrig).toBeGreaterThan(sLive);
  });

  it('boosts remix versions when listener explicitly queries remix', () => {
    const orig = makeTrack({ title: 'Neon Echo', versionKind: 'original' });
    const remix = makeTrack({ title: 'Neon Echo Remix', versionKind: 'remix' });

    expect(scoreMultiScriptTrack(remix, 'Neon Echo remix')).toBeGreaterThan(
      scoreMultiScriptTrack(orig, 'Neon Echo remix')
    );
  });

  it('supports transliteration/phonetic matching', () => {
    const target = makeTrack({ title: 'Kaaadhal Paattu', artist: 'Composer' });
    const unrelated = makeTrack({ title: 'Quantum Drift', artist: 'Other' });
    expect(scoreMultiScriptTrack(target, 'kadhal patu')).toBeGreaterThan(
      scoreMultiScriptTrack(unrelated, 'kadhal patu')
    );
  });
});

describe('searchProviders — unifiedCatalogSearch (offline mocks)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const stubWindowTimers = () => {
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
  };

  it('returns skipped provider status without calling fetch for library scope', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await unifiedCatalogSearch('anything', 'all', 'library');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.providerStatus.ytmusic).toBe('skipped');
    expect(res.providerStatus.audius).toBe('skipped');
    expect(res.songs).toEqual([]);
  });

  it('returns explicit error status when Audius backend returns HTTP 502', async () => {
    stubWindowTimers();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('Bad Gateway', { status: 502 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await unifiedCatalogSearch('err-query-unique-1', 'all', 'audius');
    expect(res.providerStatus.audius).toBe('error');
    expect(res.providerStatus.audiusError).toContain('HTTP 502');
  });

  it('returns disabled error without calling /api/music for ytmusic cursor in Phase 02', async () => {
    stubWindowTimers();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await unifiedCatalogSearch('page-test', 'all', 'ytmusic', 'missing-cursor');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.songs).toEqual([]);
    expect(res.hasMore).toBe(false);
    expect(res.nextCursor).toBeNull();
    expect(res.providerStatus.ytmusic).toBe('error');
  });

  it('propagates abort signal when caller cancels allowed Audius request', async () => {
    stubWindowTimers();
    const controller = new AbortController();
    const fetchMock = vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError'));
    vi.stubGlobal('fetch', fetchMock);
    controller.abort();

    await expect(
      unifiedCatalogSearch('cancel-unique-2', 'all', 'audius', null, controller.signal)
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
