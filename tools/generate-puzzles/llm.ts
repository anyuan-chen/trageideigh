/**
 * LLM-powered clue generation — uses Google Gemini to propose creative phonetic
 * puzzle clues, then validates them through the algorithmic pipeline's scoring.
 */
import 'dotenv/config';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { dictionary } from 'cmu-pronouncing-dictionary';
import { getPhonemes } from './cmu.ts';
import { scorePuzzle } from './pipeline.ts';
import type { Difficulty } from './types.ts';
import type { PipelineResult } from './pipeline.ts';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? '');

const SYSTEM_PROMPT = `You are a phonetic puzzle designer. Given a phrase and its pronunciation, you produce "clue" phrases made of real English words that SOUND LIKE the original when read aloud, but are SPELLED COMPLETELY DIFFERENTLY.

Rules:
- Every word in your clue MUST be a real, common English word (no made-up words, no abbreviations)
- The clue should sound like the original phrase when spoken aloud quickly
- Words MUST be spelled differently from the original (e.g., for "nightmare" use "knight" not "night", for "houston" use "house ton" not "houston")
- Prefer common, everyday words people will recognize
- Try MANY different ways to split the syllables — this is the key to creativity
- Each clue should be 2-6 words
- Think about homophones: knight/night, write/right, whale/wail, knight/nit, etc.
- Think about splitting across syllable boundaries: "houston" → "house ton", "taylor" → "tail or" or "tell er"

Respond with ONLY a JSON array of strings, no other text.`;

function buildUserPrompt(answer: string, phonemes: string[]): string {
  // Split into per-word phonemes for the LLM
  const words = answer.split(/\s+/);
  const perWord: string[] = [];
  for (const w of words) {
    const p = getPhonemes(w, dictionary);
    if (p) perWord.push(`  "${w}" → ${p.join(' ')}`);
  }

  return `Generate 30 phonetic puzzle clues for: "${answer}"

Pronunciation (ARPAbet):
  Full: ${phonemes.join(' ')}
${perWord.join('\n')}

Important: Try splitting the sounds across word boundaries in creative ways. For example if the sounds are "HH Y UW S T AH N", you could split as "house ton" (HH AW S + T AH N) or "whose ton" or "hue stun". The clue words don't need to match the phonemes exactly — close approximations are fine.`;
}

/**
 * Parse and validate LLM-generated clues. Returns only clues where every
 * word exists in the CMU dictionary (so we can score them).
 */
function validateClues(
  rawClues: string[],
): { words: string[]; clue: string }[] {
  const valid: { words: string[]; clue: string }[] = [];
  const seen = new Set<string>();

  for (const raw of rawClues) {
    const words = raw.trim().split(/\s+/).map(w => w.toLowerCase());
    if (words.length < 2 || words.length > 7) continue;

    const key = words.join('|');
    if (seen.has(key)) continue;
    seen.add(key);

    // Every word must have CMU phonemes
    let allFound = true;
    for (const w of words) {
      if (!getPhonemes(w, dictionary)) {
        allFound = false;
        break;
      }
    }
    if (!allFound) continue;

    valid.push({
      words,
      clue: words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
    });
  }

  return valid;
}

/**
 * Generate clue candidates using Gemini, validate them, and score
 * through the existing pipeline scoring.
 */
export async function generateLlmClues(
  answer: string,
  difficulty: Difficulty,
): Promise<PipelineResult[]> {
  const answerPhonemes = getPhonemes(answer, dictionary);
  if (!answerPhonemes) return [];

  const model = genAI.getGenerativeModel({
    model: 'gemini-3-flash-preview',
    systemInstruction: SYSTEM_PROMPT,
    generationConfig: { temperature: 1.0 },
  });

  // Run two calls in parallel for more diversity
  const [result1, result2] = await Promise.all([
    model.generateContent(buildUserPrompt(answer, answerPhonemes)),
    model.generateContent(buildUserPrompt(answer, answerPhonemes)),
  ]);

  const allRaw: string[] = [];
  for (const result of [result1, result2]) {
    const content = result.response.text();
    try {
      const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed)) allRaw.push(...parsed);
    } catch {
      const match = content.match(/\[[\s\S]*\]/);
      if (match) {
        try {
          const parsed = JSON.parse(match[0]);
          if (Array.isArray(parsed)) allRaw.push(...parsed);
        } catch { /* skip */ }
      }
    }
  }

  const validated = validateClues(allRaw);

  const results: PipelineResult[] = validated.map(({ words, clue }) => {
    // Pass phonemeCost=0 — the fidelity penalty inside scorePuzzle already
    // measures phonetic distance via edit distance.
    const score = scorePuzzle(words, answer, 0);
    return { words, clue, score, difficulty, phonemeCost: 0 };
  });

  results.sort((a, b) => a.score - b.score);
  return results;
}
