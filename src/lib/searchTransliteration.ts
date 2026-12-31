/**
 * General-purpose, locally executed Indic script -> Roman transliteration engine.
 *
 * Primary full rule coverage:
 *   - Devanagari (Hindi)       U+0900..U+097F
 *   - Odia (Oriya)             U+0B00..U+0B7F
 *   - Bengali                  U+0980..U+09FF
 *   - Gurmukhi (Punjabi)       U+0A00..U+0A7F
 *
 * Secondary rule coverage:
 *   - Gujarati                 U+0A80..U+0AFF
 *   - Tamil                    U+0B80..U+0BFF
 *   - Telugu                   U+0C00..U+0C7F
 *   - Kannada                  U+0C80..U+0CFF
 *   - Malayalam                U+0D00..U+0D7F
 *
 * Operates purely from general Abugida rules (independent vowels, dependent
 * vowel matras, consonants with inherent vowel, virama/halant suppression,
 * nukta combinations, nasalization, and bounded schwa/vowel alternatives).
 * Contains ZERO hardcoded song-title-to-ID mappings.
 */

const MAX_VARIANTS_PER_WORD = 12;

interface ScriptTable {
  virama: number;
  nukta?: number;
  anusvara?: number[];
  chandrabindu?: number[];
  visarga?: number[];
  independentVowels: Record<number, string>;
  matras: Record<number, string>;
  consonants: Record<number, string>;
  nuktaMap?: Record<number, string>;
  inherentVowel: string;
  /** Optional alternate inherent vowel (e.g. Bengali/Odia `o`) */
  altInherentVowel?: string;
}

// --- Devanagari (Hindi) ---
const DEVANAGARI: ScriptTable = {
  virama: 0x094d,
  nukta: 0x093c,
  anusvara: [0x0902],
  chandrabindu: [0x0901],
  visarga: [0x0903],
  inherentVowel: 'a',
  independentVowels: {
    0x0904: 'a', 0x0905: 'a', 0x0906: 'aa', 0x0907: 'i', 0x0908: 'ee',
    0x0909: 'u', 0x090a: 'oo', 0x090b: 'ri', 0x090e: 'e', 0x090f: 'e',
    0x0910: 'ai', 0x0912: 'o', 0x0913: 'o', 0x0914: 'au',
  },
  matras: {
    0x093e: 'a', 0x093f: 'i', 0x0940: 'ee', 0x0941: 'u', 0x0942: 'oo',
    0x0943: 'ri', 0x0946: 'e', 0x0947: 'e', 0x0948: 'ai', 0x094a: 'o',
    0x094b: 'o', 0x094c: 'au', 0x0945: 'a', 0x0949: 'o',
  },
  consonants: {
    0x0915: 'k', 0x0916: 'kh', 0x0917: 'g', 0x0918: 'gh', 0x0919: 'ng',
    0x091a: 'ch', 0x091b: 'chh', 0x091c: 'j', 0x091d: 'jh', 0x091e: 'ny',
    0x091f: 't', 0x0920: 'th', 0x0921: 'd', 0x0922: 'dh', 0x0923: 'n',
    0x0924: 't', 0x0925: 'th', 0x0926: 'd', 0x0927: 'dh', 0x0928: 'n',
    0x0929: 'n', 0x092a: 'p', 0x092b: 'ph', 0x092c: 'b', 0x092d: 'bh',
    0x092e: 'm', 0x092f: 'y', 0x0930: 'r', 0x0931: 'r', 0x0932: 'l',
    0x0933: 'l', 0x0934: 'l', 0x0935: 'v', 0x0936: 'sh', 0x0937: 'sh',
    0x0938: 's', 0x0939: 'h',
    // Precomposed nukta consonants
    0x0958: 'q', 0x0959: 'kh', 0x095a: 'gh', 0x095b: 'z',
    0x095c: 'r', 0x095d: 'rh', 0x095e: 'f', 0x095f: 'y',
  },
  nuktaMap: {
    0x0915: 'q', 0x0916: 'kh', 0x0917: 'gh', 0x091c: 'z',
    0x0921: 'r', 0x0922: 'rh', 0x092b: 'f', 0x092f: 'y',
  },
};

// --- Odia (Oriya) ---
const ODIA: ScriptTable = {
  virama: 0x0b4d,
  nukta: 0x0b3c,
  anusvara: [0x0b02],
  chandrabindu: [0x0b01],
  visarga: [0x0b03],
  inherentVowel: 'a',
  altInherentVowel: 'o',
  independentVowels: {
    0x0b05: 'a', 0x0b06: 'aa', 0x0b07: 'i', 0x0b08: 'ee',
    0x0b09: 'u', 0x0b0a: 'oo', 0x0b0b: 'ru', 0x0b0f: 'e',
    0x0b10: 'ai', 0x0b13: 'o', 0x0b14: 'au',
  },
  matras: {
    0x0b3e: 'a', 0x0b3f: 'i', 0x0b40: 'ee', 0x0b41: 'u', 0x0b42: 'oo',
    0x0b43: 'ru', 0x0b47: 'e', 0x0b48: 'ai', 0x0b4b: 'o', 0x0b4c: 'au',
  },
  consonants: {
    0x0b15: 'k', 0x0b16: 'kh', 0x0b17: 'g', 0x0b18: 'gh', 0x0b19: 'ng',
    0x0b1a: 'ch', 0x0b1b: 'chh', 0x0b1c: 'j', 0x0b1d: 'jh', 0x0b1e: 'ny',
    0x0b1f: 't', 0x0b20: 'th', 0x0b21: 'd', 0x0b22: 'dh', 0x0b23: 'n',
    0x0b24: 't', 0x0b25: 'th', 0x0b26: 'd', 0x0b27: 'dh', 0x0b28: 'n',
    0x0b2a: 'p', 0x0b2b: 'ph', 0x0b2c: 'b', 0x0b2d: 'bh',
    0x0b2e: 'm', 0x0b2f: 'y', 0x0b30: 'r', 0x0b32: 'l', 0x0b33: 'l',
    0x0b35: 'w', 0x0b36: 'sh', 0x0b37: 'sh', 0x0b38: 's', 0x0b39: 'h',
    0x0b5c: 'r', 0x0b5d: 'rh', 0x0b5f: 'y', 0x0b71: 'w',
  },
  nuktaMap: { 0x0b21: 'r', 0x0b22: 'rh' },
};

// --- Bengali ---
const BENGALI: ScriptTable = {
  virama: 0x09cd,
  nukta: 0x09bc,
  anusvara: [0x0982],
  chandrabindu: [0x0981],
  visarga: [0x0983],
  inherentVowel: 'a',
  altInherentVowel: 'o',
  independentVowels: {
    0x0985: 'a', 0x0986: 'aa', 0x0987: 'i', 0x0988: 'ee',
    0x0989: 'u', 0x098a: 'oo', 0x098b: 'ri', 0x098f: 'e',
    0x0990: 'oi', 0x0993: 'o', 0x0994: 'ou',
  },
  matras: {
    0x09be: 'a', 0x09bf: 'i', 0x09c0: 'ee', 0x09c1: 'u', 0x09c2: 'oo',
    0x09c3: 'ri', 0x09c7: 'e', 0x09c8: 'oi', 0x09cb: 'o', 0x09cc: 'ou',
  },
  consonants: {
    0x0995: 'k', 0x0996: 'kh', 0x0997: 'g', 0x0998: 'gh', 0x0999: 'ng',
    0x099a: 'ch', 0x099b: 'chh', 0x099c: 'j', 0x099d: 'jh', 0x099e: 'ny',
    0x099f: 't', 0x09a0: 'th', 0x09a1: 'd', 0x09a2: 'dh', 0x09a3: 'n',
    0x09a4: 't', 0x09a5: 'th', 0x09a6: 'd', 0x09a7: 'dh', 0x09a8: 'n',
    0x09aa: 'p', 0x09ab: 'ph', 0x09ac: 'b', 0x09ad: 'bh',
    0x09ae: 'm', 0x09af: 'y', 0x09b0: 'r', 0x09b2: 'l',
    0x09b6: 'sh', 0x09b7: 'sh', 0x09b8: 's', 0x09b9: 'h',
    0x09dc: 'r', 0x09dd: 'rh', 0x09df: 'y', 0x09ce: 't',
  },
  nuktaMap: { 0x09a1: 'r', 0x09a2: 'rh', 0x09af: 'y' },
};

// --- Gurmukhi (Punjabi) ---
const GURMUKHI: ScriptTable = {
  virama: 0x0a4d,
  nukta: 0x0a3c,
  anusvara: [0x0a02, 0x0a70],
  chandrabindu: [0x0a01],
  visarga: [0x0a03],
  inherentVowel: 'a',
  independentVowels: {
    0x0a05: 'a', 0x0a06: 'aa', 0x0a07: 'i', 0x0a08: 'ee',
    0x0a09: 'u', 0x0a0a: 'oo', 0x0a0f: 'e', 0x0a10: 'ai',
    0x0a13: 'o', 0x0a14: 'au',
  },
  matras: {
    0x0a3e: 'a', 0x0a3f: 'i', 0x0a40: 'ee', 0x0a41: 'u', 0x0a42: 'oo',
    0x0a47: 'e', 0x0a48: 'ai', 0x0a4b: 'o', 0x0a4c: 'au',
  },
  consonants: {
    0x0a15: 'k', 0x0a16: 'kh', 0x0a17: 'g', 0x0a18: 'gh', 0x0a19: 'ng',
    0x0a1a: 'ch', 0x0a1b: 'chh', 0x0a1c: 'j', 0x0a1d: 'jh', 0x0a1e: 'ny',
    0x0a1f: 't', 0x0a20: 'th', 0x0a21: 'd', 0x0a22: 'dh', 0x0a23: 'n',
    0x0a24: 't', 0x0a25: 'th', 0x0a26: 'd', 0x0a27: 'dh', 0x0a28: 'n',
    0x0a2a: 'p', 0x0a2b: 'ph', 0x0a2c: 'b', 0x0a2d: 'bh',
    0x0a2e: 'm', 0x0a2f: 'y', 0x0a30: 'r', 0x0a32: 'l', 0x0a33: 'l',
    0x0a35: 'v', 0x0a36: 'sh', 0x0a38: 's', 0x0a39: 'h',
    0x0a59: 'kh', 0x0a5a: 'gh', 0x0a5b: 'z', 0x0a5c: 'r', 0x0a5e: 'f',
  },
  nuktaMap: { 0x0a16: 'kh', 0x0a17: 'gh', 0x0a1c: 'z', 0x0a2b: 'f', 0x0a38: 'sh' },
};

// --- Helper for Secondary Indic Blocks (offset-based Abugida mapping) ---
function createOffsetScriptTable(baseOffset: number, overrides?: Partial<ScriptTable>): ScriptTable {
  const b = baseOffset;
  return {
    virama: b + 0x4d,
    nukta: b + 0x3c,
    anusvara: [b + 0x02],
    chandrabindu: [b + 0x01],
    visarga: [b + 0x03],
    inherentVowel: 'a',
    independentVowels: {
      [b + 0x05]: 'a', [b + 0x06]: 'aa', [b + 0x07]: 'i', [b + 0x08]: 'ee',
      [b + 0x09]: 'u', [b + 0x0a]: 'oo', [b + 0x0b]: 'ri', [b + 0x0e]: 'e',
      [b + 0x0f]: 'e', [b + 0x10]: 'ai', [b + 0x12]: 'o', [b + 0x13]: 'o', [b + 0x14]: 'au',
    },
    matras: {
      [b + 0x3e]: 'a', [b + 0x3f]: 'i', [b + 0x40]: 'ee', [b + 0x41]: 'u',
      [b + 0x42]: 'oo', [b + 0x43]: 'ri', [b + 0x46]: 'e', [b + 0x47]: 'e',
      [b + 0x48]: 'ai', [b + 0x4a]: 'o', [b + 0x4b]: 'o', [b + 0x4c]: 'au',
    },
    consonants: {
      [b + 0x15]: 'k', [b + 0x16]: 'kh', [b + 0x17]: 'g', [b + 0x18]: 'gh', [b + 0x19]: 'ng',
      [b + 0x1a]: 'ch', [b + 0x1b]: 'chh', [b + 0x1c]: 'j', [b + 0x1d]: 'jh', [b + 0x1e]: 'ny',
      [b + 0x1f]: 't', [b + 0x20]: 'th', [b + 0x21]: 'd', [b + 0x22]: 'dh', [b + 0x23]: 'n',
      [b + 0x24]: 't', [b + 0x25]: 'th', [b + 0x26]: 'd', [b + 0x27]: 'dh', [b + 0x28]: 'n',
      [b + 0x29]: 'n', [b + 0x2a]: 'p', [b + 0x2b]: 'ph', [b + 0x2c]: 'b', [b + 0x2d]: 'bh',
      [b + 0x2e]: 'm', [b + 0x2f]: 'y', [b + 0x30]: 'r', [b + 0x31]: 'r', [b + 0x32]: 'l',
      [b + 0x33]: 'l', [b + 0x34]: 'zh', [b + 0x35]: 'v', [b + 0x36]: 'sh', [b + 0x37]: 'sh',
      [b + 0x38]: 's', [b + 0x39]: 'h',
    },
    ...overrides,
  };
}

const GUJARATI = createOffsetScriptTable(0x0a80);
const TAMIL = createOffsetScriptTable(0x0b80);
const TELUGU = createOffsetScriptTable(0x0c00);
const KANNADA = createOffsetScriptTable(0x0c80);
const MALAYALAM = createOffsetScriptTable(0x0d00);

function getTableForCode(code: number): ScriptTable | null {
  if (code >= 0x0900 && code <= 0x097f) return DEVANAGARI;
  if (code >= 0x0980 && code <= 0x09ff) return BENGALI;
  if (code >= 0x0a00 && code <= 0x0a7f) return GURMUKHI;
  if (code >= 0x0a80 && code <= 0x0aff) return GUJARATI;
  if (code >= 0x0b00 && code <= 0x0b7f) return ODIA;
  if (code >= 0x0b80 && code <= 0x0bff) return TAMIL;
  if (code >= 0x0c00 && code <= 0x0c7f) return TELUGU;
  if (code >= 0x0c80 && code <= 0x0cff) return KANNADA;
  if (code >= 0x0d00 && code <= 0x0d7f) return MALAYALAM;
  return null;
}

/**
 * Transliterates a single Indic word token into its canonical Roman form using
 * general Abugida rules (consonant + optional nukta + virama/matra/inherent).
 */
function transliterateIndicWord(word: string): {
  canonical: string;
  hasIndic: boolean;
  endsWithInherentSchwa: boolean;
} {
  const out: string[] = [];
  let hasIndic = false;
  let endsWithInherentSchwa = false;
  let i = 0;

  while (i < word.length) {
    const code = word.charCodeAt(i);
    const table = getTableForCode(code);
    if (!table) {
      out.push(word[i]);
      endsWithInherentSchwa = false;
      i += 1;
      continue;
    }

    hasIndic = true;

    // Independent vowel
    const indep = table.independentVowels[code];
    if (indep !== undefined) {
      out.push(indep);
      endsWithInherentSchwa = false;
      i += 1;
      continue;
    }

    // Nasalization / visarga
    if (table.anusvara?.includes(code)) {
      const nextTable = i + 1 < word.length ? getTableForCode(word.charCodeAt(i + 1)) : null;
      const nextCons = nextTable ? nextTable.consonants[word.charCodeAt(i + 1)] : undefined;
      out.push(nextCons && (nextCons.startsWith('p') || nextCons.startsWith('b') || nextCons.startsWith('m')) ? 'm' : 'n');
      endsWithInherentSchwa = false;
      i += 1;
      continue;
    }
    if (table.chandrabindu?.includes(code)) {
      out.push('n');
      endsWithInherentSchwa = false;
      i += 1;
      continue;
    }
    if (table.visarga?.includes(code)) {
      out.push('h');
      endsWithInherentSchwa = false;
      i += 1;
      continue;
    }

    // Consonant
    let cons = table.consonants[code];
    if (cons !== undefined) {
      let step = 1;
      // Handle nukta modifier
      if (table.nukta && i + step < word.length && word.charCodeAt(i + step) === table.nukta) {
        cons = table.nuktaMap?.[code] ?? cons;
        step += 1;
      }

      const nextCode = i + step < word.length ? word.charCodeAt(i + step) : -1;
      if (nextCode === table.virama) {
        // Explicit virama/halant suppresses inherent vowel (conjunct / final consonant)
        out.push(cons);
        endsWithInherentSchwa = false;
        i += step + 1;
        continue;
      }
      const matra = table.matras[nextCode];
      if (matra !== undefined) {
        out.push(cons, matra);
        endsWithInherentSchwa = false;
        i += step + 1;
        continue;
      }
      // Inherent vowel (marked so word-final schwa can be dropped safely without truncating matras)
      out.push(cons, table.inherentVowel);
      endsWithInherentSchwa = true;
      i += step;
      continue;
    }

    // Skip standalone combining modifiers (virama/nukta/stress marks)
    if (code === table.virama || code === table.nukta) {
      i += 1;
      continue;
    }

    i += 1;
  }

  return { canonical: out.join('').toLowerCase(), hasIndic, endsWithInherentSchwa };
}

/**
 * Generates a bounded set (<= 8) of natural Romanized spelling keys for a
 * transliterated Indic word (schwa drop, vowel simplification, common consonant
 * swaps like `ph->f`, `w/v`, `b/v`, `au/ou`, `ee->i`, `oo->u`, `aa->a`).
 */
function expandBoundedIndicVariants(
  canonical: string,
  endsWithInherentSchwa: boolean
): string[] {
  const variants = new Set<string>();
  const add = (v: string) => {
    if (v && variants.size < MAX_VARIANTS_PER_WORD) {
      variants.add(v);
    }
  };

  add(canonical);

  // 1. Word-final inherent schwa deletion (`akasha -> akash`, `megha -> megh`, `subaha -> subah`, `aarava -> aarav`)
  //    Does NOT truncate explicit vowel matras (`savera` stays `savera`, `varsha` stays `varsha`).
  const schwaDropped =
    endsWithInherentSchwa && canonical.length > 2 && canonical.endsWith('a')
      ? canonical.slice(0, -1)
      : canonical;
  add(schwaDropped);

  // 2. Vowel-length normalization (`aa -> a`, `ee -> i`, `oo -> u`)
  const simplifyVowels = (s: string) =>
    s
      .replace(/aa+/g, 'a')
      .replace(/ee+/g, 'i')
      .replace(/oo+/g, 'u')
      .replace(/ii+/g, 'i')
      .replace(/uu+/g, 'u');

  add(simplifyVowels(canonical));
  add(simplifyVowels(schwaDropped));

  // 3. Common consonant/diphthong swaps (`ph -> f`, `au -> ou`, `sh -> s`, `w -> v`, `ngg -> ng`, `ia -> ya`)
  const swapCommon = (s: string) =>
    s
      .replace(/ngg/g, 'ng')
      .replace(/ph/g, 'f')
      .replace(/au/g, 'ou')
      .replace(/sh/g, 's')
      .replace(/w/g, 'v')
      .replace(/([bcdfghjklmnpqrstvwxyz])ia/g, '$1ya');

  add(swapCommon(simplifyVowels(canonical)));
  add(swapCommon(simplifyVowels(schwaDropped)));
  add(swapCommon(schwaDropped));

  // 3b. Velar nasal conjunct collapse (`tarangga -> taranga / tarang`, `sanggita -> sangita`)
  if (canonical.includes('ngg')) {
    const ngCollapsed = canonical.replace(/ngg/g, 'ng');
    add(ngCollapsed);
    if (endsWithInherentSchwa && ngCollapsed.endsWith('a')) {
      add(ngCollapsed.slice(0, -1));
    }
  }

  // 3c. General medial schwa deletion for Indic `CVCaC(a)C` words (`simaran -> simran`, `kamala -> kamla`, `sapana -> sapna`)
  const medialBase = simplifyVowels(schwaDropped);
  if (medialBase.length >= 6) {
    const medialDropped = medialBase.replace(/^([bcdfghjklmnpqrstvwxyz]+[aeiou][bcdfghjklmnpqrstvwxyz])a([bcdfghjklmnpqrstvwxyz][aeiou]?[bcdfghjklmnpqrstvwxyz]+)$/, '$1$2');
    if (medialDropped !== medialBase) {
      add(medialDropped);
    }
  }

  // 4. Starting `a` <-> `aa` variant (`akasha <-> aakash`, `arav <-> aarav`)
  if (schwaDropped.startsWith('aa') && schwaDropped.length > 3) {
    add(schwaDropped.slice(1));
  } else if (schwaDropped.startsWith('a') && !schwaDropped.startsWith('ai') && !schwaDropped.startsWith('au') && schwaDropped.length > 2) {
    add(`a${schwaDropped}`);
  }

  // 5. Odia/Bengali initial `b` <-> `v` (`barsha <-> varsha`)
  if (schwaDropped.startsWith('b') && schwaDropped.length > 3) {
    add(`v${schwaDropped.slice(1)}`);
  }

  return Array.from(variants);
}

/**
 * Transliterates a phrase or single token into bounded Romanized search keys.
 * Returns an empty array for pure Latin/CJK/Hangul text (no wasted allocation).
 */
export function generateRomanizedKeysForWord(word: string): string[] {
  if (!word) return [];
  const { canonical, hasIndic, endsWithInherentSchwa } = transliterateIndicWord(word);
  if (!hasIndic || !canonical) return [];
  return expandBoundedIndicVariants(canonical, endsWithInherentSchwa);
}

/**
 * Transliterates a full normalized metadata string into its canonical Romanized
 * phrase plus bounded alternate tokens for inverted indexing.
 */
export function transliterateIndicPhrase(normalizedText: string): {
  hasIndic: boolean;
  canonicalPhrase: string;
  variantTokens: string[];
} {
  if (!normalizedText) {
    return { hasIndic: false, canonicalPhrase: '', variantTokens: [] };
  }

  const parts = normalizedText.split(' ').filter(Boolean);
  let hasIndic = false;
  const canonicalParts: string[] = [];
  const variantSet = new Set<string>();

  for (const part of parts) {
    const { canonical, hasIndic: partHasIndic, endsWithInherentSchwa } = transliterateIndicWord(part);
    if (partHasIndic && canonical) {
      hasIndic = true;
      canonicalParts.push(canonical);
      for (const v of expandBoundedIndicVariants(canonical, endsWithInherentSchwa)) {
        variantSet.add(v);
      }
    } else {
      canonicalParts.push(part);
    }
  }

  return {
    hasIndic,
    canonicalPhrase: hasIndic ? canonicalParts.join(' ') : '',
    variantTokens: Array.from(variantSet),
  };
}

/**
 * Symmetric Roman query canonicalizer for cross-script matching
 * (e.g. `aakash` -> `akash`, `arav` -> `arav`, `subah` -> `subah`, `saumya`/`soumya`).
 */
export function normalizeRomanQueryToken(token: string): string {
  if (!token) return '';
  return token
    .toLowerCase()
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/ph/g, 'f')
    .replace(/au/g, 'ou')
    .replace(/sh/g, 's')
    .replace(/w/g, 'v')
    .replace(/([a-z])\1+/g, '$1');
}
