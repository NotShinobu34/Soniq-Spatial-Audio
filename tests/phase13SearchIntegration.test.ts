import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLocalSearchIndex,
  searchLocalIndex,
} from '../src/lib/localSearch';
import { unifiedCatalogSearch } from '../src/lib/searchProviders';
import { fetchSyncedLyrics, clearAllLyricsCache } from '../src/lib/lyricsService';
import type { Track } from '../src/types/soniq';

function makeLocalTrack(id: string, title: string, artist: string): Track {
  return {
    id,
    provider: 'local',
    source: 'local',
    providerTrackId: id,
    title,
    artist,
    album: 'Private Local Album',
    genre: 'Hindi',
    moodLabel: 'Local',
    bpm: 100,
    durationSec: 180,
    bitrate: 'LOCAL · FLAC',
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

describe('Phase 13 — Search Integration, Privacy & Phase 12 Preservation', () => {
  afterEach(() => {
    clearAllLyricsCache();
    vi.unstubAllGlobals();
  });

  it('library-only unifiedCatalogSearch executes ZERO remote fetch requests', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const res = await unifiedCatalogSearch('savera', 'all', 'library');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.songs).toEqual([]);
    expect(res.providerStatus.ytmusic).toBe('skipped');
    expect(res.providerStatus.audius).toBe('skipped');
  });

  it('local transliteration indexing NEVER leaks private local metadata to network or lyrics APIs', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const localHindi = makeLocalTrack('local-secret-savera', 'सवेरा', 'निजी कलाकार');
    const idx = buildLocalSearchIndex([localHindi]);
    const hits = searchLocalIndex(idx, 'savera');
    expect(hits[0]?.track.id).toBe('local-secret-savera');

    // Verify F04 guard still blocks lyrics lookup on the matched local track
    const lyr = await fetchSyncedLyrics({
      trackId: localHindi.id,
      title: localHindi.title,
      artist: localHindi.artist,
      provider: localHindi.provider,
      source: localHindi.source,
      audioUrl: localHindi.audioUrl,
      bypassCache: true,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(lyr.status).toBe('empty');
  });

  it('keeps YT Music catalog guard strictly disabled even during catalog searches', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchSpy);

    const res = await unifiedCatalogSearch('meridian', 'song', 'all');
    expect(res.providerStatus.ytmusic).toBe('skipped');
    // Only Audius endpoint may be touched, never `/api/music/search`
    for (const call of fetchSpy.mock.calls) {
      expect(String(call[0])).not.toContain('/api/music/search');
    }
  });
});
