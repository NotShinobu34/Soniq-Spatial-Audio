import type { Track } from '../types/soniq';

/**
 * F24: Capability check determining whether a track is eligible for Web Audio
 * DSP (5-band EQ, spatial send/orbit, FFT frequency analysis) and deck mixing.
 *
 * Embedded providers (YouTube IFrame) and demo/unplayable tracks are excluded
 * without discarding the user's saved DSP preferences for subsequent eligible tracks.
 */
export function isWebAudioCapableTrack(
  track: Pick<Track, 'provider' | 'source' | 'audioUrl' | 'isDemo'> | null | undefined
): boolean {
  if (!track) return false;
  if (track.isDemo || track.provider === 'demo') return false;
  if (track.provider === 'ytmusic' || track.source === 'ytmusic') return false;
  const url = typeof track.audioUrl === 'string' ? track.audioUrl.trim() : '';
  return url.length > 0;
}

/**
 * F24: Dual-deck crossfade requires BOTH outgoing and incoming tracks to be
 * independently eligible Web Audio sources.
 */
export function canCrossfadeTracks(
  outgoing: Pick<Track, 'id' | 'provider' | 'source' | 'audioUrl' | 'isDemo'> | null | undefined,
  incoming: Pick<Track, 'id' | 'provider' | 'source' | 'audioUrl' | 'isDemo'> | null | undefined
): boolean {
  if (!outgoing || !incoming) return false;
  if (outgoing.id === incoming.id) return false;
  return isWebAudioCapableTrack(outgoing) && isWebAudioCapableTrack(incoming);
}
