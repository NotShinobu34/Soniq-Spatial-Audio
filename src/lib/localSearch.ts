import type { Track, TrackId } from '../types/soniq';
import { classifyVersionKind } from './searchProviders';

/**
 * Small bounded alias map for common Romanized/script spelling variants used in
 * local library matching. This is intentionally NOT a full cross-script
 * transliteration engine.
 */
const BOUNDED_VARIANT_GROUPS: readonly (readonly string[])[] = [
  ['kesariya', 'keshariya', 'केसरिया'],
  ['tum hi ho', 'tumi ho', 'तुम ही हो'],
  ['arijit', 'arjit', 'अरिजीत'],
  ['rahman', 'rehman', 'रहमान'],
  ['channa', 'chana', 'चन्ना'],
  ['mereya', 'meriya', 'मेरेया'],
  ['aashiqui', 'ashiqui', 'आशिकी'],
  ['raataan', 'raatan', 'रातां'],
];

const ALIAS_LOOKUP = new Map<string, string[]>();
for (const group of BOUNDED_VARIANT_GROUPS) {
  for (const term of group) {
    ALIAS_LOOKUP.set(term, [...group]);
  }
}

export interface LocalSearchEntry {
  track: Track;
  titleNorm: string;
  artistNorm: string;
  albumNorm: string;
  genreNorm: string;
  filenameNorm: string;
  combinedNorm: string;
  combinedFold: string;
  tokens: string[];
  foldTokens: string[];
  versionKind: 'original' | 'remix' | 'cover' | 'live' | 'lyric-video';
}

export interface LocalSearchIndex {
  entries: Map<TrackId, LocalSearchEntry>;
}

/**
 * Preserves letters, numbers, and Unicode combining marks (\p{M}) so Devanagari,
 * Tamil, Telugu, Malayalam, Kannada, Bengali, and accented Latin stay intact.
 */
export function normalizeLocalText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function foldLocalSpelling(value: string): string {
  return normalizeLocalText(value)
    .replace(/ph/g, 'f')
    .replace(/ck|c(?=[aou])/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/aa+/g, 'a')
    .replace(/ee+|ii+/g, 'i')
    .replace(/oo+|uu+/g, 'u')
    .replace(/sh/g, 's')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/([a-z])\1+/g, '$1');
}

function boundedEditDistance(a: string, b: string, maxDist: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;

  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) dp[i][0] = i;
  for (let j = 0; j < cols; j += 1) dp[0][j] = j;

  for (let i = 1; i < rows; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[a.length][b.length];
}

function expandBoundedAliases(textNorm: string): string[] {
  const extras: string[] = [];
  for (const [term, group] of ALIAS_LOOKUP.entries()) {
    if (textNorm.includes(term)) {
      for (const variant of group) {
        if (variant !== term) extras.push(variant);
      }
    }
  }
  return extras;
}

export function buildLocalSearchEntry(track: Track): LocalSearchEntry {
  const titleNorm = normalizeLocalText(track.title);
  const artistNorm = normalizeLocalText(track.artist);
  const albumNorm = normalizeLocalText(track.album);
  const genreNorm = normalizeLocalText(track.genre);
  const rawFilename =
    track.source === 'local' || track.provider === 'local'
      ? `${track.artist} ${track.title}`
      : track.providerTrackId ?? '';
  const filenameNorm = normalizeLocalText(rawFilename.replace(/[._-]+/g, ' '));

  const baseText = `${titleNorm} ${artistNorm} ${albumNorm} ${genreNorm} ${filenameNorm}`.trim();
  const aliasExtras = expandBoundedAliases(baseText);
  const combinedNorm =
    aliasExtras.length > 0 ? `${baseText} ${aliasExtras.join(' ')}` : baseText;
  const combinedFold = foldLocalSpelling(combinedNorm);
  const tokens = Array.from(new Set(combinedNorm.split(' ').filter(Boolean)));
  const foldTokens = Array.from(new Set(combinedFold.split(' ').filter(Boolean)));

  return {
    track,
    titleNorm,
    artistNorm,
    albumNorm,
    genreNorm,
    filenameNorm,
    combinedNorm,
    combinedFold,
    tokens,
    foldTokens,
    versionKind: track.versionKind ?? classifyVersionKind(track.title, track.album),
  };
}

export function buildLocalSearchIndex(tracks: readonly Track[]): LocalSearchIndex {
  const entries = new Map<TrackId, LocalSearchEntry>();
  for (const track of tracks) {
    entries.set(track.id, buildLocalSearchEntry(track));
  }
  return { entries };
}

export function upsertLocalSearchEntry(
  index: LocalSearchIndex,
  track: Track
): void {
  index.entries.set(track.id, buildLocalSearchEntry(track));
}

export function removeLocalSearchEntry(
  index: LocalSearchIndex,
  trackId: TrackId
): void {
  index.entries.delete(trackId);
}

function maxFuzzyDistance(tokenLen: number): number {
  if (tokenLen >= 7) return 2;
  if (tokenLen >= 4) return 1;
  return 0;
}

export interface LocalSearchResult {
  track: Track;
  score: number;
}

/**
 * Ranks local library candidates without a strict full-substring pre-filter.
 * Supports multi-field tokens, bounded spelling variants, fuzzy typos,
 * Indic/Unicode combining marks, version penalties, and deterministic ties.
 */
export function searchLocalIndex(
  index: LocalSearchIndex,
  rawQuery: string
): LocalSearchResult[] {
  const qNorm = normalizeLocalText(rawQuery);
  if (!qNorm) {
    return Array.from(index.entries.values()).map((e) => ({
      track: e.track,
      score: 0,
    }));
  }

  const qFold = foldLocalSpelling(rawQuery);
  const qTokens = qNorm.split(' ').filter(Boolean);
  const qFoldTokens = qFold.split(' ').filter(Boolean);
  const wantsRemix = /\b(remix|slowed|sped up|mashup|8d|lofi|dj)\b/i.test(qNorm);
  const wantsCover = /\b(cover|karaoke|tribute)\b/i.test(qNorm);
  const wantsLive = /\b(live|unplugged|concert)\b/i.test(qNorm);

  const results: LocalSearchResult[] = [];

  for (const entry of index.entries.values()) {
    let score = 0;

    // 1. Exact & prefix field matches
    if (entry.titleNorm === qNorm) score += 1000;
    else if (entry.titleNorm.startsWith(qNorm)) score += 620;
    else if (entry.titleNorm.includes(qNorm)) score += 420;

    if (entry.artistNorm === qNorm) score += 700;
    else if (entry.artistNorm.startsWith(qNorm)) score += 420;
    else if (entry.artistNorm.includes(qNorm)) score += 280;

    if (entry.albumNorm.includes(qNorm)) score += 180;
    if (entry.genreNorm.includes(qNorm)) score += 140;
    if (entry.filenameNorm.includes(qNorm)) score += 160;

    // 2. Phonetic/alias exact or prefix
    const titleFold = foldLocalSpelling(entry.track.title);
    if (score === 0 && qFold && titleFold === qFold) score += 520;
    else if (score === 0 && qFold && titleFold.startsWith(qFold)) score += 340;
    else if (entry.combinedNorm.includes(qNorm)) score += 260;

    // 3. Mixed-field token matching with bounded fuzzy fallback
    let matchedTokens = 0;
    let fuzzyOnlyMatches = 0;

    for (let i = 0; i < qTokens.length; i += 1) {
      const qt = qTokens[i];
      const qft = qFoldTokens[i] ?? qt;

      if (
        entry.tokens.some((tok) => tok === qt || tok.startsWith(qt)) ||
        entry.combinedNorm.includes(qt)
      ) {
        matchedTokens += 1;
        score += 120;
        continue;
      }

      if (
        entry.foldTokens.some((tok) => tok === qft || tok.startsWith(qft)) ||
        entry.combinedFold.includes(qft)
      ) {
        matchedTokens += 1;
        score += 95;
        continue;
      }

      const maxD = maxFuzzyDistance(qft.length);
      if (maxD > 0) {
        const hit = entry.foldTokens.some(
          (tok) =>
            Math.abs(tok.length - qft.length) <= maxD &&
            boundedEditDistance(qft, tok, maxD) <= maxD
        );
        if (hit) {
          matchedTokens += 1;
          fuzzyOnlyMatches += 1;
          score += 65;
        }
      }
    }

    // Require strong coverage for multi-token queries (no stray false positives)
    if (qTokens.length > 0 && matchedTokens < Math.ceil(qTokens.length * 0.6)) {
      continue;
    }
    if (matchedTokens === qTokens.length && qTokens.length > 1) {
      score += 160;
    }
    if (score <= 0 || (matchedTokens === 0 && fuzzyOnlyMatches === 0)) {
      continue;
    }

    // 4. Version preference: original > lyric-video > unrequested remix/live/cover
    if (entry.versionKind === 'original') {
      score += 120;
    } else if (entry.versionKind === 'lyric-video') {
      score += 25;
    } else if (entry.versionKind === 'remix' && !wantsRemix) {
      score -= 130;
    } else if (entry.versionKind === 'cover' && !wantsCover) {
      score -= 150;
    } else if (entry.versionKind === 'live' && !wantsLive) {
      score -= 110;
    } else {
      score += 110;
    }

    if (score > 0) {
      results.push({ track: entry.track, score });
    }
  }

  // Deterministic tie-breaking: score desc, title asc, id asc
  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const titleCmp = a.track.title.localeCompare(b.track.title);
    if (titleCmp !== 0) return titleCmp;
    return a.track.id.localeCompare(b.track.id);
  });

  return results;
}
