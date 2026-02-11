import { describe, it, expect } from 'vitest';
import { generateFromPosts } from '../../../tools/generate-puzzles/generate';
import { extractPhrasesFromPosts } from '../../../tools/generate-puzzles/extract';
import type { PostContent } from '../../../tools/generate-puzzles/extract';

/**
 * Mock Reddit posts simulating a subreddit where certain topics dominate.
 * Multiple posts discuss the same things (nightmare commute, butterfly garden, breakfast spots)
 * to simulate what a real subreddit's top-24h posts would look like.
 */
const MOCK_TOP_POSTS: PostContent[] = [
  // "nightmare" is a hot topic — appears in 3 posts
  {
    title: 'This nightmare of a traffic jam on I-95',
    body: 'I was stuck for three hours behind a massive accident. Absolutely brutal.',
  },
  {
    title: 'Another nightmare commute — anyone else?',
    body: 'The construction on the highway is making everything worse. Took me two hours to get home.',
  },
  {
    title: 'Is the nightmare ever going to end?',
    body: 'Third day in a row with awful delays. The butterfly effect of one lane closure is insane.',
  },
  // "butterfly" appears in 2 posts (title + body crossover)
  {
    title: 'My butterfly garden is finally blooming',
    body: 'After months of careful planting, monarch butterflies are visiting daily.',
  },
  // "breakfast" appears in 2 posts
  {
    title: 'Best breakfast spots in downtown Portland',
    body: 'The pancakes at this place are legendary. Perfect for weekend brunch.',
  },
  {
    title: 'Breakfast burrito showdown — which restaurant wins?',
    body: 'Comparing the top three spots in the city for the ultimate breakfast burrito.',
  },
  // "birthday" in 1 post only
  {
    title: 'Happy birthday to everyone born in February!',
    body: 'My friend threw an amazing surprise party.',
  },
  // "sunset" in 2 posts
  {
    title: 'Sunset photography tips for beginners',
    body: 'Golden hour is everything for landscape photography.',
  },
  {
    title: 'Caught an incredible sunset tonight',
    body: 'The colors were unreal. Best one this year so far.',
  },
  // filler post
  {
    title: 'Marathon training update week twelve',
    body: 'Finished my longest run yet at twenty miles.',
  },
];

describe('scheduler: topic extraction from mock Reddit posts', () => {
  it('extracts phrases with correct cross-post frequency', () => {
    const phrases = extractPhrasesFromPosts(MOCK_TOP_POSTS);
    const nightmare = phrases.find((p) => p.phrase.toLowerCase() === 'nightmare');
    const breakfast = phrases.find((p) => p.phrase.toLowerCase() === 'breakfast');

    expect(nightmare).toBeDefined();
    expect(nightmare!.postCount).toBe(3); // appears in 3 posts

    expect(breakfast).toBeDefined();
    expect(breakfast!.postCount).toBe(2); // appears in 2 posts
  });

  it('ranks hot topics higher than one-off mentions', () => {
    const phrases = extractPhrasesFromPosts(MOCK_TOP_POSTS);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());

    const nightmareIdx = phraseTexts.indexOf('nightmare');
    const birthdayIdx = phraseTexts.indexOf('birthday');

    // nightmare (3 posts) should rank above birthday (1 post)
    if (nightmareIdx !== -1 && birthdayIdx !== -1) {
      expect(nightmareIdx).toBeLessThan(birthdayIdx);
    }
  });

  it('filters out one-off bigrams', () => {
    const phrases = extractPhrasesFromPosts(MOCK_TOP_POSTS);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());

    // Random bigrams from a single post shouldn't appear
    expect(phraseTexts).not.toContain('massive accident');
    expect(phraseTexts).not.toContain('careful planting');
  });
});

describe('scheduler: generateFromPosts with mock Reddit posts', () => {
  it('generates a complete puzzle set from mock top posts', { timeout: 30000 }, () => {
    const result = generateFromPosts(MOCK_TOP_POSTS);

    expect(result).not.toBeNull();
    if (result) {
      console.log('\n=== Scheduler Mock: Generated Daily Puzzles ===');
      console.log(`  Easy:   "${result.easy.clue}" → ${result.easy.answer} (score: ${result.easy.score.toFixed(1)})`);
      console.log(`  Medium: "${result.medium.clue}" → ${result.medium.answer} (score: ${result.medium.score.toFixed(1)})`);
      console.log(`  Hard:   "${result.hard.clue}" → ${result.hard.answer} (score: ${result.hard.score.toFixed(1)})`);

      // All difficulties present
      expect(result.easy.difficulty).toBe(1);
      expect(result.medium.difficulty).toBe(2);
      expect(result.hard.difficulty).toBe(3);

      // Clues differ from answers
      expect(result.easy.clue.toLowerCase()).not.toBe(result.easy.answer.toLowerCase());
      expect(result.medium.clue.toLowerCase()).not.toBe(result.medium.answer.toLowerCase());
      expect(result.hard.clue.toLowerCase()).not.toBe(result.hard.answer.toLowerCase());

      // No duplicate answers
      const answers = new Set([
        result.easy.answer.toLowerCase(),
        result.medium.answer.toLowerCase(),
        result.hard.answer.toLowerCase(),
      ]);
      expect(answers.size).toBe(3);
    }
  });

  it('respects used answers from previous days', { timeout: 30000 }, () => {
    const used = new Set(['nightmare', 'butterfly', 'breakfast']);
    const result = generateFromPosts(MOCK_TOP_POSTS, used);

    if (result) {
      const answers = [
        result.easy.answer.toLowerCase(),
        result.medium.answer.toLowerCase(),
        result.hard.answer.toLowerCase(),
      ];
      expect(answers).not.toContain('nightmare');
      expect(answers).not.toContain('butterfly');
      expect(answers).not.toContain('breakfast');
    }
  });

  it('handles posts with missing body gracefully', () => {
    const mixedPosts: PostContent[] = [
      { title: 'Nightmare fuel right here' },
      { title: 'Another nightmare scenario' },
      { title: 'Birthday party was wild', body: undefined },
      { title: 'Birthday cake disaster', body: '' },
      { title: 'Butterfly garden update' },
      { title: 'Butterfly migration spotted' },
    ];

    const result = generateFromPosts(mixedPosts);
    expect(result === null || result.easy.clue.length > 0).toBe(true);
  });

  it('produces different results with different subreddit themes', () => {
    // Subreddit A: lots of nightmare/breakfast/butterfly discussion
    const postsA: PostContent[] = [
      { title: 'Nightmare fuel again' },
      { title: 'Another nightmare' },
      { title: 'Breakfast review' },
      { title: 'Best breakfast spots' },
      { title: 'Butterfly garden tour' },
      { title: 'Butterfly migration news' },
    ];

    // Subreddit B: marathon/sunset/sourdough theme
    const postsB: PostContent[] = [
      { title: 'Marathon training tips' },
      { title: 'Marathon race results' },
      { title: 'Sunset photography contest' },
      { title: 'Amazing sunset tonight' },
      { title: 'Sourdough baking secrets' },
      { title: 'Sourdough starter advice' },
    ];

    const resultA = generateFromPosts(postsA);
    const resultB = generateFromPosts(postsB);

    if (resultA && resultB) {
      const answersA = new Set([
        resultA.easy.answer.toLowerCase(),
        resultA.medium.answer.toLowerCase(),
        resultA.hard.answer.toLowerCase(),
      ]);
      const answersB = [
        resultB.easy.answer.toLowerCase(),
        resultB.medium.answer.toLowerCase(),
        resultB.hard.answer.toLowerCase(),
      ];
      const overlap = answersB.filter((a) => answersA.has(a)).length;
      expect(overlap).toBeLessThan(3);
    }
  });
});
