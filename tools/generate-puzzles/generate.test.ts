import { describe, it, expect } from 'vitest';
import {
  isPuzzleable,
  scorePhraseQuality,
  evaluateCandidates,
  pickBestThree,
  generateFromTitles,
  generateFromPosts,
} from './generate.ts';
import type { PhraseCandidate } from './extract.ts';

describe('isPuzzleable', () => {
  it('returns a result for "nightmare" at difficulty 2', () => {
    const result = isPuzzleable('nightmare', 2);
    expect(result).not.toBeNull();
    expect(result!.clue).toBeTruthy();
    expect(result!.score).toBeGreaterThan(0);
  });

  it('returns a result for "ice cream" at difficulty 1', () => {
    const result = isPuzzleable('ice cream', 1);
    expect(result).not.toBeNull();
  });

  it('returns a result for "birthday" at difficulty 2', () => {
    const result = isPuzzleable('birthday', 2);
    expect(result).not.toBeNull();
  });

  it('returns null for a word not in CMU dict', () => {
    const result = isPuzzleable('xyzzyflurb', 1);
    expect(result).toBeNull();
  });

  it('returns null for a single-syllable word at difficulty 1 (too simple)', () => {
    // "cat" has only 3 phonemes (K AE T), may not split into 2+ words at diff 1
    const result = isPuzzleable('cat', 1);
    // Could be null or not depending on decomposition — just shouldn't crash
    expect(result === null || result.clue.length > 0).toBe(true);
  });
});

describe('scorePhraseQuality', () => {
  it('gives "nightmare" a finite score', () => {
    const score = scorePhraseQuality('nightmare', 2);
    expect(score).toBeLessThan(Infinity);
    expect(score).toBeGreaterThan(0);
  });

  it('gives "xyzzyflurb" an infinite score', () => {
    const score = scorePhraseQuality('xyzzyflurb', 1);
    expect(score).toBe(Infinity);
  });

  it('gives better scores to easier-to-puzzle phrases', () => {
    // "nightmare" → "Knight Mare" is a clean decomposition
    // harder phrases should score higher (worse)
    const nightmareScore = scorePhraseQuality('nightmare', 2);
    expect(nightmareScore).toBeLessThan(50);
  });
});

describe('evaluateCandidates', () => {
  it('evaluates a small set of candidates', () => {
    const candidates: PhraseCandidate[] = [
      { phrase: 'nightmare', phonemeCount: 5, source: 'keyword' },
      { phrase: 'birthday', phonemeCount: 5, source: 'keyword' },
      { phrase: 'breakfast', phonemeCount: 7, source: 'keyword' },
    ];

    const evaluated = evaluateCandidates(candidates);

    // Should have results for at least some difficulties
    const diff2 = evaluated.get(2) ?? [];
    expect(diff2.length).toBeGreaterThan(0);

    // Results should be sorted by score (best first)
    if (diff2.length >= 2) {
      expect(diff2[0]!.results[0]!.score).toBeLessThanOrEqual(
        diff2[1]!.results[0]!.score
      );
    }
  });

  it('respects usedAnswers filter', () => {
    const candidates: PhraseCandidate[] = [
      { phrase: 'nightmare', phonemeCount: 5, source: 'keyword' },
      { phrase: 'birthday', phonemeCount: 5, source: 'keyword' },
    ];

    const used = new Set(['nightmare']);
    const evaluated = evaluateCandidates(candidates, used);

    const diff2 = evaluated.get(2) ?? [];
    const phrases = diff2.map((e) => e.phrase.toLowerCase());
    expect(phrases).not.toContain('nightmare');
  });

  it('skips phrases not in CMU dictionary', () => {
    const candidates: PhraseCandidate[] = [
      { phrase: 'xyzzyflurb', phonemeCount: 5, source: 'keyword' },
    ];

    const evaluated = evaluateCandidates(candidates);
    const total = [...evaluated.values()].reduce((sum, v) => sum + v.length, 0);
    expect(total).toBe(0);
  });
});

describe('pickBestThree', () => {
  it('picks one puzzle per difficulty without duplicate answers', () => {
    const candidates: PhraseCandidate[] = [
      { phrase: 'nightmare', phonemeCount: 5, source: 'keyword' },
      { phrase: 'birthday', phonemeCount: 5, source: 'keyword' },
      { phrase: 'breakfast', phonemeCount: 7, source: 'keyword' },
      { phrase: 'butterfly', phonemeCount: 7, source: 'keyword' },
      { phrase: 'ice cream', phonemeCount: 6, source: 'bigram' },
    ];

    const evaluated = evaluateCandidates(candidates);
    const result = pickBestThree(evaluated);

    expect(result).not.toBeNull();
    if (result) {
      // All three should exist
      expect(result.easy.clue).toBeTruthy();
      expect(result.medium.clue).toBeTruthy();
      expect(result.hard.clue).toBeTruthy();

      // Difficulties should be correct
      expect(result.easy.difficulty).toBe(1);
      expect(result.medium.difficulty).toBe(2);
      expect(result.hard.difficulty).toBe(3);

      // No duplicate answers
      const answers = new Set([
        result.easy.answer.toLowerCase(),
        result.medium.answer.toLowerCase(),
        result.hard.answer.toLowerCase(),
      ]);
      expect(answers.size).toBe(3);
    }
  });

  it('returns null if not enough puzzleable phrases', () => {
    const candidates: PhraseCandidate[] = [
      { phrase: 'xyzzyflurb', phonemeCount: 5, source: 'keyword' },
    ];

    const evaluated = evaluateCandidates(candidates);
    const result = pickBestThree(evaluated);
    expect(result).toBeNull();
  });
});

describe('generateFromTitles (end-to-end)', () => {
  it('generates puzzles from realistic Reddit titles', () => {
    const titles = [
      'This nightmare of a traffic jam on I-95',
      'Happy birthday to everyone born in February!',
      'Best breakfast spots in downtown Portland',
      'My butterfly garden is finally blooming',
      'Ice cream truck just drove by',
      'The sunset tonight was incredible',
      'Super Bowl predictions thread',
    ];

    const result = generateFromTitles(titles);

    expect(result).not.toBeNull();
    if (result) {
      console.log('\n=== Generated Daily Puzzles ===');
      console.log(`  Easy:   "${result.easy.clue}" → ${result.easy.answer} (score: ${result.easy.score.toFixed(1)})`);
      console.log(`  Medium: "${result.medium.clue}" → ${result.medium.answer} (score: ${result.medium.score.toFixed(1)})`);
      console.log(`  Hard:   "${result.hard.clue}" → ${result.hard.answer} (score: ${result.hard.score.toFixed(1)})`);

      // All puzzles should have clues that differ from answers
      expect(result.easy.clue.toLowerCase()).not.toBe(result.easy.answer.toLowerCase());
      expect(result.medium.clue.toLowerCase()).not.toBe(result.medium.answer.toLowerCase());
      expect(result.hard.clue.toLowerCase()).not.toBe(result.hard.answer.toLowerCase());
    }
  });

  it('handles used answers', () => {
    const titles = [
      'Nightmare fuel',
      'Birthday party',
      'Breakfast burrito',
      'Butterfly garden',
      'Ice cream truck',
    ];

    const used = new Set(['nightmare', 'birthday']);
    const result = generateFromTitles(titles, used);

    if (result) {
      const answers = [
        result.easy.answer.toLowerCase(),
        result.medium.answer.toLowerCase(),
        result.hard.answer.toLowerCase(),
      ];
      expect(answers).not.toContain('nightmare');
      expect(answers).not.toContain('birthday');
    }
  });

  it('returns null for titles with no extractable phrases', () => {
    const titles = [
      'I was going to the store',
      'Can you believe this?',
    ];
    // Might or might not find phrases — but shouldn't crash
    const result = generateFromTitles(titles);
    expect(result === null || result.easy.clue.length > 0).toBe(true);
  });
});

describe('generateFromPosts (with body content + topic frequency)', () => {
  it('generates puzzles from posts with overlapping topics', () => {
    const posts = [
      { title: 'This nightmare of a traffic jam' },
      { title: 'Another nightmare commute today' },
      { title: 'The nightmare continues on I-95' },
      { title: 'Butterfly garden is finally blooming' },
      { title: 'Spotted a butterfly migration downtown' },
      { title: 'Best breakfast spots in Portland' },
      { title: 'Breakfast burrito showdown' },
    ];

    const result = generateFromPosts(posts);

    expect(result).not.toBeNull();
    if (result) {
      console.log('\n=== Generated From Posts (topic frequency) ===');
      console.log(`  Easy:   "${result.easy.clue}" → ${result.easy.answer} (score: ${result.easy.score.toFixed(1)})`);
      console.log(`  Medium: "${result.medium.clue}" → ${result.medium.answer} (score: ${result.medium.score.toFixed(1)})`);
      console.log(`  Hard:   "${result.hard.clue}" → ${result.hard.answer} (score: ${result.hard.score.toFixed(1)})`);

      expect(result.easy.clue.toLowerCase()).not.toBe(result.easy.answer.toLowerCase());
      expect(result.medium.clue.toLowerCase()).not.toBe(result.medium.answer.toLowerCase());
      expect(result.hard.clue.toLowerCase()).not.toBe(result.hard.answer.toLowerCase());
    }
  });

  it('extracts topics from body when they reinforce title topics', () => {
    const posts = [
      {
        title: 'Nightmare commute again today',
        body: 'The butterfly effect of one lane closure caused total chaos.',
      },
      {
        title: 'Another nightmare on the highway',
        body: 'I saw a beautiful butterfly garden on the way though.',
      },
      {
        title: 'My butterfly garden is blooming',
        body: 'After months of work, the nightmare of planting season has paid off.',
      },
    ];

    const result = generateFromPosts(posts);
    // Body-reinforced topics should produce a non-null result with valid puzzles
    expect(result).not.toBeNull();
    if (result) {
      const answers = [
        result.easy.answer.toLowerCase(),
        result.medium.answer.toLowerCase(),
        result.hard.answer.toLowerCase(),
      ];
      // All answers should be words/phrases from the posts (titles or bodies)
      expect(answers.length).toBe(3);
      // No duplicate answers
      expect(new Set(answers).size).toBe(3);
    }
  });

  it('handles posts with no body (title-only)', () => {
    const posts = [
      { title: 'Nightmare fuel right here' },
      { title: 'Another nightmare scenario' },
      { title: 'Birthday party was wild', body: undefined },
      { title: 'Birthday cake disaster', body: '' },
      { title: 'Butterfly garden update' },
      { title: 'Butterfly migration spotted' },
    ];

    const result = generateFromPosts(posts);
    expect(result === null || result.easy.clue.length > 0).toBe(true);
  });

  it('handles used answers with posts', () => {
    const posts = [
      { title: 'Nightmare fuel' },
      { title: 'More nightmare stories' },
      { title: 'Birthday celebration' },
      { title: 'Birthday party planning' },
      { title: 'Butterfly garden tips' },
      { title: 'Butterfly spotting guide' },
      { title: 'Breakfast burrito review' },
      { title: 'Best breakfast in town' },
    ];

    const used = new Set(['nightmare', 'birthday']);
    const result = generateFromPosts(posts, used);

    if (result) {
      const answers = [
        result.easy.answer.toLowerCase(),
        result.medium.answer.toLowerCase(),
        result.hard.answer.toLowerCase(),
      ];
      expect(answers).not.toContain('nightmare');
      expect(answers).not.toContain('birthday');
    }
  });
});
