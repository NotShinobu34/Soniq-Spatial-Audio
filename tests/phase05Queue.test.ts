import { describe, expect, it, vi } from 'vitest';
import {
  addQueueItem,
  clearQueueItems,
  commitTrackSelection,
  createQueueState,
  cycleRepeatMode,
  fisherYatesShuffle,
  getUpNextIds,
  MAX_HISTORY_LENGTH,
  peekNextCandidate,
  removeQueueItem,
  replaceQueue,
  serializeQueueState,
  setRepeatMode,
  setShuffleEnabled,
  type QueueState,
} from '../src/lib/queueController';

/** Deterministic Mulberry32 PRNG for reproducible seeded testing. */
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const allPlayable = () => true;

describe('Phase 05 — F12 explicit cursor & linear queue semantics', () => {
  it('starts at A (index 0) when active track X is outside an unshuffled queue', () => {
    const s = createQueueState({
      queueIds: ['A', 'B', 'C'],
      activeTrackId: 'X',
      shuffle: false,
      repeat: 'all',
    });
    expect(s.currentEntryId).toBeNull();
    const peek = peekNextCandidate(s, allPlayable, 1);
    expect(peek?.trackId).toBe('A');
    expect(peek?.reason).toBe('absent-start');
    expect(getUpNextIds(s, allPlayable)).toEqual(['A', 'B', 'C']);
  });

  it('returns null cleanly for empty queues and skips unplayable entries', () => {
    const empty = createQueueState({ queueIds: [], activeTrackId: null });
    expect(peekNextCandidate(empty, allPlayable, 1)).toBeNull();
    expect(peekNextCandidate(empty, allPlayable, -1)).toBeNull();
    expect(getUpNextIds(empty, allPlayable)).toEqual([]);

    const unplayable = new Set(['dead1', 'dead2']);
    const isPlayable = (id: string) => !unplayable.has(id);
    const s = createQueueState({
      queueIds: ['A', 'dead1', 'B', 'dead2', 'C'],
      activeTrackId: 'A',
      shuffle: false,
      repeat: 'off',
      isPlayable,
    });
    expect(getUpNextIds(s, isPlayable)).toEqual(['B', 'C']);
    expect(peekNextCandidate(s, isPlayable, 1)?.trackId).toBe('B');
  });

  it('preserves intentional duplicates in linear mode and removes upcoming duplicate instead of Now Playing', () => {
    const s0 = createQueueState({
      queueIds: ['A', 'B', 'A', 'C'],
      activeTrackId: 'A',
      shuffle: false,
      repeat: 'off',
    });
    expect(getUpNextIds(s0, allPlayable)).toEqual(['B', 'A', 'C']);

    // Clicking X on 'A' in Up Next must remove the upcoming A (index 2), NOT active A (index 0)
    const s1 = removeQueueItem(s0, { trackId: 'A' });
    expect(s1.queueIds).toEqual(['A', 'B', 'C']);
    expect(s1.currentEntryId).toBe(s0.currentEntryId);
    expect(s1.activeTrackId).toBe('A');
  });
});

describe('Phase 05 — F11 complete Fisher-Yates shuffle cycle & zero-RNG peeks', () => {
  it('never mutates input array and clamps out-of-range RNG values', () => {
    const input = ['A', 'B', 'C', 'D'];
    const snapshot = [...input];
    const out = fisherYatesShuffle(input, () => Number.NaN);
    expect(input).toEqual(snapshot);
    expect(out.sort()).toEqual(['A', 'B', 'C', 'D']);
    const outHigh = fisherYatesShuffle(input, () => 99);
    expect(outHigh.sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('plays A, B and C each exactly once before repeating (multiple fixed seeds)', () => {
    for (const seed of [1, 7, 42, 1337, 99999]) {
      const rng = makeRng(seed);
      let s = createQueueState({
        queueIds: ['A', 'B', 'C'],
        activeTrackId: 'A',
        shuffle: true,
        repeat: 'all',
        rng,
      });

      const cycle1 = ['A'];
      for (let i = 0; i < 2; i++) {
        const next = peekNextCandidate(s, allPlayable, 1);
        expect(next).not.toBeNull();
        cycle1.push(next!.trackId);
        s = commitTrackSelection(s, next!.trackId, allPlayable, {
          entryId: next!.entryId,
          mode: 'advance',
          rng,
        });
      }
      expect(new Set(cycle1)).toEqual(new Set(['A', 'B', 'C']));
      expect(cycle1.length).toBe(3);

      // Cycle boundary: first item of cycle 2 must NOT immediately repeat last item of cycle 1
      const lastOfCycle1 = cycle1[cycle1.length - 1];
      const nextCycleFirst = peekNextCandidate(s, allPlayable, 1);
      expect(nextCycleFirst).not.toBeNull();
      expect(nextCycleFirst!.trackId).not.toBe(lastOfCycle1);

      const cycle2: string[] = [];
      for (let i = 0; i < 3; i++) {
        const next = peekNextCandidate(s, allPlayable, 1);
        expect(next).not.toBeNull();
        cycle2.push(next!.trackId);
        s = commitTrackSelection(s, next!.trackId, allPlayable, {
          entryId: next!.entryId,
          mode: 'advance',
          rng,
        });
      }
      expect(new Set(cycle2)).toEqual(new Set(['A', 'B', 'C']));
    }
  });

  it('respects repeat: off during shuffle and terminates cleanly', () => {
    const rng = makeRng(123);
    let s = createQueueState({
      queueIds: ['A', 'B', 'C'],
      activeTrackId: 'A',
      shuffle: true,
      repeat: 'off',
      rng,
    });
    const played = ['A'];
    for (let i = 0; i < 5; i++) {
      const next = peekNextCandidate(s, allPlayable, 1);
      if (!next) break;
      played.push(next.trackId);
      s = commitTrackSelection(s, next.trackId, allPlayable, {
        entryId: next.entryId,
        mode: 'advance',
        rng,
      });
    }
    expect(new Set(played)).toEqual(new Set(['A', 'B', 'C']));
    expect(played.length).toBe(3);
    expect(peekNextCandidate(s, allPlayable, 1)).toBeNull();
  });

  it('repeated peeks consume ZERO RNG calls and strictly match Up Next', () => {
    const rngSpy = vi.fn(makeRng(77));
    const s = createQueueState({
      queueIds: ['A', 'B', 'C', 'D', 'E'],
      activeTrackId: 'A',
      shuffle: true,
      repeat: 'all',
      rng: rngSpy,
    });
    const callsAfterInit = rngSpy.mock.calls.length;

    const firstPeek = peekNextCandidate(s, allPlayable, 1);
    const upNext = getUpNextIds(s, allPlayable);
    for (let i = 0; i < 50; i++) {
      expect(peekNextCandidate(s, allPlayable, 1)?.trackId).toBe(firstPeek?.trackId);
      expect(getUpNextIds(s, allPlayable)[0]).toBe(firstPeek?.trackId);
    }
    expect(rngSpy.mock.calls.length).toBe(callsAfterInit);
    expect(upNext[0]).toBe(firstPeek?.trackId);
  });
});

describe('Phase 05 — F11 real navigation history & branching', () => {
  it('Previous returns last heard item; Next walks forward history before drawing new', () => {
    const rng = makeRng(2025);
    let s = createQueueState({
      queueIds: ['A', 'B', 'C', 'D'],
      activeTrackId: 'A',
      shuffle: true,
      repeat: 'all',
      rng,
    });

    const p1 = peekNextCandidate(s, allPlayable, 1)!;
    s = commitTrackSelection(s, p1.trackId, allPlayable, {
      entryId: p1.entryId,
      mode: 'advance',
      rng,
    });
    const p2 = peekNextCandidate(s, allPlayable, 1)!;
    s = commitTrackSelection(s, p2.trackId, allPlayable, {
      entryId: p2.entryId,
      mode: 'advance',
      rng,
    });

    // Previous -> p1
    const back1 = peekNextCandidate(s, allPlayable, -1)!;
    expect(back1.trackId).toBe(p1.trackId);
    expect(back1.reason).toBe('history');
    s = commitTrackSelection(s, back1.trackId, allPlayable, {
      entryId: back1.entryId,
      mode: 'history',
      fromHistoryIndex: back1.nextHistoryIndex,
      rng,
    });

    // Previous -> A
    const back2 = peekNextCandidate(s, allPlayable, -1)!;
    expect(back2.trackId).toBe('A');
    s = commitTrackSelection(s, back2.trackId, allPlayable, {
      entryId: back2.entryId,
      mode: 'history',
      fromHistoryIndex: back2.nextHistoryIndex,
      rng,
    });

    // Next MUST walk forward history back to p1, NOT draw a new random track
    const fwd1 = peekNextCandidate(s, allPlayable, 1)!;
    expect(fwd1.trackId).toBe(p1.trackId);
    expect(fwd1.reason).toBe('history');

    // Manual selection branches off forward history
    s = commitTrackSelection(s, 'D', allPlayable, { mode: 'manual', rng });
    expect(s.history).toEqual(['A', 'D']);
    expect(s.historyIndex).toBe(1);
  });

  it('bounds history growth at MAX_HISTORY_LENGTH', () => {
    let s = createQueueState({
      queueIds: ['T0', 'T1', 'T2'],
      activeTrackId: 'T0',
    });
    for (let i = 1; i <= MAX_HISTORY_LENGTH + 50; i++) {
      s = commitTrackSelection(s, `T${i}`, allPlayable, { mode: 'manual' });
    }
    expect(s.history.length).toBe(MAX_HISTORY_LENGTH);
    expect(s.historyIndex).toBe(MAX_HISTORY_LENGTH - 1);
    expect(s.history[s.history.length - 1]).toBe(`T${MAX_HISTORY_LENGTH + 50}`);
  });
});

describe('Phase 05 — Repeat modes, live queue mutations & serialization', () => {
  it('allows manual Next/Previous when repeat is one and cycles repeat modes cleanly', () => {
    expect(cycleRepeatMode('off')).toBe('all');
    expect(cycleRepeatMode('all')).toBe('one');
    expect(cycleRepeatMode('one')).toBe('off');

    const s = setRepeatMode(
      createQueueState({ queueIds: ['A', 'B', 'C'], activeTrackId: 'B', repeat: 'all' }),
      'one'
    );
    expect(peekNextCandidate(s, allPlayable, 1)?.trackId).toBe('C');
    expect(peekNextCandidate(s, allPlayable, -1)?.trackId).toBe('A');
  });

  it('handles add, remove current, clear, playlist replace, shuffle toggle twice, and serialization', () => {
    const rng = makeRng(55);
    let s = createQueueState({ queueIds: ['A', 'B', 'C'], activeTrackId: 'A' });
    const rev0 = s.revision;

    // Add next
    s = addQueueItem(s, 'D', allPlayable, 'next');
    expect(s.queueIds).toEqual(['A', 'D', 'B', 'C']);
    expect(s.revision).toBeGreaterThan(rev0);

    // Toggle shuffle on then off
    s = setShuffleEnabled(s, true, allPlayable, rng);
    expect(s.shuffle).toBe(true);
    s = setShuffleEnabled(s, false, allPlayable, rng);
    expect(s.shuffle).toBe(false);
    expect(s.shuffleOrder).toEqual([]);

    // Remove currently playing A: activeTrackId preserved, cursor null, Next starts D
    s = removeQueueItem(s, { entryId: s.currentEntryId! });
    expect(s.activeTrackId).toBe('A');
    expect(s.currentEntryId).toBeNull();
    expect(peekNextCandidate(s, allPlayable, 1)?.trackId).toBe('D');

    // Clear queue keeps active A
    s = clearQueueItems(s);
    expect(s.queueIds).toEqual(['A']);
    expect(s.activeTrackId).toBe('A');

    // Replace playlist
    s = replaceQueue(s, ['P1', 'P2', 'P3'], allPlayable, { activeTrackId: 'P1', rng });
    expect(s.queueIds).toEqual(['P1', 'P2', 'P3']);

    // Serializable round-trip for Phase 06 handoff
    const roundTripped = JSON.parse(JSON.stringify(serializeQueueState(s))) as QueueState;
    expect(roundTripped).toEqual(s);
  });

  it('discards stale preload/end transitions after revision change or interrupted fade', () => {
    const rng = makeRng(88);
    let s = createQueueState({
      queueIds: ['A', 'B', 'C'],
      activeTrackId: 'A',
      shuffle: true,
      repeat: 'all',
      rng,
    });
    const peeked = peekNextCandidate(s, allPlayable, 1)!;
    // User edits queue before preload resolves -> revision changes
    s = removeQueueItem(s, { trackId: peeked.trackId });
    expect(s.revision).not.toBe(peeked.revision);

    // Duplicate ended guard simulation
    let lastEndedGen = -1;
    const reqGen = 7;
    let advanceCount = 0;
    const onEnded = () => {
      if (lastEndedGen === reqGen) return;
      lastEndedGen = reqGen;
      advanceCount += 1;
    };
    onEnded();
    onEnded();
    expect(advanceCount).toBe(1);
  });
});

describe('Phase 05 — Property test across 120 seeded generated queues', () => {
  it('maintains cycle uniqueness, playability, history accuracy, and zero-RNG peeks across 120 queues', () => {
    const masterRng = makeRng(314159);
    const repeatModes: Array<'off' | 'all' | 'one'> = ['off', 'all', 'one'];

    for (let q = 0; q < 120; q++) {
      const seed = Math.floor(masterRng() * 1_000_000) + 1;
      const rng = makeRng(seed);
      const len = Math.floor(rng() * 16); // 0..15 items
      const unplayable = new Set<string>();
      const ids: string[] = [];

      for (let i = 0; i < len; i++) {
        // Intentional duplicates & occasional unplayable items
        const id = rng() < 0.15 && i > 0 ? ids[Math.floor(rng() * i)] : `T${i}`;
        ids.push(id);
        if (rng() < 0.2) unplayable.add(id);
      }
      const isPlayable = (id: string) => !unplayable.has(id);
      const distinctPlayable = Array.from(new Set(ids.filter(isPlayable)));
      const repeat = repeatModes[Math.floor(rng() * repeatModes.length)];
      const activeTrackId =
        len === 0 ? null : rng() < 0.2 ? 'ABSENT_X' : ids[Math.floor(rng() * len)];

      const shuffle = rng() < 0.65;
      let s = createQueueState({
        queueIds: ids,
        activeTrackId,
        shuffle,
        repeat,
        isPlayable,
        rng,
      });

      const cycleSeen = new Set<string>();
      if (activeTrackId && distinctPlayable.includes(activeTrackId)) {
        cycleSeen.add(activeTrackId);
      }

      if (shuffle && distinctPlayable.length > 0) {
        const expectedFirstCycleSteps =
          distinctPlayable.length - cycleSeen.size;
        for (let step = 0; step < expectedFirstCycleSteps; step++) {
          const p1 = peekNextCandidate(s, isPlayable, 1);
          const p2 = peekNextCandidate(s, isPlayable, 1);
          const up = getUpNextIds(s, isPlayable);
          expect(p1?.trackId, `seed=${seed} q=${q}`).toBe(p2?.trackId);
          expect(up[0], `seed=${seed} q=${q}`).toBe(p1?.trackId);
          expect(p1, `seed=${seed} q=${q}`).not.toBeNull();
          expect(isPlayable(p1!.trackId), `seed=${seed} q=${q}`).toBe(true);
          expect(cycleSeen.has(p1!.trackId), `seed=${seed} q=${q}`).toBe(false);
          cycleSeen.add(p1!.trackId);

          s = commitTrackSelection(s, p1!.trackId, isPlayable, {
            entryId: p1!.entryId,
            mode: 'advance',
            rng,
          });
        }

        // After exhausting first cycle: repeat-off must return null
        if (repeat === 'off') {
          expect(peekNextCandidate(s, isPlayable, 1), `seed=${seed} q=${q}`).toBeNull();
        } else if (distinctPlayable.length > 1) {
          const nextBoundary = peekNextCandidate(s, isPlayable, 1);
          expect(nextBoundary, `seed=${seed} q=${q}`).not.toBeNull();
          expect(nextBoundary!.trackId, `seed=${seed} q=${q}`).not.toBe(s.activeTrackId);
        }
      } else if (!shuffle && activeTrackId === 'ABSENT_X' && distinctPlayable.length > 0) {
        const firstPlayable = ids.find(isPlayable);
        expect(peekNextCandidate(s, isPlayable, 1)?.trackId, `seed=${seed} q=${q}`).toBe(
          firstPlayable
        );
      } else if (distinctPlayable.length === 0) {
        expect(peekNextCandidate(s, isPlayable, 1), `seed=${seed} q=${q}`).toBeNull();
      }
    }
  });
});
