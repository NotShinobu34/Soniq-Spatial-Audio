/**
 * Shared client/server validation budgets, unambiguous regional cache keys,
 * and pagination cursor binding contracts (Phase 08: F17, F19, F20).
 */

export const MAX_QUERY_LENGTH = 160;
export const MAX_ENTITY_ID_LENGTH = 128;
export const MAX_CURSOR_LENGTH = 128;
export const MAX_CONCURRENT_SERVER_REQUESTS = 8;

const VALID_SEARCH_TYPES = new Set([
  'all',
  'song',
  'video',
  'album',
  'artist',
  'playlist',
] as const);

const VALID_ENTITY_KINDS = new Set(['artist', 'album', 'playlist'] as const);
const REGION_RE = /^[A-Z]{2}$/;
const LOCALE_RE = /^[a-z]{2}(?:-[A-Z]{2})?$/;
const SAFE_ID_RE = /^[A-Za-z0-9._~:/-]+$/;

export type ValidSearchType = 'all' | 'song' | 'video' | 'album' | 'artist' | 'playlist';
export type ValidEntityKind = 'artist' | 'album' | 'playlist';

export interface ValidationOutcome<T> {
  ok: true;
  value: T;
}
export interface ValidationFailure {
  ok: false;
  status: 400;
  code: string;
  error: string;
}

export function validateSearchQuery(
  raw: string | null | undefined,
  allowEmpty = false
): ValidationOutcome<string> | ValidationFailure {
  const cleaned = (raw ?? '').normalize('NFKC').trim();
  if (!cleaned && !allowEmpty) {
    return {
      ok: false,
      status: 400,
      code: 'QUERY_REQUIRED',
      error: 'Search query is required.',
    };
  }
  if (cleaned.length > MAX_QUERY_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'QUERY_TOO_LONG',
      error: `Search query exceeds maximum length of ${MAX_QUERY_LENGTH} characters.`,
    };
  }
  return { ok: true, value: cleaned };
}

export function validateEntityId(
  raw: string | null | undefined
): ValidationOutcome<string> | ValidationFailure {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) {
    return {
      ok: false,
      status: 400,
      code: 'ENTITY_ID_REQUIRED',
      error: 'Entity id is required.',
    };
  }
  if (cleaned.length > MAX_ENTITY_ID_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'ENTITY_ID_TOO_LONG',
      error: `Entity id exceeds maximum length of ${MAX_ENTITY_ID_LENGTH} characters.`,
    };
  }
  if (!SAFE_ID_RE.test(cleaned)) {
    return {
      ok: false,
      status: 400,
      code: 'ENTITY_ID_INVALID',
      error: 'Entity id contains unsupported characters.',
    };
  }
  return { ok: true, value: cleaned };
}

export function validateCursor(
  raw: string | null | undefined
): ValidationOutcome<string | null> | ValidationFailure {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return { ok: true, value: null };
  }
  const cleaned = raw.trim();
  if (cleaned.length > MAX_CURSOR_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'CURSOR_TOO_LONG',
      error: `Pagination cursor exceeds maximum length of ${MAX_CURSOR_LENGTH} characters.`,
    };
  }
  return { ok: true, value: cleaned };
}

export function normalizeRegionCode(raw: string | null | undefined, fallback = 'IN'): string {
  const candidate = (raw ?? '').trim().toUpperCase();
  return REGION_RE.test(candidate) ? candidate : fallback;
}

export function normalizeLocaleCode(raw: string | null | undefined, fallback = 'en'): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  const parts = trimmed.split(/[-_]/);
  const lang = parts[0]?.toLowerCase() ?? '';
  const country = parts[1]?.toUpperCase();
  const normalized = country ? `${lang}-${country}` : lang;
  return LOCALE_RE.test(normalized) ? normalized : fallback;
}

export function validateSearchType(raw: string | null | undefined): ValidSearchType {
  const lower = (raw ?? 'all').trim().toLowerCase();
  return VALID_SEARCH_TYPES.has(lower as ValidSearchType)
    ? (lower as ValidSearchType)
    : 'all';
}

export function validateEntityKind(
  raw: string | null | undefined
): ValidationOutcome<ValidEntityKind> | ValidationFailure {
  const lower = (raw ?? '').trim().toLowerCase();
  if (VALID_ENTITY_KINDS.has(lower as ValidEntityKind)) {
    return { ok: true, value: lower as ValidEntityKind };
  }
  return {
    ok: false,
    status: 400,
    code: 'ENTITY_KIND_INVALID',
    error: 'Entity kind must be artist, album, or playlist.',
  };
}

/**
 * Unambiguous JSON-tuple cache keys prevent cross-region, cross-locale,
 * and delimiter-collision poisoning (F20).
 */
export function buildEntityCacheKey(params: {
  provider: string;
  kind: ValidEntityKind;
  id: string;
  region: string;
  locale: string;
}): string {
  return JSON.stringify([
    'entity',
    params.provider,
    params.region.toUpperCase(),
    params.locale,
    params.kind,
    params.id,
  ]);
}

export function buildSearchCacheKey(params: {
  provider: string;
  query: string;
  type: ValidSearchType;
  cursor?: string | null;
  region: string;
  locale: string;
}): string {
  return JSON.stringify([
    'search',
    params.provider,
    params.region.toUpperCase(),
    params.locale,
    params.type,
    params.cursor ?? '',
    params.query.normalize('NFKC').trim().toLowerCase(),
  ]);
}

export function buildSuggestionCacheKey(params: {
  provider: string;
  query: string;
  region: string;
  locale: string;
}): string {
  return JSON.stringify([
    'suggest',
    params.provider,
    params.region.toUpperCase(),
    params.locale,
    params.query.normalize('NFKC').trim().toLowerCase(),
  ]);
}

export interface CursorBinding {
  provider: string;
  query: string;
  type: ValidSearchType;
  region: string;
  locale: string;
  expiresAt: number;
}

export function validateCursorBinding(
  entry: CursorBinding | undefined,
  expected: Omit<CursorBinding, 'expiresAt'>,
  nowMs = Date.now()
):
  | { ok: true }
  | { ok: false; status: 409 | 410; code: 'CURSOR_EXPIRED' | 'CURSOR_MISMATCH'; restartRequired: true; error: string } {
  if (!entry || entry.expiresAt <= nowMs) {
    return {
      ok: false,
      status: 410,
      code: 'CURSOR_EXPIRED',
      restartRequired: true,
      error: 'Pagination cursor expired. Restart search from page 1.',
    };
  }
  const queryMatch =
    entry.query.normalize('NFKC').trim().toLowerCase() ===
    expected.query.normalize('NFKC').trim().toLowerCase();
  if (
    entry.provider !== expected.provider ||
    entry.type !== expected.type ||
    entry.region.toUpperCase() !== expected.region.toUpperCase() ||
    entry.locale !== expected.locale ||
    !queryMatch
  ) {
    return {
      ok: false,
      status: 409,
      code: 'CURSOR_MISMATCH',
      restartRequired: true,
      error: 'Pagination cursor does not match the current query or region. Restart search from page 1.',
    };
  }
  return { ok: true };
}
