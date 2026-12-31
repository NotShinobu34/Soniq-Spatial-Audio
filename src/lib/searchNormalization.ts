/**
 * Advanced Unicode normalization utilities for multilingual music search.
 * Preserves all Unicode letters (`\p{L}`), numbers (`\p{N}`), and combining
 * marks (`\p{M}`) across Indic scripts, CJK, Hangul, and accented Latin.
 */

export const MAX_SEARCH_QUERY_LEN = 256;
export const MAX_SEARCH_METADATA_LEN = 512;

export type SearchScriptId =
  | 'latin'
  | 'devanagari'
  | 'odia'
  | 'bengali'
  | 'gurmukhi'
  | 'gujarati'
  | 'tamil'
  | 'telugu'
  | 'kannada'
  | 'malayalam'
  | 'japanese'
  | 'korean'
  | 'other';

/**
 * Normalizes smart quotes, apostrophes, dashes, full-width punctuation,
 * zero-width joiners/markers, and control characters while keeping Unicode
 * letters, digits, and Indic vowel/combining marks intact.
 *
 * Idempotent: `normalizeSearchText(normalizeSearchText(x)) === normalizeSearchText(x)`.
 */
export function normalizeSearchText(
  value: unknown,
  maxLen = MAX_SEARCH_METADATA_LEN
): string {
  if (typeof value !== 'string' || !value) return '';
  const bounded = value.length > maxLen * 2 ? value.slice(0, maxLen * 2) : value;

  return bounded
    .normalize('NFKC')
    // Strip zero-width & BOM formatting characters (keep ZWJ? Remove invisible search blockers)
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    // Normalize apostrophes and quotation variants
    .replace(/['’‘`´]/g, ' ')
    // Normalize dash/hyphen variants to separator space
    .replace(/[-‐‑‒–—―_./\\|:;,!?(){}[\]<>~+*&@#%$^="]+/g, ' ')
    // Strip remaining C0/C1 control characters
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Extracts bounded unique normalized tokens preserving Unicode combining marks.
 */
export function tokenizeSearchText(normalizedText: string): string[] {
  if (!normalizedText) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of normalizedText.split(' ')) {
    if (!part || seen.has(part)) continue;
    seen.add(part);
    tokens.push(part);
  }
  return tokens;
}

/**
 * Conservative Latin phonetic/spelling fold for typo & Romanization tolerance.
 * Non-Latin scripts pass through unchanged so distinct Indic/CJK scripts are
 * never collapsed into empty strings or false collisions.
 */
export function foldSearchSpelling(value: string): string {
  const norm = normalizeSearchText(value);
  if (!norm) return '';
  return norm
    .replace(/ph/g, 'f')
    .replace(/ck|c(?=[aou])/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/q/g, 'k')
    .replace(/w/g, 'v')
    .replace(/aa+/g, 'a')
    .replace(/ee+|ii+/g, 'i')
    .replace(/oo+|uu+/g, 'u')
    .replace(/ou/g, 'au')
    .replace(/sh/g, 's')
    .replace(/chh/g, 'ch')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/gh/g, 'g')
    .replace(/kh/g, 'k')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detects which writing systems appear in a piece of text using Unicode code
 * point ranges (fast, zero-regex loop).
 */
export function detectSearchScripts(text: string): SearchScriptId[] {
  if (!text) return [];
  const found = new Set<SearchScriptId>();
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x007f) {
      if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) {
        found.add('latin');
      }
      continue;
    }
    if (code >= 0x0900 && code <= 0x097f) found.add('devanagari');
    else if (code >= 0x0980 && code <= 0x09ff) found.add('bengali');
    else if (code >= 0x0a00 && code <= 0x0a7f) found.add('gurmukhi');
    else if (code >= 0x0a80 && code <= 0x0aff) found.add('gujarati');
    else if (code >= 0x0b00 && code <= 0x0b7f) found.add('odia');
    else if (code >= 0x0b80 && code <= 0x0bff) found.add('tamil');
    else if (code >= 0x0c00 && code <= 0x0c7f) found.add('telugu');
    else if (code >= 0x0c80 && code <= 0x0cff) found.add('kannada');
    else if (code >= 0x0d00 && code <= 0x0d7f) found.add('malayalam');
    else if (code >= 0xac00 && code <= 0xd7af) found.add('korean');
    else if (
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0x4e00 && code <= 0x9fff)
    ) {
      found.add('japanese');
    } else if (code >= 0x00c0 && code <= 0x024f) {
      found.add('latin');
    }
  }
  return Array.from(found);
}

/**
 * Strips Latin combining diacritics for accent-tolerant matching
 * (`Café` -> `cafe`) while leaving Indic/non-Latin scripts untouched.
 */
export function stripLatinDiacritics(text: string): string {
  if (!text) return '';
  return text.replace(/[A-Za-z\u00c0-\u024f]+/g, (word) =>
    word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
  );
}

export function hasNonLatinScript(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0x024f) return true;
  }
  return false;
}

/**
 * Bounded Damerau-Levenshtein distance with early row termination.
 * Supports missing chars, extra chars, substitutions, and adjacent transpositions.
 */
export function boundedDamerauLevenshtein(
  a: string,
  b: string,
  maxDist: number
): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  if (a.length === 0) return b.length <= maxDist ? b.length : maxDist + 1;
  if (b.length === 0) return a.length <= maxDist ? a.length : maxDist + 1;

  const rows = a.length + 1;
  const cols = b.length + 1;
  const prev2 = new Int32Array(cols);
  const prev1 = new Int32Array(cols);
  const curr = new Int32Array(cols);

  for (let j = 0; j < cols; j += 1) prev1[j] = j;

  for (let i = 1; i < rows; i += 1) {
    curr[0] = i;
    let rowMin = i;
    const ai = a.charCodeAt(i - 1);

    for (let j = 1; j < cols; j += 1) {
      const bj = b.charCodeAt(j - 1);
      const cost = ai === bj ? 0 : 1;
      let val = Math.min(
        prev1[j] + 1,
        curr[j - 1] + 1,
        prev1[j - 1] + cost
      );
      if (
        i > 1 &&
        j > 1 &&
        ai === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === bj
      ) {
        const trans = prev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;

    prev2.set(prev1);
    prev1.set(curr);
  }

  return prev1[cols - 1];
}

/**
 * Adaptive edit-distance budget protecting short tokens from false positives
 * while allowing bounded typo recovery on longer words.
 */
export function getAdaptiveMaxEditDistance(tokenLen: number): number {
  if (tokenLen <= 2) return 0;
  if (tokenLen === 3) return 0;
  if (tokenLen <= 6) return 1;
  return 2;
}
