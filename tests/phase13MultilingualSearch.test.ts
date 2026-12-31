import { describe, expect, it } from 'vitest';
import {
  buildLocalSearchIndex,
  mergeSearchResultsByRelevance,
  searchLocalIndex,
} from '../src/lib/localSearch';
import {
  boundedDamerauLevenshtein,
  detectSearchScripts,
  normalizeSearchText,
} from '../src/lib/searchNormalization';
import {
  generateRomanizedKeysForWord,
  transliterateIndicPhrase,
} from '../src/lib/searchTransliteration';
import { parseSearchQueryIntent } from '../src/lib/searchIntent';
import type { Track } from '../src/types/soniq';

function makeTrack(
  id: string,
  title: string,
  artist: string,
  album = 'Synthetic Album',
  genre = 'Pop',
  versionKind?: Track['versionKind'],
  provider: Track['provider'] = 'local'
): Track {
  return {
    id,
    provider,
    source: provider === 'local' ? 'local' : 'audius',
    providerTrackId: id,
    title,
    artist,
    album,
    genre,
    versionKind,
    moodLabel: 'Test',
    bpm: 100,
    durationSec: 180,
    bitrate: provider === 'local' ? 'LOCAL · WAV' : 'MP3 STREAM',
    spatialProfile: 'Stereo',
    accentHex: '#10B981',
    secondaryHex: '#8B5CF6',
    coverGradient: 'linear-gradient(#000,#111)',
    keySignature: 'C',
    audioUrl:
      provider === 'local'
        ? `blob:http://127.0.0.1/${id}`
        : `https://example.test/${id}.mp3`,
    moodAffinity: {
      'deep-focus': 70,
      'kinetic-drive': 70,
      'analog-warmth': 70,
      'spatial-drift': 70,
    },
    lyrics: [],
  };
}

describe('Phase 13 — Unicode Normalization & Script Detection', () => {
  it('normalizes idempotently while preserving Indic vowel signs and combining marks', () => {
    const samples = [
      '  “Meridian” — (Official)!!!  ',
      'सवेरा',
      'ଆକାଶ',
      'আকাশ',
      'ਸਵੇਰਾ',
      'வானம்',
      'ఆకాశం',
      'ആകാശം',
      'ಆಕಾಶ',
      'આકાશ',
      '青空',
      '하늘',
      'Café Été Naïve',
    ];
    for (const s of samples) {
      const once = normalizeSearchText(s);
      const twice = normalizeSearchText(once);
      expect(twice).toBe(once);
      expect(once.length).toBeGreaterThan(0);
    }
    expect(normalizeSearchText('Ｍｅｒｉｄｉａｎ')).toBe('meridian');
    expect(normalizeSearchText('foo\u200bbar\ufeffbaz')).toBe('foobarbaz');
  });

  it('detects Indic, East Asian, and Latin writing systems accurately', () => {
    expect(detectSearchScripts('सवेरा')).toContain('devanagari');
    expect(detectSearchScripts('ଆକାଶ')).toContain('odia');
    expect(detectSearchScripts('আকাশ')).toContain('bengali');
    expect(detectSearchScripts('ਸਵੇਰਾ')).toContain('gurmukhi');
    expect(detectSearchScripts('આકાશ')).toContain('gujarati');
    expect(detectSearchScripts('வானம்')).toContain('tamil');
    expect(detectSearchScripts('ఆకాశం')).toContain('telugu');
    expect(detectSearchScripts('ಆಕಾಶ')).toContain('kannada');
    expect(detectSearchScripts('ആകാശം')).toContain('malayalam');
    expect(detectSearchScripts('青空')).toContain('japanese');
    expect(detectSearchScripts('하늘')).toContain('korean');
    expect(detectSearchScripts('Meridian')).toContain('latin');
  });
});

describe('Phase 13 — General-Purpose Indic Transliteration (F33)', () => {
  it('transliterates Hindi/Devanagari evaluation examples without hardcoded aliases', () => {
    expect(generateRomanizedKeysForWord('सवेरा')).toContain('savera');
    expect(generateRomanizedKeysForWord('आरव')).toContain('aarav');
    expect(generateRomanizedKeysForWord('आरव')).toContain('arav');
    expect(generateRomanizedKeysForWord('सेन')).toContain('sen');
    expect(generateRomanizedKeysForWord('सुबह')).toContain('subah');
    expect(generateRomanizedKeysForWord('दिल')).toContain('dil');
    expect(generateRomanizedKeysForWord('प्यार')).toContain('pyar');
    expect(generateRomanizedKeysForWord('सफर')).toContain('safar');
    expect(generateRomanizedKeysForWord('ज़िंदगी')).toContain('zindagi');
    expect(generateRomanizedKeysForWord('मोहब्बत')).toContain('mohabbat');
  });

  it('transliterates Odia evaluation examples (akasha, aakash, akash, megha, prema, jibana, swapna, mana, barsha)', () => {
    const akashKeys = generateRomanizedKeysForWord('ଆକାଶ');
    expect(akashKeys).toContain('akasha');
    expect(akashKeys).toContain('akash');
    expect(akashKeys).toContain('aakash');
    expect(generateRomanizedKeysForWord('ମେଘ')).toContain('megha');
    expect(generateRomanizedKeysForWord('ମେଘ')).toContain('megh');
    expect(generateRomanizedKeysForWord('ପ୍ରେମ')).toContain('prema');
    expect(generateRomanizedKeysForWord('ପ୍ରେମ')).toContain('prem');
    expect(generateRomanizedKeysForWord('ଜୀବନ')).toContain('jiban');
    expect(generateRomanizedKeysForWord('ସ୍ୱପ୍ନ')).toContain('swapna');
    expect(generateRomanizedKeysForWord('ମନ')).toContain('man');
    expect(generateRomanizedKeysForWord('ବର୍ଷା')).toContain('barsha');
  });

  it('transliterates Bengali, Punjabi, Tamil, Telugu, Kannada, Malayalam, and Gujarati words', () => {
    expect(generateRomanizedKeysForWord('আকাশ')).toContain('akash');
    expect(generateRomanizedKeysForWord('প্রেম')).toContain('prem');
    expect(generateRomanizedKeysForWord('জীবন')).toContain('jiban');
    expect(generateRomanizedKeysForWord('ਸਵੇਰਾ')).toContain('savera');
    expect(transliterateIndicPhrase('ଆକାଶ ମେଘ').hasIndic).toBe(true);
    expect(generateRomanizedKeysForWord('ஆகாஷ்').length).toBeGreaterThan(0);
    expect(generateRomanizedKeysForWord('ఆకాశం').length).toBeGreaterThan(0);
    expect(generateRomanizedKeysForWord('ಆಕಾಶ').length).toBeGreaterThan(0);
    expect(generateRomanizedKeysForWord('ആകാശം').length).toBeGreaterThan(0);
    expect(generateRomanizedKeysForWord('આકાશ').length).toBeGreaterThan(0);
  });

  it('finds Hindi, Odia, Bengali, and Punjabi tracks from Romanized, native, and mixed queries', () => {
    const lib = [
      makeTrack('h1', 'सवेरा', 'आरव सेन', 'सुबह', 'Hindi', 'original'),
      makeTrack('h2', 'मोहब्बत', 'कबीर खान', 'दिल सफर', 'Hindi', 'original'),
      makeTrack('o1', 'ଆକାଶ', 'ସୌମ୍ୟ ଦାସ', 'ମେଘ', 'Odia', 'original'),
      makeTrack('o2', 'ବର୍ଷା', 'ଅନନ୍ୟା ପଟ୍ଟନାୟକ', 'ସ୍ୱପ୍ନ', 'Odia', 'original'),
      makeTrack('b1', 'প্রেম', 'রবি ঘোষ', 'জীবন', 'Bengali', 'original'),
      makeTrack('p1', 'ਸਵੇਰਾ', 'ਅਮਰ ਸਿੰਘ', 'ਪੰਜਾਬ', 'Punjabi', 'original'),
      makeTrack('e1', 'Meridian', 'Mira Sen', 'Ocean', 'Indie', 'original'),
    ];
    const idx = buildLocalSearchIndex(lib);

    // Hindi queries
    expect(searchLocalIndex(idx, 'savera')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'savera song')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'सवेरा')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'savera aarav')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'aarav sen')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'arav sen')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'आरव सेन')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'subah hindi')[0]?.track.id).toBe('h1');
    expect(searchLocalIndex(idx, 'mohabbat')[0]?.track.id).toBe('h2');

    // Odia queries
    expect(searchLocalIndex(idx, 'akasha')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'aakash')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'akash')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'ଆକାଶ')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'akash odia')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'odia akasha')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'megha odia')[0]?.track.id).toBe('o1');
    expect(searchLocalIndex(idx, 'barsha')[0]?.track.id).toBe('o2');

    // Punjabi / Bengali
    expect(searchLocalIndex(idx, 'savera punjabi')[0]?.track.id).toBe('p1');
    expect(searchLocalIndex(idx, 'prem bengali')[0]?.track.id).toBe('b1');
    expect(searchLocalIndex(idx, 'jiban')[0]?.track.id).toBe('b1');

    // Display metadata remains strictly unmodified
    expect(searchLocalIndex(idx, 'savera')[0]?.track.title).toBe('सवेरा');
    expect(searchLocalIndex(idx, 'akasha')[0]?.track.title).toBe('ଆକାଶ');
  });
});

describe('Phase 13 — Typo Correction, Intent & Relevance Merge', () => {
  it('handles bounded Damerau-Levenshtein typos and protects short/unrelated queries', () => {
    expect(boundedDamerauLevenshtein('meridain', 'meridian', 2)).toBe(1);
    expect(boundedDamerauLevenshtein('quet', 'quiet', 1)).toBe(1);
    expect(boundedDamerauLevenshtein('midnght', 'midnight', 2)).toBe(1);

    const idx = buildLocalSearchIndex([
      makeTrack('t1', 'Meridian', 'Mira Sen', 'Ocean', 'Indie', 'original'),
      makeTrack('t2', 'Quiet Cedar', 'Solo Trio', 'Cabin', 'Acoustic', 'original'),
      makeTrack('t3', 'Paper Lanterns', 'Hana Mori', 'Anime OST', 'Anime', 'original'),
      makeTrack('t4', 'Midnight Echo', 'Aarav Rao', 'City Lights', 'Lo-fi', 'original'),
    ]);

    expect(searchLocalIndex(idx, 'Meridain')[0]?.track.id).toBe('t1');
    expect(searchLocalIndex(idx, 'Meridan')[0]?.track.id).toBe('t1');
    expect(searchLocalIndex(idx, 'Merdian')[0]?.track.id).toBe('t1');
    expect(searchLocalIndex(idx, 'Quet Cedar')[0]?.track.id).toBe('t2');
    expect(searchLocalIndex(idx, 'Paper Lantrns')[0]?.track.id).toBe('t3');
    expect(searchLocalIndex(idx, 'Midnght Echo')[0]?.track.id).toBe('t4');

    // Negative queries must not trigger false positives
    expect(searchLocalIndex(idx, 'zxqvwerty')).toEqual([]);
    expect(searchLocalIndex(idx, 'quantum banana')).toEqual([]);
    expect(searchLocalIndex(idx, 'broccoli techno')).toEqual([]);
  });

  it('parses search intent for versions, language hints, and filler words safely', () => {
    const intent = parseSearchQueryIntent('savera song aarav hindi');
    expect(intent.languageHints).toContain('devanagari');
    expect(intent.meaningfulTokens).toEqual(['savera', 'aarav']);

    const verIntent = parseSearchQueryIntent('Meridian remix');
    expect(verIntent.requestedVersions).toContain('remix');

    const fillerOnly = parseSearchQueryIntent('song');
    expect(fillerOnly.hasLowInfoOnly).toBe(true);
    expect(fillerOnly.meaningfulTokens).toEqual(['song']);
  });

  it('merges local and remote results by relevance so exact local matches are never buried', () => {
    const localExact = makeTrack('local-1', 'Meridian', 'Mira Sen', 'Ocean', 'Indie', 'original', 'local');
    const remoteWeak = makeTrack('aud-99', 'Somewhere Past Meridian Sky', 'Other Artist', 'Mix', 'Pop', 'original', 'audius');
    const remoteExact = makeTrack('aud-1', 'Meridian', 'Other Artist', 'Single', 'Pop', 'original', 'audius');

    const merged = mergeSearchResultsByRelevance(
      [{ track: localExact, score: 1240 }],
      [remoteWeak, remoteExact],
      'Meridian'
    );
    expect(merged[0].id).toBe('local-1');
    expect(merged[1].id).toBe('aud-1');
    expect(merged[2].id).toBe('aud-99');
  });
});
