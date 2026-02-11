import type { Phoneme, PhonemeDistanceFn } from './types.ts';

// --- Phoneme classification ---

export const VOWELS: ReadonlySet<string> = new Set([
  'AA', 'AE', 'AH', 'AO', 'AW', 'AY',
  'EH', 'ER', 'EY',
  'IH', 'IY',
  'OW', 'OY',
  'UH', 'UW',
]);

export const CONSONANTS: ReadonlySet<string> = new Set([
  'B', 'CH', 'D', 'DH', 'F', 'G', 'HH', 'JH',
  'K', 'L', 'M', 'N', 'NG', 'P', 'R', 'S', 'SH',
  'T', 'TH', 'V', 'W', 'Y', 'Z', 'ZH',
]);

/** Strip stress markers (trailing digits) from a phoneme. */
const strip = (p: Phoneme): string => p.replace(/\d+$/, '');

export const isVowel = (phoneme: Phoneme): boolean => VOWELS.has(strip(phoneme));
export const isConsonant = (phoneme: Phoneme): boolean => CONSONANTS.has(strip(phoneme));

// --- Vowel features ---

type VowelHeight = 'high' | 'mid' | 'low';
type VowelBackness = 'front' | 'central' | 'back';
type VowelRounding = 'rounded' | 'unrounded';

type VowelFeatures = { height: VowelHeight; backness: VowelBackness; rounding: VowelRounding };

const VOWEL_FEATURES: Record<string, VowelFeatures> = {
  IY: { height: 'high', backness: 'front', rounding: 'unrounded' },
  IH: { height: 'high', backness: 'front', rounding: 'unrounded' },
  UH: { height: 'high', backness: 'back', rounding: 'rounded' },
  UW: { height: 'high', backness: 'back', rounding: 'rounded' },
  EY: { height: 'mid', backness: 'front', rounding: 'unrounded' },
  EH: { height: 'mid', backness: 'front', rounding: 'unrounded' },
  AH: { height: 'mid', backness: 'central', rounding: 'unrounded' },
  ER: { height: 'mid', backness: 'central', rounding: 'unrounded' },
  OW: { height: 'mid', backness: 'back', rounding: 'rounded' },
  AE: { height: 'low', backness: 'front', rounding: 'unrounded' },
  AA: { height: 'low', backness: 'back', rounding: 'unrounded' },
  AO: { height: 'low', backness: 'back', rounding: 'rounded' },
  AW: { height: 'low', backness: 'back', rounding: 'unrounded' },
  AY: { height: 'low', backness: 'back', rounding: 'unrounded' },
  OY: { height: 'low', backness: 'back', rounding: 'rounded' },
};

// --- Consonant features ---

type ConsonantManner = 'stop' | 'fricative' | 'affricate' | 'nasal' | 'liquid' | 'glide';
type ConsonantPlace = 'bilabial' | 'labiodental' | 'dental' | 'alveolar' | 'postalveolar' | 'velar' | 'glottal';
type ConsonantVoicing = 'voiced' | 'voiceless';

type ConsonantFeatures = { manner: ConsonantManner; place: ConsonantPlace; voicing: ConsonantVoicing };

const CONSONANT_FEATURES: Record<string, ConsonantFeatures> = {
  P:  { manner: 'stop', place: 'bilabial', voicing: 'voiceless' },
  B:  { manner: 'stop', place: 'bilabial', voicing: 'voiced' },
  T:  { manner: 'stop', place: 'alveolar', voicing: 'voiceless' },
  D:  { manner: 'stop', place: 'alveolar', voicing: 'voiced' },
  K:  { manner: 'stop', place: 'velar', voicing: 'voiceless' },
  G:  { manner: 'stop', place: 'velar', voicing: 'voiced' },
  F:  { manner: 'fricative', place: 'labiodental', voicing: 'voiceless' },
  V:  { manner: 'fricative', place: 'labiodental', voicing: 'voiced' },
  TH: { manner: 'fricative', place: 'dental', voicing: 'voiceless' },
  DH: { manner: 'fricative', place: 'dental', voicing: 'voiced' },
  S:  { manner: 'fricative', place: 'alveolar', voicing: 'voiceless' },
  Z:  { manner: 'fricative', place: 'alveolar', voicing: 'voiced' },
  SH: { manner: 'fricative', place: 'postalveolar', voicing: 'voiceless' },
  ZH: { manner: 'fricative', place: 'postalveolar', voicing: 'voiced' },
  HH: { manner: 'fricative', place: 'glottal', voicing: 'voiceless' },
  CH: { manner: 'affricate', place: 'postalveolar', voicing: 'voiceless' },
  JH: { manner: 'affricate', place: 'postalveolar', voicing: 'voiced' },
  M:  { manner: 'nasal', place: 'bilabial', voicing: 'voiced' },
  N:  { manner: 'nasal', place: 'alveolar', voicing: 'voiced' },
  NG: { manner: 'nasal', place: 'velar', voicing: 'voiced' },
  L:  { manner: 'liquid', place: 'alveolar', voicing: 'voiced' },
  R:  { manner: 'liquid', place: 'alveolar', voicing: 'voiced' },
  W:  { manner: 'glide', place: 'bilabial', voicing: 'voiced' },
  Y:  { manner: 'glide', place: 'postalveolar', voicing: 'voiced' },
};

// --- Special low-cost pairs ---

const SPECIAL_PAIRS: ReadonlyMap<string, number> = new Map([
  // Voiced/voiceless pairs
  ['T|D', 0.1],
  ['S|Z', 0.1],
  ['P|B', 0.1],
  ['K|G', 0.1],
  ['F|V', 0.1],
  ['TH|DH', 0.1],
  ['SH|ZH', 0.1],
  ['CH|JH', 0.1],
  // Close vowel pairs
  ['IH|IY', 0.15],
  ['AH|AE', 0.15],
  ['UH|UW', 0.15],
  ['EH|IH', 0.15],
  ['AH|ER', 0.15],
  ['OW|AO', 0.15],
  ['EY|IY', 0.15],
  // Diphthong overrides — AY ("eye"), AW ("ow"), OY ("oy") are diphthongs
  // that share features with monophthongs but sound distinctly different.
  // Without these, AY↔AA and AW↔AA have distance 0 (identical features),
  // causing "not" to match "night" for free.
  ['AY|AA', 0.3],
  ['AY|AW', 0.25],
  ['AW|AA', 0.3],
  ['OY|AO', 0.25],
  // Stop↔fricative overrides — same place+voicing, different manner.
  // The feature model gives 1/3 but stops (brief burst) vs fricatives
  // (continuous hiss) sound very different perceptually.
  ['D|Z', 0.5],
  ['T|S', 0.5],
  // Nasal↔liquid/glide overrides — the feature model gives 1/3 because only
  // manner differs, but nasals sound very different from liquids/glides.
  // "night" vs "right" (N↔R) and "more" vs "wore" (M↔W) are not close.
  ['N|R', 0.55],
  ['N|L', 0.45],
  ['M|W', 0.55],
]);

const lookupSpecialPair = (a: string, b: string): number | undefined => {
  return SPECIAL_PAIRS.get(`${a}|${b}`) ?? SPECIAL_PAIRS.get(`${b}|${a}`);
};

// --- Main distance function ---

export const phonemeDistance: PhonemeDistanceFn = (a: Phoneme, b: Phoneme): number => {
  const sa = strip(a);
  const sb = strip(b);

  if (sa === sb) return 0;

  const special = lookupSpecialPair(sa, sb);
  if (special !== undefined) return special;

  const aIsVowel = VOWELS.has(sa);
  const bIsVowel = VOWELS.has(sb);

  if (aIsVowel !== bIsVowel) return Infinity;

  if (aIsVowel) {
    const fa = VOWEL_FEATURES[sa];
    const fb = VOWEL_FEATURES[sb];
    if (!fa || !fb) return 1;
    let diff = 0;
    if (fa.height !== fb.height) diff++;
    if (fa.backness !== fb.backness) diff++;
    if (fa.rounding !== fb.rounding) diff++;
    return diff / 3;
  }

  const fa = CONSONANT_FEATURES[sa];
  const fb = CONSONANT_FEATURES[sb];
  if (!fa || !fb) return 1;
  let diff = 0;
  if (fa.manner !== fb.manner) diff++;
  if (fa.place !== fb.place) diff++;
  if (fa.voicing !== fb.voicing) diff++;
  return diff / 3;
};
