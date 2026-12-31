import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLyricsCacheKey,
  clearLyricsCacheForTrack,
  fetchSyncedLyrics,
  parseLrcTimestamps,
  sanitizeTrackTitle,
} from '../src/lib/lyricsService';

describe('lyricsService — parseLrcTimestamps', () => {
  it('parses fractional seconds (.xx and .xxx) and orders chronologically', () => {
    const lrc = [
      '[00:10.500] Third line',
      '[00:02.25] First line',
      '[00:05.5] Second line',
    ].join('\n');

    const lines = parseLrcTimestamps(lrc);
    expect(lines.map((l) => l.text)).toEqual([
      'First line',
      'Second line',
      'Third line',
    ]);
    expect(lines[0].time).toBeCloseTo(2.25, 3);
    expect(lines[1].time).toBeCloseTo(5.5, 3);
    expect(lines[2].time).toBeCloseTo(10.5, 3);
  });

  it('expands multiple timestamps per line and applies [offset:] tag', () => {
    const lrc = [
      '[ar:Test Artist]',
      '[ti:Test Track]',
      '[offset:-500]',
      '[00:01.00][00:20.00] Chorus hook',
      '[00:00.20] Clamped start',
    ].join('\n');

    const lines = parseLrcTimestamps(lrc);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toEqual({ time: 0, text: 'Clamped start' });
    expect(lines[1].time).toBeCloseTo(0.5, 3);
    expect(lines[2].time).toBeCloseTo(19.5, 3);
  });

  it('ignores malformed timestamps, seconds >= 60, metadata tags, and blank text', () => {
    const lrc = [
      '[by:someone]',
      'plain line without timestamp',
      '[01:75.00] Invalid seconds',
      '[00:03.00]   ',
      '[00:04.00] Valid line',
    ].join('\n');

    const lines = parseLrcTimestamps(lrc);
    expect(lines).toEqual([{ time: 4, text: 'Valid line' }]);
  });
});

describe('lyricsService — sanitizeTrackTitle', () => {
  it('strips noisy release tags while preserving non-Latin Unicode scripts', () => {
    expect(sanitizeTrackTitle('Fixture Song (Official Video)')).toBe('Fixture Song');
    expect(sanitizeTrackTitle('Track Name - Remastered 2024')).toBe('Track Name');
    expect(sanitizeTrackTitle('பாடல் (Lyric Video) feat. Guest')).toBe('பாடல்');
    expect(sanitizeTrackTitle('गीत [Official Audio]')).toBe('गीत');
  });
});

describe('lyricsService — fetchSyncedLyrics (mocked fetch)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns lrclib-synced lyrics from exact /api/get match', async () => {
    const key = buildLyricsCacheKey({
      trackId: 't-exact',
      title: 'Exact Song',
      artist: 'Artist One',
    });
    clearLyricsCacheForTrack(key);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          instrumental: false,
          syncedLyrics: '[00:01.00] Hello\n[00:04.00] World',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchSyncedLyrics({
      trackId: 't-exact',
      title: 'Exact Song',
      artist: 'Artist One',
      provider: 'audius',
      source: 'audius',
      durationSec: 180,
    });

    expect(res.status).toBe('ready');
    expect(res.source).toBe('lrclib-synced');
    expect(res.lines).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('lrclib.net/api/get');
  });

  it('reports error status when providers fail with HTTP 500', async () => {
    const key = buildLyricsCacheKey({
      trackId: 't-err',
      title: 'Error Song',
      artist: 'Artist Err',
    });
    clearLyricsCacheForTrack(key);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response('Server Error', { status: 500 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await fetchSyncedLyrics({
      trackId: 't-err',
      title: 'Error Song',
      artist: 'Artist Err',
      provider: 'audius',
      source: 'audius',
      bypassCache: true,
    });

    expect(res.status).toBe('error');
    expect(res.source).toBe('none');
    expect(res.lines).toEqual([]);
  });

  it('propagates AbortError on cancellation', async () => {
    const abortErr = new DOMException('Aborted', 'AbortError');
    const fetchMock = vi.fn().mockRejectedValue(abortErr);
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      fetchSyncedLyrics({
        trackId: 't-abort',
        title: 'Abort Song',
        artist: 'Artist Abort',
        provider: 'audius',
        source: 'audius',
        bypassCache: true,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
