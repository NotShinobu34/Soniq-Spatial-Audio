import type { Track } from '../types/soniq';

export type TrackProvenance = 'local' | 'remote-eligible' | 'unclassified';

export type TrackProvenanceInput = Pick<
  Track,
  'id' | 'source' | 'provider' | 'audioUrl' | 'isDemo'
>;

const LOCAL_URL_SCHEME_RE = /^(?:blob:|file:|filesystem:|data:)/i;

/**
 * Single conservative provenance decision controlling external metadata,
 * lyrics, and artwork enrichment.
 *
 * - Any local marker (`source === 'local'`, `provider === 'local'`, legacy
 *   `local-` ID prefix, or local URL scheme) forces `'local'`, even when
 *   conflicting remote markers are present.
 * - Demo and unclassified tracks remain ineligible for automatic external
 *   enrichment until an established remote source is present.
 * - Never infers authorization from a song title or filename.
 */
export function classifyTrackProvenance(
  track: Partial<TrackProvenanceInput> | null | undefined
): TrackProvenance {
  if (!track) return 'unclassified';

  const id = typeof track.id === 'string' ? track.id.trim().toLowerCase() : '';
  const audioUrl =
    typeof track.audioUrl === 'string' ? track.audioUrl.trim() : '';

  if (
    track.source === 'local' ||
    track.provider === 'local' ||
    id.startsWith('local-') ||
    (audioUrl.length > 0 && LOCAL_URL_SCHEME_RE.test(audioUrl))
  ) {
    return 'local';
  }

  if (track.isDemo || track.provider === 'demo') {
    return 'unclassified';
  }

  const hasEstablishedRemoteSource =
    track.provider === 'audius' ||
    track.provider === 'ytmusic' ||
    track.provider === 'itunes' ||
    track.source === 'audius' ||
    track.source === 'ytmusic' ||
    track.source === 'itunes' ||
    track.source === 'saavn';

  return hasEstablishedRemoteSource ? 'remote-eligible' : 'unclassified';
}

export function isExternalEnrichmentAllowed(
  track: Partial<TrackProvenanceInput> | null | undefined
): boolean {
  return classifyTrackProvenance(track) === 'remote-eligible';
}

export function isExternalArtworkAllowed(
  track: Partial<TrackProvenanceInput> | null | undefined,
  artworkUrl?: string
): boolean {
  if (!artworkUrl) return false;
  const trimmed = artworkUrl.trim();
  if (!trimmed) return false;
  if (LOCAL_URL_SCHEME_RE.test(trimmed)) return true;
  return isExternalEnrichmentAllowed(track);
}
