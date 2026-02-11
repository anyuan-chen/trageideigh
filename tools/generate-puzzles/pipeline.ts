/**
 * Answer → Clue pipeline.
 * Takes a phrase (e.g., "Whitney Houston") and produces phonetic puzzle clues
 * (e.g., "White Knee House Ton") ranked by quality.
 */
import { dictionary } from 'cmu-pronouncing-dictionary';
import { parseCmuDict, stripStress, getPhonemes } from './cmu.ts';
import { phonemeDistance, VOWELS, CONSONANTS } from './phonemes.ts';
import { getWordRank } from './frequency.ts';
import type {
  PhonemeSequence,
  ReversePhonemeIndex,
  Difficulty,
  ScoredDecomposition,
} from './types.ts';

// ---------------------------------------------------------------------------
// All phonemes for variant generation
// ---------------------------------------------------------------------------
const ALL_PHONEMES: readonly string[] = [...VOWELS, ...CONSONANTS];

// ---------------------------------------------------------------------------
// Precompute "similar phonemes" — use a WIDE individual threshold (0.8)
// so that high-distance substitutions can still pass the per-word AVERAGE check.
// e.g., IH→AY = 0.667, which fails a 0.4 threshold individually
// but in a 3-phoneme word averages 0.222 which IS within 0.4.
// ---------------------------------------------------------------------------
type SimilarMap = Map<string, { phoneme: string; cost: number }[]>;

function buildSimilarMap(maxDist: number): SimilarMap {
  const map: SimilarMap = new Map();
  for (const a of ALL_PHONEMES) {
    const similar: { phoneme: string; cost: number }[] = [];
    for (const b of ALL_PHONEMES) {
      if (a === b) continue;
      const d = phonemeDistance(a, b);
      if (d <= maxDist && d < Infinity) {
        similar.push({ phoneme: b, cost: d });
      }
    }
    map.set(a, similar);
  }
  return map;
}

// Wide threshold — the per-word average check in findMatchesAtPosition does the real filtering
const SIMILAR_MAP = buildSimilarMap(0.85);

// ---------------------------------------------------------------------------
// Short word whitelist — only these 1-2 char words are allowed in puzzles.
// Everything else (e.g., "ne", "er", "ca") is filtered out at index time.
// ---------------------------------------------------------------------------
const SHORT_WORD_WHITELIST = new Set([
  // No single-letter words — they make trivial/bad clues
  'am', 'an', 'as', 'at', 'ax',
  'be', 'by', 'do', 'go', 'he', 'hi', 'if', 'in', 'is', 'it',
  'me', 'my', 'no', 'of', 'oh', 'ok', 'on', 'or', 'ox',
  'so', 'to', 'up', 'us', 'we',
]);

// ---------------------------------------------------------------------------
// Build a filtered reverse index (common words only)
// ---------------------------------------------------------------------------

let _cachedEntries: { word: string; phonemes: string[] }[] | null = null;
function getCmuEntries() {
  if (!_cachedEntries) _cachedEntries = parseCmuDict();
  return _cachedEntries;
}

export function buildFilteredReverseIndex(maxRank: number): ReversePhonemeIndex {
  const entries = getCmuEntries();
  const index: ReversePhonemeIndex = new Map();

  for (const { word, phonemes } of entries) {
    // Filter out short words not in whitelist
    if (word.length <= 2 && !SHORT_WORD_WHITELIST.has(word.toLowerCase())) continue;

    const rank = getWordRank(word);
    if (rank >= maxRank) continue;

    const key = phonemes.map(stripStress).join(' ');
    const list = index.get(key);
    if (list) {
      list.push(word);
    } else {
      index.set(key, [word]);
    }
  }

  // Sort each word list by frequency (most popular first)
  for (const [, words] of index) {
    words.sort((a, b) => getWordRank(a) - getWordRank(b));
  }

  return index;
}

// ---------------------------------------------------------------------------
// Pick the best (most common) word, avoiding original-spelling words
// and words that are substrings of / visually similar to the original.
// ---------------------------------------------------------------------------
function hasSpellingOverlap(word: string, originalJoined: string): boolean {
  const wl = word.toLowerCase();
  // Exact match with a word in the original
  if (originalJoined === wl) return true;
  // Substring: word appears in the original joined text
  if (wl.length >= 3 && originalJoined.includes(wl)) return true;
  // Original appears in word
  if (originalJoined.length >= 3 && wl.includes(originalJoined)) return true;
  return false;
}

function pickBestWord(
  words: string[],
  originalWordsLower: ReadonlySet<string>,
  originalJoined: string,
): string {
  // First pass: prefer words without any spelling overlap
  for (const w of words) {
    if (!originalWordsLower.has(w.toLowerCase()) && !hasSpellingOverlap(w, originalJoined)) {
      return w;
    }
  }
  // Second pass: at least avoid exact original word matches
  for (const w of words) {
    if (!originalWordsLower.has(w.toLowerCase())) return w;
  }
  return words[0]!;
}

// ---------------------------------------------------------------------------
// Visual similarity between two strings (0 = totally different, 1 = identical)
// ---------------------------------------------------------------------------
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[m]![n]!;
}

function visualSimilarity(a: string, b: string): number {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  const maxLen = Math.max(la.length, lb.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(la, lb) / maxLen;
}

// ---------------------------------------------------------------------------
// Smart decomposition with variant-based fuzzy matching + deletion
// ---------------------------------------------------------------------------
export type PipelineOptions = {
  maxPhonemeDistance: number;
  maxWords: number;
  maxResults: number;
  minWordPhonemes: number;
  /** Max rank a word can have to be included. Lower = stricter. */
  wordRankCutoff: number;
};

const DIFFICULTY_PRESETS: Record<Difficulty, PipelineOptions> = {
  1: { maxPhonemeDistance: 0, maxWords: 6, maxResults: 200, minWordPhonemes: 1, wordRankCutoff: 15000 },
  2: { maxPhonemeDistance: 0.25, maxWords: 6, maxResults: 500, minWordPhonemes: 2, wordRankCutoff: 18000 },
  3: { maxPhonemeDistance: 0.45, maxWords: 7, maxResults: 500, minWordPhonemes: 2, wordRankCutoff: 22000 },
};

const MAX_PHONEMES_PER_WORD = 10;

type Match = {
  word: string;
  consumed: number;
  cost: number;
};

function findMatchesAtPosition(
  phonemes: PhonemeSequence,
  pos: number,
  reverseIndex: ReversePhonemeIndex,
  originalWordsLower: ReadonlySet<string>,
  originalJoined: string,
  options: PipelineOptions,
): Match[] {
  const n = phonemes.length;
  const matches: Match[] = [];
  const seen = new Set<string>();
  const fuzzy = options.maxPhonemeDistance > 0;

  const maxEnd = Math.min(n, pos + MAX_PHONEMES_PER_WORD);

  for (let end = pos + options.minWordPhonemes; end <= maxEnd; end++) {
    const slice = phonemes.slice(pos, end);
    const sliceLen = slice.length;

    // --- 1. Exact lookup ---
    const exactKey = slice.join(' ');
    const exactWords = reverseIndex.get(exactKey);
    if (exactWords) {
      const word = pickBestWord(exactWords, originalWordsLower, originalJoined);
      if (!seen.has(word)) {
        seen.add(word);
        matches.push({ word, consumed: sliceLen, cost: 0 });
      }
    }

    if (!fuzzy) continue;

    // --- 2. Single-substitution variants ---
    for (let j = 0; j < sliceLen; j++) {
      const origPhoneme = slice[j]!;
      const similars = SIMILAR_MAP.get(origPhoneme);
      if (!similars) continue;

      for (const { phoneme: subPhoneme, cost: subCost } of similars) {
        // Check per-word average: a single substitution of cost `subCost` in a
        // word of length `sliceLen` has average cost subCost/sliceLen.
        if (subCost / sliceLen > options.maxPhonemeDistance) continue;
        const variant = [...slice];
        variant[j] = subPhoneme;
        const variantKey = variant.join(' ');
        const variantWords = reverseIndex.get(variantKey);
        if (variantWords) {
          const word = pickBestWord(variantWords, originalWordsLower, originalJoined);
          if (!seen.has(word)) {
            seen.add(word);
            matches.push({ word, consumed: sliceLen, cost: subCost });
          }
        }
      }
    }

    // --- 3. Deletion: skip one source phoneme, find word matching remaining ---
    // Glides (Y, W) are semivowels that merge easily with adjacent sounds,
    // so deleting them is much cheaper than deleting full consonants/vowels.
    if (sliceLen >= 3) {
      for (let j = 0; j < sliceLen; j++) {
        const deletedPhoneme = slice[j]!;
        const isGlide = deletedPhoneme === 'Y' || deletedPhoneme === 'W';
        const delCost = isGlide ? 0.3 : 0.8;
        if (delCost / sliceLen > options.maxPhonemeDistance) continue;

        const shortened = [...slice.slice(0, j), ...slice.slice(j + 1)];
        const delKey = shortened.join(' ');

        const delWords = reverseIndex.get(delKey);
        if (delWords) {
          const word = pickBestWord(delWords, originalWordsLower, originalJoined);
          if (!seen.has(word)) {
            seen.add(word);
            matches.push({ word, consumed: sliceLen, cost: delCost });
          }
        }

        // --- 4. Deletion + substitution ---
        for (let k = 0; k < shortened.length; k++) {
          const origP = shortened[k]!;
          const sims = SIMILAR_MAP.get(origP);
          if (!sims) continue;
          for (const { phoneme: sp, cost: sc } of sims) {
            const totalCost = delCost + sc;
            if (totalCost / sliceLen > options.maxPhonemeDistance) continue;
            const combined = [...shortened];
            combined[k] = sp;
            const combinedKey = combined.join(' ');
            const combinedWords = reverseIndex.get(combinedKey);
            if (combinedWords) {
              const word = pickBestWord(combinedWords, originalWordsLower, originalJoined);
              if (!seen.has(word)) {
                seen.add(word);
                matches.push({ word, consumed: sliceLen, cost: totalCost });
              }
            }
          }
        }
      }
    }

    // --- 5. Double substitution ---
    // Try swapping two phonemes simultaneously. Only worthwhile for slices
    // of length >= 3 (shorter words can't absorb the combined cost).
    if (sliceLen >= 3) {
      for (let j = 0; j < sliceLen - 1; j++) {
        const origJ = slice[j]!;
        const simsJ = SIMILAR_MAP.get(origJ);
        if (!simsJ) continue;

        for (const { phoneme: subJ, cost: costJ } of simsJ) {
          // Early exit: if a single substitution already exceeds the budget,
          // no second substitution can bring the average down.
          if (costJ / sliceLen > options.maxPhonemeDistance) break;

          for (let k = j + 1; k < sliceLen; k++) {
            const origK = slice[k]!;
            const simsK = SIMILAR_MAP.get(origK);
            if (!simsK) continue;

            for (const { phoneme: subK, cost: costK } of simsK) {
              const totalCost = costJ + costK;
              if (totalCost / sliceLen > options.maxPhonemeDistance) continue;

              const variant = [...slice];
              variant[j] = subJ;
              variant[k] = subK;
              const variantKey = variant.join(' ');
              const variantWords = reverseIndex.get(variantKey);
              if (variantWords) {
                const word = pickBestWord(variantWords, originalWordsLower, originalJoined);
                if (!seen.has(word)) {
                  seen.add(word);
                  matches.push({ word, consumed: sliceLen, cost: totalCost });
                }
              }
            }
          }
        }
      }
    }
  }

  return matches;
}

type DecompCandidate = {
  words: string[];
  totalCost: number;
};

// ---------------------------------------------------------------------------
// Beam search: explore partial decompositions in order of cumulative cost.
// Uses a min-heap (array-based) to always expand the lowest-cost partial path
// first, which naturally finds globally-best decompositions without the
// budget-allocation issues of DFS.
// ---------------------------------------------------------------------------

type BeamEntry = {
  words: string[];
  pos: number;
  totalCost: number;
};

function findBeamDecompositions(
  phonemes: PhonemeSequence,
  reverseIndex: ReversePhonemeIndex,
  originalWordsLower: ReadonlySet<string>,
  originalJoined: string,
  options: PipelineOptions,
  matchCache: Map<number, Match[]>,
  sortMatches: (matches: Match[]) => void,
): DecompCandidate[] {
  const n = phonemes.length;
  const maxResults = options.maxResults;
  const MAX_HEAP_SIZE = 10000;

  // --- Simple array-based min-heap (sorted by totalCost) ---
  const heap: BeamEntry[] = [];

  function heapPush(entry: BeamEntry): void {
    // Binary insertion to keep heap sorted (ascending totalCost)
    let lo = 0;
    let hi = heap.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (heap[mid]!.totalCost <= entry.totalCost) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    heap.splice(lo, 0, entry);

    // Cap heap size — drop the most expensive entries from the end
    if (heap.length > MAX_HEAP_SIZE) {
      heap.length = MAX_HEAP_SIZE;
    }
  }

  function heapPop(): BeamEntry | undefined {
    return heap.shift();
  }

  // Reuse the shared match cache
  function getMatches(pos: number): Match[] {
    let cached = matchCache.get(pos);
    if (!cached) {
      cached = findMatchesAtPosition(phonemes, pos, reverseIndex, originalWordsLower, originalJoined, options);
      sortMatches(cached);
      matchCache.set(pos, cached);
    }
    return cached;
  }

  // Seed the heap with all matches at position 0
  const initialMatches = getMatches(0);
  for (const match of initialMatches) {
    heapPush({
      words: [match.word],
      pos: match.consumed,
      totalCost: match.cost,
    });
  }

  const results: DecompCandidate[] = [];

  while (heap.length > 0 && results.length < maxResults) {
    const entry = heapPop()!;

    // Complete decomposition
    if (entry.pos === n) {
      if (entry.words.length >= 2) {
        results.push({ words: entry.words, totalCost: entry.totalCost });
      }
      continue;
    }

    // Respect max words limit
    if (entry.words.length >= options.maxWords) continue;

    // Expand: find all matches at current position and create new partial paths
    const matches = getMatches(entry.pos);
    for (const match of matches) {
      heapPush({
        words: [...entry.words, match.word],
        pos: entry.pos + match.consumed,
        totalCost: entry.totalCost + match.cost,
      });
    }
  }

  return results;
}

export function findSmartDecompositions(
  phonemes: PhonemeSequence,
  reverseIndex: ReversePhonemeIndex,
  originalText: string,
  options: PipelineOptions,
): DecompCandidate[] {
  const n = phonemes.length;
  const originalWordsLower = new Set(
    originalText.toLowerCase().split(/\s+/)
  );
  const originalJoined = originalText.replace(/\s+/g, '').toLowerCase();

  function sortMatches(matches: Match[]): void {
    matches.sort((a, b) => {
      const aOrig = originalWordsLower.has(a.word.toLowerCase()) ? 1 : 0;
      const bOrig = originalWordsLower.has(b.word.toLowerCase()) ? 1 : 0;
      if (aOrig !== bOrig) return aOrig - bOrig;
      // Bucket costs: exact (0), low-sub (≤0.2), high-sub (≤0.7), deletion (>0.7)
      const aBucket = a.cost === 0 ? 0 : a.cost <= 0.2 ? 1 : a.cost <= 0.7 ? 2 : 3;
      const bBucket = b.cost === 0 ? 0 : b.cost <= 0.2 ? 1 : b.cost <= 0.7 ? 2 : 3;
      if (aBucket !== bBucket) return aBucket - bBucket;
      const aRank = getWordRank(a.word);
      const bRank = getWordRank(b.word);
      return aRank - bRank || b.consumed - a.consumed;
    });
  }

  const MAX_BRANCHES = 15;

  // Cache matches at each position to avoid recomputation
  const matchCache = new Map<number, Match[]>();
  function getMatches(pos: number): Match[] {
    let cached = matchCache.get(pos);
    if (!cached) {
      cached = findMatchesAtPosition(phonemes, pos, reverseIndex, originalWordsLower, originalJoined, options);
      sortMatches(cached);
      matchCache.set(pos, cached);
    }
    return cached;
  }

  // Standard DFS for levels 2+: simple limit, no budget splitting
  function searchDeep(
    pos: number, current: string[], totalCost: number, depth: number,
    results: DecompCandidate[], limit: number,
  ): void {
    if (depth > options.maxWords) return;
    if (results.length >= limit) return;

    if (pos === n) {
      if (current.length >= 2) {
        results.push({ words: [...current], totalCost });
      }
      return;
    }

    const matches = getMatches(pos);
    for (const match of matches.slice(0, MAX_BRANCHES)) {
      current.push(match.word);
      searchDeep(pos + match.consumed, current, totalCost + match.cost, depth + 1, results, limit);
      current.pop();
      if (results.length >= limit) return;
    }
  }

  // --- Strategy 1: DFS with two-level budget splitting ---
  // Ensures diversity at word positions 1 and 2.
  // Deeper levels use uncapped DFS (within their sub-budget).
  const dfsResults: DecompCandidate[] = [];

  const level0Matches = getMatches(0);
  const l0Explore = level0Matches.slice(0, MAX_BRANCHES);

  if (l0Explore.length > 0) {
    const l0Budget = Math.max(5, Math.ceil(options.maxResults / l0Explore.length));

    for (const m0 of l0Explore) {
      const l0Results: DecompCandidate[] = [];

      // If this first word completes the sequence (unlikely but handle it)
      if (m0.consumed === n) continue;

      const level1Matches = getMatches(m0.consumed);
      const l1Explore = level1Matches.slice(0, MAX_BRANCHES);
      if (l1Explore.length === 0) continue;

      const l1Budget = Math.max(2, Math.ceil(l0Budget / l1Explore.length));

      for (const m1 of l1Explore) {
        const startWords = [m0.word, m1.word];
        const startCost = m0.cost + m1.cost;
        const startPos = m0.consumed + m1.consumed;

        if (startPos === n) {
          l0Results.push({ words: [...startWords], totalCost: startCost });
          continue;
        }

        searchDeep(startPos, startWords, startCost, 2, l0Results, l0Results.length + l1Budget);

        if (l0Results.length >= l0Budget) break;
      }

      dfsResults.push(...l0Results);
    }
  }

  // --- Strategy 2: Beam search (priority-queue based) ---
  // Explores partial decompositions in order of cumulative cost,
  // naturally finding globally-best decompositions without budget issues.
  const beamResults = findBeamDecompositions(
    phonemes, reverseIndex, originalWordsLower, originalJoined,
    options, matchCache, sortMatches,
  );

  // --- Merge and deduplicate ---
  const seen = new Set<string>();
  const merged: DecompCandidate[] = [];

  for (const candidate of [...dfsResults, ...beamResults]) {
    const key = candidate.words.join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(candidate);
  }

  // Cap to maxResults
  if (merged.length > options.maxResults) {
    merged.length = options.maxResults;
  }

  return merged;
}

// ---------------------------------------------------------------------------
// Phoneme edit distance (Levenshtein-style with phonemeDistance for subs)
// ---------------------------------------------------------------------------

/**
 * Compute edit distance between two phoneme sequences using a standard
 * Levenshtein DP. Substitution cost uses phonemeDistance() (which returns a
 * value between 0 and 1 for same-class phonemes, or Infinity for
 * vowel/consonant mismatches — clamped to 1.0 here). Insertion and deletion
 * cost 1.0 each.
 */
function phonemeEditDistance(a: readonly string[], b: readonly string[]): number {
  const m = a.length;
  const n = b.length;
  // dp[i][j] = edit distance between a[0..i-1] and b[0..j-1]
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const subCostRaw = phonemeDistance(a[i - 1]!, b[j - 1]!);
      const subCost = subCostRaw === Infinity ? 1.0 : subCostRaw;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1.0,          // deletion
        dp[i]![j - 1]! + 1.0,          // insertion
        dp[i - 1]![j - 1]! + subCost,  // substitution
      );
    }
  }
  return dp[m]![n]!;
}

// ---------------------------------------------------------------------------
// Enhanced scoring
// ---------------------------------------------------------------------------

export function scorePuzzle(
  words: readonly string[],
  originalText: string,
  phonemeCost: number,
): number {
  const originalWordsLower = originalText.toLowerCase().split(/\s+/);
  const originalWordsSet = new Set(originalWordsLower);

  // 1. Word count penalty — steep: 2-3 words is ideal, 4+ is bad, 5+ is terrible.
  let wordCountPenalty = 0;
  for (let i = 0; i < words.length; i++) {
    if (i < 2) wordCountPenalty += 2;       // words 1-2: cheap
    else if (i < 3) wordCountPenalty += 5;  // word 3: moderate
    else if (i < 4) wordCountPenalty += 15; // word 4: expensive
    else wordCountPenalty += 30;            // word 5+: very expensive
  }

  // 2. Word frequency penalty — only penalize words most people wouldn't know.
  //    There's no meaningful difference between rank 500 and rank 5000;
  //    both are perfectly recognizable. Only truly obscure words get penalized.
  let freqPenalty = 0;
  for (const w of words) {
    const rank = getWordRank(w);
    if (rank >= 12000) freqPenalty += 20;       // obscure — most people don't know this word
  }

  // 3. Spelling overlap penalty — comprehensive check
  let spellingPenalty = 0;
  const joinedOriginal = originalText.replace(/\s+/g, '').toLowerCase();
  const joinedDecomp = words.join('').toLowerCase();

  // 3a. Exact word match with original
  for (const w of words) {
    if (originalWordsSet.has(w.toLowerCase())) {
      spellingPenalty += 50;
    }
  }

  // 3b. Entire decomposition identical when joined
  if (joinedDecomp === joinedOriginal) {
    spellingPenalty += 200;
  }

  // 3c. Visual similarity
  for (const dw of words) {
    for (const ow of originalWordsLower) {
      const sim = visualSimilarity(dw, ow);
      if (sim >= 0.8 && !originalWordsSet.has(dw.toLowerCase())) {
        spellingPenalty += 30;
      } else if (sim >= 0.6 && dw.length >= 3) {
        spellingPenalty += 10;
      }
    }
  }

  // 3d. Substring check (individual words)
  for (const dw of words) {
    const dl = dw.toLowerCase();
    for (const ow of originalWordsLower) {
      if (dl.length >= 3 && ow.length > dl.length && ow.includes(dl)) {
        spellingPenalty += 15;
      }
      if (ow.length >= 3 && dl.length > ow.length && dl.includes(ow)) {
        spellingPenalty += 15;
      }
    }
  }

  // 3e. Consecutive clue words spelling out an answer word.
  // e.g., "Wash"+"In"+"Ton" → "washinton" ≈ "washington" → huge penalty.
  // For each original word, check all windows of 2+ consecutive clue words.
  for (const ow of originalWordsLower) {
    if (ow.length < 4) continue;
    for (let start = 0; start < words.length - 1; start++) {
      let joined = '';
      for (let end = start; end < words.length; end++) {
        joined += words[end]!.toLowerCase();
        if (end === start) continue; // need at least 2 words
        if (joined.length < 4) continue;
        const sim = visualSimilarity(joined, ow);
        if (sim >= 0.85) {
          spellingPenalty += 100; // basically just spelling out the answer
        } else if (sim >= 0.7) {
          spellingPenalty += 50;
        } else if (sim >= 0.5 && joined.length >= 5) {
          spellingPenalty += 20;
        }
      }
    }
  }

  // 4. Phoneme cost — LIGHT penalty. The decomposition threshold already
  //    filters by cost; scoring should focus on word quality, not raw distance.
  const phonemePenalty = phonemeCost * 2;

  // 5. Short/obscure word penalty — 1-2 char words are often confusing,
  //    and 3-char words that aren't common feel like filler (e.g., "Dyk", "Ing").
  let tinyWordPenalty = 0;
  for (const w of words) {
    if (w.length <= 2) tinyWordPenalty += 3;
    else if (w.length === 3 && getWordRank(w) >= 3000) tinyWordPenalty += 4;
  }

  // 6. Phonetic fidelity penalty — does the clue actually sound like the
  //    answer when read aloud? Concatenate each clue word's phonemes and
  //    compare against the answer's phonemes using edit distance.
  let fidelityPenalty = 0;
  const answerPhonemes = getPhonemes(originalText, dictionary);
  if (answerPhonemes) {
    const cluePhonemes: string[] = [];
    let allFound = true;
    for (const w of words) {
      const wp = getPhonemes(w, dictionary);
      if (wp) {
        cluePhonemes.push(...wp);
      } else {
        allFound = false;
        break;
      }
    }
    if (allFound) {
      const editDist = phonemeEditDistance(cluePhonemes, answerPhonemes);
      // Normalize by answer length so long phrases aren't penalized more than short ones
      fidelityPenalty = (editDist / answerPhonemes.length) * 80;

      // 6b. Per-word fidelity penalty — catch individual bad words hidden by
      //     good ones. Walk through answer phonemes positionally: each clue word
      //     "consumes" as many answer phonemes as it has clue phonemes.
      let worstWordNormalized = 0;
      let answerOffset = 0;
      for (const w of words) {
        const wp = getPhonemes(w, dictionary);
        if (!wp) break;
        const segLen = wp.length;
        const segment = answerPhonemes.slice(answerOffset, answerOffset + segLen);
        if (segment.length > 0) {
          const wordEditDist = phonemeEditDistance(wp, segment);
          const normalized = wordEditDist / segment.length;
          if (normalized > worstWordNormalized) {
            worstWordNormalized = normalized;
          }
        }
        answerOffset += segLen;
      }
      const perWordPenalty = Math.max(0, worstWordNormalized - 0.08) * 250;
      fidelityPenalty += perWordPenalty;
    }
  }

  return wordCountPenalty + freqPenalty + spellingPenalty + phonemePenalty + tinyWordPenalty + fidelityPenalty;
}

// ---------------------------------------------------------------------------
// Main pipeline entry point
// ---------------------------------------------------------------------------

export type PipelineResult = ScoredDecomposition & {
  difficulty: Difficulty;
  phonemeCost: number;
};

// Cache the indexes
const indexCache = new Map<number, ReversePhonemeIndex>();
function getIndex(maxRank: number): ReversePhonemeIndex {
  let idx = indexCache.get(maxRank);
  if (!idx) {
    idx = buildFilteredReverseIndex(maxRank);
    indexCache.set(maxRank, idx);
  }
  return idx;
}

export function generateClues(
  answer: string,
  difficulty: Difficulty,
  options?: Partial<PipelineOptions>,
): PipelineResult[] {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const opts: PipelineOptions = { ...preset, ...options };

  const phonemes = getPhonemes(answer, dictionary);
  if (!phonemes) {
    throw new Error(`Cannot find phonemes for "${answer}" — word(s) missing from CMU dictionary`);
  }

  const reverseIndex = getIndex(opts.wordRankCutoff);
  const candidates = findSmartDecompositions(phonemes, reverseIndex, answer, opts);

  const results: PipelineResult[] = candidates.map((c) => {
    const score = scorePuzzle(c.words, answer, c.totalCost);
    return {
      words: c.words,
      clue: c.words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
      score,
      difficulty,
      phonemeCost: c.totalCost,
    };
  });

  results.sort((a, b) => a.score - b.score);
  return results;
}

/** Generate clues at all 3 difficulty levels for an answer. */
export function generateAllClues(answer: string): Record<Difficulty, PipelineResult[]> {
  return {
    1: generateClues(answer, 1),
    2: generateClues(answer, 2),
    3: generateClues(answer, 3),
  };
}
