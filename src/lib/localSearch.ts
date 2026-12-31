import type { Track, TrackId } from '../types/soniq';
import { classifyVersionKind } from './searchProviders';
import {
  boundedDamerauLevenshtein,
  detectSearchScripts,
  foldSearchSpelling,
  getAdaptiveMaxEditDistance,
  normalizeSearchText,
  stripLatinDiacritics,
  tokenizeSearchText,
  type SearchScriptId,
} from './searchNormalization';
import {
  normalizeRomanQueryToken,
  transliterateIndicPhrase,
} from './searchTransliteration';
import {
  extractTrackVersionTags,
  parseSearchQueryIntent,
  type SearchIntentVersion,
} from './searchIntent';

const MAX_QUERY_CACHE_ENTRIES = 64;

export interface LocalSearchEntry {
  track: Track;
  metaSignature: string;
  titleNorm: string;
  titleFold: string;
  titleAscii: string;
  artistNorm: string;
  artistFold: string;
  albumNorm: string;
  albumFold: string;
  genreNorm: string;
  filenameNorm: string;
  combinedNorm: string;
  combinedFold: string;
  scripts: SearchScriptId[];
  titleRomanPhrase: string;
  artistRomanPhrase: string;
  albumRomanPhrase: string;
  titleRomanTokens: Set<string>;
  artistRomanTokens: Set<string>;
  albumRomanTokens: Set<string>;
  allRomanTokens: string[];
  tokens: string[];
  tokenSet: Set<string>;
  foldTokens: string[];
  foldTokenSet: Set<string>;
  indexKeys: string[];
  versionKind: 'original' | 'remix' | 'cover' | 'live' | 'lyric-video';
  versionTags: SearchIntentVersion[];
}

export interface LocalSearchIndex {
  entries: Map<TrackId, LocalSearchEntry>;
  invertedExact: Map<string, Set<TrackId>>;
  prefixIndex: Map<string, Set<TrackId>>;
  lengthBuckets: Map<number, Set<string>>;
  scriptIndex: Map<SearchScriptId, Set<TrackId>>;
  queryCache: Map<string, LocalSearchResult[]>;
  revision: number;
}

export interface LocalSearchResult {
  track: Track;
  score: number;
}

/**
 * Backward-compatible text normalization preserving Indic & Unicode combining marks.
 */
export function normalizeLocalText(value: string): string {
  return normalizeSearchText(value);
}

/**
 * Backward-compatible conservative spelling fold.
 */
export function foldLocalSpelling(value: string): string {
  return foldSearchSpelling(value);
}

function buildMetaSignature(track: Track): string {
  return `${track.title}\0${track.artist}\0${track.album}\0${track.genre}\0${track.versionKind ?? ''}\0${track.provider ?? ''}\0${track.source ?? ''}\0${track.providerTrackId ?? ''}`;
}

function addToSetMap<K, V>(map: Map<K, Set<V>>, key: K, val: V): void {
  let set = map.get(key);
  if (!set) {
    set = new Set<V>();
    map.set(key, set);
  }
  set.add(val);
}

function removeFromSetMap<K, V>(map: Map<K, Set<V>>, key: K, val: V): void {
  const set = map.get(key);
  if (!set) return;
  set.delete(val);
  if (set.size === 0) {
    map.delete(key);
  }
}

export function buildLocalSearchEntry(track: Track): LocalSearchEntry {
  const titleNorm = normalizeSearchText(track.title);
  const titleFold = foldSearchSpelling(titleNorm);
  const titleAscii = normalizeSearchText(stripLatinDiacritics(track.title));
  const artistNorm = normalizeSearchText(track.artist);
  const artistFold = foldSearchSpelling(artistNorm);
  const albumNorm = normalizeSearchText(track.album);
  const albumFold = foldSearchSpelling(albumNorm);
  const genreNorm = normalizeSearchText(track.genre);
  const rawFilename =
    track.source === 'local' || track.provider === 'local'
      ? `${track.artist} ${track.title}`
      : track.providerTrackId ?? '';
  const filenameNorm = normalizeSearchText(rawFilename.replace(/[._-]+/g, ' '));

  const scripts = detectSearchScripts(`${track.title} ${track.artist} ${track.album}`);
  const titleTrans = transliterateIndicPhrase(titleNorm);
  const artistTrans = transliterateIndicPhrase(artistNorm);
  const albumTrans = transliterateIndicPhrase(albumNorm);

  const titleRomanTokens = new Set<string>(titleTrans.variantTokens);
  const artistRomanTokens = new Set<string>(artistTrans.variantTokens);
  const albumRomanTokens = new Set<string>(albumTrans.variantTokens);

  const allRomanSet = new Set<string>([
    ...titleTrans.variantTokens,
    ...artistTrans.variantTokens,
    ...albumTrans.variantTokens,
  ]);
  const allRomanTokens = Array.from(allRomanSet);

  const combinedNorm = [
    titleNorm,
    titleAscii !== titleNorm ? titleAscii : '',
    artistNorm,
    albumNorm,
    genreNorm,
    filenameNorm,
  ]
    .filter(Boolean)
    .join(' ');

  const tokens = tokenizeSearchText(combinedNorm);
  const tokenSet = new Set<string>(tokens);

  const combinedFold = [titleFold, artistFold, albumFold, foldSearchSpelling(genreNorm)]
    .filter(Boolean)
    .join(' ');
  const foldTokens = tokenizeSearchText(combinedFold);
  const foldTokenSet = new Set<string>(foldTokens);

  // Union of all indexed lookup tokens (raw + folded + Romanized Indic variants)
  const indexKeySet = new Set<string>([...tokens, ...foldTokens, ...allRomanTokens]);
  // Add romanized forms of genre-free folded tokens too
  for (const r of allRomanTokens) {
    const rf = foldSearchSpelling(r);
    if (rf) indexKeySet.add(rf);
  }
  const indexKeys = Array.from(indexKeySet);

  const baseVersionKind =
    track.versionKind ?? classifyVersionKind(track.title, track.album);
  const versionTags = extractTrackVersionTags(
    track.title,
    track.album,
    track.versionKind
  );

  return {
    track,
    metaSignature: buildMetaSignature(track),
    titleNorm,
    titleFold,
    titleAscii,
    artistNorm,
    artistFold,
    albumNorm,
    albumFold,
    genreNorm,
    filenameNorm,
    combinedNorm,
    combinedFold,
    scripts,
    titleRomanPhrase: titleTrans.canonicalPhrase,
    artistRomanPhrase: artistTrans.canonicalPhrase,
    albumRomanPhrase: albumTrans.canonicalPhrase,
    titleRomanTokens,
    artistRomanTokens,
    albumRomanTokens,
    allRomanTokens,
    tokens,
    tokenSet,
    foldTokens,
    foldTokenSet,
    indexKeys,
    versionKind: baseVersionKind,
    versionTags,
  };
}

function indexEntryPostings(index: LocalSearchIndex, entry: LocalSearchEntry): void {
  const id = entry.track.id;
  for (const key of entry.indexKeys) {
    addToSetMap(index.invertedExact, key, id);
    if (key.length >= 2) {
      addToSetMap(index.prefixIndex, key.slice(0, 2), id);
    }
    if (key.length >= 3) {
      addToSetMap(index.prefixIndex, key.slice(0, 3), id);
    }
    if (key.length >= 3) {
      addToSetMap(index.lengthBuckets, key.length, key);
    }
  }
  for (const script of entry.scripts) {
    addToSetMap(index.scriptIndex, script, id);
  }
}

function removeEntryPostings(index: LocalSearchIndex, entry: LocalSearchEntry): void {
  const id = entry.track.id;
  for (const key of entry.indexKeys) {
    removeFromSetMap(index.invertedExact, key, id);
    if (key.length >= 2) {
      removeFromSetMap(index.prefixIndex, key.slice(0, 2), id);
    }
    if (key.length >= 3) {
      removeFromSetMap(index.prefixIndex, key.slice(0, 3), id);
    }
    // Remove orphan vocab key from lengthBuckets only when no track references it anymore
    if (!index.invertedExact.has(key)) {
      removeFromSetMap(index.lengthBuckets, key.length, key);
    }
  }
  for (const script of entry.scripts) {
    removeFromSetMap(index.scriptIndex, script, id);
  }
}

function invalidateQueryCache(index: LocalSearchIndex): void {
  index.revision += 1;
  index.queryCache.clear();
}

export function buildLocalSearchIndex(tracks: readonly Track[]): LocalSearchIndex {
  const index: LocalSearchIndex = {
    entries: new Map<TrackId, LocalSearchEntry>(),
    invertedExact: new Map<string, Set<TrackId>>(),
    prefixIndex: new Map<string, Set<TrackId>>(),
    lengthBuckets: new Map<number, Set<string>>(),
    scriptIndex: new Map<SearchScriptId, Set<TrackId>>(),
    queryCache: new Map<string, LocalSearchResult[]>(),
    revision: 0,
  };
  for (const track of tracks) {
    const existing = index.entries.get(track.id);
    if (existing) {
      removeEntryPostings(index, existing);
    }
    const entry = buildLocalSearchEntry(track);
    index.entries.set(track.id, entry);
    indexEntryPostings(index, entry);
  }
  return index;
}

/**
 * Incrementally inserts or updates a single track without rebuilding the index.
 * If searchable metadata is unchanged (e.g. lyrics or playback state patched),
 * only the `track` reference is swapped and the query cache stays warm.
 */
export function upsertLocalSearchEntry(
  index: LocalSearchIndex,
  track: Track
): void {
  const existing = index.entries.get(track.id);
  const sig = buildMetaSignature(track);
  // Return live track references when returning from queryCache so non-searchable
  // field patches (e.g. lyrics or durationSec) are always reflected immediately.
  if (existing && existing.metaSignature === sig) {
    existing.track = track;
    return;
  }
  if (existing) {
    removeEntryPostings(index, existing);
  }
  const entry = buildLocalSearchEntry(track);
  index.entries.set(track.id, entry);
  indexEntryPostings(index, entry);
  invalidateQueryCache(index);
}

/**
 * Incrementally removes a track and cleans orphan postings so deleted tracks
 * can never appear through stale caches.
 */
export function removeLocalSearchEntry(
  index: LocalSearchIndex,
  trackId: TrackId
): void {
  const existing = index.entries.get(trackId);
  if (!existing) return;
  removeEntryPostings(index, existing);
  index.entries.delete(trackId);
  invalidateQueryCache(index);
}

/**
 * Incrementally synchronizes an existing index against the latest track list.
 */
export function syncLocalSearchIndex(
  index: LocalSearchIndex,
  tracks: readonly Track[]
): void {
  const incomingIds = new Set<TrackId>();
  let mutated = false;

  for (const track of tracks) {
    incomingIds.add(track.id);
    const existing = index.entries.get(track.id);
    if (!existing) {
      const entry = buildLocalSearchEntry(track);
      index.entries.set(track.id, entry);
      indexEntryPostings(index, entry);
      mutated = true;
    } else if (existing.metaSignature !== buildMetaSignature(track)) {
      removeEntryPostings(index, existing);
      const entry = buildLocalSearchEntry(track);
      index.entries.set(track.id, entry);
      indexEntryPostings(index, entry);
      mutated = true;
    } else {
      existing.track = track;
    }
  }

  for (const existingId of Array.from(index.entries.keys())) {
    if (!incomingIds.has(existingId)) {
      const existing = index.entries.get(existingId);
      if (existing) {
        removeEntryPostings(index, existing);
        index.entries.delete(existingId);
        mutated = true;
      }
    }
  }

  if (mutated) {
    invalidateQueryCache(index);
  }
}

/**
 * Uses length-bucketed unique vocabulary scanning so fuzzy matching cost scales
 * with unique dictionary terms rather than total library track count.
 */
function findFuzzyVocabMatches(
  index: LocalSearchIndex,
  token: string,
  maxDist: number
): string[] {
  if (maxDist <= 0 || token.length < 4) return [];
  const matches: string[] = [];
  const minLen = Math.max(3, token.length - maxDist);
  const maxLen = token.length + maxDist;
  const firstChar = token.charCodeAt(0);

  for (let len = minLen; len <= maxLen; len += 1) {
    const bucket = index.lengthBuckets.get(len);
    if (!bucket) continue;
    for (const candidate of bucket) {
      // Conservative guard for dist=2: require shared first char OR short-length closeness
      // to suppress unrelated false positives on negative queries.
      if (maxDist >= 2 && candidate.charCodeAt(0) !== firstChar && Math.abs(len - token.length) > 1) {
        // Still allow exact transposition at index 0 (`ab...` vs `ba...`)
        if (
          !(
            candidate.length >= 2 &&
            token.length >= 2 &&
            candidate.charCodeAt(0) === token.charCodeAt(1) &&
            candidate.charCodeAt(1) === token.charCodeAt(0)
          )
        ) {
          continue;
        }
      }
      const dist = boundedDamerauLevenshtein(token, candidate, maxDist);
      if (dist <= maxDist) {
        matches.push(candidate);
      }
    }
  }
  return matches;
}

function collectCandidateIds(
  index: LocalSearchIndex,
  tokens: string[],
  foldTokens: string[],
  romanTokens: string[],
  languageHints: SearchScriptId[],
  languageKeywords: string[]
): { candidateIds: Set<TrackId>; fuzzyVocabHits: Map<string, Set<string>> } {
  const candidateIds = new Set<TrackId>();
  const fuzzyVocabHits = new Map<string, Set<string>>();

  const addPostings = (postings?: Set<TrackId>) => {
    if (!postings) return;
    for (const id of postings) candidateIds.add(id);
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    const ft = foldTokens[i] ?? t;
    const rt = romanTokens[i] ?? ft;
    const beforeSize = candidateIds.size;

    // 1. O(1) exact token postings (raw, folded, Romanized)
    addPostings(index.invertedExact.get(t));
    if (ft !== t) addPostings(index.invertedExact.get(ft));
    if (rt !== t && rt !== ft) addPostings(index.invertedExact.get(rt));

    // 2. O(1) prefix postings (2- or 3-char prefix)
    if (t.length >= 3) {
      addPostings(index.prefixIndex.get(t.slice(0, 3)));
      if (ft.length >= 3 && ft !== t) {
        addPostings(index.prefixIndex.get(ft.slice(0, 3)));
      }
    } else if (t.length === 2) {
      addPostings(index.prefixIndex.get(t));
    }

    // 3. Fuzzy vocabulary lookup (runs when no exact hit on token, or small hit set)
    const tokenFoundDirectly = candidateIds.size > beforeSize;
    const rawMaxD = getAdaptiveMaxEditDistance(t.length);
    if (!tokenFoundDirectly && rawMaxD > 0) {
      const hitSet = new Set<string>();
      for (const vocab of findFuzzyVocabMatches(index, t, rawMaxD)) {
        hitSet.add(vocab);
        addPostings(index.invertedExact.get(vocab));
      }
      if (ft !== t) {
        const foldMaxD = getAdaptiveMaxEditDistance(ft.length);
        for (const vocab of findFuzzyVocabMatches(index, ft, foldMaxD)) {
          hitSet.add(vocab);
          addPostings(index.invertedExact.get(vocab));
        }
      }
      if (hitSet.size > 0) {
        fuzzyVocabHits.set(t, hitSet);
      }
    }
  }

  // 4. Include language/script postings when query specifies explicit language hints
  for (const hint of languageHints) {
    addPostings(index.scriptIndex.get(hint));
  }
  for (const kw of languageKeywords) {
    addPostings(index.invertedExact.get(kw));
  }

  return { candidateIds, fuzzyVocabHits };
}

function versionsMatchRequest(
  entry: LocalSearchEntry,
  requested: SearchIntentVersion[]
): boolean {
  if (requested.length === 0) return false;
  for (const req of requested) {
    if (req === entry.versionKind) return true;
    if (entry.versionTags.includes(req)) return true;
    // Treat `unplugged` and `acoustic` as compatible intents
    if (req === 'unplugged' && entry.versionTags.includes('acoustic')) return true;
    if (req === 'acoustic' && entry.versionTags.includes('unplugged')) return true;
  }
  return false;
}

/**
 * Ranks local library candidates using the inverted index, Indic transliteration,
 * intent-aware version scoring, language hints, adaptive fuzzy matching,
 * bounded LRU query cache, and deterministic tie-breaking.
 */
export function searchLocalIndex(
  index: LocalSearchIndex,
  rawQuery: string
): LocalSearchResult[] {
  const intent = parseSearchQueryIntent(rawQuery);
  if (!intent.normalizedQuery) {
    return Array.from(index.entries.values()).map((e) => ({
      track: e.track,
      score: 0,
    }));
  }

  const cached = index.queryCache.get(intent.normalizedQuery);
  if (cached) {
    // Refresh LRU order and project live track references from `entries`
    index.queryCache.delete(intent.normalizedQuery);
    index.queryCache.set(intent.normalizedQuery, cached);
    return cached
      .map((item) => {
        const live = index.entries.get(item.track.id);
        return live ? { track: live.track, score: item.score } : null;
      })
      .filter((x): x is LocalSearchResult => x !== null);
  }

  const qNorm = intent.normalizedQuery;
  const qFold = foldSearchSpelling(qNorm);
  const qTokens = intent.meaningfulTokens;
  const qFoldTokens = qTokens.map((t) => foldSearchSpelling(t));
  const qRomanTokens = qTokens.map((t) => normalizeRomanQueryToken(t));
  const qRomanPhrase = qRomanTokens.join(' ');
  const qHasTranslitMatchToken = new Set<string>();
  const qIsPureLanguageQuery =
    intent.languageKeywords.length > 0 &&
    qTokens.every((t) => intent.languageKeywords.includes(t));

  const { candidateIds, fuzzyVocabHits } = collectCandidateIds(
    index,
    qTokens,
    qFoldTokens,
    qRomanTokens,
    intent.languageHints,
    intent.languageKeywords
  );

  // Strip version keywords for base-title phrase comparison (`"Meridian Live"` -> `"meridian"`)
  const qBaseWithoutVersion = qTokens
    .filter((t) => !intent.requestedVersions.includes(t as SearchIntentVersion))
    .join(' ');

  const results: LocalSearchResult[] = [];

  for (const id of candidateIds) {
    const entry = index.entries.get(id);
    if (!entry) continue;

    let score = 0;
    let exactNativeHit = false;
    let translitMatched = false;

    // 1. Exact & prefix field matches (explainable multi-signal weights)
    if (entry.titleNorm === qNorm || (entry.titleAscii && entry.titleAscii === qNorm)) {
      score += 1000;
      exactNativeHit = true;
    } else if (qBaseWithoutVersion && entry.titleNorm === qBaseWithoutVersion) {
      score += 820;
    } else if (entry.titleNorm.startsWith(qNorm)) {
      score += 550;
    } else if (entry.titleNorm.includes(qNorm)) {
      score += 650;
    } else if (qFold && entry.titleFold === qFold) {
      score += 520;
    } else if (qFold && entry.titleFold.startsWith(qFold)) {
      score += 380;
    }

    if (entry.artistNorm === qNorm) {
      score += 750;
      exactNativeHit = true;
    } else if (entry.artistNorm.startsWith(qNorm)) {
      score += 400;
    } else if (entry.artistNorm.includes(qNorm)) {
      score += 290;
    }

    if (entry.albumNorm === qNorm) {
      score += 350;
    } else if (entry.albumNorm.includes(qNorm)) {
      score += 190;
    }

    if (entry.genreNorm.includes(qNorm)) score += 80;
    if (entry.filenameNorm && entry.filenameNorm.includes(qNorm)) score += 160;

    // 2. Strong Indic transliteration phrase match (Romanized query vs native script metadata)
    if (
      entry.titleRomanPhrase &&
      (entry.titleRomanPhrase === qRomanPhrase || entry.titleRomanTokens.has(qNorm))
    ) {
      score += 500;
      translitMatched = true;
    } else if (entry.artistRomanPhrase && entry.artistRomanPhrase === qRomanPhrase) {
      score += 420;
      translitMatched = true;
    } else if (entry.albumRomanPhrase && entry.albumRomanPhrase === qRomanPhrase) {
      score += 320;
      translitMatched = true;
    }

    // 3. Per-token matching across normalized, folded, Romanized, and fuzzy layers
    let matchedTokens = 0;
    let fuzzyOnlyMatches = 0;

    for (let i = 0; i < qTokens.length; i += 1) {
      const qt = qTokens[i];
      const qft = qFoldTokens[i] ?? qt;
      const qrt = qRomanTokens[i] ?? qft;

      // Exact native / normalized token
      if (entry.tokenSet.has(qt)) {
        matchedTokens += 1;
        score += 140;
        continue;
      }

      // Strong transliterated token match
      if (
        entry.titleRomanTokens.has(qt) ||
        entry.titleRomanTokens.has(qrt) ||
        entry.artistRomanTokens.has(qt) ||
        entry.artistRomanTokens.has(qrt) ||
        entry.albumRomanTokens.has(qt) ||
        entry.albumRomanTokens.has(qrt)
      ) {
        matchedTokens += 1;
        translitMatched = true;
        qHasTranslitMatchToken.add(qt);
        const fieldBoost =
          entry.titleRomanTokens.has(qt) || entry.titleRomanTokens.has(qrt)
            ? 240
            : entry.artistRomanTokens.has(qt) || entry.artistRomanTokens.has(qrt)
            ? 180
            : 140;
        score += fieldBoost;
        continue;
      }

      // Prefix match on normalized token
      if (entry.tokens.some((tok) => tok.startsWith(qt))) {
        matchedTokens += 1;
        score += 115;
        continue;
      }

      // Exact/prefix folded token match
      if (
        entry.foldTokenSet.has(qft) ||
        entry.foldTokens.some((tok) => tok.startsWith(qft))
      ) {
        matchedTokens += 1;
        score += 95;
        continue;
      }

      // Precomputed bounded fuzzy dictionary hit
      const vocabHits = fuzzyVocabHits.get(qt);
      if (vocabHits) {
        let hit = false;
        for (const v of vocabHits) {
          if (entry.tokenSet.has(v) || entry.foldTokenSet.has(v)) {
            hit = true;
            break;
          }
        }
        if (hit) {
          matchedTokens += 1;
          fuzzyOnlyMatches += 1;
          score += 100;
          continue;
        }
      }

      // Fallback bounded fuzzy check only for tracks already in the pruned candidate set
      // (covers mixed queries like `"Quet Cedar"` or `"aditya verma"` against Romanized Indic tokens)
      const maxD = getAdaptiveMaxEditDistance(qt.length);
      if (maxD > 0) {
        let hit = false;
        for (const tok of entry.tokens) {
          if (Math.abs(tok.length - qt.length) <= maxD && boundedDamerauLevenshtein(qt, tok, maxD) <= maxD) {
            hit = true;
            break;
          }
        }
        if (!hit && entry.allRomanTokens.length > 0) {
          for (const tok of entry.allRomanTokens) {
            if (Math.abs(tok.length - qt.length) <= maxD && boundedDamerauLevenshtein(qt, tok, maxD) <= maxD) {
              hit = true;
              break;
            }
          }
        }
        if (!hit && qft !== qt) {
          const fMaxD = getAdaptiveMaxEditDistance(qft.length);
          if (fMaxD > 0) {
            for (const tok of entry.foldTokens) {
              if (Math.abs(tok.length - qft.length) <= fMaxD && boundedDamerauLevenshtein(qft, tok, fMaxD) <= fMaxD) {
                hit = true;
                break;
              }
            }
          }
        }
        if (hit) {
          matchedTokens += 1;
          fuzzyOnlyMatches += 1;
          score += 85;
          continue;
        }
      }

      // Version synonym match (`"unplugged"` matches an `acoustic` track, `"score"` matches `instrumental`)
      if (
        intent.requestedVersions.length > 0 &&
        versionsMatchRequest(entry, intent.requestedVersions) &&
        intent.requestedVersions.some(
          (v) =>
            v === qt ||
            (qt === 'unplugged' && v === 'unplugged') ||
            (qt === 'score' && v === 'instrumental')
        )
      ) {
        matchedTokens += 1;
        score += 120;
      }
    }

    // Coverage guard: reject stray partial false positives on multi-token queries
    const requiredMatches = Math.ceil(qTokens.length * 0.6);
    if (!qIsPureLanguageQuery && qTokens.length > 0 && matchedTokens < requiredMatches) {
      continue;
    }

    if (matchedTokens === qTokens.length && qTokens.length > 1) {
      score += 300;
    } else if (translitMatched && matchedTokens >= 1 && qTokens.length === 1) {
      score += 120;
    }

    // 4. Language / script hint boost
    let languageMatched = false;
    if (intent.languageHints.length > 0) {
      for (const hint of intent.languageHints) {
        if (entry.scripts.includes(hint)) {
          languageMatched = true;
          break;
        }
      }
    }
    if (!languageMatched && intent.languageKeywords.length > 0) {
      for (const kw of intent.languageKeywords) {
        if (entry.genreNorm.includes(kw)) {
          languageMatched = true;
          break;
        }
      }
    }
    if (languageMatched) {
      score += 220;
    }

    if (exactNativeHit) {
      score += 120;
    }

    if (score <= 0 || (matchedTokens === 0 && fuzzyOnlyMatches === 0 && !languageMatched)) {
      continue;
    }

    // 5. Version-aware ranking
    const hasAltVersion = entry.versionKind !== 'original' || entry.versionTags.length > 0;
    if (intent.requestedVersions.length > 0) {
      if (versionsMatchRequest(entry, intent.requestedVersions)) {
        score += 320;
      } else if (entry.versionKind === 'original' && !hasAltVersion) {
        score -= 60;
      } else {
        score -= 100;
      }
    } else {
      if (entry.versionKind === 'original' && entry.versionTags.length === 0) {
        score += 120;
      } else if (entry.versionKind === 'lyric-video' && entry.versionTags.length <= 1) {
        score += 25;
      } else if (entry.versionKind === 'remix') {
        score -= 130;
      } else if (entry.versionKind === 'cover') {
        score -= 150;
      } else if (entry.versionKind === 'live') {
        score -= 110;
      } else {
        score -= 90;
      }
    }

    if (score > 0) {
      results.push({ track: entry.track, score });
    }
  }

  // Deterministic tie-breaking: score desc, original version first, title asc, id asc
  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aOrig = (a.track.versionKind ?? 'original') === 'original' ? 1 : 0;
    const bOrig = (b.track.versionKind ?? 'original') === 'original' ? 1 : 0;
    if (bOrig !== aOrig) return bOrig - aOrig;
    const titleCmp = a.track.title.localeCompare(b.track.title);
    if (titleCmp !== 0) return titleCmp;
    return a.track.id.localeCompare(b.track.id);
  });

  // Bounded LRU query cache
  if (index.queryCache.size >= MAX_QUERY_CACHE_ENTRIES) {
    const oldestKey = index.queryCache.keys().next().value;
    if (oldestKey !== undefined) {
      index.queryCache.delete(oldestKey);
    }
  }
  index.queryCache.set(intent.normalizedQuery, results);

  return results;
}

/**
 * Relevance-aware merge for `providerScope === 'all'`:
 * Prevents exact/strong local matches from being buried beneath weaker remote
 * tracks while keeping strong remote matches discoverable and preserving
 * stable track IDs and provider attribution.
 */
export function mergeSearchResultsByRelevance(
  localResults: readonly LocalSearchResult[],
  remoteTracks: readonly Track[],
  rawQuery: string
): Track[] {
  const qNorm = normalizeSearchText(rawQuery);
  const seen = new Set<string>();
  const scored: Array<{ track: Track; score: number; order: number }> = [];
  let order = 0;

  for (const r of localResults) {
    if (seen.has(r.track.id)) continue;
    seen.add(r.track.id);
    scored.push({ track: r.track, score: r.score, order: order++ });
  }

  for (const t of remoteTracks) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const tNorm = normalizeSearchText(t.title);
    const aNorm = normalizeSearchText(t.artist);
    let rScore = 300;
    if (qNorm && tNorm === qNorm) rScore = 1120;
    else if (qNorm && tNorm.startsWith(qNorm)) rScore = 620;
    else if (qNorm && tNorm.includes(qNorm)) rScore = 480;
    else if (qNorm && aNorm === qNorm) rScore = 760;
    else if (qNorm && aNorm.includes(qNorm)) rScore = 360;
    scored.push({ track: t, score: rScore, order: order++ });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.order - b.order;
  });

  return scored.map((x) => x.track);
}
