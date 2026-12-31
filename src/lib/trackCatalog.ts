import type { Track, TrackId } from '../types/soniq';

export const DEFAULT_MAX_UNREFERENCED_TRACKS = 250;

/**
 * F29: Merges incoming tracks into the catalog with deterministic deduplication
 * (both within the incoming batch and against existing entries).
 *
 * - Preserves local ownership (`provider === 'local'`), existing ready/instrumental
 *   lyrics, and decoded `durationSec > 0` when merging fresher remote metadata.
 * - Bounds unreferenced transient tracks while NEVER evicting any protected ID
 *   (active track, queue, history, liked songs, library, playlists, studio tracks).
 */
export function mergeCatalogTracks(
  prev: readonly Track[],
  incoming: readonly Track[],
  protectedIds: ReadonlySet<TrackId>,
  maxUnreferenced = DEFAULT_MAX_UNREFERENCED_TRACKS
): Track[] {
  if (incoming.length === 0) return prev as Track[];

  const byId = new Map<TrackId, Track>();
  let changed = false;

  for (const t of prev) {
    if (!byId.has(t.id)) {
      byId.set(t.id, t);
    } else {
      changed = true; // removed pre-existing duplicate
    }
  }

  for (const raw of incoming) {
    if (!raw || !raw.id) continue;
    const existing = byId.get(raw.id);
    if (!existing) {
      byId.set(raw.id, raw);
      changed = true;
      continue;
    }

    // Never overwrite a local file record with a remote stub
    if (existing.provider === 'local' && raw.provider !== 'local') {
      continue;
    }

    // Merge conservatively: keep valid decoded duration & settled lyrics
    const keepLyrics =
      (existing.lyricsStatus === 'ready' || existing.lyricsStatus === 'instrumental') &&
      raw.lyricsStatus !== 'ready';
    const nextDuration =
      existing.durationSec > 0 && raw.durationSec <= 0
        ? existing.durationSec
        : raw.durationSec > 0
        ? raw.durationSec
        : existing.durationSec;
    const nextAudioUrl = raw.audioUrl ?? existing.audioUrl;

    const merged: Track = {
      ...existing,
      ...raw,
      audioUrl: nextAudioUrl,
      durationSec: nextDuration,
      lyrics: keepLyrics ? existing.lyrics : raw.lyrics ?? existing.lyrics,
      lyricsStatus: keepLyrics ? existing.lyricsStatus : raw.lyricsStatus ?? existing.lyricsStatus,
      lyricsSource: keepLyrics ? existing.lyricsSource : raw.lyricsSource ?? existing.lyricsSource,
    };

    if (
      merged.audioUrl !== existing.audioUrl ||
      merged.durationSec !== existing.durationSec ||
      merged.title !== existing.title ||
      merged.artist !== existing.artist ||
      merged.artworkUrl !== existing.artworkUrl
    ) {
      byId.set(raw.id, merged);
      changed = true;
    }
  }

  // Bound unreferenced transient tracks without touching protected or local entries
  const unreferencedKeys: TrackId[] = [];
  for (const [id, t] of byId.entries()) {
    if (!protectedIds.has(id) && t.provider !== 'local' && t.source !== 'local') {
      unreferencedKeys.push(id);
    }
  }
  if (unreferencedKeys.length > maxUnreferenced) {
    const excess = unreferencedKeys.length - maxUnreferenced;
    for (let i = 0; i < excess; i += 1) {
      byId.delete(unreferencedKeys[i]);
    }
    changed = true;
  }

  return changed ? Array.from(byId.values()) : (prev as Track[]);
}
