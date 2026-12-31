import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLyricsRecordingIdentity,
  decodeSafeHtmlEntities,
  normalizeArtistCredits,
  parseLyricsTitle,
  sanitizeTrackTitle,
  validateDurationSec,
} from '../src/lib/lyricsIdentity';
import {
  canSyncedSupersedePlain,
  compareLyricsEvaluations,
  evaluateLyricsCandidate,
} from '../src/lib/lyricsMatcher';
import {
  clearAllLyricsCache,
  fetchSyncedLyrics,
  parseLrcTimestamps,
} from '../src/lib/lyricsService';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 12 — Group A: Title & Version Normalization [A01-A12]', () => {
  it.each([
    ['[A01] strips Official Video', 'Meridian (Official Video)', 'Meridian', 'original'],
    ['[A02] strips Official Audio', 'Meridian [Official Audio]', 'Meridian', 'original'],
    ['[A03] strips Official Music Video', 'Meridian - Official Music Video', 'Meridian', 'original'],
    ['[A04] strips Lyrics Video and tags lyric-video', 'Meridian (Lyrics Video)', 'Meridian', 'lyric-video'],
    ['[A05] strips HD / 4K Video', 'Meridian (4K Video)', 'Meridian', 'original'],
  ])('%s', (_label, raw, expectedBase, expectedVer) => {
    const parsed = parseLyricsTitle(raw);
    expect(parsed.baseTitle).toBe(expectedBase);
    expect(parsed.versionKind).toBe(expectedVer);
    expect(sanitizeTrackTitle(raw)).toBe(expectedBase);
  });

  it('[A06] decodes safe HTML entities without executing markup', () => {
    expect(decodeSafeHtmlEntities('Echoes &amp; Light &#39;99 &quot;Mix&quot;')).toBe(
      'Echoes & Light \'99 "Mix"'
    );
    expect(decodeSafeHtmlEntities('Bad &#99999999; &#xD800; entity')).toBe(
      'Bad &#99999999; &#xD800; entity'
    );
    expect(decodeSafeHtmlEntities('A &lt;script&gt; B')).toBe('A <script> B');
  });

  it.each([
    ['[A07] Live qualifier preserved', 'Meridian (Live)', 'meridian', 'live'],
    ['[A08a] Acoustic qualifier preserved', 'Meridian (Acoustic)', 'meridian', 'acoustic'],
    ['[A08b] Unplugged qualifier preserved', 'Meridian - Unplugged', 'meridian', 'unplugged'],
    ['[A09] Remix qualifier preserved', 'Meridian (Remix)', 'meridian', 'remix'],
    ['[A10a] Cover qualifier preserved', 'Meridian (Cover)', 'meridian', 'cover'],
    ['[A10b] Instrumental qualifier preserved', 'Meridian [Instrumental]', 'meridian', 'instrumental'],
    ['[A10c] Karaoke qualifier preserved', 'Meridian (Karaoke)', 'meridian', 'karaoke'],
    ['[A11a] Slowed + Reverb preserved', 'Meridian (Slowed + Reverb)', 'meridian', 'slowed'],
    ['[A11b] Sped Up preserved', 'Meridian (Sped Up)', 'meridian', 'sped-up'],
    ['[A11c] Radio Edit preserved', 'Meridian - Radio Edit', 'meridian', 'radio-edit'],
    ['[A11d] Extended Mix preserved', 'Meridian (Extended Mix)', 'meridian', 'extended-mix'],
    ['[A11e] Remastered preserved', 'Meridian - Remastered 2024', 'meridian', 'remastered'],
    ['[A11f] Demo preserved', 'Meridian (Demo)', 'meridian', 'demo'],
    ['[A11g] Reprise preserved', 'Meridian (Reprise)', 'meridian', 'reprise'],
    ['[A11h] Version 2 preserved', 'Meridian Version 2', 'meridian', 'version-2'],
  ])('%s', (_label, raw, expectedNorm, expectedKind) => {
    const parsed = parseLyricsTitle(raw);
    expect(parsed.normalizedTitle).toBe(expectedNorm);
    expect(parsed.versionKind).toBe(expectedKind);
  });

  it('[A12] keeps legitimate core title words intact', () => {
    expect(parseLyricsTitle('Live Your Life').normalizedTitle).toBe('live your life');
    expect(parseLyricsTitle('Remix Culture').normalizedTitle).toBe('remix culture');
    expect(parseLyricsTitle("Signal (Don't Fear)").normalizedTitle).toBe('signal don t fear');
  });
});

describe('Phase 12 — Group B: Artist Credit & Similarity Isolation [B13-B22]', () => {
  it('[B13] separates featured artists from primary artist', () => {
    for (const raw of [
      'Mira Sen feat. Dev Rao',
      'Mira Sen ft. Dev Rao',
      'Mira Sen featuring Dev Rao',
    ]) {
      const c = normalizeArtistCredits(raw);
      expect(c.normalizedPrimaryArtist).toBe('mira sen');
      expect(c.normalizedFeaturedArtists).toEqual(['dev rao']);
    }
  });

  it('[B14] splits explicit collaborator separators (&, ,, x, ×)', () => {
    expect(normalizeArtistCredits('Mira Sen & Dev Rao').normalizedArtists).toEqual([
      'mira sen',
      'dev rao',
    ]);
    expect(normalizeArtistCredits('Mira Sen, Dev Rao').normalizedArtists).toEqual([
      'mira sen',
      'dev rao',
    ]);
    expect(normalizeArtistCredits('Mira Sen x Dev Rao').normalizedArtists).toEqual([
      'mira sen',
      'dev rao',
    ]);
    expect(normalizeArtistCredits('Mira Sen × Dev Rao').normalizedArtists).toEqual([
      'mira sen',
      'dev rao',
    ]);
  });

  it('[B15] preserves known multi-word group names without splitting', () => {
    for (const band of [
      'Simon & Garfunkel',
      'Earth, Wind & Fire',
      'Florence + The Machine',
      'Hall & Oates',
      'Tyler, The Creator',
    ]) {
      const c = normalizeArtistCredits(band);
      expect(c.normalizedArtists).toHaveLength(1);
    }
  });

  it('[B16] does not split on letter x inside artist names', () => {
    for (const name of ['Alex', 'Max Stone', 'Phoenix', 'Next Wave']) {
      const c = normalizeArtistCredits(name);
      expect(c.normalizedArtists).toHaveLength(1);
    }
  });

  it.each([
    ['[B17] shared first name rejected (F31)', 'Mira Sen', 'Mira Other', 'shared_partial_artist_name'],
    ['[B18] shared surname rejected', 'Mira Sen', 'Arjun Sen', 'shared_partial_artist_name'],
    ['[B19] missing candidate artist rejected', 'Mira Sen', '', 'missing_artist'],
    ['[B20] missing request artist rejected', '', 'Mira Sen', 'missing_artist'],
    ['[B22] completely different primary artist rejected', 'Mira Sen', 'Nova Pulse', 'primary_artist_mismatch'],
  ])('%s', (_label, reqArtist, candArtist, expectedReason) => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-b',
      title: 'Meridian',
      artist: reqArtist,
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
    });
    const evalRes = evaluateLyricsCandidate(req, {
      trackName: 'Meridian',
      artistName: candArtist,
      albumName: 'Ocean',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(evalRes.eligible).toBe(false);
    expect(evalRes.disqualificationReason).toBe(expectedReason);
  });

  it('[B21] exact full secondary credit scores lower than exact primary artist', () => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-b21',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
    });
    const exactPrimary = evaluateLyricsCandidate(req, {
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    const secondaryCredit = evaluateLyricsCandidate(req, {
      trackName: 'Meridian',
      artistName: 'Dev Rao & Mira Sen',
      albumName: 'Ocean',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(exactPrimary.eligible).toBe(true);
    expect(secondaryCredit.eligible).toBe(true);
    expect(secondaryCredit.artistMatchTier).toBe('full-credit-member');
    expect(exactPrimary.score).toBeGreaterThan(secondaryCredit.score);
  });
});

describe('Phase 12 — Group C: Two-Stage Matcher & F31 Core Rule [C23-C34]', () => {
  afterEach(() => {
    clearAllLyricsCache();
    vi.unstubAllGlobals();
  });

  it('[C23] F31 FIXED: exact plain Mira Sen beats wrong-artist synced Mira Other (194s)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('/api/get?')) {
        return jsonRes({
          id: 101,
          trackName: 'Meridian',
          artistName: 'Mira Sen',
          albumName: 'Ocean',
          duration: 180,
          instrumental: false,
          plainLyrics: 'CORRECT_RECORDING_FIXTURE',
          syncedLyrics: null,
        });
      }
      if (s.includes('/api/search?')) {
        return jsonRes([
          {
            id: 202,
            trackName: 'Meridian',
            artistName: 'Mira Other',
            albumName: 'Different Collection',
            duration: 194,
            instrumental: false,
            syncedLyrics: '[00:01.00]WRONG_RECORDING_FIXTURE',
          },
        ]);
      }
      return new Response('Not found', { status: 404 });
    }));

    const res = await fetchSyncedLyrics({
      trackId: 'synthetic-meridian-001',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
      source: 'audius',
      bypassCache: true,
    });

    expect(res.status).toBe('ready');
    expect(res.source).toBe('lrclib-plain');
    expect(res.lines[0]?.text).toBe('CORRECT_RECORDING_FIXTURE');
  });

  it('[C24] synced wins over plain ONLY for the exact same verified recording', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('/api/get?')) {
        return jsonRes({
          id: 101,
          trackName: 'Meridian',
          artistName: 'Mira Sen',
          albumName: 'Ocean',
          duration: 180,
          plainLyrics: 'PLAIN_SAME_RECORDING',
        });
      }
      if (s.includes('/api/search?')) {
        return jsonRes([
          {
            id: 102,
            trackName: 'Meridian',
            artistName: 'Mira Sen',
            albumName: 'Ocean',
            duration: 180,
            syncedLyrics: '[00:01.00]SYNCED_SAME_RECORDING',
          },
        ]);
      }
      return new Response('Not found', { status: 404 });
    }));

    const res = await fetchSyncedLyrics({
      trackId: 'synthetic-meridian-same',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
      source: 'audius',
      bypassCache: true,
    });

    expect(res.source).toBe('lrclib-synced');
    expect(res.lines[0]?.text).toBe('SYNCED_SAME_RECORDING');
  });

  it('[C25] weaker synced candidate (188s, wrong album) does NOT overwrite exact plain (180s, Ocean)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
      const s = String(url);
      if (s.includes('/api/get?')) {
        return jsonRes({
          id: 101,
          trackName: 'Meridian',
          artistName: 'Mira Sen',
          albumName: 'Ocean',
          duration: 180,
          plainLyrics: 'EXACT_PLAIN_WINS',
        });
      }
      if (s.includes('/api/search?')) {
        return jsonRes([
          {
            id: 103,
            trackName: 'Meridian',
            artistName: 'Mira Sen',
            albumName: 'Different Album',
            duration: 188,
            syncedLyrics: '[00:01.00]WEAKER_SYNCED_LOSES',
          },
        ]);
      }
      return new Response('Not found', { status: 404 });
    }));

    const res = await fetchSyncedLyrics({
      trackId: 'synthetic-meridian-weak',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
      source: 'audius',
      bypassCache: true,
    });

    expect(res.source).toBe('lrclib-plain');
    expect(res.lines[0]?.text).toBe('EXACT_PLAIN_WINS');
  });

  it.each([
    ['[C26] Original vs Live', 'Meridian', 'Meridian (Live)', false, 'version_mismatch'],
    ['[C27] Original vs Remix', 'Meridian', 'Meridian (Remix)', false, 'version_mismatch'],
    ['[C28] Original vs Cover', 'Meridian', 'Meridian (Cover)', false, 'version_mismatch'],
    ['[C29a] Original vs Instrumental title', 'Meridian', 'Meridian (Instrumental)', false, 'instrumental_conflict'],
    ['[C29b] Original vs Instrumental flag', 'Meridian', 'Meridian', true, 'instrumental_conflict'],
    ['[C29c] Original vs Karaoke', 'Meridian', 'Meridian (Karaoke)', false, 'instrumental_conflict'],
  ])('%s disqualified', (_label, reqTitle, candTitle, candInst, expectedReason) => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-ver',
      title: reqTitle,
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius',
    });
    const ev = evaluateLyricsCandidate(req, {
      trackName: candTitle,
      artistName: 'Mira Sen',
      duration: 180,
      instrumental: candInst,
      hasSyncedLyrics: !candInst,
      hasPlainLyrics: false,
    });
    expect(ev.eligible).toBe(false);
    expect(ev.disqualificationReason).toBe(expectedReason);
  });

  it('[C30] Remastered is compatible with Original, but exact version outranks it', () => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-rem',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
    });
    const orig = evaluateLyricsCandidate(req, {
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    const remaster = evaluateLyricsCandidate(req, {
      trackName: 'Meridian - Remastered 2024',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(orig.eligible).toBe(true);
    expect(remaster.eligible).toBe(true);
    expect(orig.score).toBeGreaterThan(remaster.score);
  });

  it('[C31] Radio Edit compatible within <=5s, rejected when >5s', () => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-re',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius',
    });
    expect(
      evaluateLyricsCandidate(req, {
        trackName: 'Meridian (Radio Edit)',
        artistName: 'Mira Sen',
        duration: 176,
        hasSyncedLyrics: true,
        hasPlainLyrics: false,
      }).eligible
    ).toBe(true);

    const tooFar = evaluateLyricsCandidate(req, {
      trackName: 'Meridian (Radio Edit)',
      artistName: 'Mira Sen',
      duration: 171,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(tooFar.eligible).toBe(false);
    expect(tooFar.disqualificationReason).toBe('radio_edit_duration_mismatch');
  });

  it('[C32] mismatched trusted recordingId / cross-provider ID rejected', () => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-id',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius',
      providerTrackId: 'aud-1',
      recordingId: 'rec-A',
    });
    const diffRec = evaluateLyricsCandidate(req, {
      provider: 'audius',
      recordingId: 'rec-B',
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(diffRec.eligible).toBe(false);
    expect(diffRec.disqualificationReason).toBe('recording_id_mismatch');

    const diffProvTrack = evaluateLyricsCandidate(req, {
      provider: 'audius',
      providerTrackId: 'aud-999',
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      duration: 180,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(diffProvTrack.eligible).toBe(false);
    expect(diffProvTrack.disqualificationReason).toBe('cross_provider_id_mismatch');
  });

  it('[C33] substring title mismatches disqualified', () => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-sub',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius',
    });
    expect(
      evaluateLyricsCandidate(req, {
        trackName: 'Meridian Nights',
        artistName: 'Mira Sen',
        duration: 180,
        hasSyncedLyrics: true,
        hasPlainLyrics: false,
      }).eligible
    ).toBe(false);
  });

  it('[C34] tie-breaking is 100% deterministic regardless of candidate order', () => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-det',
      title: 'Meridian',
      artist: 'Mira Sen',
      album: 'Ocean',
      durationSec: 180,
      provider: 'audius',
    });
    const items = [
      { id: 30, trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 181, hasSyncedLyrics: true, hasPlainLyrics: false },
      { id: 10, trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 180, hasSyncedLyrics: false, hasPlainLyrics: true },
      { id: 20, trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 180, hasSyncedLyrics: true, hasPlainLyrics: false },
    ];
    const sortIds = (arr: typeof items) =>
      arr
        .map((c) => ({
          id: c.id,
          eval: evaluateLyricsCandidate(req, c),
          hasSynced: c.hasSyncedLyrics,
          hasPlain: c.hasPlainLyrics,
        }))
        .sort(compareLyricsEvaluations)
        .map((x) => x.id);

    expect(sortIds([items[0], items[1], items[2]])).toEqual([20, 10, 30]);
    expect(sortIds([items[2], items[0], items[1]])).toEqual([20, 10, 30]);
    expect(sortIds([items[1], items[2], items[0]])).toEqual([20, 10, 30]);
  });
});

describe('Phase 12 — Group D: Duration Validation [D35-D42]', () => {
  const baseReq = buildLyricsRecordingIdentity({
    trackId: 't-dur',
    title: 'Meridian',
    artist: 'Mira Sen',
    album: 'Ocean',
    durationSec: 180,
    provider: 'audius',
  });

  it('[D35-D37] duration score tiers: 0-2s strong, 3-5s acceptable, 6-10s weak', () => {
    const strong = evaluateLyricsCandidate(baseReq, { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 182, hasSyncedLyrics: true, hasPlainLyrics: false });
    const acceptable = evaluateLyricsCandidate(baseReq, { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 184, hasSyncedLyrics: true, hasPlainLyrics: false });
    const weak = evaluateLyricsCandidate(baseReq, { trackName: 'Meridian', artistName: 'Mira Sen', albumName: 'Ocean', duration: 188, hasSyncedLyrics: true, hasPlainLyrics: false });

    expect(strong.durationTier).toBe('strong');
    expect(strong.breakdown.durationScore).toBe(15);
    expect(acceptable.durationTier).toBe('acceptable');
    expect(acceptable.breakdown.durationScore).toBe(11);
    expect(weak.durationTier).toBe('weak');
    expect(weak.breakdown.durationScore).toBe(5);
  });

  it('[D38] >10s diff hard-disqualified without trusted recordingId', () => {
    const res = evaluateLyricsCandidate(baseReq, {
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: 194,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(res.eligible).toBe(false);
    expect(res.disqualificationReason).toBe('duration_mismatch');
  });

  it('[D39] trusted same-provider recordingId overrides >10s duration diff', () => {
    const reqWithId = buildLyricsRecordingIdentity({
      trackId: 't-rec',
      title: 'Meridian',
      artist: 'Mira Sen',
      durationSec: 180,
      provider: 'audius',
      recordingId: 'trusted-99',
    });
    const res = evaluateLyricsCandidate(reqWithId, {
      provider: 'audius',
      recordingId: 'trusted-99',
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      duration: 196,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(res.eligible).toBe(true);
    expect(res.durationTier).toBe('trusted-id-override');
  });

  it('[D40] short track proportionality rejects excessive percentage diff', () => {
    const shortReq = buildLyricsRecordingIdentity({
      trackId: 't-short',
      title: 'Interlude',
      artist: 'Mira Sen',
      durationSec: 30,
      provider: 'audius',
    });
    const res = evaluateLyricsCandidate(shortReq, {
      trackName: 'Interlude',
      artistName: 'Mira Sen',
      duration: 36,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(res.eligible).toBe(false);
    expect(res.disqualificationReason).toBe('duration_mismatch');
  });

  it('[D41] unknown duration scores 0/15 and cannot supersede duration-verified plain match', () => {
    const unknownDur = evaluateLyricsCandidate(baseReq, {
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: null,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    const verifiedPlain = evaluateLyricsCandidate(baseReq, {
      trackName: 'Meridian',
      artistName: 'Mira Sen',
      albumName: 'Ocean',
      duration: 180,
      hasSyncedLyrics: false,
      hasPlainLyrics: true,
    });
    expect(unknownDur.durationTier).toBe('unknown');
    expect(unknownDur.breakdown.durationScore).toBe(0);
    expect(canSyncedSupersedePlain(unknownDur, verifiedPlain)).toBe(false);
  });

  it('[D42] corrupt duration values normalize safely to null', () => {
    for (const bad of [NaN, Infinity, -Infinity, -10, 0, 100000, '180' as unknown as number]) {
      expect(validateDurationSec(bad)).toBeNull();
    }
  });
});

describe('Phase 12 — Group E: Multilingual Preservation [E43-E50]', () => {
  it.each([
    ['[E43] Hindi Devanagari', 'सवेरा', 'आरव'],
    ['[E44] Odia', 'ଆକାଶ', 'କବିତା'],
    ['[E45] Bengali', 'আকাশ', 'রবি'],
    ['[E46] Punjabi Gurmukhi', 'ਸਵੇਰਾ', 'ਅਮਰ'],
    ['[E47a] Tamil', 'வானம்', 'கதிர்'],
    ['[E47b] Telugu', 'ఆకాశం', 'కిరణ్'],
    ['[E48] Malayalam', 'ആകാശം', 'നീരജ്'],
    ['[E49a] Japanese', '青空', '美咲'],
    ['[E49b] Korean', '하늘', '지훈'],
    ['[E50] Accented Latin & combining marks', 'Café Été Naïve', 'Renée'],
  ])('%s preserved and matched accurately', (_label, title, artist) => {
    const req = buildLyricsRecordingIdentity({
      trackId: 't-i18n',
      title: `${title} (Official Video)`,
      artist,
      album: 'Anthology',
      durationSec: 200,
      provider: 'audius',
    });
    const ev = evaluateLyricsCandidate(req, {
      trackName: title,
      artistName: artist,
      albumName: 'Anthology',
      duration: 200,
      hasSyncedLyrics: true,
      hasPlainLyrics: false,
    });
    expect(ev.eligible).toBe(true);
    expect(ev.score).toBe(100);
    expect(parseLrcTimestamps(`[00:01.00] ${title}`).map((l) => l.text)).toEqual([title]);
  });
});
