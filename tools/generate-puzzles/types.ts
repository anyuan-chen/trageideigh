/**
 * Types for the offline puzzle generator tool.
 */

/** A single phoneme (stress markers stripped), e.g. "AH", "T", "IY" */
export type Phoneme = string;

/** A sequence of phonemes representing a word or phrase */
export type PhonemeSequence = readonly Phoneme[];

/** Map from phoneme tuple key (joined with space) to list of words that produce those phonemes */
export type ReversePhonemeIndex = Map<string, string[]>;

/** Raw CMU dictionary entry: word -> space-separated phonemes with stress markers */
export type CmuDictionary = Record<string, string>;

/** Difficulty level for puzzle generation */
export type Difficulty = 1 | 2 | 3;

/** A single decomposition result: a sequence of real words whose phonemes cover the input */
export type Decomposition = readonly string[];

/** Result of scoring a decomposition */
export type ScoredDecomposition = {
  words: readonly string[];
  clue: string;
  score: number;
};

/** A fully generated puzzle ready for the game */
export type GeneratedPuzzle = {
  id: string;
  answer: string;
  clue: string;
  difficulty: Difficulty;
  score: number;
  category?: string;
};

/** Options for the decomposition search */
export type DecomposeOptions = {
  maxWords: number;
  minWordPhonemes: number;
  maxResults: number;
  /** Maximum per-phoneme cost for fuzzy matching. 0 = exact only. */
  maxPhonemeDistance: number;
};

/** Function signature for computing distance between two phonemes */
export type PhonemeDistanceFn = (a: Phoneme, b: Phoneme) => number;
