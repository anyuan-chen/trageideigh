/**
 * Extract puzzle-worthy phrases from Reddit posts (titles + body content).
 * Finds proper nouns, keywords, and multi-word phrases that have
 * CMU dictionary pronunciations and are good candidates for phonetic puzzles.
 */
import { dictionary } from 'cmu-pronouncing-dictionary';
import { getPhonemes } from './cmu.ts';

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'shall', 'can', 'need', 'dare', 'ought',
  'used', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
  'as', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'between', 'out', 'off', 'over', 'under', 'again', 'further', 'then',
  'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'each',
  'every', 'both', 'few', 'more', 'most', 'other', 'some', 'such', 'no',
  'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just',
  'because', 'but', 'and', 'or', 'if', 'while', 'although', 'though',
  'i', 'me', 'my', 'myself', 'we', 'our', 'ours', 'ourselves', 'you',
  'your', 'yours', 'yourself', 'yourselves', 'he', 'him', 'his', 'himself',
  'she', 'her', 'hers', 'herself', 'it', 'its', 'itself', 'they', 'them',
  'their', 'theirs', 'themselves', 'what', 'which', 'who', 'whom', 'this',
  'that', 'these', 'those', 'am', 'about', 'up', 'down', 'got', 'get',
  'getting', 'going', 'go', 'went', 'come', 'came', 'make', 'made',
  'like', 'really', 'much', 'even', 'still', 'also', 'back', 'well',
  'know', 'think', 'want', 'see', 'look', 'find', 'give', 'tell',
  'say', 'said', 'new', 'old', 'big', 'long', 'great', 'little',
  'right', 'good', 'best', 'bad', 'first', 'last', 'next', 'many',
  'any', 'thing', 'things', 'way', 'day', 'time', 'year', 'people',
  'man', 'woman', 'world', 'life', 'part', 'one', 'two', 'three',
  'now', 'today', 'ever', 'never', 'always', 'sometimes', 'often',
  'yes', 'yeah', 'hey', 'oh', 'wow', 'lol', 'lmao', 'imo', 'tbh',
  'just', 'dont', 'doesnt', 'didnt', 'cant', 'wont', 'isnt', 'arent',
]);

export type PhraseCandidate = {
  phrase: string;
  phonemeCount: number;
  source: 'proper_noun' | 'keyword' | 'bigram';
  /** How many distinct posts mentioned this phrase. Higher = hotter topic. */
  postCount?: number;
};

/** Clean a title: strip URLs, markdown, and special characters. */
export function cleanTitle(title: string): string {
  return title
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[^a-zA-Z\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extract sequences of capitalized words (likely proper nouns/names). */
export function extractProperNouns(title: string): string[] {
  const results: string[] = [];

  // Multi-word proper nouns: "Taylor Swift", "Leonardo DiCaprio"
  const multiWord = title.match(/(?:[A-Z][a-z]+(?:\s+|$)){2,4}/g);
  if (multiWord) {
    for (const m of multiWord) {
      results.push(m.trim());
    }
  }

  // Single capitalized words (not at start of sentence)
  const words = title.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const w = words[i]!;
    if (/^[A-Z][a-z]{2,}$/.test(w) && !STOPWORDS.has(w.toLowerCase())) {
      results.push(w);
    }
  }

  return results;
}

/** Extract non-stopword keywords and consecutive pairs. */
export function extractKeywords(title: string): string[] {
  const words = cleanTitle(title)
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w.toLowerCase()));

  const results: string[] = [];

  // Single words
  for (const w of words) {
    results.push(w);
  }

  // Consecutive pairs (bigrams)
  for (let i = 0; i < words.length - 1; i++) {
    results.push(`${words[i]} ${words[i + 1]}`);
  }

  return results;
}

/** A Reddit post with title and optional body text. */
export type PostContent = {
  title: string;
  body?: string;
  /** Reddit upvote score. Higher = more community engagement. */
  score?: number;
};

/** Split body text into sentence-like segments for phrase extraction. */
export function splitBodyIntoSegments(body: string): string[] {
  return body
    .split(/[.!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 10 && s.split(/\s+/).length >= 3);
}

/** Check if a phrase has valid CMU pronunciations and is a reasonable length. */
export function isValidPhrase(
  phrase: string,
  minPhonemes: number = 3,
  maxPhonemes: number = 14,
): { valid: boolean; phonemeCount: number } {
  const phonemes = getPhonemes(phrase, dictionary);
  if (!phonemes) return { valid: false, phonemeCount: 0 };
  const count = phonemes.length;
  return { valid: count >= minPhonemes && count <= maxPhonemes, phonemeCount: count };
}

/**
 * Extract puzzle candidate phrases from a list of text segments (titles, sentences, etc.).
 * Returns deduplicated phrases with CMU pronunciations, sorted by phoneme count (prefer medium-length).
 */
export function extractPhrases(titles: string[]): PhraseCandidate[] {
  const candidates: PhraseCandidate[] = [];
  const seen = new Set<string>();

  function addCandidate(phrase: string, source: PhraseCandidate['source']): void {
    const key = phrase.toLowerCase().trim();
    if (key.length < 3 || seen.has(key)) return;
    seen.add(key);

    const { valid, phonemeCount } = isValidPhrase(phrase);
    if (!valid) return;

    candidates.push({ phrase: phrase.trim(), phonemeCount, source });
  }

  for (const title of titles) {
    const cleaned = cleanTitle(title);

    // Proper nouns first (higher value)
    for (const pn of extractProperNouns(cleaned)) {
      addCandidate(pn, 'proper_noun');
    }

    // Keywords and bigrams
    for (const kw of extractKeywords(title)) {
      addCandidate(kw, STOPWORDS.has(kw.split(' ')[0]?.toLowerCase() ?? '') ? 'bigram' : 'keyword');
    }
  }

  // Sort: prefer medium-length phrases (5-8 phonemes), then by source priority
  const sourcePriority: Record<string, number> = { proper_noun: 0, keyword: 1, bigram: 2 };
  candidates.sort((a, b) => {
    const aIdeal = Math.abs(a.phonemeCount - 6);
    const bIdeal = Math.abs(b.phonemeCount - 6);
    if (aIdeal !== bIdeal) return aIdeal - bIdeal;
    return (sourcePriority[a.source] ?? 2) - (sourcePriority[b.source] ?? 2);
  });

  return candidates;
}

/** Weight for title mentions vs body mentions when scoring topic relevance. */
const TITLE_WEIGHT = 3;
const BODY_WEIGHT = 1;

type TopicTally = {
  phrase: string;
  source: PhraseCandidate['source'];
  /** Weighted score: title mentions * 3 + body mentions * 1 */
  score: number;
  /** Number of distinct posts that mention this phrase */
  postCount: number;
};

/**
 * Extract the keywords/proper nouns from a single text segment.
 * Returns lowercased keys mapped to their original-case phrase and source type.
 */
function extractFromSegment(text: string): Map<string, { phrase: string; source: PhraseCandidate['source'] }> {
  const found = new Map<string, { phrase: string; source: PhraseCandidate['source'] }>();
  const cleaned = cleanTitle(text);

  for (const pn of extractProperNouns(cleaned)) {
    const key = pn.toLowerCase().trim();
    if (key.length >= 3) found.set(key, { phrase: pn.trim(), source: 'proper_noun' });
  }

  // Only single keywords from per-segment extraction (bigrams handled by cross-post frequency)
  const words = cleanTitle(text)
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w.toLowerCase()));
  for (const w of words) {
    const key = w.toLowerCase();
    if (!found.has(key)) found.set(key, { phrase: w, source: 'keyword' });
  }

  // Bigrams within a single segment (will be filtered by cross-post frequency later)
  for (let i = 0; i < words.length - 1; i++) {
    const bigram = `${words[i]} ${words[i + 1]}`;
    const key = bigram.toLowerCase();
    if (!found.has(key)) found.set(key, { phrase: bigram, source: 'bigram' });
  }

  return found;
}

/**
 * Extract puzzle candidate phrases from Reddit posts using topic-frequency analysis.
 *
 * Instead of treating every keyword equally, this counts how many distinct posts
 * mention each phrase. Phrases that appear across multiple posts are the "hot topics"
 * and rank highest. Title mentions are weighted 3x vs body mentions.
 *
 * Bigrams must appear in 2+ posts to be kept (filters out random word pairs).
 * Proper nouns and single keywords are kept if they appear in at least 1 title.
 */
export function extractPhrasesFromPosts(posts: PostContent[]): PhraseCandidate[] {
  // Phase 1: For each post, extract phrases from title and body separately
  const tallies = new Map<string, TopicTally>();

  for (const post of posts) {
    // Track which phrases this post contributes (for postCount dedup)
    const seenInPost = new Set<string>();

    // Extract from title (high weight)
    const titlePhrases = extractFromSegment(post.title);
    for (const [key, { phrase, source }] of titlePhrases) {
      if (!tallies.has(key)) {
        tallies.set(key, { phrase, source, score: 0, postCount: 0 });
      }
      const t = tallies.get(key)!;
      // Prefer proper_noun source if we ever see it
      if (source === 'proper_noun') t.source = 'proper_noun';
      t.score += TITLE_WEIGHT;
      if (!seenInPost.has(key)) {
        t.postCount++;
        seenInPost.add(key);
      }
    }

    // Extract from body sentences (lower weight)
    if (post.body) {
      for (const sentence of splitBodyIntoSegments(post.body)) {
        const bodyPhrases = extractFromSegment(sentence);
        for (const [key, { phrase, source }] of bodyPhrases) {
          if (!tallies.has(key)) {
            tallies.set(key, { phrase, source, score: 0, postCount: 0 });
          }
          const t = tallies.get(key)!;
          if (source === 'proper_noun') t.source = 'proper_noun';
          t.score += BODY_WEIGHT;
          if (!seenInPost.has(key)) {
            t.postCount++;
            seenInPost.add(key);
          }
        }
      }
    }
  }

  // Phase 2: Filter — bigrams need 2+ posts, others need at least 1 title mention
  const candidates: PhraseCandidate[] = [];
  for (const [, tally] of tallies) {
    // Bigrams must be mentioned across multiple posts to prove they're a real topic
    if (tally.source === 'bigram' && tally.postCount < 2) continue;

    // Validate against CMU dictionary
    const { valid, phonemeCount } = isValidPhrase(tally.phrase);
    if (!valid) continue;

    candidates.push({
      phrase: tally.phrase,
      phonemeCount,
      source: tally.source,
      postCount: tally.postCount,
    });
  }

  // Phase 3: Sort by topic relevance first, then phoneme fit
  const sourcePriority: Record<string, number> = { proper_noun: 0, keyword: 1, bigram: 2 };
  candidates.sort((a, b) => {
    // Primary: higher cross-post frequency = hotter topic
    const freqDiff = (b.postCount ?? 0) - (a.postCount ?? 0);
    if (freqDiff !== 0) return freqDiff;

    // Secondary: prefer medium-length phrases (5-8 phonemes)
    const aIdeal = Math.abs(a.phonemeCount - 6);
    const bIdeal = Math.abs(b.phonemeCount - 6);
    if (aIdeal !== bIdeal) return aIdeal - bIdeal;

    // Tertiary: source priority
    return (sourcePriority[a.source] ?? 2) - (sourcePriority[b.source] ?? 2);
  });

  return candidates;
}
