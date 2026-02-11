import type { Decomposition, ScoredDecomposition } from "./types.ts";

export function scoreDecomposition(
  decomp: Decomposition,
  originalText: string,
): number {
  const wordCountPenalty = decomp.length * 2;
  const totalChars = decomp.reduce((sum, w) => sum + w.length, 0);
  const charLengthFactor = totalChars * 0.1;

  const joined = decomp.join("").toLowerCase();
  const original = originalText.replace(/\s+/g, "").toLowerCase();
  const similarityPenalty = joined === original ? 100 : 0;

  return wordCountPenalty + charLengthFactor + similarityPenalty;
}

export function formatClue(decomp: Decomposition): string {
  return decomp
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function rankDecompositions(
  decompositions: readonly Decomposition[],
  originalText: string,
): ScoredDecomposition[] {
  return decompositions
    .map((decomp) => ({
      words: decomp,
      clue: formatClue(decomp),
      score: scoreDecomposition(decomp, originalText),
    }))
    .sort((a, b) => a.score - b.score);
}
