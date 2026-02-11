/**
 * Word frequency scoring using popular-english-words data.
 * Provides O(1) rank lookups for ~225k English words.
 */
import { words as wordData } from 'popular-english-words';

// Build a Map for O(1) lookups (the library's getWordRank is O(n))
const rankMap = new Map<string, number>();
const allWords: string[] = wordData.getAll();
for (let i = 0; i < allWords.length; i++) {
  rankMap.set(allWords[i]!, i);
}

/** Get the popularity rank of a word (0 = most popular). Returns Infinity if unknown. */
export function getWordRank(word: string): number {
  return rankMap.get(word.toLowerCase()) ?? Infinity;
}

/** Check if a word is within the top `maxRank` most popular words. */
export function isCommonWord(word: string, maxRank: number = 15000): boolean {
  return getWordRank(word) < maxRank;
}
