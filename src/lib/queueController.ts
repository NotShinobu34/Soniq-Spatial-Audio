import type { RepeatMode, TrackId } from '../types/soniq';

export const MAX_HISTORY_LENGTH = 200;

export interface QueueEntry {
  entryId: string;
  trackId: TrackId;
}

export interface QueueState {
  /** Ordered queue entries (preserves intentional duplicates for linear playback). */
  entries: QueueEntry[];
  /** Convenience projection matching entries.map(e => e.trackId). */
  queueIds: TrackId[];
  /** Monotonic revision incremented on queue edits, shuffle toggles, or repeat changes. */
  revision: number;
  /** Cursor into `entries` (null if unselected or active track is outside the queue). */
  currentEntryId: string | null;
  /** Active track ID (may be absent from `entries`, e.g. played directly from search). */
  activeTrackId: TrackId | null;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Fisher-Yates permutation of eligible distinct track IDs for the current shuffle cycle. */
  shuffleOrder: TrackId[];
  /** Distinct track IDs already heard during the current shuffle cycle. */
  shuffleHeardIds: TrackId[];
  /** Bounded navigation history of committed track selections. */
  history: TrackId[];
  /** Current position inside `history` (-1 when empty). */
  historyIndex: number;
  /** Deterministic counter used to mint entry IDs without randomness. */
  nextEntrySeq: number;
}

export interface CandidateDecision {
  trackId: TrackId;
  entryId: string | null;
  reason: 'history' | 'linear' | 'shuffle' | 'wrap' | 'absent-start';
  nextHistoryIndex?: number;
  /** Current queue revision at the time the decision was peeked. */
  revision: number;
}

export interface CommitOptions {
  entryId?: string | null;
  /** 'manual' truncates forward history when branching; 'history' jumps to `fromHistoryIndex`. */
  mode?: 'manual' | 'advance' | 'history' | 'automix';
  fromHistoryIndex?: number;
  rng?: () => number;
}

export type IsPlayableFn = (trackId: TrackId) => boolean;

/**
 * Deterministic Fisher-Yates shuffle returning a new array (never mutates input).
 * Clamps invalid RNG outputs safely into [0, 1).
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random
): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const raw = rng();
    const safe = Number.isFinite(raw) ? Math.min(0.999999999999, Math.max(0, raw)) : 0;
    const j = Math.floor(safe * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}

function buildEntries(
  ids: readonly TrackId[],
  startSeq: number
): { entries: QueueEntry[]; nextSeq: number } {
  const entries: QueueEntry[] = [];
  let seq = startSeq;
  for (const trackId of ids) {
    entries.push({ entryId: `qe-${seq++}`, trackId });
  }
  return { entries, nextSeq: seq };
}

function getDistinctPlayableIds(
  entries: readonly QueueEntry[],
  isPlayable: IsPlayableFn
): TrackId[] {
  const seen = new Set<TrackId>();
  const out: TrackId[] = [];
  for (const entry of entries) {
    if (seen.has(entry.trackId)) continue;
    if (!isPlayable(entry.trackId)) continue;
    seen.add(entry.trackId);
    out.push(entry.trackId);
  }
  return out;
}

function buildShuffleCycle(
  eligibleIds: readonly TrackId[],
  avoidFirstId: TrackId | null,
  rng: () => number
): TrackId[] {
  if (eligibleIds.length <= 1) return eligibleIds.slice();
  const shuffled = fisherYatesShuffle(eligibleIds, rng);
  if (avoidFirstId !== null && shuffled[0] === avoidFirstId) {
    const swapIdx = shuffled.findIndex((id) => id !== avoidFirstId);
    if (swapIdx > 0) {
      const tmp = shuffled[0];
      shuffled[0] = shuffled[swapIdx];
      shuffled[swapIdx] = tmp;
    }
  }
  return shuffled;
}

function resolveCursorIndex(
  playableEntries: readonly QueueEntry[],
  currentEntryId: string | null
): number {
  if (!currentEntryId) return -1;
  return playableEntries.findIndex((e) => e.entryId === currentEntryId);
}

function findEntryIdForTrack(
  entries: readonly QueueEntry[],
  trackId: TrackId,
  preferredEntryId?: string | null
): string | null {
  if (preferredEntryId) {
    const match = entries.find(
      (e) => e.entryId === preferredEntryId && e.trackId === trackId
    );
    if (match) return match.entryId;
  }
  const first = entries.find((e) => e.trackId === trackId);
  return first ? first.entryId : null;
}

function appendHistory(
  history: readonly TrackId[],
  historyIndex: number,
  trackId: TrackId,
  branch: boolean
): { history: TrackId[]; historyIndex: number } {
  const base =
    branch && historyIndex >= 0
      ? history.slice(0, historyIndex + 1)
      : history.slice();

  if (base.length > 0 && base[base.length - 1] === trackId) {
    return { history: base, historyIndex: base.length - 1 };
  }

  base.push(trackId);
  if (base.length > MAX_HISTORY_LENGTH) {
    const drop = base.length - MAX_HISTORY_LENGTH;
    const trimmed = base.slice(drop);
    return { history: trimmed, historyIndex: trimmed.length - 1 };
  }
  return { history: base, historyIndex: base.length - 1 };
}

export function createQueueState(params: {
  queueIds: readonly TrackId[];
  activeTrackId?: TrackId | null;
  shuffle?: boolean;
  repeat?: RepeatMode;
  isPlayable?: IsPlayableFn;
  rng?: () => number;
}): QueueState {
  const isPlayable = params.isPlayable ?? (() => true);
  const rng = params.rng ?? Math.random;
  const shuffle = Boolean(params.shuffle);
  const repeat: RepeatMode = params.repeat ?? 'all';
  const activeTrackId = params.activeTrackId ?? null;

  const { entries, nextSeq } = buildEntries(params.queueIds, 1);
  const currentEntryId = activeTrackId
    ? findEntryIdForTrack(entries, activeTrackId)
    : null;

  const eligible = getDistinctPlayableIds(entries, isPlayable);
  const shuffleHeardIds =
    shuffle && activeTrackId && eligible.includes(activeTrackId)
      ? [activeTrackId]
      : [];
  const shuffleOrder = shuffle
    ? buildShuffleCycle(eligible, activeTrackId, rng)
    : [];

  const history = activeTrackId ? [activeTrackId] : [];
  const historyIndex = history.length - 1;

  return {
    entries,
    queueIds: entries.map((e) => e.trackId),
    revision: 1,
    currentEntryId,
    activeTrackId,
    shuffle,
    repeat,
    shuffleOrder,
    shuffleHeardIds,
    history,
    historyIndex,
    nextEntrySeq: nextSeq,
  };
}

/**
 * Computes the remaining unheard distinct track IDs for the active shuffle cycle.
 * Pure, zero RNG calls, never mutates state.
 */
function getRemainingShuffleIds(
  state: QueueState,
  isPlayable: IsPlayableFn
): TrackId[] {
  const eligible = getDistinctPlayableIds(state.entries, isPlayable);
  if (eligible.length === 0) return [];
  const eligibleSet = new Set(eligible);
  const heardSet = new Set(state.shuffleHeardIds);

  const ordered = state.shuffleOrder.filter(
    (id) => eligibleSet.has(id) && !heardSet.has(id) && id !== state.activeTrackId
  );

  // Include any newly added eligible tracks not yet present in shuffleOrder
  const inOrderSet = new Set(state.shuffleOrder);
  for (const id of eligible) {
    if (!inOrderSet.has(id) && !heardSet.has(id) && id !== state.activeTrackId) {
      ordered.push(id);
    }
  }
  return ordered;
}

/**
 * Read-only peek of the next (dir = 1) or previous (dir = -1) track decision.
 * NEVER mutates state, NEVER consumes shuffle items, and NEVER draws randomness.
 */
export function peekNextCandidate(
  state: QueueState,
  isPlayable: IsPlayableFn,
  dir: 1 | -1
): CandidateDecision | null {
  // Previous (dir = -1)
  if (dir === -1) {
    if (state.historyIndex > 0) {
      for (let i = state.historyIndex - 1; i >= 0; i--) {
        const candidateId = state.history[i];
        if (isPlayable(candidateId)) {
          return {
            trackId: candidateId,
            entryId: findEntryIdForTrack(state.entries, candidateId),
            reason: 'history',
            nextHistoryIndex: i,
            revision: state.revision,
          };
        }
      }
    }

    // In shuffle mode, Previous strictly follows history — never picks an unheard track
    if (state.shuffle) return null;

    const playable = state.entries.filter((e) => isPlayable(e.trackId));
    if (playable.length === 0) return null;

    const cursorIdx = resolveCursorIndex(playable, state.currentEntryId);
    if (cursorIdx === -1) {
      return null;
    }

    const rawPrev = cursorIdx - 1;
    if (rawPrev >= 0) {
      return {
        trackId: playable[rawPrev].trackId,
        entryId: playable[rawPrev].entryId,
        reason: 'linear',
        revision: state.revision,
      };
    }
    if (state.repeat === 'off') return null;
    const wrapped = playable[playable.length - 1];
    return {
      trackId: wrapped.trackId,
      entryId: wrapped.entryId,
      reason: 'wrap',
      revision: state.revision,
    };
  }

  // Forward (dir = 1): walk forward history before drawing a new track
  if (state.historyIndex >= 0 && state.historyIndex < state.history.length - 1) {
    for (let i = state.historyIndex + 1; i < state.history.length; i++) {
      const candidateId = state.history[i];
      if (isPlayable(candidateId)) {
        return {
          trackId: candidateId,
          entryId: findEntryIdForTrack(state.entries, candidateId),
          reason: 'history',
          nextHistoryIndex: i,
          revision: state.revision,
        };
      }
    }
  }

  // Shuffle mode: consume precomputed Fisher-Yates cycle (zero RNG during peek)
  if (state.shuffle) {
    const eligible = getDistinctPlayableIds(state.entries, isPlayable);
    if (eligible.length === 0) return null;

    if (eligible.length === 1) {
      const onlyId = eligible[0];
      if (state.activeTrackId === onlyId && state.repeat === 'off') {
        return null;
      }
      if (state.activeTrackId === onlyId && state.repeat !== 'off') {
        return {
          trackId: onlyId,
          entryId: findEntryIdForTrack(state.entries, onlyId),
          reason: 'wrap',
          revision: state.revision,
        };
      }
      return {
        trackId: onlyId,
        entryId: findEntryIdForTrack(state.entries, onlyId),
        reason: 'shuffle',
        revision: state.revision,
      };
    }

    const remaining = getRemainingShuffleIds(state, isPlayable);
    if (remaining.length > 0) {
      const nextId = remaining[0];
      return {
        trackId: nextId,
        entryId: findEntryIdForTrack(state.entries, nextId),
        reason: 'shuffle',
        revision: state.revision,
      };
    }

    // Cycle exhausted
    if (state.repeat === 'off') return null;

    // Fallback when repeat !== 'off' and remaining was unexpectedly empty
    const fallback = eligible.find((id) => id !== state.activeTrackId) ?? eligible[0];
    return {
      trackId: fallback,
      entryId: findEntryIdForTrack(state.entries, fallback),
      reason: 'wrap',
      revision: state.revision,
    };
  }

  // Linear mode: explicit cursor (absent active X starts at index 0 -> A)
  const playable = state.entries.filter((e) => isPlayable(e.trackId));
  if (playable.length === 0) return null;

  const cursorIdx = resolveCursorIndex(playable, state.currentEntryId);
  if (cursorIdx === -1) {
    const first = playable[0];
    return {
      trackId: first.trackId,
      entryId: first.entryId,
      reason: 'absent-start',
      revision: state.revision,
    };
  }

  const rawNext = cursorIdx + 1;
  if (rawNext < playable.length) {
    const next = playable[rawNext];
    return {
      trackId: next.trackId,
      entryId: next.entryId,
      reason: 'linear',
      revision: state.revision,
    };
  }

  if (state.repeat === 'off') return null;
  const wrapped = playable[0];
  return {
    trackId: wrapped.trackId,
    entryId: wrapped.entryId,
    reason: 'wrap',
    revision: state.revision,
  };
}

/**
 * Returns the exact ordered Up Next track IDs matching peekNextCandidate(1).
 * Pure, read-only, zero RNG calls.
 */
export function getUpNextIds(
  state: QueueState,
  isPlayable: IsPlayableFn
): TrackId[] {
  const forwardHistory: TrackId[] = [];
  if (state.historyIndex >= 0 && state.historyIndex < state.history.length - 1) {
    for (let i = state.historyIndex + 1; i < state.history.length; i++) {
      const id = state.history[i];
      if (isPlayable(id)) forwardHistory.push(id);
    }
  }

  if (state.shuffle) {
    const remaining = getRemainingShuffleIds(state, isPlayable);
    const seen = new Set(forwardHistory);
    const out = [...forwardHistory];
    for (const id of remaining) {
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }

  const playable = state.entries.filter((e) => isPlayable(e.trackId));
  if (playable.length === 0) return forwardHistory;

  const cursorIdx = resolveCursorIndex(playable, state.currentEntryId);
  const linearSlice =
    cursorIdx >= 0
      ? playable.slice(cursorIdx + 1).map((e) => e.trackId)
      : playable.map((e) => e.trackId);

  if (forwardHistory.length === 0) return linearSlice;
  return [...forwardHistory, ...linearSlice];
}

/**
 * Commits a successful track selection to cursor, shuffle cycle, and history.
 * Only call after a selection is genuinely committed (never on preview/preload/failed load).
 */
export function commitTrackSelection(
  state: QueueState,
  trackId: TrackId,
  isPlayable: IsPlayableFn,
  options: CommitOptions = {}
): QueueState {
  const rng = options.rng ?? Math.random;
  const mode = options.mode ?? 'manual';

  let history: TrackId[];
  let historyIndex: number;

  if (
    mode === 'history' &&
    typeof options.fromHistoryIndex === 'number' &&
    options.fromHistoryIndex >= 0 &&
    options.fromHistoryIndex < state.history.length
  ) {
    history = state.history.slice();
    historyIndex = options.fromHistoryIndex;
  } else {
    const updated = appendHistory(
      state.history,
      state.historyIndex,
      trackId,
      mode === 'manual'
    );
    history = updated.history;
    historyIndex = updated.historyIndex;
  }

  const currentEntryId = findEntryIdForTrack(
    state.entries,
    trackId,
    options.entryId
  );

  let shuffleOrder = state.shuffleOrder;
  let shuffleHeardIds = state.shuffleHeardIds;

  if (state.shuffle) {
    const eligible = getDistinctPlayableIds(state.entries, isPlayable);
    const eligibleSet = new Set(eligible);
    const nextHeard = state.shuffleHeardIds.filter((id) => eligibleSet.has(id));
    if (eligibleSet.has(trackId) && !nextHeard.includes(trackId)) {
      nextHeard.push(trackId);
    }

    const unheardRemaining = eligible.filter((id) => !nextHeard.includes(id));

    if (eligible.length > 1 && unheardRemaining.length === 0 && state.repeat !== 'off') {
      // Current cycle just completed on `trackId`: roll next cycle now avoiding immediate repeat
      shuffleOrder = buildShuffleCycle(eligible, trackId, rng);
      shuffleHeardIds = [];
    } else {
      shuffleHeardIds = nextHeard;
      // Ensure shuffleOrder stays in sync if eligible items were added
      if (shuffleOrder.length === 0 && eligible.length > 0) {
        shuffleOrder = buildShuffleCycle(eligible, trackId, rng);
      }
    }
  }

  return {
    ...state,
    currentEntryId,
    activeTrackId: trackId,
    shuffleOrder,
    shuffleHeardIds,
    history,
    historyIndex,
  };
}

export function replaceQueue(
  state: QueueState,
  queueIds: readonly TrackId[],
  isPlayable: IsPlayableFn,
  options: { activeTrackId?: TrackId | null; rng?: () => number } = {}
): QueueState {
  const rng = options.rng ?? Math.random;
  const { entries, nextSeq } = buildEntries(queueIds, state.nextEntrySeq);
  const nextActiveId =
    options.activeTrackId !== undefined
      ? options.activeTrackId
      : state.activeTrackId;

  const currentEntryId = nextActiveId
    ? findEntryIdForTrack(entries, nextActiveId, state.currentEntryId)
    : null;

  const eligible = getDistinctPlayableIds(entries, isPlayable);
  const eligibleSet = new Set(eligible);
  const keptHeard = state.shuffleHeardIds.filter((id) => eligibleSet.has(id));
  if (
    state.shuffle &&
    nextActiveId &&
    eligibleSet.has(nextActiveId) &&
    !keptHeard.includes(nextActiveId)
  ) {
    keptHeard.push(nextActiveId);
  }

  const shuffleOrder = state.shuffle
    ? buildShuffleCycle(eligible, nextActiveId, rng)
    : [];

  return {
    ...state,
    entries,
    queueIds: entries.map((e) => e.trackId),
    revision: state.revision + 1,
    currentEntryId,
    activeTrackId: nextActiveId,
    shuffleOrder,
    shuffleHeardIds: state.shuffle ? keptHeard : [],
    nextEntrySeq: nextSeq,
  };
}

export function addQueueItem(
  state: QueueState,
  trackId: TrackId,
  isPlayable: IsPlayableFn,
  position: 'end' | 'next' = 'end'
): QueueState {
  const entry: QueueEntry = { entryId: `qe-${state.nextEntrySeq}`, trackId };
  let entries: QueueEntry[];

  if (position === 'next' && state.currentEntryId) {
    const idx = state.entries.findIndex((e) => e.entryId === state.currentEntryId);
    if (idx >= 0) {
      entries = [
        ...state.entries.slice(0, idx + 1),
        entry,
        ...state.entries.slice(idx + 1),
      ];
    } else {
      entries = [...state.entries, entry];
    }
  } else {
    entries = [...state.entries, entry];
  }

  const eligibleSet = new Set(getDistinctPlayableIds(entries, isPlayable));
  const shuffleOrder =
    state.shuffle &&
    eligibleSet.has(trackId) &&
    !state.shuffleOrder.includes(trackId)
      ? [...state.shuffleOrder, trackId]
      : state.shuffleOrder;

  return {
    ...state,
    entries,
    queueIds: entries.map((e) => e.trackId),
    revision: state.revision + 1,
    shuffleOrder,
    nextEntrySeq: state.nextEntrySeq + 1,
  };
}

/**
 * Removes an entry by `entryId` or by `trackId` (preferring an upcoming duplicate
 * over the currently playing entry so clicking X in Up Next never drops Now Playing).
 */
export function removeQueueItem(
  state: QueueState,
  target: { entryId?: string; trackId?: TrackId }
): QueueState {
  let removeIdx = -1;
  if (target.entryId) {
    removeIdx = state.entries.findIndex((e) => e.entryId === target.entryId);
  } else if (target.trackId) {
    const cursorIdx = state.currentEntryId
      ? state.entries.findIndex((e) => e.entryId === state.currentEntryId)
      : -1;
    // Prefer first matching entry AFTER the active cursor (Up Next row)
    if (cursorIdx >= 0) {
      for (let i = cursorIdx + 1; i < state.entries.length; i++) {
        if (state.entries[i].trackId === target.trackId) {
          removeIdx = i;
          break;
        }
      }
    }
    if (removeIdx === -1) {
      removeIdx = state.entries.findIndex((e) => e.trackId === target.trackId);
    }
  }

  if (removeIdx < 0) return state;

  const removed = state.entries[removeIdx];
  const entries = [
    ...state.entries.slice(0, removeIdx),
    ...state.entries.slice(removeIdx + 1),
  ];

  const stillHasTrack = entries.some((e) => e.trackId === removed.trackId);
  const currentEntryId =
    state.currentEntryId === removed.entryId ? null : state.currentEntryId;

  return {
    ...state,
    entries,
    queueIds: entries.map((e) => e.trackId),
    revision: state.revision + 1,
    currentEntryId,
    shuffleOrder: stillHasTrack
      ? state.shuffleOrder
      : state.shuffleOrder.filter((id) => id !== removed.trackId),
    shuffleHeardIds: stillHasTrack
      ? state.shuffleHeardIds
      : state.shuffleHeardIds.filter((id) => id !== removed.trackId),
  };
}

export function clearQueueItems(state: QueueState): QueueState {
  if (!state.activeTrackId) {
    return {
      ...state,
      entries: [],
      queueIds: [],
      revision: state.revision + 1,
      currentEntryId: null,
      shuffleOrder: [],
      shuffleHeardIds: [],
    };
  }

  const keepEntry: QueueEntry = {
    entryId: `qe-${state.nextEntrySeq}`,
    trackId: state.activeTrackId,
  };
  return {
    ...state,
    entries: [keepEntry],
    queueIds: [state.activeTrackId],
    revision: state.revision + 1,
    currentEntryId: keepEntry.entryId,
    shuffleOrder: state.shuffle ? [state.activeTrackId] : [],
    shuffleHeardIds: state.shuffle ? [state.activeTrackId] : [],
    nextEntrySeq: state.nextEntrySeq + 1,
  };
}

export function setShuffleEnabled(
  state: QueueState,
  enabled: boolean,
  isPlayable: IsPlayableFn,
  rng: () => number = Math.random
): QueueState {
  if (state.shuffle === enabled) return state;

  if (!enabled) {
    return {
      ...state,
      shuffle: false,
      revision: state.revision + 1,
      shuffleOrder: [],
      shuffleHeardIds: [],
    };
  }

  const eligible = getDistinctPlayableIds(state.entries, isPlayable);
  const activeIsEligible =
    state.activeTrackId !== null && eligible.includes(state.activeTrackId);

  return {
    ...state,
    shuffle: true,
    revision: state.revision + 1,
    shuffleOrder: buildShuffleCycle(eligible, state.activeTrackId, rng),
    shuffleHeardIds: activeIsEligible && state.activeTrackId ? [state.activeTrackId] : [],
  };
}

export function setRepeatMode(state: QueueState, repeat: RepeatMode): QueueState {
  if (state.repeat === repeat) return state;
  return {
    ...state,
    repeat,
    revision: state.revision + 1,
  };
}

export function cycleRepeatMode(repeat: RepeatMode): RepeatMode {
  return repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
}

export function serializeQueueState(state: QueueState): QueueState {
  return {
    entries: state.entries.map((e) => ({ ...e })),
    queueIds: state.queueIds.slice(),
    revision: state.revision,
    currentEntryId: state.currentEntryId,
    activeTrackId: state.activeTrackId,
    shuffle: state.shuffle,
    repeat: state.repeat,
    shuffleOrder: state.shuffleOrder.slice(),
    shuffleHeardIds: state.shuffleHeardIds.slice(),
    history: state.history.slice(),
    historyIndex: state.historyIndex,
    nextEntrySeq: state.nextEntrySeq,
  };
}
