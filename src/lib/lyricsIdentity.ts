import type { TrackVersionKind } from '../types/soniq';

export type LyricsVersionKind =
  | 'original'
  | 'live'
  | 'acoustic'
  | 'remix'
  | 'cover'
  | 'instrumental'
  | 'karaoke'
  | 'slowed'
  | 'sped-up'
  | 'reverb'
  | 'radio-edit'
  | 'extended-mix'
  | 'remastered'
  | 'unplugged'
  | 'demo'
  | 'reprise'
  | 'version-2'
  | 'lyric-video'
  | 'other';

export interface LyricsRecordingIdentityInput {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  durationSec?: number | null;
  provider?: string;
  providerTrackId?: string;
  recordingId?: string;
  versionKind?: TrackVersionKind | LyricsVersionKind | string;
}

export interface LyricsRecordingIdentity {
  trackId: string;
  provider: string;
  providerTrackId: string;
  recordingId: string;
  rawTitle: string;
  displayTitle: string;
  normalizedTitle: string;
  normalizedFullTitle: string;
  primaryArtist: string;
  normalizedPrimaryArtist: string;
  normalizedArtists: string[];
  normalizedFeaturedArtists: string[];
  normalizedAlbum: string;
  durationSec: number | null;
  versionKind: LyricsVersionKind;
  versionTags: LyricsVersionKind[];
}

const MAX_TEXT_FIELD_LEN = 512;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/**
 * Safely decodes common HTML entities without executing markup or scripts.
 */
export function decodeSafeHtmlEntities(value: string): string {
  if (!value || !value.includes('&')) return value;
  return value.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,6});/g, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower in NAMED_HTML_ENTITIES) {
      return NAMED_HTML_ENTITIES[lower];
    }
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      if (Number.isInteger(code) && code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      if (Number.isInteger(code) && code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    return full;
  });
}

/**
 * Normalizes Unicode (NFKC), decodes safe HTML entities, collapses whitespace,
 * strips C0/C1 control characters, and caps field length to keep matching bounded.
 */
export function sanitizeLyricsTextField(raw: unknown, maxLen = MAX_TEXT_FIELD_LEN): string {
  if (typeof raw !== 'string') return '';
  const bounded = raw.length > maxLen * 2 ? raw.slice(0, maxLen * 2) : raw;
  return decodeSafeHtmlEntities(bounded)
    .normalize('NFKC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Unicode-aware normalization preserving Hindi (Devanagari), Odia, Bengali,
 * Punjabi (Gurmukhi), Tamil, Telugu, Malayalam, Japanese, Korean, accented Latin,
 * and combining marks (`\p{M}`).
 */
export function normalizeUnicodeToken(value: string): string {
  if (!value) return '';
  return sanitizeLyricsTextField(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function foldSpacingToken(normalized: string): string {
  return normalized.replace(/\s+/g, '');
}

const PLACEHOLDER_ALBUM_RE =
  /^(?:open audio|local device library|single|unknown album|unknown|n\/a|none)$/i;

export function normalizeAlbumName(rawAlbum?: unknown): string {
  const cleaned = sanitizeLyricsTextField(rawAlbum);
  if (!cleaned || PLACEHOLDER_ALBUM_RE.test(cleaned)) return '';
  return normalizeUnicodeToken(cleaned);
}

export function validateDurationSec(rawDuration: unknown): number | null {
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return null;
  }
  // Reject absurdly large durations (> 24h) as corrupt metadata
  if (rawDuration > 86400) return null;
  return rawDuration;
}

const KNOWN_MULTI_ARTIST_GROUP_NAMES = new Set<string>([
  'simon & garfunkel',
  'simon and garfunkel',
  'hall & oates',
  'daryl hall & john oates',
  'earth, wind & fire',
  'earth wind & fire',
  'florence + the machine',
  'florence and the machine',
  'above & beyond',
  'mumford & sons',
  'kool & the gang',
  'sly & the family stone',
  'brooks & dunn',
  'chase & status',
  'crosby, stills & nash',
  'crosby, stills, nash & young',
  'tyler, the creator',
  'guns n roses',
  'tears for fears',
  'tom petty and the heartbreakers',
  'marcus & martinus',
  'salt-n-pepa',
  'tame impala',
  'macklemore & ryan lewis',
  'emerson, lake & palmer',
  'blood, sweat & tears',
  'peter, paul and mary',
  'ike & tina turner',
  'sonny & cher',
  'bell biv devoe',
  'cheryl & co',
  'echo & the bunnymen',
  'hudson & thames',
]);

const FEAT_SPLIT_RE = /\s+(?:feat\.?|ft\.?|featuring)\s+/i;
const PAREN_FEAT_RE = /\s*[(\[]\s*(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]/gi;
const COLLAB_SPLIT_RE = /\s*(?:,\s*|\s+&\s+|\s+[x×]\s+|\s+and\s+|\s+\+\s+)\s*/i;

export interface NormalizedArtistCredits {
  primaryArtist: string;
  normalizedPrimaryArtist: string;
  normalizedArtists: string[];
  normalizedFeaturedArtists: string[];
}

function splitCollaborators(raw: string): string[] {
  const cleaned = sanitizeLyricsTextField(raw);
  if (!cleaned) return [];
  const normWhole = normalizeUnicodeToken(cleaned);
  if (KNOWN_MULTI_ARTIST_GROUP_NAMES.has(normWhole) || KNOWN_MULTI_ARTIST_GROUP_NAMES.has(cleaned.toLowerCase())) {
    return [cleaned];
  }
  const parts = cleaned
    .split(COLLAB_SPLIT_RE)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [cleaned];
}

/**
 * Normalizes artist credits deterministically without blindly splitting known
 * group names or matching partial words (`Mira Sen` !== `Mira Other`).
 */
export function normalizeArtistCredits(
  rawArtist: string,
  extraFeaturedFromTitle: string[] = []
): NormalizedArtistCredits {
  const cleaned = sanitizeLyricsTextField(rawArtist);
  if (!cleaned) {
    const featNorm = Array.from(
      new Set(extraFeaturedFromTitle.map(normalizeUnicodeToken).filter(Boolean))
    );
    return {
      primaryArtist: '',
      normalizedPrimaryArtist: '',
      normalizedArtists: featNorm,
      normalizedFeaturedArtists: featNorm,
    };
  }

  // Split explicit featured credits (`feat.`, `ft.`, `featuring`) first
  const featMatchParts = cleaned.split(FEAT_SPLIT_RE);
  const mainSection = featMatchParts[0].trim();
  const explicitFeatSections = featMatchParts.slice(1);

  const mainNormCheck = normalizeUnicodeToken(mainSection);
  const mainIsKnownGroup =
    KNOWN_MULTI_ARTIST_GROUP_NAMES.has(mainNormCheck) ||
    KNOWN_MULTI_ARTIST_GROUP_NAMES.has(mainSection.toLowerCase());

  let primaryArtist = mainSection;
  let mainArtists: string[];

  if (mainIsKnownGroup) {
    mainArtists = [mainSection];
    primaryArtist = mainSection;
  } else {
    // Check if the main section starts with a known group name containing comma/&
    // Only split collaborators on explicit separators; keep the full primary credit if only one token
    const parts = splitCollaborators(mainSection);
    // Keep canonical first artist as primary (avoid splitting legitimate single band names with no separators)
    mainArtists = parts;
    primaryArtist = parts[0] || mainSection;
  }

  const featuredRaw: string[] = [...extraFeaturedFromTitle];
  for (const sec of explicitFeatSections) {
    featuredRaw.push(...splitCollaborators(sec));
  }

  const normalizedPrimaryArtist = normalizeUnicodeToken(primaryArtist);
  const normalizedFeaturedArtists = Array.from(
    new Set(
      featuredRaw
        .map(normalizeUnicodeToken)
        .filter((f) => f && f !== normalizedPrimaryArtist)
    )
  );
  const normalizedArtists = Array.from(
    new Set(
      [
        ...mainArtists.map(normalizeUnicodeToken),
        ...normalizedFeaturedArtists,
      ].filter(Boolean)
    )
  );

  return {
    primaryArtist,
    normalizedPrimaryArtist,
    normalizedArtists,
    normalizedFeaturedArtists,
  };
}

interface VersionRule {
  kind: LyricsVersionKind;
  re: RegExp;
}

const VERSION_RULES: VersionRule[] = [
  { kind: 'karaoke', re: /\b(?:karaoke|sing[\s-]?along)\b/i },
  { kind: 'instrumental', re: /\b(?:instrumental|inst\.?|no\s+vocals?|backing\s+track|off[\s-]?vocal)\b/i },
  { kind: 'slowed', re: /\b(?:slowed(?:\s+down)?)\b/i },
  { kind: 'sped-up', re: /\b(?:sped[\s-]?up|speed[\s-]?up|nightcore)\b/i },
  { kind: 'reverb', re: /\b(?:reverb(?:\s+mix)?)\b/i },
  { kind: 'unplugged', re: /\b(?:unplugged)\b/i },
  { kind: 'acoustic', re: /\b(?:acoustic|stripped)\b/i },
  { kind: 'remix', re: /\b(?:remix|rmx|club\s+mix|dub\s+mix|rework|bootleg|flip)\b/i },
  { kind: 'cover', re: /\b(?:cover|tribute|originally\s+by|made\s+famous\s+by)\b/i },
  { kind: 'live', re: /\b(?:live(?:\s+(?:at|from|in|on|session|version|recording|performance|concert))?|in\s+concert)\b/i },
  { kind: 'radio-edit', re: /\b(?:radio\s*(?:edit|mix|cut)|clean\s+radio)\b/i },
  { kind: 'extended-mix', re: /\b(?:extended\s*(?:mix|version|edit)|extended)\b/i },
  { kind: 'remastered', re: /\b(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?)\b/i },
  { kind: 'demo', re: /\b(?:demo(?:\s+version)?|rough\s+mix)\b/i },
  { kind: 'reprise', re: /\b(?:reprise)\b/i },
  { kind: 'version-2', re: /\b(?:version\s*2|ver\.?\s*2|v2|pt\.?\s*2|part\s*2)\b/i },
];

const PROMO_QUALIFIER_RE =
  /^(?:official\b.*|music\s*video\b.*|lyric(?:s)?\s*video\b.*|lyrics\b.*|visualizer\b.*|audio\b.*|video\b.*|hd(?:\s*video)?\b.*|4k(?:\s*video)?\b.*|uhd\b.*|mv\b.*|explicit\b.*|clean\b.*|deluxe(?:\s+edition)?\b.*|bonus\s+track\b.*|single\s+version\b.*|album\s+version\b.*|full\s+(?:song|video|audio)\b.*|out\s+now\b.*)$/i;

const VERSION_QUALIFIER_EXACT_RE =
  /^(?:(?:karaoke|sing[\s-]?along|instrumental|inst\.?|no\s+vocals?|backing\s+track|off[\s-]?vocal|slowed(?:\s+down)?|sped[\s-]?up|speed[\s-]?up|nightcore|reverb(?:\s+mix)?|unplugged|acoustic|stripped|remix|rmx|club\s+mix|dub\s+mix|rework|bootleg|flip|cover|tribute|live(?:\s+.*)?|in\s+concert|radio\s*(?:edit|mix|cut)|extended(?:\s*(?:mix|version|edit))?|remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|demo(?:\s+version)?|rough\s+mix|reprise|version\s*2|ver\.?\s*2|v2|pt\.?\s*2|part\s*2)(?:\s*(?:[+&/-]\s*|\s+)(?:reverb|slowed|sped[\s-]?up|acoustic|live|mix|edit|version|remaster(?:ed)?|\d{4}|vip|radio|extended|official|audio|video|hd|4k))*)$/i;

const VERSION_PRIORITY: LyricsVersionKind[] = [
  'karaoke',
  'instrumental',
  'cover',
  'remix',
  'live',
  'unplugged',
  'acoustic',
  'slowed',
  'sped-up',
  'reverb',
  'demo',
  'reprise',
  'version-2',
  'extended-mix',
  'radio-edit',
  'remastered',
  'lyric-video',
  'other',
  'original',
];

function extractTagsFromSegment(segment: string): LyricsVersionKind[] {
  const tags: LyricsVersionKind[] = [];
  for (const rule of VERSION_RULES) {
    if (rule.re.test(segment)) {
      tags.push(rule.kind);
    }
  }
  return tags;
}

function pickPrimaryVersionKind(tags: LyricsVersionKind[], fallback: LyricsVersionKind = 'original'): LyricsVersionKind {
  if (tags.length === 0) return fallback;
  const set = new Set(tags);
  for (const kind of VERSION_PRIORITY) {
    if (set.has(kind)) return kind;
  }
  return fallback;
}

function mapExplicitVersionKind(raw?: string): LyricsVersionKind | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'original') return 'original';
  if (lower === 'lyric-video') return 'lyric-video';
  if (
    lower === 'live' ||
    lower === 'acoustic' ||
    lower === 'remix' ||
    lower === 'cover' ||
    lower === 'instrumental' ||
    lower === 'karaoke' ||
    lower === 'slowed' ||
    lower === 'sped-up' ||
    lower === 'reverb' ||
    lower === 'radio-edit' ||
    lower === 'extended-mix' ||
    lower === 'remastered' ||
    lower === 'unplugged' ||
    lower === 'demo' ||
    lower === 'reprise' ||
    lower === 'version-2'
  ) {
    return lower;
  }
  return null;
}

export interface ParsedTitleInfo {
  displayTitle: string;
  baseTitle: string;
  normalizedTitle: string;
  normalizedFullTitle: string;
  featuredArtists: string[];
  versionKind: LyricsVersionKind;
  versionTags: LyricsVersionKind[];
}

/**
 * Parses a raw track title into a clean display title, base identity title,
 * featured artist credits, and structured version descriptors.
 *
 * Strips non-semantic promotional suffixes (`Official Video`, `Official Audio`,
 * `Lyrics Video`, `HD`, `4K`) while retaining meaningful version tags as metadata
 * so `Meridian (Live)` and `Meridian (Remix)` never collapse into `Meridian`.
 */
export function parseLyricsTitle(
  rawTitle: string,
  explicitVersionKind?: string
): ParsedTitleInfo {
  const cleaned = sanitizeLyricsTextField(rawTitle);
  const featuredArtists: string[] = [];
  const versionTags: LyricsVersionKind[] = [];

  if (!cleaned) {
    const mapped = mapExplicitVersionKind(explicitVersionKind) ?? 'original';
    return {
      displayTitle: '',
      baseTitle: '',
      normalizedTitle: '',
      normalizedFullTitle: '',
      featuredArtists: [],
      versionKind: mapped,
      versionTags: mapped === 'original' ? [] : [mapped],
    };
  }

  // Extract parenthesized/bracketed `feat.` credits first
  let working = cleaned.replace(PAREN_FEAT_RE, (_m, artists: string) => {
    featuredArtists.push(...splitCollaborators(artists));
    return '';
  });

  // Extract trailing `feat.` / `ft.` / `featuring` credits outside parens
  const trailingFeatMatch = working.match(/\s+(?:feat\.?|ft\.?|featuring)\s+([^()[\]]+)$/i);
  if (trailingFeatMatch) {
    featuredArtists.push(...splitCollaborators(trailingFeatMatch[1]));
    working = working.slice(0, trailingFeatMatch.index).trim();
  }

  // Process parenthesized/bracketed qualifiers conservatively:
  // - Promo tags are removed from displayTitle and baseTitle
  // - Version tags are captured in versionTags and stripped from baseTitle only
  // - Meaningful title words inside parens (e.g. `(Don't Fear)`) stay intact
  let baseWorking = working;
  let displayWorking = working;

  const stripQualifier = (innerRaw: string, forBase: boolean): boolean => {
    const inner = innerRaw.trim();
    if (!inner) return true;
    const foundTags = extractTagsFromSegment(inner);
    if (foundTags.length > 0 && VERSION_QUALIFIER_EXACT_RE.test(inner)) {
      versionTags.push(...foundTags);
      // Keep meaningful version tags in displayWorking unless purely remaster/radio/promo
      return forBase || /^(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|radio\s*edit)$/i.test(inner);
    }
    if (PROMO_QUALIFIER_RE.test(inner)) {
      if (/\blyric(?:s)?\s*video\b/i.test(inner)) {
        versionTags.push('lyric-video');
      }
      return true;
    }
    if (foundTags.length > 0 && /(?:official|audio|video|lyric|hd|4k)/i.test(inner)) {
      versionTags.push(...foundTags);
      return true;
    }
    return false;
  };

  displayWorking = displayWorking.replace(/\s*[(\[]([^)\]]+)[)\]]/g, (full, inner: string) =>
    stripQualifier(inner, false) ? '' : full
  );
  baseWorking = baseWorking.replace(/\s*[(\[]([^)\]]+)[)\]]/g, (full, inner: string) =>
    stripQualifier(inner, true) ? '' : full
  );

  // Process trailing dash-separated qualifiers (`Title - Live`, `Title - Remastered 2024`, `Title - Slowed + Reverb`)
  const dashSplitRe = /\s+[-–—]\s+([^()[\]]+)$/;
  const dashDisplayMatch = displayWorking.match(dashSplitRe);
  if (dashDisplayMatch) {
    const suffix = dashDisplayMatch[1].trim();
    const foundTags = extractTagsFromSegment(suffix);
    const isPromoSuffix = PROMO_QUALIFIER_RE.test(suffix);
    const isVersionSuffix = foundTags.length > 0 && VERSION_QUALIFIER_EXACT_RE.test(suffix);
    if (isPromoSuffix || isVersionSuffix) {
      if (isPromoSuffix && /\blyric(?:s)?\s*video\b/i.test(suffix)) {
        versionTags.push('lyric-video');
      }
      if (foundTags.length > 0) {
        versionTags.push(...foundTags);
      }
      baseWorking = baseWorking.replace(dashSplitRe, '').trim();
      if (isPromoSuffix || /^(?:remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|radio\s*edit|single\s*version)$/i.test(suffix)) {
        displayWorking = displayWorking.replace(dashSplitRe, '').trim();
      }
    }
  }

  // Also capture unambiguous trailing standalone version qualifiers only when separated from base title
  const trailingStandaloneRe = /\s+(version\s*2|ver\.?\s*2|v2)$/i;
  const standaloneMatch = baseWorking.match(trailingStandaloneRe);
  if (standaloneMatch && standaloneMatch.index && standaloneMatch.index > 0) {
    versionTags.push('version-2');
    baseWorking = baseWorking.slice(0, standaloneMatch.index).trim();
  }

  // Clean dangling whitespace/punctuation
  const displayTitle = displayWorking.replace(/\s{2,}/g, ' ').replace(/\s+[-–—]\s*$/, '').trim();
  const baseTitle = (baseWorking.replace(/\s{2,}/g, ' ').replace(/\s+[-–—]\s*$/, '').trim() || displayTitle);

  const explicitMapped = mapExplicitVersionKind(explicitVersionKind);
  if (explicitMapped && explicitMapped !== 'original') {
    versionTags.push(explicitMapped);
  }
  const uniqueTags = Array.from(new Set(versionTags));
  const versionKind = pickPrimaryVersionKind(uniqueTags, 'original');

  const normalizedTitle = normalizeUnicodeToken(baseTitle);
  const normalizedFullTitle = normalizeUnicodeToken(displayTitle || working);

  return {
    displayTitle: displayTitle || cleaned,
    baseTitle,
    normalizedTitle,
    normalizedFullTitle,
    featuredArtists,
    versionKind,
    versionTags: uniqueTags,
  };
}

/**
 * Backward-compatible title sanitizer that removes noisy release/promo labels
 * while preserving meaningful words and non-Latin Unicode scripts.
 */
export function sanitizeTrackTitle(rawTitle: string): string {
  const cleaned = sanitizeLyricsTextField(rawTitle);
  if (!cleaned) return '';
  return cleaned
    .replace(
      /\s*[(\[]\s*(?:official\b[^)\]]*|audio\b[^)\]]*|video\b[^)\]]*|lyric(?:s)?\b[^)\]]*|visualizer\b[^)\]]*|remaster(?:ed)?\b[^)\]]*|feat\.?[^)\]]*|ft\.?[^)\]]*|featuring\b[^)\]]*|explicit\b[^)\]]*|clean\b[^)\]]*|deluxe\b[^)\]]*|radio\s*edit\b[^)\]]*|bonus\s*track\b[^)\]]*|hd(?:\s*video)?\b[^)\]]*|4k(?:\s*video)?\b[^)\]]*)[)\]]/gi,
      ''
    )
    .replace(
      /\s*[-–—]\s*(?:remaster(?:ed)?(?:\s+\d{4})?|official\s*(?:audio|video|music\s*video)|lyrics?\s*video|radio\s*edit|single\s*version)\b.*$/i,
      ''
    )
    .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Builds the canonical recording identity used by the lyrics matcher, cache,
 * and catalog merge invalidation checks.
 */
export function buildLyricsRecordingIdentity(
  input: LyricsRecordingIdentityInput
): LyricsRecordingIdentity {
  const titleInfo = parseLyricsTitle(input.title ?? '', input.versionKind);
  const artistCredits = normalizeArtistCredits(input.artist ?? '', titleInfo.featuredArtists);
  const normalizedAlbum = normalizeAlbumName(input.album);
  const durationSec = validateDurationSec(input.durationSec);
  const provider = sanitizeLyricsTextField(input.provider ?? '').toLowerCase();
  const providerTrackId = sanitizeLyricsTextField(input.providerTrackId ?? '');
  const recordingId = sanitizeLyricsTextField(input.recordingId ?? '');
  const trackId = sanitizeLyricsTextField(input.trackId ?? '');

  return {
    trackId,
    provider,
    providerTrackId,
    recordingId,
    rawTitle: sanitizeLyricsTextField(input.title ?? ''),
    displayTitle: titleInfo.displayTitle,
    normalizedTitle: titleInfo.normalizedTitle,
    normalizedFullTitle: titleInfo.normalizedFullTitle,
    primaryArtist: artistCredits.primaryArtist,
    normalizedPrimaryArtist: artistCredits.normalizedPrimaryArtist,
    normalizedArtists: artistCredits.normalizedArtists,
    normalizedFeaturedArtists: artistCredits.normalizedFeaturedArtists,
    normalizedAlbum,
    durationSec,
    versionKind: titleInfo.versionKind,
    versionTags: titleInfo.versionTags,
  };
}

/**
 * Builds a deterministic fingerprint capturing identity-critical metadata so
 * callers (App.tsx, trackCatalog.ts) can detect when previously attached lyrics
 * belong to a different recording or require revalidation.
 */
export function buildRecordingIdentitySignature(
  identity: LyricsRecordingIdentity
): string {
  const durBucket =
    identity.durationSec === null ? 'unknown' : `dur:${Math.round(identity.durationSec)}`;
  return JSON.stringify([
    'rec-v1',
    identity.provider || 'unknown',
    identity.providerTrackId,
    identity.recordingId,
    identity.trackId,
    identity.normalizedTitle,
    identity.normalizedPrimaryArtist,
    identity.normalizedAlbum,
    identity.versionKind,
    durBucket,
  ]);
}

/**
 * Checks whether two recording identities represent materially different tracks
 * (ignoring minor ±2s encoder/rounding duration jitter).
 */
export function isMaterialIdentityChange(
  prev: LyricsRecordingIdentity,
  next: LyricsRecordingIdentity
): boolean {
  if (prev.trackId !== next.trackId) return true;
  if (prev.provider !== next.provider) return true;
  if (prev.providerTrackId !== next.providerTrackId) return true;
  if (prev.recordingId && next.recordingId && prev.recordingId !== next.recordingId) return true;
  if (prev.normalizedTitle !== next.normalizedTitle) return true;
  if (prev.normalizedPrimaryArtist !== next.normalizedPrimaryArtist) return true;
  if (prev.normalizedAlbum !== next.normalizedAlbum) return true;
  if (prev.versionKind !== next.versionKind) return true;
  // Unknown -> known or known -> unknown triggers revalidation
  if ((prev.durationSec === null) !== (next.durationSec === null)) return true;
  if (
    prev.durationSec !== null &&
    next.durationSec !== null &&
    Math.abs(prev.durationSec - next.durationSec) > 2
  ) {
    return true;
  }
  return false;
}
