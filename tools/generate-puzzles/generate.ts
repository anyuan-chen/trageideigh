/**
 * Dynamic puzzle generation pipeline.
 * Takes Reddit post titles → extracts phrases → generates clues → picks best 3.
 */
import { dictionary } from 'cmu-pronouncing-dictionary';
import { getPhonemes } from './cmu.ts';
import { generateClues } from './pipeline.ts';
import type { PipelineResult } from './pipeline.ts';
import type { Difficulty } from './types.ts';
import { extractPhrases, extractPhrasesFromPosts, type PhraseCandidate, type PostContent } from './extract.ts';
import { extractTopicsWithLlm, topicsToCandidates, validateLlmPuzzles } from './topics.ts';

export type GeneratedPuzzle = {
  answer: string;
  clue: string;
  difficulty: Difficulty;
  score: number;
  words: readonly string[];
};

export type DailyPuzzleSet = {
  easy: GeneratedPuzzle;
  medium: GeneratedPuzzle;
  hard: GeneratedPuzzle;
};

/**
 * Quick check: can this phrase produce at least one clue at the given difficulty?
 * Uses a small maxResults to keep it fast.
 */
export function isPuzzleable(
  phrase: string,
  difficulty: Difficulty,
): PipelineResult | null {
  try {
    const results = generateClues(phrase, difficulty, { maxResults: 10 });
    return results.length > 0 ? results[0]! : null;
  } catch {
    return null;
  }
}

/**
 * Score a phrase's "puzzleability" — how good are the best clues it produces?
 * Lower score = better puzzle. Returns Infinity if no clues found.
 */
export function scorePhraseQuality(phrase: string, difficulty: Difficulty): number {
  const best = isPuzzleable(phrase, difficulty);
  return best ? best.score : Infinity;
}

/**
 * Evaluate a batch of candidate phrases and return the best ones for each difficulty.
 * Runs the algo pipeline (no LLM) to keep it fast and deterministic.
 */
export function evaluateCandidates(
  candidates: PhraseCandidate[],
  usedAnswers?: Set<string>,
): Map<Difficulty, { phrase: string; results: PipelineResult[] }[]> {
  const byDifficulty = new Map<Difficulty, { phrase: string; results: PipelineResult[] }[]>();
  byDifficulty.set(1, []);
  byDifficulty.set(2, []);
  byDifficulty.set(3, []);

  for (const candidate of candidates) {
    // Skip already-used answers
    if (usedAnswers?.has(candidate.phrase.toLowerCase())) continue;

    // Skip if phrase can't be pronounced
    if (!getPhonemes(candidate.phrase, dictionary)) continue;

    for (const diff of [1, 2, 3] as Difficulty[]) {
      try {
        const results = generateClues(candidate.phrase, diff, { maxResults: 20 });
        if (results.length > 0) {
          byDifficulty.get(diff)!.push({ phrase: candidate.phrase, results });
        }
      } catch {
        // Skip phrases that error out
      }
    }
  }

  // Sort each difficulty by best score
  for (const [, entries] of byDifficulty) {
    entries.sort((a, b) => a.results[0]!.score - b.results[0]!.score);
  }

  return byDifficulty;
}

/**
 * Pick the best 3 puzzles (one per difficulty), ensuring no duplicate answers.
 */
export function pickBestThree(
  evaluated: Map<Difficulty, { phrase: string; results: PipelineResult[] }[]>,
): DailyPuzzleSet | null {
  const usedPhrases = new Set<string>();

  function pickForDifficulty(
    diff: Difficulty,
  ): GeneratedPuzzle | null {
    const entries = evaluated.get(diff) ?? [];
    for (const entry of entries) {
      if (usedPhrases.has(entry.phrase.toLowerCase())) continue;
      const best = entry.results[0]!;
      usedPhrases.add(entry.phrase.toLowerCase());
      return {
        answer: entry.phrase,
        clue: best.clue,
        difficulty: diff,
        score: best.score,
        words: best.words,
      };
    }
    return null;
  }

  // Pick hardest first (fewest candidates), then medium, then easy
  const hard = pickForDifficulty(3);
  const medium = pickForDifficulty(2);
  const easy = pickForDifficulty(1);

  if (!easy || !medium || !hard) return null;

  return { easy, medium, hard };
}

/**
 * Full generation pipeline: post titles → daily puzzle set.
 * This is the main entry point for the dynamic generation.
 */
export function generateFromTitles(
  titles: string[],
  usedAnswers?: Set<string>,
): DailyPuzzleSet | null {
  const candidates = extractPhrases(titles);
  if (candidates.length === 0) return null;

  const evaluated = evaluateCandidates(candidates, usedAnswers);
  return pickBestThree(evaluated);
}

/**
 * Full generation pipeline: Reddit posts (title + body) → daily puzzle set.
 * Extracts phrases from both titles and body content for richer candidate pool.
 */
export function generateFromPosts(
  posts: PostContent[],
  usedAnswers?: Set<string>,
): DailyPuzzleSet | null {
  const candidates = extractPhrasesFromPosts(posts);
  if (candidates.length === 0) return null;

  const evaluated = evaluateCandidates(candidates, usedAnswers);
  return pickBestThree(evaluated);
}

export type GenerationResult = {
  puzzles: DailyPuzzleSet;
  themeColor?: string;
};

/**
 * Async generation pipeline using LLM for topic extraction and clue generation.
 * The LLM provides both answers and phonetic clue decompositions, bypassing
 * CMU dictionary for answers it's confident about (clue words are still validated).
 * Also runs the algorithmic pipeline on CMU-valid topics for more options.
 * Falls back to extractPhrasesFromPosts if LLM fails.
 */
export async function generateFromPostsAsync(
  posts: PostContent[],
  apiKey: string,
  usedAnswers?: Set<string>,
): Promise<GenerationResult | null> {
  let themeColor: string | undefined;

  try {
    const result = await extractTopicsWithLlm(posts, apiKey);
    console.log(`LLM extracted ${result.topics.length} topics: ${result.topics.join(', ')}`);
    console.log(`LLM provided ${result.puzzles.length} puzzle suggestions`);
    if (result.color) {
      console.log(`LLM suggested theme color: ${result.color}`);
      themeColor = result.color;
    }

    // Strategy 1: Use LLM-generated clues directly (bypasses CMU for answers)
    const llmResults = validateLlmPuzzles(result.puzzles, usedAnswers);
    console.log(`${llmResults.length} LLM puzzles passed clue validation`);

    // Strategy 2: Run algorithmic pipeline on CMU-valid topics
    const algoCandidates = topicsToCandidates(result.topics);
    console.log(`${algoCandidates.length} topics passed CMU dictionary filter`);
    const algoEvaluated = evaluateCandidates(algoCandidates, usedAnswers);

    // Merge LLM results into the evaluated map — add each LLM puzzle at all 3 difficulties
    // Group LLM results by answer
    const llmByAnswer = new Map<string, PipelineResult[]>();
    for (const r of llmResults) {
      // Find the answer for this result by matching through the suggestions
      const suggestion = result.puzzles.find(
        p => p.clue.join('|') === r.words.join('|')
      );
      if (!suggestion) continue;
      const answer = suggestion.answer;
      if (!llmByAnswer.has(answer)) llmByAnswer.set(answer, []);
      llmByAnswer.get(answer)!.push(r);
    }

    for (const [answer, results] of llmByAnswer) {
      for (const diff of [1, 2, 3] as Difficulty[]) {
        const existing = algoEvaluated.get(diff) ?? [];
        // Don't add if algo already has this answer at this difficulty
        if (existing.some(e => e.phrase.toLowerCase() === answer.toLowerCase())) {
          // Merge: add LLM results to existing entry
          const entry = existing.find(e => e.phrase.toLowerCase() === answer.toLowerCase())!;
          entry.results.push(...results.map(r => ({ ...r, difficulty: diff })));
          entry.results.sort((a, b) => a.score - b.score);
        } else {
          existing.push({
            phrase: answer,
            results: results.map(r => ({ ...r, difficulty: diff })),
          });
        }
        existing.sort((a, b) => a.results[0]!.score - b.results[0]!.score);
        algoEvaluated.set(diff, existing);
      }
    }

    const puzzles = pickBestThree(algoEvaluated);
    if (puzzles) return { puzzles, themeColor };

    // If merged results weren't enough, fall through to keyword extraction
    console.log('LLM + algo pipeline produced insufficient results, falling back');
  } catch (error) {
    console.log(`LLM topic extraction failed, falling back to keyword extraction: ${error}`);
  }

  // Fallback: keyword extraction from posts
  const candidates = extractPhrasesFromPosts(posts);
  if (candidates.length === 0) return null;

  const evaluated = evaluateCandidates(candidates, usedAnswers);
  const puzzles = pickBestThree(evaluated);
  if (!puzzles) return null;

  return { puzzles, themeColor };
}
