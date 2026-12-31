import type { Track } from '../types/soniq';
import { classifyPlaybackAvailability } from './providerArchitecture';

/**
 * F24 & F44: Capability check determining whether a track is eligible for Web Audio
 * DSP (5-band EQ, spatial send/orbit, FFT frequency analysis) and deck mixing.
 *
 * Embedded providers (YouTube IFrame), metadata-only discoveries (MusicBrainz),
 * preview-only clips, subscription-required entries, and demo/unplayable tracks
 * are excluded without discarding the user's saved DSP preferences.
 */
export function isWebAudioCapableTrack(
  track: Partial<Track> | null | undefined
): boolean {
  if (!track) return false;
  if (track.isDemo || track.provider === 'demo') return false;
  const avail = classifyPlaybackAvailability(track);
  if (avail !== 'full-playable') return false;
  if (
    track.provider === 'ytmusic' ||
    track.source === 'ytmusic' ||
    track.provider === 'youtube' ||
    track.source === 'youtube'
  ) {
    return false;
  }
  const url = typeof track.audioUrl === 'string' ? track.audioUrl.trim() : '';
  return url.length > 0;
}

/**
 * F24 & F44: Dual-deck crossfade requires BOTH outgoing and incoming tracks to be
 * independently eligible full-playable Web Audio sources.
 */
export function canCrossfadeTracks(
  outgoing: Partial<Track> | null | undefined,
  incoming: Partial<Track> | null | undefined
): boolean {
  if (!outgoing || !incoming) return false;
  if (!outgoing.id || outgoing.id === incoming.id) return false;
  return isWebAudioCapableTrack(outgoing) && isWebAudioCapableTrack(incoming);
}
