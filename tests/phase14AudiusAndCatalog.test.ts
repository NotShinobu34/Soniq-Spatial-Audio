import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  audiusSearchProvider,
  browseCatalogEntity,
  unifiedCatalogSearch,
} from '../src/lib/searchProviders';
import { defaultPaginationManager } from '../src/lib/providerArchitecture';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 14 — F34 Complete Audius Integration & Pagination', () => {
  afterEach(() => {
    defaultPaginationManager.clear();
    vi.unstubAllGlobals();
  });

  it('discovers ALL 22 synthetic tracks through offset pagination (no 16-track cap)', async () => {
    const dataset = Array.from({ length: 22 }, (_, i) => ({
      id: `t-${i + 1}`,
      title: `Track ${i + 1}`,
      genre: 'Electronic',
      duration: 180,
      is_streamable: true,
      user: { name: `Artist ${i + 1}`, handle: `a${i + 1}` },
    }));

    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      const limit = Number(u.searchParams.get('limit') ?? 20);
      const offset = Number(u.searchParams.get('offset') ?? 0);
      return jsonRes({ data: dataset.slice(offset, offset + limit) });
    }));

    const p1 = await audiusSearchProvider.search({ query: 'track', type: 'song' });
    expect(p1.songs).toHaveLength(20);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextCursor).toBe('audius:off:20');

    const p2 = await unifiedCatalogSearch('track', 'song', 'all', p1.nextCursor);
    expect(p2.songs).toHaveLength(2);
    expect(p2.hasMore).toBe(false);
    expect(p2.nextCursor).toBeNull();

    const uniqueIds = new Set([...p1.songs, ...p2.songs].map((t) => t.id));
    expect(uniqueIds.size).toBe(22);
  });

  it('discovers ALL 100 synthetic tracks across 5 pages cleanly and handles empty final page', async () => {
    const dataset = Array.from({ length: 100 }, (_, i) => ({
      id: `big-${i + 1}`,
      title: `Song ${i + 1}`,
      genre: 'Ambient',
      duration: 200,
      is_streamable: true,
      user: { name: 'Ensemble', handle: 'ens' },
    }));

    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      const limit = Number(u.searchParams.get('limit') ?? 20);
      const offset = Number(u.searchParams.get('offset') ?? 0);
      return jsonRes({ data: dataset.slice(offset, offset + limit) });
    }));

    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await audiusSearchProvider.search({ query: 'song', type: 'song', cursor });
      for (const s of page.songs) seen.add(s.id);
      cursor = page.nextCursor;
      pages += 1;
      if (pages > 10) break;
    } while (cursor);

    expect(seen.size).toBe(100);
    expect(pages).toBeLessThanOrEqual(6);
  });

  it('preserves raw offset position when non-streamable or short (<15s) tracks are filtered out', async () => {
    const dataset = Array.from({ length: 25 }, (_, i) => ({
      id: `flt-${i + 1}`,
      title: `Filterable ${i + 1}`,
      genre: 'Pop',
      duration: i < 8 ? 5 : 180, // First 8 tracks filtered out (<15s)
      is_streamable: i !== 9,
      user: { name: 'Tester', handle: 'tester' },
    }));

    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const u = new URL(String(url));
      const limit = Number(u.searchParams.get('limit') ?? 20);
      const offset = Number(u.searchParams.get('offset') ?? 0);
      return jsonRes({ data: dataset.slice(offset, offset + limit) });
    }));

    const p1 = await audiusSearchProvider.search({ query: 'filterable', type: 'song' });
    // Raw page had 20 items -> next offset MUST be 20 (NOT 11 filtered items!)
    expect(p1.nextCursor).toBe('audius:off:20');
    const p2 = await audiusSearchProvider.search({ query: 'filterable', type: 'song', cursor: p1.nextCursor });
    expect(p2.songs).toHaveLength(5);
    expect(p2.hasMore).toBe(false);
  });

  it('performs real Audius artist, album (is_album===true only), playlist (is_album!==true), and marks video unsupported', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      urls.push(s);
      if (s.includes('/users/search?')) {
        return jsonRes({ data: [{ id: 'u1', name: 'Indie Star', handle: 'indiestar', track_count: 14 }] });
      }
      if (s.includes('/playlists/search?')) {
        return jsonRes({
          data: [
            { id: 'pl-1', playlist_name: 'Chill Mix', is_album: false, track_count: 8, user: { name: 'Curator' } },
            { id: 'alb-1', playlist_name: 'Official Debut LP', is_album: true, track_count: 10, user: { name: 'Indie Star' } },
          ],
        });
      }
      return jsonRes({ data: [] });
    }));

    const artists = await audiusSearchProvider.search({ query: 'indie', type: 'artist' });
    expect(artists.artists).toHaveLength(1);
    expect(artists.artists[0].browseId).toBe('audius:artist:u1');

    const albums = await audiusSearchProvider.search({ query: 'indie', type: 'album' });
    expect(albums.albums.map((a) => a.browseId)).toEqual(['audius:album:alb-1']);

    const playlists = await audiusSearchProvider.search({ query: 'indie', type: 'playlist' });
    expect(playlists.playlists.map((p) => p.browseId)).toEqual(['audius:playlist:pl-1']);

    const videos = await audiusSearchProvider.search({ query: 'indie', type: 'video' });
    expect(videos.providerStatus.audius).toBe('unsupported');
    expect(videos.videos).toEqual([]);
    expect(urls.some((u) => u.includes('/users/search?'))).toBe(true);
    expect(urls.some((u) => u.includes('/playlists/search?'))).toBe(true);
  });

  it('routes Audius artist and playlist browsing directly to Audius endpoints', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('/users/u42/tracks')) {
        return jsonRes({ data: [{ id: 'tr-1', title: 'Artist Track', duration: 200, is_streamable: true, user: { name: 'A42' } }] });
      }
      if (s.includes('/users/u42?')) {
        return jsonRes({ data: { id: 'u42', name: 'A42', handle: 'a42' } });
      }
      if (s.includes('/playlists/p99?')) {
        return jsonRes({
          data: [{
            id: 'p99', playlist_name: 'Night Drive', is_album: false,
            user: { name: 'Curator' },
            tracks: [{ id: 'tr-2', title: 'Drive One', duration: 190, is_streamable: true, user: { name: 'Artist Two' } }],
          }],
        });
      }
      return jsonRes({ data: [] }, 404);
    }));

    const artist = await browseCatalogEntity('artist', 'audius:artist:u42');
    expect(artist.error).toBeNull();
    expect(artist.title).toBe('A42');
    expect(artist.tracks).toHaveLength(1);

    const playlist = await browseCatalogEntity('playlist', 'audius:playlist:p99');
    expect(playlist.error).toBeNull();
    expect(playlist.title).toBe('Night Drive');
    expect(playlist.tracks).toHaveLength(1);
  });

  it('handles malformed provider JSON and rate limits gracefully without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not-json', { status: 200 })));
    const bad = await audiusSearchProvider.search({ query: 'broken', type: 'song' });
    expect(bad.providerStatus.audius).toBe('error');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('Too many requests', { status: 429 })));
    const limited = await audiusSearchProvider.search({ query: 'limited', type: 'song' });
    expect(limited.providerStatus.audius).toBe('error');
    expect(limited.providerStatus.audiusError?.toLowerCase()).toContain('rate limit');
  });
});
