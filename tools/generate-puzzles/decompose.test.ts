import { describe, expect, it } from 'vitest';
import type { PhonemeDistanceFn, PhonemeSequence, ReversePhonemeIndex } from './types.ts';
import {
  defaultDecomposeOptions,
  findDecompositions,
  findFuzzyDecompositions,
} from './decompose.ts';

// --- Test data ---

// Mini reverse index for "ice cream" / "I scream"
const miniIndex: ReversePhonemeIndex = new Map([
  ['AY', ['i']],
  ['AY S', ['ice']],
  ['S K R IY M', ['scream']],
  ['K R IY M', ['cream']],
  ['S', ['s']],
  ['K R IY', ['cree']],
  ['M', ['m']],
]);

// The phonemes for "ice cream" / "I scream"
const iceScreamPhonemes: PhonemeSequence = ['AY', 'S', 'K', 'R', 'IY', 'M'];

// Richer index for 3+ word decompositions
const richIndex: ReversePhonemeIndex = new Map([
  ['B', ['b']],
  ['B AE', ['ba']],
  ['B AE D', ['bad']],
  ['AE D', ['ad']],
  ['AE', ['a']],
  ['D', ['d']],
  ['D AY', ['die', 'dye']],
  ['AY', ['eye', 'i']],
  ['AY S', ['ice']],
  ['S', ['s']],
  ['B AE D AY S', ['baddies']],
]);

// Phonemes for "baddies" -> ["B", "AE", "D", "AY", "S"]
const baddiesPhonemes: PhonemeSequence = ['B', 'AE', 'D', 'AY', 'S'];

describe('defaultDecomposeOptions', () => {
  it('has the expected default values', () => {
    expect(defaultDecomposeOptions).toEqual({
      maxWords: 6,
      minWordPhonemes: 1,
      maxResults: 50,
      maxPhonemeDistance: 0,
    });
  });
});

describe('findDecompositions', () => {
  it('finds both "ice cream" and "i scream" decompositions', () => {
    const results = findDecompositions(iceScreamPhonemes, miniIndex);
    const asStrings = results.map((d) => d.join(' '));
    expect(asStrings).toContain('ice cream');
    expect(asStrings).toContain('i scream');
  });

  it('returns empty array for phonemes not in index', () => {
    const results = findDecompositions(['X', 'Y', 'Z'], miniIndex);
    expect(results).toEqual([]);
  });

  it('returns empty array when maxWords=1 (requires at least 2 words)', () => {
    const results = findDecompositions(iceScreamPhonemes, miniIndex, { maxWords: 1 });
    expect(results).toEqual([]);
  });

  it('respects maxResults limit', () => {
    const results = findDecompositions(baddiesPhonemes, richIndex, { maxResults: 2 });
    expect(results.length).toBeLessThanOrEqual(2);
    expect(results.length).toBeGreaterThan(0);
  });

  it('excludes single-phoneme words when minWordPhonemes=2', () => {
    const results = findDecompositions(iceScreamPhonemes, miniIndex, { minWordPhonemes: 2 });
    // "i" is only 1 phoneme so "i scream" should be excluded
    const asStrings = results.map((d) => d.join(' '));
    expect(asStrings).not.toContain('i scream');
    // "ice cream" should still be found (both are 2+ phonemes)
    expect(asStrings).toContain('ice cream');
  });

  it('does not return a single word covering all phonemes', () => {
    // "baddies" covers all 5 phonemes but decomposition requires >= 2 words
    const results = findDecompositions(baddiesPhonemes, richIndex);
    for (const decomp of results) {
      expect(decomp.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('finds 3+ word decompositions', () => {
    const results = findDecompositions(baddiesPhonemes, richIndex);
    const threeWordResults = results.filter((d) => d.length >= 3);
    expect(threeWordResults.length).toBeGreaterThan(0);
    // e.g. ["ba", "die", "s"] or ["bad", "eye", "s"] or ["b", "ad", "ice"]
  });

  it('picks shortest word when multiple words share phonemes', () => {
    // "die" and "dye" both map to "D AY"; "die" is shorter/equal, first alphabetically
    // "eye" and "i" both map to "AY"; "i" is shorter
    const results = findDecompositions(baddiesPhonemes, richIndex);
    for (const decomp of results) {
      // If a word matching "AY" appears, it should be "i" not "eye"
      expect(decomp).not.toContain('eye');
    }
  });
});

describe('findFuzzyDecompositions', () => {
  // Simple distance function for testing
  const testDistanceFn: PhonemeDistanceFn = (a, b) => {
    if (a === b) return 0;
    // Allow IH <-> IY as close (distance 0.1)
    if ((a === 'IH' && b === 'IY') || (a === 'IY' && b === 'IH')) return 0.1;
    // Allow AH <-> AE as close (distance 0.1)
    if ((a === 'AH' && b === 'AE') || (a === 'AE' && b === 'AH')) return 0.1;
    return Infinity;
  };

  // Index with IH instead of IY (so exact matching for "cream" won't work)
  const fuzzyIndex: ReversePhonemeIndex = new Map([
    ['AY S', ['ice']],
    ['K R IH M', ['crim']], // close to "K R IY M" but uses IH instead of IY
    ['AY', ['i']],
    ['S K R IH M', ['scrim']], // close to "scream" phonemes but IH vs IY
  ]);

  it('finds fuzzy decompositions that exact matching misses', () => {
    // phonemes have IY but index has IH; exact won't match, fuzzy should
    const exactResults = findDecompositions(iceScreamPhonemes, fuzzyIndex);
    expect(exactResults).toEqual([]);

    const fuzzyResults = findFuzzyDecompositions(iceScreamPhonemes, fuzzyIndex, testDistanceFn, {
      maxPhonemeDistance: 0.1,
    });
    expect(fuzzyResults.length).toBeGreaterThan(0);
    // Should find ["ice", "crim"] since IY->IH distance is 0.1
    const asStrings = fuzzyResults.map((d) => d.join(' '));
    expect(asStrings).toContain('ice crim');
  });

  it('behaves like exact matching when maxPhonemeDistance=0', () => {
    const exactResults = findDecompositions(iceScreamPhonemes, miniIndex);
    const fuzzyResults = findFuzzyDecompositions(iceScreamPhonemes, miniIndex, testDistanceFn, {
      maxPhonemeDistance: 0,
    });

    // Both should find the same decompositions
    const exactStrings = exactResults.map((d) => d.join(' ')).sort();
    const fuzzyStrings = fuzzyResults.map((d) => d.join(' ')).sort();
    expect(fuzzyStrings).toEqual(exactStrings);
  });

  it('rejects matches above the distance threshold', () => {
    // With threshold 0, IH/IY mismatch (distance 0.1) should cause rejection
    // since avg distance per-word > 0
    const results = findFuzzyDecompositions(iceScreamPhonemes, fuzzyIndex, testDistanceFn, {
      maxPhonemeDistance: 0,
    });
    expect(results).toEqual([]);
  });

  it('respects maxResults in fuzzy mode', () => {
    const results = findFuzzyDecompositions(iceScreamPhonemes, miniIndex, testDistanceFn, {
      maxPhonemeDistance: 0.1,
      maxResults: 1,
    });
    expect(results.length).toBeLessThanOrEqual(1);
  });
});
