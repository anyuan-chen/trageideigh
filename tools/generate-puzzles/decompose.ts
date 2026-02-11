import type {
  Decomposition,
  DecomposeOptions,
  PhonemeDistanceFn,
  PhonemeSequence,
  ReversePhonemeIndex,
} from './types.ts';

export const defaultDecomposeOptions: DecomposeOptions = {
  maxWords: 6,
  minWordPhonemes: 1,
  maxResults: 50,
  maxPhonemeDistance: 0,
};

/** Maximum phonemes to consider for a single word lookup. */
const MAX_PHONEMES_PER_WORD = 12;

/**
 * Find all decompositions of a phoneme sequence into real words using exact matching.
 * Uses recursive backtracking over the reverse phoneme index.
 */
export function findDecompositions(
  phonemes: PhonemeSequence,
  reverseIndex: ReversePhonemeIndex,
  options?: Partial<DecomposeOptions>,
): Decomposition[] {
  const opts: DecomposeOptions = { ...defaultDecomposeOptions, ...options };
  const n = phonemes.length;
  const results: Decomposition[] = [];

  function search(pos: number, currentWords: string[], depth: number): void {
    if (depth > opts.maxWords) return;
    if (pos === n) {
      if (currentWords.length >= 2) {
        results.push([...currentWords]);
      }
      return;
    }

    const maxEnd = Math.min(n, pos + MAX_PHONEMES_PER_WORD);
    for (let end = pos + opts.minWordPhonemes; end <= maxEnd; end++) {
      const key = phonemes.slice(pos, end).join(' ');
      const words = reverseIndex.get(key);
      if (words) {
        const bestWord = pickShortest(words);
        currentWords.push(bestWord);
        search(end, currentWords, depth + 1);
        currentWords.pop();
        if (results.length >= opts.maxResults) return;
      }
    }
  }

  search(0, [], 0);
  return results;
}

/**
 * Find decompositions allowing fuzzy phoneme matching.
 * Instead of exact key lookup, compares phoneme-by-phoneme using distanceFn.
 */
export function findFuzzyDecompositions(
  phonemes: PhonemeSequence,
  reverseIndex: ReversePhonemeIndex,
  distanceFn: PhonemeDistanceFn,
  options?: Partial<DecomposeOptions>,
): Decomposition[] {
  const opts: DecomposeOptions = { ...defaultDecomposeOptions, ...options };
  const n = phonemes.length;
  const results: Decomposition[] = [];

  // Pre-parse reverse index keys into phoneme arrays for comparison
  const indexEntries: { phonemes: string[]; words: string[] }[] = [];
  for (const [key, words] of reverseIndex) {
    indexEntries.push({ phonemes: key.split(' '), words });
  }

  function findMatches(pos: number, end: number): string | null {
    const subLen = end - pos;
    let bestWord: string | null = null;

    for (const entry of indexEntries) {
      if (entry.phonemes.length !== subLen) continue;

      let totalDist = 0;
      let valid = true;
      for (let i = 0; i < subLen; i++) {
        const d = distanceFn(phonemes[pos + i], entry.phonemes[i]);
        if (d === Infinity) {
          valid = false;
          break;
        }
        totalDist += d;
      }

      if (!valid) continue;
      const avgDist = subLen > 0 ? totalDist / subLen : 0;
      if (avgDist > opts.maxPhonemeDistance) continue;

      const candidate = pickShortest(entry.words);
      if (bestWord === null || candidate.length < bestWord.length) {
        bestWord = candidate;
      }
    }

    return bestWord;
  }

  function search(pos: number, currentWords: string[], depth: number): void {
    if (depth > opts.maxWords) return;
    if (pos === n) {
      if (currentWords.length >= 2) {
        results.push([...currentWords]);
      }
      return;
    }

    const maxEnd = Math.min(n, pos + MAX_PHONEMES_PER_WORD);
    for (let end = pos + opts.minWordPhonemes; end <= maxEnd; end++) {
      const match = findMatches(pos, end);
      if (match) {
        currentWords.push(match);
        search(end, currentWords, depth + 1);
        currentWords.pop();
        if (results.length >= opts.maxResults) return;
      }
    }
  }

  search(0, [], 0);
  return results;
}

/** Pick the shortest word from a non-empty list. */
function pickShortest(words: string[]): string {
  let best = words[0];
  for (let i = 1; i < words.length; i++) {
    if (words[i].length < best.length) {
      best = words[i];
    }
  }
  return best;
}
