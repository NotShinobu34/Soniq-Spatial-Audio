import type { Track } from '../types/soniq';
import { audioEngine } from './audioEngine';
import { youtubePlayerBridge } from './youtubePlayer';

export interface ActiveTrackClockRef {
  id: string;
  provider?: Track['provider'];
  durationSec?: number;
}

export interface PlaybackClockSources {
  getAudioTimeSec: (expectedTrackId: string) => number | null;
  getYouTubeTimeSec: (expectedTrackId: string) => number | null;
}

const DEFAULT_SOURCES: PlaybackClockSources = {
  getAudioTimeSec: (expectedTrackId) => audioEngine.getPlaybackTimeSec(expectedTrackId),
  getYouTubeTimeSec: (expectedTrackId) => youtubePlayerBridge.getPlaybackTimeSec(expectedTrackId),
};

function sanitizeTime(value: number | null | undefined, durationSec?: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
    return Math.min(value, durationSec);
  }
  return value;
}

/**
 * F09: Single provider-aware playback position reader.
 * Reads strictly from the active track's own engine/session when loaded for
 * that exact trackId, otherwise falls back to the selection's associated ref.
 * Preserves 0, rejects NaN/Infinity/negative/stale values, and clamps to duration.
 */
export function getActivePlaybackTimeSec(
  track: ActiveTrackClockRef | null | undefined,
  fallbackSec: number,
  sources: PlaybackClockSources = DEFAULT_SOURCES
): number {
  const safeFallback = sanitizeTime(fallbackSec, track?.durationSec) ?? 0;
  if (!track) return safeFallback;

  const liveRaw =
    track.provider === 'ytmusic' || track.provider === 'youtube'
      ? sources.getYouTubeTimeSec(track.id)
      : sources.getAudioTimeSec(track.id);

  const safeLive = sanitizeTime(liveRaw, track.durationSec);
  return safeLive !== null ? safeLive : safeFallback;
}

/**
 * F09: Recovery-safe timestamp selector.
 * Never overwrites a valid positive saved position with an unready 0 from
 * an unloaded or stale player.
 */
export function resolveRecoveryTimeSec(
  track: ActiveTrackClockRef | null | undefined,
  fallbackSec: number,
  sources: PlaybackClockSources = DEFAULT_SOURCES
): number {
  const safeFallback = sanitizeTime(fallbackSec, track?.durationSec) ?? 0;
  if (!track) return safeFallback;

  const liveRaw =
    track.provider === 'ytmusic' || track.provider === 'youtube'
      ? sources.getYouTubeTimeSec(track.id)
      : sources.getAudioTimeSec(track.id);

  const safeLive = sanitizeTime(liveRaw, track.durationSec);
  if (safeLive === null) return safeFallback;
  if (safeLive === 0 && safeFallback > 0) return safeFallback;
  return safeLive;
}
