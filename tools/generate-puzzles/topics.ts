/**
 * LLM-powered topic extraction + CMU-based clue generation from Reddit posts.
 * Two Gemini calls, each within devvit's 30s HTTP timeout:
 *   1. Extract topics + theme color (~5s)
 *   2. Pick the best CMU-generated clue options (~5s — just selection, not generation)
 */
import { dictionary } from 'cmu-pronouncing-dictionary';
import { getPhonemes } from './cmu.ts';
import type { PostContent, PhraseCandidate } from './extract.ts';
import { isValidPhrase } from './extract.ts';
import { generateClues } from './pipeline.ts';
import type { PipelineResult } from './pipeline.ts';
import type { Difficulty } from './types.ts';

const GEMINI_MODEL = 'gemini-2.5-flash';

// --- Call 1: fast topic extraction ---
const TOPIC_PROMPT = `Extract 20 named entities (full names, teams, brands, titles) from these posts.
Rules:
- Use FULL NAMES ("Kawhi Leonard" not "Kawhi")
- Prefer 2+ word entities
- Prefer English-sounding names (e.g. "Kevin Durant" over "Victor Wembanyama")
- Every topic must be a specific proper noun, NOT a category or description
- Order by upvote count
- No generic nouns or phrases
Output schema: {"topics":["string"],"color":"#HEX"}`;

// --- Call 2: LLM picks from CMU-generated candidates ---
const SELECT_PROMPT = `Phonetic word game: each clue is words that SOUND LIKE the answer when read aloud.
Pick the 3 best answer+clue combos from the options below.

Each clue has a phonetic quality score (lower = sounds more like the answer). Use it as a guide:
- Under 25: excellent phonetic match
- 25-45: decent but noticeable mismatches
- Over 45: poor phonetic match, avoid unless no better option

Rules (in priority order):
1. RECOGNIZABILITY IS #1: Pick answers that fans of this community would instantly know. Famous players, teams, major events, and iconic terms are far better than obscure people, photographers, journalists, or niche terms. If a casual fan wouldn't know the answer, skip it.
2. PREFER LONGER, CHALLENGING ANSWERS: Multi-word names (3+ syllables) make much better puzzles. Short answers like "Utah", "Audi", "Ferrari" are too easy — the player guesses them instantly from 1-2 clue words. A great puzzle answer is someone like "Victor Wembanyama" or "Sebastian Vettel" where decoding the phonetics is actually fun.
3. Pick the clue that sounds MOST like the answer when read aloud
4. REJECT clues where the words just spell out the answer (e.g., "Wash In Ton" for "Washington")
5. Prefer clues with fewer, more common words
6. Pick 3 DIFFERENT answers — variety is good but don't sacrifice quality for it
7. A good clue uses completely DIFFERENT words that happen to sound similar when spoken
8. Don't be fooled by low scores on short answers — a 2-syllable answer with score 10 is a worse puzzle than a 5-syllable answer with score 30

Output schema: {"picks":[{"answer":"string","clue":"string"}]}`;

function buildPostsSummary(posts: PostContent[]): string {
  return posts
    .map((p) => `${p.score ?? 0}⬆ ${p.title}`)
    .join('\n');
}

export type LlmPuzzleSuggestion = {
  answer: string;
  clue: string[];
};

export type TopicExtractionResult = {
  topics: string[];
  puzzles: LlmPuzzleSuggestion[];
  color?: string;
};

/** A topic answer with its CMU-generated clue options. */
export type CmuCandidate = {
  answer: string;
  clues: { clue: string; score: number; words: readonly string[] }[];
};

/** Make a single Gemini API call with one retry (skips retry on timeouts). */
async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
): Promise<string> {
  const generationConfig: Record<string, unknown> = {
    temperature: 0.5,
    responseMimeType: 'application/json',
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ parts: [{ text: userPrompt }] }],
            generationConfig,
          }),
        },
      );

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Gemini API error ${response.status}: ${errText.slice(0, 200)}`);
      }

      const data = await response.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    } catch (e) {
      // Don't retry on timeout — wastes 30s when model is just slow
      const msg = String(e);
      const isTimeout = msg.includes('DEADLINE_EXCEEDED') || msg.includes('timed out') || msg.includes('Timeout');
      if (attempt === 0 && !isTimeout) {
        console.log(`Gemini call failed, retrying: ${e}`);
        continue;
      }
      throw e;
    }
  }
  throw new Error('Gemini call failed after retries');
}

/** Parse JSON from LLM response, stripping markdown fences and fixing common errors. */
function parseJson(content: string): any {
  let cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try extracting the JSON object
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      let json = match[0];
      // Fix trailing commas before } or ]
      json = json.replace(/,\s*([}\]])/g, '$1');
      // Fix missing } before , in arrays of objects
      json = json.replace(/"(\s*),(\s*)\{/g, '"},$2{');
      try {
        return JSON.parse(json);
      } catch {
        // Last resort: try again with more aggressive cleanup
        json = json.replace(/,\s*,/g, ',');
        return JSON.parse(json);
      }
    }
    throw new Error('Failed to parse LLM JSON');
  }
}

/**
 * Call 1: Extract discussion topics and theme color from posts.
 * Fast call — LLM just lists topic strings, no decomposition work.
 */
export async function extractTopics(
  posts: PostContent[],
  apiKey: string,
): Promise<{ topics: string[]; color?: string }> {
  const postsSummary = buildPostsSummary(posts);
  const userPrompt = `Here are today's top posts from a subreddit:\n\n${postsSummary}\n\nExtract the main discussion topics.`;

  console.log(`[Call 1] Extracting topics via ${GEMINI_MODEL}`);
  const content = await callGemini(TOPIC_PROMPT, userPrompt, apiKey);
  console.log(`[Call 1] Response (${content.length} chars): ${content.slice(0, 300)}`);

  const parsed = parseJson(content);
  const color = typeof parsed.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.color)
    ? parsed.color
    : undefined;

  const topics: string[] = [];
  for (const t of (parsed.topics ?? [])) {
    if (typeof t === 'string' && t.trim().length >= 3) topics.push(t.trim());
  }

  console.log(`[Call 1] Got ${topics.length} topics, color: ${color}`);
  return { topics, color };
}

/**
 * Generate CMU candidates for a list of topics.
 * Runs the phoneme pipeline at two levels for variety:
 *   - Exact matches (best phonetics)
 *   - Slightly fuzzy (more options)
 * Returns topics that have at least one valid clue decomposition.
 */
export function generateCmuCandidates(
  topics: string[],
  usedAnswers?: Set<string>,
): CmuCandidate[] {
  const candidates: CmuCandidate[] = [];

  for (const topic of topics) {
    if (usedAnswers?.has(topic.toLowerCase())) continue;
    const phonemes = getPhonemes(topic, dictionary);
    if (!phonemes) continue;
    // Skip short answers — need at least 4 phonemes (≈2 syllables) for an interesting puzzle
    if (phonemes.length < 4) continue;

    const seen = new Set<string>();
    const clues: CmuCandidate['clues'] = [];

    // Run at difficulty 1 (exact) and 2 (slight fuzzy) for variety
    for (const diff of [1, 2] as Difficulty[]) {
      try {
        const results = generateClues(topic, diff, { maxResults: 20 });
        for (const r of results) {
          if (!seen.has(r.clue)) {
            seen.add(r.clue);
            clues.push({ clue: r.clue, score: r.score, words: r.words });
          }
        }
      } catch {
        // Topic can't be decomposed at this difficulty
      }
    }

    if (clues.length > 0) {
      clues.sort((a, b) => a.score - b.score);
      // Filter out clues with bad scores (spelling overlaps, poor phonetics)
      const MAX_SCORE = 80;
      const good = clues.filter(c => c.score <= MAX_SCORE);
      const final = good.length > 0 ? good : [clues[0]!]; // keep at least the best
      // Keep top 5 diverse options
      if (final.length > 5) final.length = 5;
      candidates.push({ answer: topic, clues: final });
    }
  }

  return candidates;
}

/**
 * Call 2: LLM picks the 3 best puzzles from CMU-generated candidates.
 * CMU guarantees phonetic accuracy; LLM judges quality/fun/recognizability.
 * Returns 3 {answer, clue} picks or null if LLM fails.
 */
export async function selectFromCmuCandidates(
  candidates: CmuCandidate[],
  apiKey: string,
  subredditName?: string,
): Promise<{ answer: string; clue: string; score: number; words: readonly string[] }[] | null> {
  if (candidates.length < 3) {
    console.log(`[Call 2] Only ${candidates.length} candidates, need 3`);
    return null;
  }

  // Format prompt
  let prompt = '';
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i]!;
    prompt += `${i + 1}. ${c.answer}\n`;
    for (let j = 0; j < c.clues.length; j++) {
      prompt += `   ${String.fromCharCode(97 + j)}) ${c.clues[j]!.clue} [score: ${c.clues[j]!.score.toFixed(0)}]\n`;
    }
    prompt += '\n';
  }

  const subContext = subredditName ? `These puzzles are for r/${subredditName} fans. Pick answers that community members would instantly recognize.\n\n` : '';
  const userPrompt = `${subContext}Available answers with phonetic clue options:\n\n${prompt}Pick the 3 best combos. Use exact answer names and clue text from above.`;

  console.log(`[Call 2] Asking LLM to select from ${candidates.length} answers via ${GEMINI_MODEL}`);
  const content = await callGemini(SELECT_PROMPT, userPrompt, apiKey);
  console.log(`[Call 2] Response (${content.length} chars): ${content.slice(0, 300)}`);

  const parsed = parseJson(content);
  const picks = parsed.picks;
  if (!Array.isArray(picks) || picks.length < 3) {
    console.log(`[Call 2] Invalid response — expected 3 picks, got ${picks?.length}`);
    return null;
  }

  // Map LLM picks back to actual data
  const results: { answer: string; clue: string; score: number; words: readonly string[] }[] = [];
  const usedAnswers = new Set<string>();

  for (const pick of picks.slice(0, 3)) {
    if (!pick || typeof pick.answer !== 'string' || typeof pick.clue !== 'string') continue;

    // Find matching candidate (case-insensitive)
    const candidate = candidates.find(
      c => c.answer.toLowerCase() === pick.answer.trim().toLowerCase()
    );
    if (!candidate || usedAnswers.has(candidate.answer.toLowerCase())) continue;

    // Find matching clue
    let matched = candidate.clues.find(c => c.clue === pick.clue.trim());
    if (!matched) matched = candidate.clues.find(c => c.clue.toLowerCase() === pick.clue.trim().toLowerCase());
    if (!matched) matched = candidate.clues[0]!; // fallback to best-scored

    usedAnswers.add(candidate.answer.toLowerCase());
    results.push({ answer: candidate.answer, clue: matched.clue, score: matched.score, words: matched.words });
  }

  if (results.length < 3) {
    console.log(`[Call 2] Only resolved ${results.length}/3 picks`);
    return null;
  }

  console.log(`[Call 2] Selected: ${results.map(r => `"${r.clue}" (${r.answer})`).join(', ')}`);
  return results;
}

/**
 * Algorithmic fallback: pick top 3 using a composite ranking.
 * Factors: raw score, clue word count (fewer = better), answer word count (2+ = bonus).
 */
export function pickBestThreeByScore(
  candidates: CmuCandidate[],
): { answer: string; clue: string; score: number; words: readonly string[] }[] {
  // Rank each candidate's best clue by composite score
  const ranked = candidates.map(c => {
    const best = c.clues[0]!;
    const answerWords = c.answer.split(/\s+/).length;
    const answerSyllables = c.answer.replace(/[^aeiouy]/gi, '').length; // rough proxy
    // Bonus for multi-word answers (more interesting puzzles)
    const answerBonus = answerWords >= 2 ? -10 : 0;
    // Penalty for short answers — too easy to guess, boring puzzles
    const shortPenalty = answerSyllables <= 3 ? 20 : answerSyllables <= 4 ? 10 : 0;
    // Penalty for too many clue words
    const clueWordPenalty = best.words.length > 3 ? (best.words.length - 3) * 8 : 0;
    const composite = best.score + answerBonus + shortPenalty + clueWordPenalty;
    return { candidate: c, best, composite };
  });
  ranked.sort((a, b) => a.composite - b.composite);

  const results: { answer: string; clue: string; score: number; words: readonly string[] }[] = [];

  for (const { candidate: c, best } of ranked) {
    if (results.length >= 3) break;
    results.push({ answer: c.answer, clue: best.clue, score: best.score, words: best.words });
  }

  return results;
}

/**
 * Convert LLM-extracted topics into PhraseCandidate objects,
 * filtering through CMU dictionary for valid pronunciations.
 */
export function topicsToCandidates(topics: string[]): PhraseCandidate[] {
  const candidates: PhraseCandidate[] = [];
  const seen = new Set<string>();

  for (const topic of topics) {
    const key = topic.toLowerCase().trim();
    if (key.length < 3 || seen.has(key)) continue;
    seen.add(key);

    const { valid, phonemeCount } = isValidPhrase(topic);
    if (!valid) continue;

    candidates.push({
      phrase: topic.trim(),
      phonemeCount,
      source: /^[A-Z]/.test(topic.trim()) ? 'proper_noun' : 'keyword',
      postCount: 1,
    });
  }

  candidates.sort((a, b) => {
    const aIdeal = Math.abs(a.phonemeCount - 6);
    const bIdeal = Math.abs(b.phonemeCount - 6);
    return aIdeal - bIdeal;
  });

  return candidates;
}
