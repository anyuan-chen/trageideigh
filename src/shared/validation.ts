/**
 * Answer validation for the Trageideigh puzzle game.
 * Shared between client and server.
 */

/** Normalize an answer string for comparison. */
export function normalizeAnswer(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

/** Compute Levenshtein edit distance between two strings. */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const matrix: number[][] = [];

  for (let i = 0; i <= m; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= n; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }

  return matrix[m][n];
}

const ARTICLES = new Set(['a', 'an', 'the']);

/** Strip common articles from a normalized string. */
export function stripArticles(text: string): string {
  return text
    .split(' ')
    .filter((word) => !ARTICLES.has(word))
    .join(' ')
    .trim();
}

/** Check a player's answer against the correct answer. */
export function checkAnswer(
  playerAnswer: string,
  correctAnswer: string,
): { correct: boolean } {
  const normPlayer = normalizeAnswer(playerAnswer);
  const normCorrect = normalizeAnswer(correctAnswer);

  if (normPlayer === normCorrect) {
    return { correct: true };
  }

  if (levenshteinDistance(normPlayer, normCorrect) <= 1) {
    return { correct: true };
  }

  const strippedPlayer = stripArticles(normPlayer);
  const strippedCorrect = stripArticles(normCorrect);

  if (strippedPlayer === strippedCorrect) {
    return { correct: true };
  }

  if (levenshteinDistance(strippedPlayer, strippedCorrect) <= 1) {
    return { correct: true };
  }

  return { correct: false };
}
