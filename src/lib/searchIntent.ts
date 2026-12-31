import {
  normalizeSearchText,
  tokenizeSearchText,
  type SearchScriptId,
} from './searchNormalization';
import type { TrackVersionKind } from '../types/soniq';

export type SearchIntentVersion =
  | TrackVersionKind
  | 'acoustic'
  | 'instrumental'
  | 'karaoke'
  | 'slowed'
  | 'sped-up'
  | 'reverb'
  | 'radio-edit'
  | 'extended'
  | 'unplugged'
  | 'reprise'
  | 'remastered';

export interface SearchQueryIntent {
  rawQuery: string;
  normalizedQuery: string;
  tokens: string[];
  meaningfulTokens: string[];
  requestedVersions: SearchIntentVersion[];
  languageHints: SearchScriptId[];
  languageKeywords: string[];
  hasLowInfoOnly: boolean;
}

const LOW_INFO_WORDS = new Set<string>([
  'song',
  'songs',
  'music',
  'audio',
  'official',
  'track',
  'tracks',
  'lyrics',
  'lyric',
  'video',
  'full',
  'mp3',
  'hd',
]);

const LANGUAGE_HINT_MAP: Record<string, { script: SearchScriptId; keyword: string }> = {
  hindi: { script: 'devanagari', keyword: 'hindi' },
  bollywood: { script: 'devanagari', keyword: 'bollywood' },
  odia: { script: 'odia', keyword: 'odia' },
  oriya: { script: 'odia', keyword: 'odia' },
  bengali: { script: 'bengali', keyword: 'bengali' },
  bangla: { script: 'bengali', keyword: 'bengali' },
  punjabi: { script: 'gurmukhi', keyword: 'punjabi' },
  tamil: { script: 'tamil', keyword: 'tamil' },
  telugu: { script: 'telugu', keyword: 'telugu' },
  malayalam: { script: 'malayalam', keyword: 'malayalam' },
  kannada: { script: 'kannada', keyword: 'kannada' },
  gujarati: { script: 'gujarati', keyword: 'gujarati' },
  japanese: { script: 'japanese', keyword: 'japanese' },
  anime: { script: 'japanese', keyword: 'anime' },
  korean: { script: 'korean', keyword: 'korean' },
  kpop: { script: 'korean', keyword: 'korean' },
  english: { script: 'latin', keyword: 'english' },
};

const VERSION_KEYWORD_MAP: Array<{ re: RegExp; version: SearchIntentVersion; word: string }> = [
  { re: /\b(?:remix|rmx|club|dj|mashup|flip|8d|lofi)\b/i, version: 'remix', word: 'remix' },
  { re: /\b(?:cover|tribute)\b/i, version: 'cover', word: 'cover' },
  { re: /\b(?:karaoke|sing\s*along)\b/i, version: 'karaoke', word: 'karaoke' },
  { re: /\b(?:instrumental|score|backing)\b/i, version: 'instrumental', word: 'instrumental' },
  { re: /\b(?:unplugged)\b/i, version: 'unplugged', word: 'unplugged' },
  { re: /\b(?:acoustic|stripped)\b/i, version: 'acoustic', word: 'acoustic' },
  { re: /\b(?:live|concert)\b/i, version: 'live', word: 'live' },
  { re: /\b(?:slowed)\b/i, version: 'slowed', word: 'slowed' },
  { re: /\b(?:sped\s*up|nightcore)\b/i, version: 'sped-up', word: 'sped' },
  { re: /\b(?:reverb)\b/i, version: 'reverb', word: 'reverb' },
  { re: /\b(?:radio\s*edit)\b/i, version: 'radio-edit', word: 'radio' },
  { re: /\b(?:extended)\b/i, version: 'extended', word: 'extended' },
  { re: /\b(?:reprise)\b/i, version: 'reprise', word: 'reprise' },
  { re: /\b(?:remaster(?:ed)?)\b/i, version: 'remastered', word: 'remastered' },
  { re: /\b(?:lyric\s*video)\b/i, version: 'lyric-video', word: 'lyric' },
];

/**
 * Lightweight deterministic query-intent parser (zero AI, zero network).
 * Evaluates full unmodified tokens alongside extracted version/language hints
 * without blindly stripping meaningful words that may be part of a title.
 */
export function parseSearchQueryIntent(rawQuery: string): SearchQueryIntent {
  const normalizedQuery = normalizeSearchText(rawQuery, 256);
  const tokens = tokenizeSearchText(normalizedQuery);

  if (tokens.length === 0) {
    return {
      rawQuery,
      normalizedQuery: '',
      tokens: [],
      meaningfulTokens: [],
      requestedVersions: [],
      languageHints: [],
      languageKeywords: [],
      hasLowInfoOnly: false,
    };
  }

  const requestedVersions = new Set<SearchIntentVersion>();
  for (const rule of VERSION_KEYWORD_MAP) {
    if (rule.re.test(normalizedQuery)) {
      requestedVersions.add(rule.version);
    }
  }

  const languageHints = new Set<SearchScriptId>();
  const languageKeywords = new Set<string>();
  const filteredTokens: string[] = [];

  for (const tok of tokens) {
    const langInfo = LANGUAGE_HINT_MAP[tok];
    if (langInfo) {
      languageHints.add(langInfo.script);
      languageKeywords.add(langInfo.keyword);
      continue;
    }
    if (LOW_INFO_WORDS.has(tok)) {
      continue;
    }
    filteredTokens.push(tok);
  }

  const hasLowInfoOnly = filteredTokens.length === 0 && languageHints.size === 0;
  // Never strip ALL tokens when a query consists solely of meaningful filler/language words
  const meaningfulTokens = filteredTokens.length > 0 ? filteredTokens : tokens;

  return {
    rawQuery,
    normalizedQuery,
    tokens,
    meaningfulTokens,
    requestedVersions: Array.from(requestedVersions),
    languageHints: Array.from(languageHints),
    languageKeywords: Array.from(languageKeywords),
    hasLowInfoOnly,
  };
}

/**
 * Extracts fine-grained version tags from a track's title/album/versionKind so
 * queries like `"Meridian acoustic"` or `"Meridian instrumental"` rank properly.
 */
export function extractTrackVersionTags(
  title: string,
  album: string,
  explicitVersionKind?: TrackVersionKind
): SearchIntentVersion[] {
  const tags = new Set<SearchIntentVersion>();
  if (explicitVersionKind && explicitVersionKind !== 'original') {
    tags.add(explicitVersionKind);
  }
  const combined = `${title} ${album}`;
  for (const rule of VERSION_KEYWORD_MAP) {
    if (rule.re.test(combined)) {
      tags.add(rule.version);
    }
  }
  return Array.from(tags);
}
