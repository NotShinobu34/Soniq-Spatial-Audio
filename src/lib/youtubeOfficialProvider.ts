/**
 * Official YouTube Data API v3 client adapter.
 *
 * - Distinct provider identity: `'youtube'` (completely separate from legacy disabled `'ytmusic'`).
 * - ZERO client-side API keys (talks strictly to server-side `/api/youtube/*`).
 * - Preserves YouTube-provided metadata honestly (NO invented artist/album/bitrate).
 * - Deduplicates identical concurrent calls and caches bounded results in memory.
 */

import type { Track } from '../types/soniq';
import type {
  OfficialYouTubeChannelItem,
  OfficialYouTubePlaylistItem,
  OfficialYouTubeSearchResponse,
  OfficialYouTubeVideoItem,
  YouTubeConfigState,
} from '../../server/youtubeDataApiBackend';

const MAX_CLIENT_CACHE = 40;
const CLIENT_CACHE_TTL_MS = 3 * 60 * 1000;

interface CachedResult {
  value: OfficialYouTubeSearchResponse;
  expiresAt: number;
}

const clientCache = new Map<string, CachedResult>();
const inFlightSearches = new Map<string, Promise<OfficialYouTubeSearchResponse>>();

function pruneClientCache(): void {
  const now = Date.now();
  for (const [k, entry] of clientCache.entries()) {
    if (entry.expiresAt <= now) clientCache.delete(k);
  }
  while (clientCache.size > MAX_CLIENT_CACHE) {
    const oldest = clientCache.keys().next().value;
    if (!oldest) break;
    clientCache.delete(oldest);
  }
}

export function clearOfficialYouTubeClientCache(): void {
  clientCache.clear();
  inFlightSearches.clear();
}

/**
 * Maps an official YouTube video discovery item into a Soniq `Track` WITHOUT
 * fabricating artist, album, bitrate, codec, or direct audio stream URLs.
 */
export function mapOfficialYouTubeVideoToTrack(
  item: OfficialYouTubeVideoItem
): Track {
  const isPlayableEmbed = item.embeddable !== false && !item.regionBlockedInRequested;
  return {
    id: `youtube-${item.videoId}`,
    provider: 'youtube',
    providerTrackId: item.videoId,
    videoId: item.videoId,
    title: item.title,
    // Keep original YouTube channel title transparently without claiming confirmed artist ownership
    artist: item.channelTitle || 'YouTube Channel',
    album: 'YouTube',
    genre: 'YouTube Video',
    moodLabel: 'YouTube · Official Player',
    bpm: 0,
    durationSec: item.durationSec ?? 0,
    bitrate: 'YOUTUBE EMBED',
    qualityKind: 'yt-embed',
    isPreview: false,
    isDemo: false,
    availability: isPlayableEmbed ? 'official-player' : 'unavailable',
    spatialProfile: 'Official YouTube Player (No Custom DSP)',
    accentHex: '#EF4444',
    secondaryHex: '#991B1B',
    coverGradient: 'linear-gradient(135deg, #450a0a 0%, #991b1b 100%)',
    artworkUrl: item.thumbnailUrl,
    permalinkUrl: item.watchUrl,
    source: 'youtube',
    keySignature: 'Unknown',
    // Strictly NO direct audioUrl extracted or fabricated
    audioUrl: undefined,
    moodAffinity: {
      'deep-focus': 0,
      'kinetic-drive': 0,
      'analog-warmth': 0,
      'spatial-drift': 0,
    },
    lyrics: [],
  };
}

export async function fetchOfficialYouTubeConfigStatus(
  signal?: AbortSignal
): Promise<{ state: YouTubeConfigState; configured: boolean; legacyYtMusicDisabled: boolean }> {
  try {
    const res = await fetch('/api/youtube/status', { signal });
    const data = (await res.json()) as {
      state?: YouTubeConfigState;
      configured?: boolean;
      legacyYtMusicDisabled?: boolean;
    };
    return {
      state: data.state ?? 'temporarily_unavailable',
      configured: Boolean(data.configured),
      legacyYtMusicDisabled: data.legacyYtMusicDisabled !== false,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    return {
      state: 'temporarily_unavailable',
      configured: false,
      legacyYtMusicDisabled: true,
    };
  }
}

export async function searchOfficialYouTube(params: {
  query: string;
  type?: 'video' | 'channel' | 'playlist';
  region?: string;
  language?: string;
  pageToken?: string | null;
  limit?: number;
  musicOnly?: boolean;
  signal?: AbortSignal;
}): Promise<OfficialYouTubeSearchResponse> {
  const cleaned = params.query.normalize('NFKC').trim();
  const type = params.type ?? 'video';
  const region = (params.region ?? 'IN').toUpperCase();
  const language = params.language ?? '';
  const pageToken = params.pageToken ?? '';
  const limit = params.limit ?? 10;

  if (!cleaned) {
    return {
      provider: 'youtube',
      status: 'empty',
      query: '',
      type,
      videos: [],
      channels: [],
      playlists: [],
      nextPageToken: null,
      error: null,
    };
  }

  const key = JSON.stringify([type, region, language, limit, pageToken, Boolean(params.musicOnly), cleaned.toLowerCase()]);
  pruneClientCache();
  if (!pageToken) {
    const cached = clientCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...cached.value, cached: true };
    }
  }

  if (!params.signal && !pageToken) {
    const existing = inFlightSearches.get(key);
    if (existing) return existing;
  }

  const run = async (): Promise<OfficialYouTubeSearchResponse> => {
    const qs = new URLSearchParams({
      q: cleaned,
      type,
      gl: region,
      limit: String(limit),
    });
    if (language) qs.set('hl', language);
    if (pageToken) qs.set('pageToken', pageToken);
    if (params.musicOnly) qs.set('musicOnly', 'true');

    try {
      const res = await fetch(`/api/youtube/search?${qs.toString()}`, {
        signal: params.signal,
      });
      const data = (await res.json()) as OfficialYouTubeSearchResponse;
      if (res.ok && !pageToken && (data.status === 'ok' || data.status === 'empty')) {
        clientCache.set(key, { value: data, expiresAt: Date.now() + CLIENT_CACHE_TTL_MS });
        pruneClientCache();
      }
      return data;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      return {
        provider: 'youtube',
        status: 'temporarily_unavailable',
        query: cleaned,
        type,
        videos: [],
        channels: [],
        playlists: [],
        nextPageToken: null,
        error: 'Unable to reach official YouTube search backend.',
      };
    }
  };

  const p = run();
  if (!params.signal && !pageToken) {
    inFlightSearches.set(key, p);
    p.finally(() => {
      if (inFlightSearches.get(key) === p) inFlightSearches.delete(key);
    }).catch(() => {});
  }
  return p;
}

export type {
  OfficialYouTubeVideoItem,
  OfficialYouTubeChannelItem,
  OfficialYouTubePlaylistItem,
  OfficialYouTubeSearchResponse,
};
