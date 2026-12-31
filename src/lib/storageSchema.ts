import type {
  PlaybackRecoveryRecord,
  Playlist,
  PlaylistId,
  RepeatMode,
  Track,
  TrackId,
} from '../types/soniq';
import { DEFAULT_EQ_SETTINGS, type EqSettings } from './audioEngine';
import { DURABLE_LOCAL_ID_PREFIX } from './localIdentity';
import type { QueueState } from './queueController';

const LEGACY_RANDOM_LOCAL_ID_RE = /^local-\d{10,}-[a-z0-9]{4,}$/i;
const VALID_REPEAT_MODES = new Set<RepeatMode>(['off', 'all', 'one']);
const MAX_PERSISTED_QUEUE_ITEMS = 500;
const MAX_EQ_DB = 12;

export function isDurableLocalId(id: string): boolean {
  return id.startsWith(DURABLE_LOCAL_ID_PREFIX) && id.length > DURABLE_LOCAL_ID_PREFIX.length;
}

export function isLegacyRandomLocalId(id: string): boolean {
  return LEGACY_RANDOM_LOCAL_ID_RE.test(id);
}

function isFiniteNumberInRange(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function clampFinite(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export interface PersistedPlayerStateV2 {
  activePlaylistId?: PlaylistId;
  queueIds?: TrackId[];
  queueState?: QueueState;
  shuffle?: boolean;
  repeat?: RepeatMode;
  automixEnabled?: boolean;
  volume?: number;
  spatialEnabled?: boolean;
  eq?: EqSettings;
}

export interface ValidationReport<T> {
  value: T;
  unresolvedLegacyIds: TrackId[];
  warnings: string[];
}

export function validateIdArray(raw: unknown): ValidationReport<TrackId[]> {
  const warnings: string[] = [];
  const unresolvedLegacyIds: TrackId[] = [];
  if (!Array.isArray(raw)) {
    if (raw !== undefined && raw !== null) {
      warnings.push('Expected array of track IDs; reset to empty.');
    }
    return { value: [], unresolvedLegacyIds, warnings };
  }

  const out: TrackId[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || item.trim().length === 0) {
      warnings.push('Ignored invalid non-string track ID.');
      continue;
    }
    if (isLegacyRandomLocalId(item)) {
      unresolvedLegacyIds.push(item);
      continue;
    }
    out.push(item);
    if (out.length >= MAX_PERSISTED_QUEUE_ITEMS) break;
  }
  return { value: out, unresolvedLegacyIds, warnings };
}

export function validateEqSettings(raw: unknown): { value: EqSettings; warnings: string[] } {
  const warnings: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: { ...DEFAULT_EQ_SETTINGS }, warnings };
  }
  const obj = raw as Record<string, unknown>;
  const checkBand = (key: keyof EqSettings): number => {
    const v = obj[key];
    if (v === undefined) return DEFAULT_EQ_SETTINGS[key];
    if (!isFiniteNumberInRange(v, -MAX_EQ_DB, MAX_EQ_DB)) {
      warnings.push(`Clamped/reset invalid EQ band ${key}.`);
      return clampFinite(v, -MAX_EQ_DB, MAX_EQ_DB, DEFAULT_EQ_SETTINGS[key]);
    }
    return v;
  };
  return {
    value: {
      subBass60: checkBand('subBass60'),
      bass230: checkBand('bass230'),
      mid910: checkBand('mid910'),
      presence3k6: checkBand('presence3k6'),
      brilliance14k: checkBand('brilliance14k'),
    },
    warnings,
  };
}

export function validateQueueStateSnapshot(raw: unknown): QueueState | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const idsRes = validateIdArray(obj.queueIds);
  if (idsRes.value.length === 0 && !Array.isArray(obj.entries)) return undefined;

  const entries: Array<{ entryId: string; trackId: TrackId }> = [];
  if (Array.isArray(obj.entries)) {
    for (const e of obj.entries) {
      if (
        e &&
        typeof e === 'object' &&
        typeof (e as { entryId?: unknown }).entryId === 'string' &&
        typeof (e as { trackId?: unknown }).trackId === 'string' &&
        !isLegacyRandomLocalId((e as { trackId: string }).trackId)
      ) {
        entries.push({
          entryId: (e as { entryId: string }).entryId,
          trackId: (e as { trackId: string }).trackId,
        });
      }
      if (entries.length >= MAX_PERSISTED_QUEUE_ITEMS) break;
    }
  } else {
    idsRes.value.forEach((trackId, i) => {
      entries.push({ entryId: `qe-${i + 1}`, trackId });
    });
  }

  const repeat: RepeatMode =
    typeof obj.repeat === 'string' && VALID_REPEAT_MODES.has(obj.repeat as RepeatMode)
      ? (obj.repeat as RepeatMode)
      : 'all';

  const history = validateIdArray(obj.history).value.slice(-200);
  const historyIndex =
    typeof obj.historyIndex === 'number' &&
    Number.isInteger(obj.historyIndex) &&
    obj.historyIndex >= -1 &&
    obj.historyIndex < history.length
      ? obj.historyIndex
      : history.length - 1;

  const shuffleOrder = validateIdArray(obj.shuffleOrder).value;
  const shuffleHeardIds = validateIdArray(obj.shuffleHeardIds).value;
  const currentEntryId =
    typeof obj.currentEntryId === 'string' &&
    entries.some((e) => e.entryId === obj.currentEntryId)
      ? obj.currentEntryId
      : null;
  const activeTrackId =
    typeof obj.activeTrackId === 'string' && !isLegacyRandomLocalId(obj.activeTrackId)
      ? obj.activeTrackId
      : null;

  return {
    entries,
    queueIds: entries.map((e) => e.trackId),
    revision:
      typeof obj.revision === 'number' && Number.isInteger(obj.revision) && obj.revision > 0
        ? obj.revision
        : 1,
    currentEntryId,
    activeTrackId,
    shuffle: typeof obj.shuffle === 'boolean' ? obj.shuffle : false,
    repeat,
    shuffleOrder,
    shuffleHeardIds,
    history,
    historyIndex,
    nextEntrySeq:
      typeof obj.nextEntrySeq === 'number' &&
      Number.isInteger(obj.nextEntrySeq) &&
      obj.nextEntrySeq > entries.length
        ? obj.nextEntrySeq
        : entries.length + 1,
  };
}

/**
 * F15: Validates persisted player state field-by-field so a single corrupted
 * property never crashes the app or wipes unrelated valid records.
 */
export function validatePersistedPlayerState(
  raw: unknown
): ValidationReport<PersistedPlayerStateV2> {
  const warnings: string[] = [];
  const unresolvedLegacyIds: TrackId[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: {}, unresolvedLegacyIds, warnings };
  }

  const obj = raw as Record<string, unknown>;
  const out: PersistedPlayerStateV2 = {};

  if (typeof obj.activePlaylistId === 'string' && obj.activePlaylistId.trim()) {
    out.activePlaylistId = obj.activePlaylistId;
  }

  if (obj.queueIds !== undefined) {
    const qRes = validateIdArray(obj.queueIds);
    out.queueIds = qRes.value;
    unresolvedLegacyIds.push(...qRes.unresolvedLegacyIds);
    warnings.push(...qRes.warnings);
  }

  if (obj.queueState !== undefined) {
    const qs = validateQueueStateSnapshot(obj.queueState);
    if (qs) {
      out.queueState = qs;
      out.queueIds = qs.queueIds;
    } else {
      warnings.push('Ignored malformed queueState snapshot.');
    }
  }

  if (typeof obj.shuffle === 'boolean') out.shuffle = obj.shuffle;
  else if (obj.shuffle !== undefined) warnings.push('Reset invalid shuffle flag.');

  if (typeof obj.repeat === 'string' && VALID_REPEAT_MODES.has(obj.repeat as RepeatMode)) {
    out.repeat = obj.repeat as RepeatMode;
  } else if (obj.repeat !== undefined) {
    warnings.push('Reset invalid repeat mode.');
  }

  if (typeof obj.automixEnabled === 'boolean') out.automixEnabled = obj.automixEnabled;
  if (typeof obj.spatialEnabled === 'boolean') out.spatialEnabled = obj.spatialEnabled;

  if (obj.volume !== undefined) {
    if (isFiniteNumberInRange(obj.volume, 0, 1)) {
      out.volume = obj.volume;
    } else {
      out.volume = clampFinite(obj.volume, 0, 1, 0.72);
      warnings.push('Clamped/reset invalid volume value.');
    }
  }

  if (obj.eq !== undefined) {
    const eqRes = validateEqSettings(obj.eq);
    out.eq = eqRes.value;
    warnings.push(...eqRes.warnings);
  }

  return { value: out, unresolvedLegacyIds, warnings };
}

export function validateCustomPlaylists(raw: unknown): ValidationReport<Playlist[]> {
  const warnings: string[] = [];
  const unresolvedLegacyIds: TrackId[] = [];
  if (!Array.isArray(raw)) {
    return { value: [], unresolvedLegacyIds, warnings };
  }

  const playlists: Playlist[] = [];
  for (const item of raw) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof (item as Playlist).id !== 'string' ||
      typeof (item as Playlist).title !== 'string'
    ) {
      warnings.push('Skipped malformed custom playlist entry.');
      continue;
    }
    const idsRes = validateIdArray((item as Playlist).trackIds);
    unresolvedLegacyIds.push(...idsRes.unresolvedLegacyIds);
    warnings.push(...idsRes.warnings);
    playlists.push({
      ...(item as Playlist),
      isCustom: true,
      trackIds: idsRes.value,
    });
  }
  return { value: playlists, unresolvedLegacyIds, warnings };
}

export function validatePlaylistOverrides(
  raw: unknown
): ValidationReport<Record<PlaylistId, TrackId[]>> {
  const warnings: string[] = [];
  const unresolvedLegacyIds: TrackId[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { value: {}, unresolvedLegacyIds, warnings };
  }
  const clean: Record<PlaylistId, TrackId[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k !== 'string' || !k.trim()) continue;
    const idsRes = validateIdArray(v);
    clean[k] = idsRes.value;
    unresolvedLegacyIds.push(...idsRes.unresolvedLegacyIds);
    warnings.push(...idsRes.warnings);
  }
  return { value: clean, unresolvedLegacyIds, warnings };
}

export function validateSavedTracks(raw: unknown): ValidationReport<Track[]> {
  const warnings: string[] = [];
  const unresolvedLegacyIds: TrackId[] = [];
  if (!Array.isArray(raw)) {
    return { value: [], unresolvedLegacyIds, warnings };
  }
  const tracks: Track[] = [];
  for (const item of raw) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof (item as Track).id !== 'string' ||
      typeof (item as Track).title !== 'string'
    ) {
      warnings.push('Skipped malformed saved track record.');
      continue;
    }
    const t = item as Track;
    if (isLegacyRandomLocalId(t.id)) {
      unresolvedLegacyIds.push(t.id);
      continue;
    }
    // Strip volatile blob/stream URLs and lyrics on read
    const safeDuration =
      typeof t.durationSec === 'number' && Number.isFinite(t.durationSec) && t.durationSec >= 0
        ? t.durationSec
        : 0;
    tracks.push({
      ...t,
      durationSec: safeDuration,
      audioUrl:
        typeof t.audioUrl === 'string' && !t.audioUrl.startsWith('blob:')
          ? t.audioUrl
          : undefined,
      lyrics: [],
      lyricsStatus: undefined,
    });
  }
  return { value: tracks, unresolvedLegacyIds, warnings };
}

export function validateRecoveryRecord(raw: unknown): PlaybackRecoveryRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const parsed = raw as Partial<PlaybackRecoveryRecord>;
  if (
    !parsed.track ||
    typeof parsed.track !== 'object' ||
    typeof parsed.track.id !== 'string' ||
    typeof parsed.track.title !== 'string' ||
    isLegacyRandomLocalId(parsed.track.id)
  ) {
    return null;
  }
  if (!isFiniteNumberInRange(parsed.currentTimeSec, 0, 86400 * 7)) {
    return null;
  }
  return {
    track: {
      ...parsed.track,
      audioUrl: undefined,
      lyrics: [],
      lyricsStatus: undefined,
    },
    currentTimeSec: parsed.currentTimeSec,
    savedAt:
      typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)
        ? parsed.savedAt
        : Date.now(),
  };
}
