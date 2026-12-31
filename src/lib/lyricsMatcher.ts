import {
  buildLyricsRecordingIdentity,
  foldSpacingToken,
  type LyricsRecordingIdentity,
  type LyricsVersionKind,
} from './lyricsIdentity';

export type DisqualificationReason =
  | 'empty_title'
  | 'missing_artist'
  | 'title_mismatch'
  | 'primary_artist_mismatch'
  | 'shared_partial_artist_name'
  | 'recording_id_mismatch'
  | 'cross_provider_id_mismatch'
  | 'version_mismatch'
  | 'instrumental_conflict'
  | 'duration_mismatch'
  | 'radio_edit_duration_mismatch';

export type ArtistMatchTier =
  | 'exact-primary'
  | 'exact-primary-feat-diff'
  | 'full-credit-member';

export type DurationTier =
  | 'strong'
  | 'acceptable'
  | 'weak'
  | 'unknown'
  | 'trusted-id-override';

export interface LyricsCandidateInput {
  id?: string | number;
  provider?: string;
  providerTrackId?: string;
  recordingId?: string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number | null;
  instrumental?: boolean;
  hasSyncedLyrics: boolean;
  hasPlainLyrics: boolean;
  sourceKind?: 'exact-get' | 'search' | 'secondary';
}

export interface LyricsMatchScoreBreakdown {
  titleScore: number;    // 0..35
  artistScore: number;   // 0..35
  durationScore: number; // 0..15
  versionScore: number;  // 0..10
  albumScore: number;    // 0..5
}

export interface LyricsMatchEvaluation {
  eligible: boolean;
  disqualificationReason?: DisqualificationReason;
  score: number; // 0..100 explainable engineering weight (not a probability)
  breakdown: LyricsMatchScoreBreakdown;
  artistMatchTier?: ArtistMatchTier;
  durationTier: DurationTier;
  durationDiffSec: number | null;
  exactVersionMatch: boolean;
  identity: LyricsRecordingIdentity;
  tieBreakKey: string;
}

const SOFT_VARIANT_VERSIONS = new Set<LyricsVersionKind>(['original', 'lyric-video', 'remastered']);

/**
 * Checks whether two recording versions can represent the same lyrics text safely.
 * Returns:
 * - `'exact'` when both refer to the same version kind
 * - `'compatible'` when minor release labels (remastered / lyric-video / radio-edit) differ
 * - `'incompatible'` when recording performances/arrangements conflict
 */
export function compareVersionCompatibility(
  reqVersion: LyricsVersionKind,
  candVersion: LyricsVersionKind,
  candInstrumental: boolean,
  durationDiffSec: number | null
): 'exact' | 'compatible' | 'incompatible' | 'instrumental_conflict' | 'radio_edit_duration_mismatch' {
  const reqIsInst = reqVersion === 'instrumental' || reqVersion === 'karaoke';
  const candIsInst =
    candInstrumental || candVersion === 'instrumental' || candVersion === 'karaoke';

  if (reqIsInst !== candIsInst) {
    return 'instrumental_conflict';
  }
  if (reqVersion === candVersion) {
    return 'exact';
  }
  // Both instrumental/karaoke variants
  if (reqIsInst && candIsInst) {
    return 'compatible';
  }
  // Original <-> lyric-video / remastered are compatible (exact version still scores higher)
  if (SOFT_VARIANT_VERSIONS.has(reqVersion) && SOFT_VARIANT_VERSIONS.has(candVersion)) {
    return 'compatible';
  }
  // Radio-edit <-> original only if duration agrees within <= 5s
  if (
    (reqVersion === 'radio-edit' && SOFT_VARIANT_VERSIONS.has(candVersion)) ||
    (candVersion === 'radio-edit' && SOFT_VARIANT_VERSIONS.has(reqVersion))
  ) {
    if (durationDiffSec !== null && durationDiffSec <= 5) {
      return 'compatible';
    }
    return 'radio_edit_duration_mismatch';
  }
  // Slowed + reverb combo tags remain compatible only with exact sibling tags
  if (
    (reqVersion === 'slowed' && candVersion === 'reverb') ||
    (reqVersion === 'reverb' && candVersion === 'slowed')
  ) {
    return 'compatible';
  }
  return 'incompatible';
}

function hasSharedSingleWordOnly(a: string, b: string): boolean {
  const ta = a.split(' ').filter((w) => w.length >= 2);
  const tb = b.split(' ').filter((w) => w.length >= 2);
  if (ta.length === 0 || tb.length === 0) return false;
  const setB = new Set(tb);
  let shared = 0;
  for (const w of ta) {
    if (setB.has(w)) shared += 1;
  }
  return shared > 0 && shared < Math.max(ta.length, tb.length);
}

function buildTieBreakKey(
  candidate: LyricsCandidateInput,
  identity: LyricsRecordingIdentity
): string {
  return JSON.stringify([
    identity.recordingId,
    candidate.id !== undefined ? String(candidate.id) : '',
    identity.normalizedTitle,
    identity.normalizedPrimaryArtist,
    identity.normalizedAlbum,
    identity.versionKind,
    identity.durationSec === null ? 'unknown' : Math.round(identity.durationSec),
  ]);
}

function disqualified(
  reason: DisqualificationReason,
  identity: LyricsRecordingIdentity,
  tieBreakKey: string,
  durationDiffSec: number | null = null
): LyricsMatchEvaluation {
  return {
    eligible: false,
    disqualificationReason: reason,
    score: 0,
    breakdown: {
      titleScore: 0,
      artistScore: 0,
      durationScore: 0,
      versionScore: 0,
      albumScore: 0,
    },
    durationTier: 'unknown',
    durationDiffSec,
    exactVersionMatch: false,
    identity,
    tieBreakKey,
  };
}

/**
 * Two-stage recording identity matcher:
 * - Stage A: Strict hard disqualifications (a high numeric score can NEVER
 *   override a confirmed artist, title, version, recordingId, or duration mismatch).
 * - Stage B: Explainable 0..100 confidence ranking (`35/35/15/10/5`).
 */
export function evaluateLyricsCandidate(
  request: LyricsRecordingIdentity,
  candidate: LyricsCandidateInput
): LyricsMatchEvaluation {
  const candIdentity = buildLyricsRecordingIdentity({
    trackId: candidate.id !== undefined ? String(candidate.id) : '',
    provider: candidate.provider ?? request.provider,
    providerTrackId: candidate.providerTrackId ?? '',
    recordingId: candidate.recordingId ?? '',
    title: candidate.trackName ?? '',
    artist: candidate.artistName ?? '',
    album: candidate.albumName ?? '',
    durationSec: candidate.duration ?? null,
    versionKind: candidate.instrumental ? 'instrumental' : undefined,
  });

  const tieBreakKey = buildTieBreakKey(candidate, candIdentity);

  // Stage A.1: Title presence & exact base-title agreement
  if (!request.normalizedTitle || !candIdentity.normalizedTitle) {
    return disqualified('empty_title', candIdentity, tieBreakKey);
  }

  let titleScore = 0;
  if (candIdentity.normalizedTitle === request.normalizedTitle) {
    titleScore = 35;
  } else if (
    foldSpacingToken(candIdentity.normalizedTitle) === foldSpacingToken(request.normalizedTitle) &&
    candIdentity.normalizedTitle.length >= 3
  ) {
    titleScore = 32;
  } else {
    return disqualified('title_mismatch', candIdentity, tieBreakKey);
  }

  // Stage A.2: Primary artist validation (missing metadata never auto-passes)
  if (!candIdentity.normalizedPrimaryArtist) {
    return disqualified('missing_artist', candIdentity, tieBreakKey);
  }
  if (!request.normalizedPrimaryArtist) {
    return disqualified('missing_artist', candIdentity, tieBreakKey);
  }

  let artistScore = 0;
  let artistMatchTier: ArtistMatchTier;

  const samePrimary =
    candIdentity.normalizedPrimaryArtist === request.normalizedPrimaryArtist ||
    (foldSpacingToken(candIdentity.normalizedPrimaryArtist) ===
      foldSpacingToken(request.normalizedPrimaryArtist) &&
      request.normalizedPrimaryArtist.length >= 3);

  if (samePrimary) {
    const reqFeatSet = new Set(request.normalizedFeaturedArtists);
    const candFeatSet = new Set(candIdentity.normalizedFeaturedArtists);
    const featsMatch =
      reqFeatSet.size === candFeatSet.size &&
      [...reqFeatSet].every((f) => candFeatSet.has(f));
    if (featsMatch) {
      artistScore = 35;
      artistMatchTier = 'exact-primary';
    } else {
      artistScore = 32;
      artistMatchTier = 'exact-primary-feat-diff';
    }
  } else if (
    // Allow full exact credit match (NOT partial word match!) when a secondary listed artist equals the full primary artist
    candIdentity.normalizedArtists.includes(request.normalizedPrimaryArtist)
  ) {
    artistScore = 24;
    artistMatchTier = 'full-credit-member';
  } else if (
    hasSharedSingleWordOnly(
      request.normalizedPrimaryArtist,
      candIdentity.normalizedPrimaryArtist
    )
  ) {
    return disqualified('shared_partial_artist_name', candIdentity, tieBreakKey);
  } else {
    return disqualified('primary_artist_mismatch', candIdentity, tieBreakKey);
  }

  // Stage A.3: Cross-provider / trusted recording ID integrity
  const sameProviderScope =
    Boolean(request.provider) &&
    Boolean(candIdentity.provider) &&
    request.provider === candIdentity.provider;

  const hasTrustedSameRecordingId =
    sameProviderScope &&
    Boolean(request.recordingId) &&
    Boolean(candIdentity.recordingId) &&
    request.recordingId === candIdentity.recordingId;

  if (
    sameProviderScope &&
    request.recordingId &&
    candIdentity.recordingId &&
    request.recordingId !== candIdentity.recordingId
  ) {
    return disqualified('recording_id_mismatch', candIdentity, tieBreakKey);
  }

  if (
    sameProviderScope &&
    request.providerTrackId &&
    candIdentity.providerTrackId &&
    request.providerTrackId !== candIdentity.providerTrackId
  ) {
    return disqualified('cross_provider_id_mismatch', candIdentity, tieBreakKey);
  }

  // Stage A.4: Duration validation (with short-track proportionality & unknown penalty)
  let durationDiffSec: number | null = null;
  let durationScore = 0;
  let durationTier: DurationTier = 'unknown';

  if (request.durationSec !== null && candIdentity.durationSec !== null) {
    durationDiffSec = Math.abs(request.durationSec - candIdentity.durationSec);
    const isShortTrack = request.durationSec < 60;
    const strongLimit = isShortTrack ? Math.min(2, Math.max(1, request.durationSec * 0.04)) : 2;
    const acceptableLimit = isShortTrack ? Math.min(5, Math.max(2, request.durationSec * 0.08)) : 5;
    const maxLimit = isShortTrack ? Math.min(10, Math.max(3, request.durationSec * 0.12)) : 10;

    if (durationDiffSec <= strongLimit) {
      durationScore = 15;
      durationTier = 'strong';
    } else if (durationDiffSec <= acceptableLimit) {
      durationScore = 11;
      durationTier = 'acceptable';
    } else if (durationDiffSec <= maxLimit) {
      // Low confidence: requires exact title + exact primary artist
      if (titleScore < 35 || artistMatchTier === 'full-credit-member') {
        return disqualified('duration_mismatch', candIdentity, tieBreakKey, durationDiffSec);
      }
      durationScore = 5;
      durationTier = 'weak';
    } else if (hasTrustedSameRecordingId) {
      durationScore = 5;
      durationTier = 'trusted-id-override';
    } else {
      return disqualified('duration_mismatch', candIdentity, tieBreakKey, durationDiffSec);
    }
  } else {
    // Unknown duration never scores as a match
    durationScore = 0;
    durationTier = 'unknown';
  }

  // Stage A.5: Version compatibility (live/remix/cover/instrumental/etc.)
  const versionCompat = compareVersionCompatibility(
    request.versionKind,
    candIdentity.versionKind,
    Boolean(candidate.instrumental),
    durationDiffSec
  );

  if (versionCompat === 'instrumental_conflict') {
    return disqualified('instrumental_conflict', candIdentity, tieBreakKey, durationDiffSec);
  }
  if (versionCompat === 'radio_edit_duration_mismatch') {
    return disqualified('radio_edit_duration_mismatch', candIdentity, tieBreakKey, durationDiffSec);
  }
  if (versionCompat === 'incompatible') {
    return disqualified('version_mismatch', candIdentity, tieBreakKey, durationDiffSec);
  }

  const exactVersionMatch = versionCompat === 'exact';
  const versionScore = exactVersionMatch ? 10 : candIdentity.versionKind === 'radio-edit' || request.versionKind === 'radio-edit' ? 7 : 8;

  // Stage B: Album consistency (0..5, placeholder-free)
  let albumScore = 0;
  if (request.normalizedAlbum && candIdentity.normalizedAlbum) {
    if (request.normalizedAlbum === candIdentity.normalizedAlbum) {
      albumScore = 5;
    } else if (
      request.normalizedAlbum.length >= 4 &&
      candIdentity.normalizedAlbum.length >= 4 &&
      (request.normalizedAlbum.includes(candIdentity.normalizedAlbum) ||
        candIdentity.normalizedAlbum.includes(request.normalizedAlbum))
    ) {
      albumScore = 3;
    }
  }

  const score = titleScore + artistScore + durationScore + versionScore + albumScore;

  return {
    eligible: true,
    score,
    breakdown: {
      titleScore,
      artistScore,
      durationScore,
      versionScore,
      albumScore,
    },
    artistMatchTier,
    durationTier,
    durationDiffSec,
    exactVersionMatch,
    identity: candIdentity,
    tieBreakKey,
  };
}

function artistTierRank(tier?: ArtistMatchTier): number {
  if (tier === 'exact-primary') return 3;
  if (tier === 'exact-primary-feat-diff') return 2;
  if (tier === 'full-credit-member') return 1;
  return 0;
}

/**
 * Deterministic order-independent comparator:
 * 1. Higher identity confidence score
 * 2. Stronger primary artist tier
 * 3. Exact version match
 * 4. Closer duration (known beats unknown)
 * 5. Higher album agreement
 * 6. Synced lyrics preferred ONLY among equivalent recording identities
 * 7. Stable lexicographic tieBreakKey
 */
export function compareLyricsEvaluations(
  a: { eval: LyricsMatchEvaluation; hasSynced: boolean; hasPlain: boolean },
  b: { eval: LyricsMatchEvaluation; hasSynced: boolean; hasPlain: boolean }
): number {
  if (b.eval.score !== a.eval.score) return b.eval.score - a.eval.score;

  const tierDiff = artistTierRank(b.eval.artistMatchTier) - artistTierRank(a.eval.artistMatchTier);
  if (tierDiff !== 0) return tierDiff;

  if (b.eval.exactVersionMatch !== a.eval.exactVersionMatch) {
    return b.eval.exactVersionMatch ? 1 : -1;
  }

  const aHasDur = a.eval.durationDiffSec !== null;
  const bHasDur = b.eval.durationDiffSec !== null;
  if (aHasDur !== bHasDur) return bHasDur ? 1 : -1;
  if (aHasDur && bHasDur && a.eval.durationDiffSec !== b.eval.durationDiffSec) {
    return a.eval.durationDiffSec! - b.eval.durationDiffSec!;
  }

  if (b.eval.breakdown.albumScore !== a.eval.breakdown.albumScore) {
    return b.eval.breakdown.albumScore - a.eval.breakdown.albumScore;
  }

  if (b.hasSynced !== a.hasSynced) {
    return b.hasSynced ? 1 : -1;
  }

  if (b.hasPlain !== a.hasPlain) {
    return b.hasPlain ? 1 : -1;
  }

  return a.eval.tieBreakKey.localeCompare(b.eval.tieBreakKey);
}

/**
 * Determines whether a synced candidate may safely supersede an existing plain match.
 * Core rule: Correct recording identity takes priority over sync availability.
 */
export function canSyncedSupersedePlain(
  syncedEval: LyricsMatchEvaluation,
  plainEval: LyricsMatchEvaluation
): boolean {
  if (!syncedEval.eligible) return false;
  if (!plainEval.eligible) return true;
  if (syncedEval.artistMatchTier !== 'exact-primary' && plainEval.artistMatchTier === 'exact-primary') {
    return false;
  }
  if (syncedEval.durationTier === 'unknown' && plainEval.durationTier !== 'unknown') {
    return false;
  }
  if (syncedEval.durationTier === 'weak' && (plainEval.durationTier === 'strong' || plainEval.durationTier === 'acceptable')) {
    return false;
  }
  if (!syncedEval.exactVersionMatch && plainEval.exactVersionMatch) {
    return false;
  }
  return syncedEval.score >= plainEval.score;
}
