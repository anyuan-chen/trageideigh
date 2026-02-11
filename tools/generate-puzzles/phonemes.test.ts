import { describe, it, expect } from 'vitest';
import { phonemeDistance, isVowel, isConsonant, VOWELS, CONSONANTS } from './phonemes.ts';

describe('isVowel', () => {
  it('returns true for vowels', () => {
    for (const v of ['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW']) {
      expect(isVowel(v)).toBe(true);
    }
  });

  it('returns false for consonants', () => {
    for (const c of ['B', 'CH', 'D', 'T', 'S', 'M', 'N', 'NG']) {
      expect(isVowel(c)).toBe(false);
    }
  });

  it('handles stress markers', () => {
    expect(isVowel('AH0')).toBe(true);
    expect(isVowel('IY1')).toBe(true);
  });
});

describe('isConsonant', () => {
  it('returns true for consonants', () => {
    for (const c of ['B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH', 'K', 'L', 'M', 'N', 'NG', 'P', 'R', 'S', 'SH', 'T', 'TH', 'V', 'W', 'Y', 'Z', 'ZH']) {
      expect(isConsonant(c)).toBe(true);
    }
  });

  it('returns false for vowels', () => {
    for (const v of ['AA', 'IY', 'UW', 'ER']) {
      expect(isConsonant(v)).toBe(false);
    }
  });
});

describe('phonemeDistance', () => {
  describe('identical phonemes', () => {
    it('returns 0 for same consonant', () => {
      expect(phonemeDistance('T', 'T')).toBe(0);
    });

    it('returns 0 for same vowel', () => {
      expect(phonemeDistance('AH', 'AH')).toBe(0);
    });
  });

  describe('stress stripping', () => {
    it('treats stressed and unstressed as identical', () => {
      expect(phonemeDistance('AH0', 'AH1')).toBe(0);
    });

    it('strips stress before comparing', () => {
      expect(phonemeDistance('IY2', 'IY0')).toBe(0);
    });
  });

  describe('voiced/voiceless pairs', () => {
    it('T <-> D = 0.1', () => {
      expect(phonemeDistance('T', 'D')).toBe(0.1);
    });

    it('S <-> Z = 0.1', () => {
      expect(phonemeDistance('S', 'Z')).toBe(0.1);
    });

    it('P <-> B = 0.1', () => {
      expect(phonemeDistance('P', 'B')).toBe(0.1);
    });

    it('K <-> G = 0.1', () => {
      expect(phonemeDistance('K', 'G')).toBe(0.1);
    });

    it('F <-> V = 0.1', () => {
      expect(phonemeDistance('F', 'V')).toBe(0.1);
    });

    it('TH <-> DH = 0.1', () => {
      expect(phonemeDistance('TH', 'DH')).toBe(0.1);
    });

    it('SH <-> ZH = 0.1', () => {
      expect(phonemeDistance('SH', 'ZH')).toBe(0.1);
    });

    it('CH <-> JH = 0.1', () => {
      expect(phonemeDistance('CH', 'JH')).toBe(0.1);
    });
  });

  describe('close vowel pairs', () => {
    it('IH <-> IY = 0.15', () => {
      expect(phonemeDistance('IH', 'IY')).toBe(0.15);
    });

    it('AH <-> AE = 0.15', () => {
      expect(phonemeDistance('AH', 'AE')).toBe(0.15);
    });

    it('UH <-> UW = 0.15', () => {
      expect(phonemeDistance('UH', 'UW')).toBe(0.15);
    });

    it('EH <-> IH = 0.15', () => {
      expect(phonemeDistance('EH', 'IH')).toBe(0.15);
    });

    it('AH <-> ER = 0.15', () => {
      expect(phonemeDistance('AH', 'ER')).toBe(0.15);
    });

    it('OW <-> AO = 0.15', () => {
      expect(phonemeDistance('OW', 'AO')).toBe(0.15);
    });

    it('EY <-> IY = 0.15', () => {
      expect(phonemeDistance('EY', 'IY')).toBe(0.15);
    });
  });

  describe('cross-class', () => {
    it('consonant + vowel = Infinity', () => {
      expect(phonemeDistance('T', 'AH')).toBe(Infinity);
    });

    it('vowel + consonant = Infinity', () => {
      expect(phonemeDistance('IY', 'S')).toBe(Infinity);
    });
  });

  describe('feature-based distance', () => {
    it('consonants differing in one feature', () => {
      // M (nasal, bilabial, voiced) vs N (nasal, alveolar, voiced) -> 1 diff (place)
      expect(phonemeDistance('M', 'N')).toBeCloseTo(1 / 3);
    });

    it('consonants differing in two features', () => {
      // T (stop, alveolar, voiceless) vs M (nasal, bilabial, voiced) -> 3 diffs
      expect(phonemeDistance('T', 'M')).toBeCloseTo(1);
    });

    it('vowels differing in one feature', () => {
      // AA (low, back, unrounded) vs AO (low, back, rounded) -> 1 diff (rounding)
      expect(phonemeDistance('AA', 'AO')).toBeCloseTo(1 / 3);
    });
  });

  describe('symmetry', () => {
    const pairs: [string, string][] = [
      ['T', 'D'],
      ['IH', 'IY'],
      ['M', 'N'],
      ['AA', 'AO'],
      ['T', 'AH'],
      ['SH', 'ZH'],
    ];

    for (const [a, b] of pairs) {
      it(`distance(${a}, ${b}) === distance(${b}, ${a})`, () => {
        expect(phonemeDistance(a, b)).toBe(phonemeDistance(b, a));
      });
    }
  });

  describe('range', () => {
    it('all same-class distances are between 0 and 1', () => {
      const allPhonemes = [...VOWELS, ...CONSONANTS];
      for (const a of allPhonemes) {
        for (const b of allPhonemes) {
          const d = phonemeDistance(a, b);
          if (d !== Infinity) {
            expect(d).toBeGreaterThanOrEqual(0);
            expect(d).toBeLessThanOrEqual(1);
          }
        }
      }
    });
  });
});
