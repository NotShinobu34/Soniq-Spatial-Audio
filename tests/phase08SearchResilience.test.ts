import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildEntityCacheKey,
  buildSearchCacheKey,
  buildSuggestionCacheKey,
  MAX_CURSOR_LENGTH,
  MAX_ENTITY_ID_LENGTH,
  MAX_QUERY_LENGTH,
  normalizeLocaleCode,
  normalizeRegionCode,
  validateCursor,
  validateCursorBinding,
  validateEntityId,
  validateEntityKind,
  validateSearchQuery,
  validateSearchType,
} from '../src/lib/searchContracts';
import {
  audiusSearchProvider,
  fetchUnifiedSuggestions,
  unifiedCatalogSearch,
  YTMUSIC_CATALOG_ENABLED,
} from '../src/lib/searchProviders';
import {
  handleMusicEntityRequest,
  handleMusicSearchRequest,
  handleMusicSuggestionsRequest,
  YTMUSIC_CATALOG_AUTHORIZED,
} from '../server/ytMusicBackend';

describe('Phase 08 — F16 provenance & strict source scope enforcement', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('PROMOTED DEFECT-AUDIUS-SUGGEST-PROVIDER: tags Audius autocomplete entities as audius', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'aud-99',
              title: 'Indie Signal',
              genre: 'Ambient',
              duration: 180,
              is_streamable: true,
              user: { name: 'Indie Artist' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await audiusSearchProvider.suggest('indie signal', 'US');
    expect(res.entities.length).toBeGreaterThan(0);
    expect(res.entities[0].provider).toBe('audius');
    expect(res.provider).toBe('audius');
  });

  it('enforces zero outbound calls for library scope and ytmusic-only when disabled', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(YTMUSIC_CATALOG_ENABLED).toBe(false);
    expect(YTMUSIC_CATALOG_AUTHORIZED).toBe(false);

    const libSuggest = await fetchUnifiedSuggestions('fixture', 'library');
    const libSearch = await unifiedCatalogSearch('fixture', 'all', 'library');
    const ytSuggest = await fetchUnifiedSuggestions('fixture', 'ytmusic');
    const audCursor = await unifiedCatalogSearch('fixture', 'song', 'audius', 'ytc_foreign');

    expect(libSuggest.entities).toEqual([]);
    expect(libSearch.providerStatus.ytmusic).toBe('skipped');
    expect(libSearch.providerStatus.audius).toBe('skipped');
    expect(ytSuggest.entities).toEqual([]);
    expect(audCursor.providerStatus.audius).toBe('skipped');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('Phase 08 — F17 pagination cursor binding & recoverable expiry', () => {
  it('accepts matching cursor and rejects expired or mismatched region/query/type/locale', () => {
    const base = {
      provider: 'ytmusic',
      query: 'Ambient Signals',
      type: 'song' as const,
      region: 'IN',
      locale: 'en',
    };
    const valid = { ...base, expiresAt: 10_000 };

    expect(validateCursorBinding(valid, base, 5_000).ok).toBe(true);

    const expired = validateCursorBinding(valid, base, 10_001);
    expect(expired.ok).toBe(false);
    if (!expired.ok) {
      expect(expired.code).toBe('CURSOR_EXPIRED');
      expect(expired.status).toBe(410);
      expect(expired.restartRequired).toBe(true);
    }

    const regionMismatch = validateCursorBinding(valid, { ...base, region: 'US' }, 5_000);
    expect(regionMismatch.ok).toBe(false);
    if (!regionMismatch.ok) {
      expect(regionMismatch.code).toBe('CURSOR_MISMATCH');
      expect(regionMismatch.status).toBe(409);
      expect(regionMismatch.restartRequired).toBe(true);
    }

    const missing = validateCursorBinding(undefined, base, 5_000);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.code).toBe('CURSOR_EXPIRED');
    }
  });
});

describe('Phase 08 — F19 input budgets & handler guard verification', () => {
  it('enforces max lengths, safe ID characters, region/locale normalization, and enums', () => {
    expect(validateSearchQuery('a'.repeat(MAX_QUERY_LENGTH)).ok).toBe(true);
    expect(validateSearchQuery('a'.repeat(MAX_QUERY_LENGTH + 1)).ok).toBe(false);

    expect(validateEntityId('MPREb_12345').ok).toBe(true);
    expect(validateEntityId('a'.repeat(MAX_ENTITY_ID_LENGTH + 1)).ok).toBe(false);
    expect(validateEntityId('bad id with spaces!').ok).toBe(false);

    expect(validateCursor('ytc_abc123').ok).toBe(true);
    expect(validateCursor('x'.repeat(MAX_CURSOR_LENGTH + 1)).ok).toBe(false);

    expect(normalizeRegionCode('in')).toBe('IN');
    expect(normalizeRegionCode('invalid', 'US')).toBe('US');
    expect(normalizeLocaleCode('hi_in')).toBe('hi-IN');
    expect(normalizeLocaleCode('!!!', 'en')).toBe('en');
    expect(validateSearchType('SONG')).toBe('song');
    expect(validateSearchType('unknown')).toBe('all');
    expect(validateEntityKind('album').ok).toBe(true);
    expect(validateEntityKind('track').ok).toBe(false);
  });

  it('keeps all three serverless handlers disabled (HTTP 503, no-store, no query echo)', async () => {
    const secret = 'SecretPhase08Canary';
    const r1 = await handleMusicSuggestionsRequest(new URL(`http://127.0.0.1/api/music/suggestions?q=${secret}`));
    const r2 = await handleMusicSearchRequest(new URL(`http://127.0.0.1/api/music/search?q=${secret}`));
    const r3 = await handleMusicEntityRequest(new URL(`http://127.0.0.1/api/music/entity?kind=album&id=${secret}`));

    for (const res of [r1, r2, r3]) {
      expect(res.status).toBe(503);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      const txt = await res.text();
      expect(txt).not.toContain(secret);
    }
  });
});

describe('Phase 08 — F20 unambiguous regional & locale cache isolation', () => {
  it('isolates identical entity IDs across IN vs US, locales, and colon-containing values', () => {
    const kIN = buildEntityCacheKey({
      provider: 'ytmusic',
      kind: 'album',
      id: 'E:1',
      region: 'IN',
      locale: 'en',
    });
    const kUS = buildEntityCacheKey({
      provider: 'ytmusic',
      kind: 'album',
      id: 'E:1',
      region: 'US',
      locale: 'en',
    });
    const kHi = buildEntityCacheKey({
      provider: 'ytmusic',
      kind: 'album',
      id: 'E:1',
      region: 'IN',
      locale: 'hi-IN',
    });

    expect(kIN).not.toBe(kUS);
    expect(kIN).not.toBe(kHi);
    expect(kUS).not.toBe(kHi);

    const sIN = buildSearchCacheKey({
      provider: 'ytmusic',
      query: 'song',
      type: 'all',
      region: 'IN',
      locale: 'en',
    });
    const sUS = buildSearchCacheKey({
      provider: 'ytmusic',
      query: 'song',
      type: 'all',
      region: 'US',
      locale: 'en',
    });
    expect(sIN).not.toBe(sUS);

    const sgIN = buildSuggestionCacheKey({
      provider: 'ytmusic',
      query: 'a:b',
      region: 'IN',
      locale: 'en',
    });
    const sgCol = buildSuggestionCacheKey({
      provider: 'ytmusic',
      query: 'b',
      region: 'IN',
      locale: 'en:a',
    });
    expect(sgIN).not.toBe(sgCol);
  });
});
