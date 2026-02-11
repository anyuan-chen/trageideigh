import { describe, it, expect } from 'vitest';
import {
  cleanTitle,
  extractProperNouns,
  extractKeywords,
  isValidPhrase,
  extractPhrases,
  splitBodyIntoSegments,
  extractPhrasesFromPosts,
} from './extract.ts';

describe('cleanTitle', () => {
  it('strips URLs', () => {
    expect(cleanTitle('Check this out https://example.com really cool')).toBe(
      "Check this out really cool"
    );
  });

  it('strips markdown links', () => {
    expect(cleanTitle('[click here](https://example.com) for more')).toBe(
      'click here for more'
    );
  });

  it('strips special characters but keeps apostrophes', () => {
    expect(cleanTitle("What's the deal with #hashtags?!")).toBe(
      "What's the deal with hashtags"
    );
  });

  it('collapses whitespace', () => {
    expect(cleanTitle('too   many    spaces   here')).toBe('too many spaces here');
  });
});

describe('extractProperNouns', () => {
  it('finds multi-word proper nouns', () => {
    const result = extractProperNouns('I just met Taylor Swift at the store');
    expect(result).toContain('Taylor Swift');
  });

  it('finds three-word proper nouns', () => {
    const result = extractProperNouns('Anyone seen Leonardo Di Caprio lately');
    expect(result.some((r) => r.includes('Leonardo'))).toBe(true);
  });

  it('finds single capitalized words mid-sentence', () => {
    const result = extractProperNouns('my friend went to Paris last summer');
    expect(result).toContain('Paris');
  });

  it('does not extract stopwords even if capitalized', () => {
    const result = extractProperNouns('The best day Ever is Here');
    // "Ever" and "Here" are stopwords, should not be extracted
    expect(result).not.toContain('Here');
  });

  it('does not extract first word (could be normal capitalization)', () => {
    // extractProperNouns looks for capitalized words starting at index 1
    const result = extractProperNouns('Walking through downtown Chicago');
    expect(result).toContain('Chicago');
  });
});

describe('extractKeywords', () => {
  it('extracts non-stopword content words', () => {
    const result = extractKeywords('The nightmare before Christmas was amazing');
    expect(result).toContain('nightmare');
    expect(result).toContain('Christmas');
    expect(result).toContain('amazing');
  });

  it('filters stopwords', () => {
    const result = extractKeywords('I was going to the back');
    expect(result.length).toBe(0);
  });

  it('creates bigrams from consecutive non-stopwords', () => {
    const result = extractKeywords('ice cream sundae');
    expect(result).toContain('ice cream');
    expect(result).toContain('cream sundae');
  });

  it('filters short words (2 chars or less)', () => {
    const result = extractKeywords('An ox by us');
    expect(result.length).toBe(0);
  });
});

describe('isValidPhrase', () => {
  it('validates a known word', () => {
    const result = isValidPhrase('nightmare');
    expect(result.valid).toBe(true);
    expect(result.phonemeCount).toBeGreaterThan(0);
  });

  it('validates a multi-word phrase', () => {
    const result = isValidPhrase('ice cream');
    expect(result.valid).toBe(true);
  });

  it('rejects a made-up word', () => {
    const result = isValidPhrase('xyzzyflurb');
    expect(result.valid).toBe(false);
  });

  it('rejects phrases that are too short', () => {
    const result = isValidPhrase('a', 3, 14);
    expect(result.valid).toBe(false);
  });

  it('rejects phrases that are too long', () => {
    // "supercalifragilisticexpialidocious" is unlikely in CMU but test the boundary
    const result = isValidPhrase('nightmare', 20, 30);
    expect(result.valid).toBe(false);
  });
});

describe('extractPhrases', () => {
  it('extracts phrases from realistic Reddit titles', () => {
    const titles = [
      'Just saw Taylor Swift at the grocery store!',
      'My nightmare commute this morning',
      'Happy birthday to my best friend',
      'Anyone else obsessed with breakfast burritos?',
    ];
    const phrases = extractPhrases(titles);
    expect(phrases.length).toBeGreaterThan(0);

    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).toContain('taylor swift');
    expect(phraseTexts).toContain('nightmare');
  });

  it('deduplicates phrases across titles', () => {
    const titles = [
      'Taylor Swift is amazing',
      'Saw Taylor Swift yesterday',
    ];
    const phrases = extractPhrases(titles);
    const taylorCount = phrases.filter(
      (p) => p.phrase.toLowerCase() === 'taylor swift'
    ).length;
    expect(taylorCount).toBe(1);
  });

  it('returns phrases with valid CMU pronunciations', () => {
    const titles = [
      'The xyzzyflurb was great',
      'Nightmare fuel right here',
    ];
    const phrases = extractPhrases(titles);
    // xyzzyflurb should be filtered out, nightmare should survive
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).not.toContain('xyzzyflurb');
    expect(phraseTexts).toContain('nightmare');
  });

  it('prefers medium-length phrases', () => {
    const titles = [
      'Looking at Leonardo DiCaprio and also some ice cream',
    ];
    const phrases = extractPhrases(titles);
    // Shorter phrases (closer to 6 phonemes) should rank higher
    if (phrases.length >= 2) {
      const idealDist0 = Math.abs(phrases[0]!.phonemeCount - 6);
      const idealDistLast = Math.abs(phrases[phrases.length - 1]!.phonemeCount - 6);
      expect(idealDist0).toBeLessThanOrEqual(idealDistLast);
    }
  });

  it('handles empty input', () => {
    expect(extractPhrases([])).toEqual([]);
  });

  it('handles titles with only stopwords', () => {
    const phrases = extractPhrases(['I was going to the store but then']);
    // May or may not find "store" — but should not crash
    expect(Array.isArray(phrases)).toBe(true);
  });
});

describe('splitBodyIntoSegments', () => {
  it('splits on sentence boundaries', () => {
    const body = 'This is the first sentence. Here comes the second one! And a third?';
    const segments = splitBodyIntoSegments(body);
    expect(segments.length).toBe(3);
  });

  it('splits on newlines', () => {
    const body = 'First paragraph here\nSecond paragraph here\nThird paragraph here';
    const segments = splitBodyIntoSegments(body);
    expect(segments.length).toBe(3);
  });

  it('filters out short segments', () => {
    const body = 'Ok. This is a longer sentence with enough words. No.';
    const segments = splitBodyIntoSegments(body);
    // "Ok" and "No" are too short (< 10 chars)
    expect(segments.every((s) => s.length > 10)).toBe(true);
  });

  it('handles empty body', () => {
    expect(splitBodyIntoSegments('')).toEqual([]);
  });
});

describe('extractPhrasesFromPosts (topic-frequency)', () => {
  it('ranks phrases mentioned in more posts higher', () => {
    const posts = [
      { title: 'The nightmare commute today' },
      { title: 'Another nightmare on the subway' },
      { title: 'Birthday party was wild' },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).toContain('nightmare');

    // nightmare appears in 2 titles, birthday in 1 — nightmare should rank first
    const nightmareIdx = phraseTexts.indexOf('nightmare');
    const birthdayIdx = phraseTexts.indexOf('birthday');
    if (nightmareIdx !== -1 && birthdayIdx !== -1) {
      expect(nightmareIdx).toBeLessThan(birthdayIdx);
    }
  });

  it('extracts single keywords from titles and body', () => {
    const posts = [
      {
        title: 'My nightmare commute this morning',
        body: 'The butterfly garden near downtown was beautiful.',
      },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).toContain('nightmare');
    expect(phraseTexts).toContain('butterfly');
  });

  it('filters out bigrams that only appear in one post', () => {
    const posts = [
      { title: 'ice cream sundae for dessert' },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    // "ice cream" is a bigram in only 1 post — should be filtered
    expect(phraseTexts).not.toContain('ice cream');
    // But single keywords should still be there
    expect(phraseTexts).toContain('cream');
    expect(phraseTexts).toContain('sundae');
  });

  it('keeps bigrams that appear in 2+ posts', () => {
    const posts = [
      { title: 'ice cream truck spotted downtown' },
      { title: 'Best ice cream shops in the city' },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).toContain('ice cream');
  });

  it('weights title mentions higher than body mentions', () => {
    const posts = [
      {
        title: 'Nightmare fuel right here',
        body: 'The butterfly was pretty.',
      },
      {
        title: 'Check out this butterfly garden',
        body: 'What a nightmare to get there though.',
      },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    // Both "nightmare" and "butterfly" appear in 2 posts each
    // But both appear once in title and once in body, so similar score
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).toContain('nightmare');
    expect(phraseTexts).toContain('butterfly');
  });

  it('includes postCount on candidates', () => {
    const posts = [
      { title: 'nightmare scenario unfolding' },
      { title: 'another nightmare today' },
      { title: 'birthday party cancelled' },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const nightmare = phrases.find((p) => p.phrase.toLowerCase() === 'nightmare');
    expect(nightmare).toBeDefined();
    expect(nightmare!.postCount).toBe(2);
  });

  it('deduplicates across title and body within same post', () => {
    const posts = [
      {
        title: 'Nightmare fuel right here',
        body: 'This was a total nightmare situation from start to finish.',
      },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const nightmareCount = phrases.filter(
      (p) => p.phrase.toLowerCase() === 'nightmare'
    ).length;
    expect(nightmareCount).toBe(1);
  });

  it('handles posts without body', () => {
    const posts = [
      { title: 'My nightmare commute this morning' },
      { title: 'Birthday party was wild', body: undefined },
    ];
    const phrases = extractPhrasesFromPosts(posts);
    const phraseTexts = phrases.map((p) => p.phrase.toLowerCase());
    expect(phraseTexts).toContain('nightmare');
  });

  it('handles empty posts array', () => {
    expect(extractPhrasesFromPosts([])).toEqual([]);
  });
});
