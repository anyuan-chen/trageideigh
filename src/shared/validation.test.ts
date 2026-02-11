import { describe, expect, it } from 'vitest';
import {
  checkAnswer,
  levenshteinDistance,
  normalizeAnswer,
  stripArticles,
} from './validation.js';

describe('normalizeAnswer', () => {
  it('converts to lowercase', () => {
    expect(normalizeAnswer('Hello World')).toBe('hello world');
  });

  it('trims whitespace', () => {
    expect(normalizeAnswer('  hello  ')).toBe('hello');
  });

  it('collapses multiple spaces', () => {
    expect(normalizeAnswer('hello   world')).toBe('hello world');
  });

  it('strips punctuation', () => {
    expect(normalizeAnswer("it's")).toBe('its');
    expect(normalizeAnswer('hello!')).toBe('hello');
    expect(normalizeAnswer('rock & roll')).toBe('rock roll');
  });

  it('handles combined transformations', () => {
    expect(normalizeAnswer('  Hello, World!  ')).toBe('hello world');
  });

  it('handles empty string', () => {
    expect(normalizeAnswer('')).toBe('');
  });
});

describe('levenshteinDistance', () => {
  it('returns 0 for identical strings', () => {
    expect(levenshteinDistance('hello', 'hello')).toBe(0);
  });

  it('handles single insertion', () => {
    expect(levenshteinDistance('helo', 'hello')).toBe(1);
  });

  it('handles single deletion', () => {
    expect(levenshteinDistance('hello', 'hell')).toBe(1);
  });

  it('handles single substitution', () => {
    expect(levenshteinDistance('hello', 'hallo')).toBe(1);
  });

  it('handles multiple edits', () => {
    expect(levenshteinDistance('kitten', 'sitting')).toBe(3);
  });

  it('handles empty vs non-empty', () => {
    expect(levenshteinDistance('', 'hello')).toBe(5);
  });

  it('handles both empty', () => {
    expect(levenshteinDistance('', '')).toBe(0);
  });

  it('handles completely different strings', () => {
    expect(levenshteinDistance('abc', 'xyz')).toBe(3);
  });
});

describe('stripArticles', () => {
  it('strips leading "the"', () => {
    expect(stripArticles('the beatles')).toBe('beatles');
  });

  it('strips leading "a"', () => {
    expect(stripArticles('a day to remember')).toBe('day to remember');
  });

  it('strips leading "an"', () => {
    expect(stripArticles('an apple')).toBe('apple');
  });

  it('leaves strings without articles unchanged', () => {
    expect(stripArticles('hello world')).toBe('hello world');
  });

  it('strips articles in the middle', () => {
    expect(stripArticles('day in the park')).toBe('day in park');
  });

  it('does not strip partial words', () => {
    expect(stripArticles('theory')).toBe('theory');
    expect(stripArticles('another')).toBe('another');
    expect(stripArticles('anthem')).toBe('anthem');
  });
});

describe('checkAnswer', () => {
  it('accepts exact match', () => {
    expect(checkAnswer('Whitney Houston', 'Whitney Houston')).toEqual({
      correct: true,
    });
  });

  it('accepts case insensitive match', () => {
    expect(checkAnswer('whitney houston', 'Whitney Houston')).toEqual({
      correct: true,
    });
  });

  it('accepts extra whitespace', () => {
    expect(checkAnswer('  whitney  houston  ', 'Whitney Houston')).toEqual({
      correct: true,
    });
  });

  it('accepts single typo', () => {
    expect(checkAnswer('Whitney Houstin', 'Whitney Houston')).toEqual({
      correct: true,
    });
  });

  it('rejects too many typos', () => {
    expect(checkAnswer('Whiney Hooston', 'Whitney Houston')).toEqual({
      correct: false,
    });
  });

  it('accepts with article stripping', () => {
    expect(checkAnswer('The Beatles', 'Beatles')).toEqual({ correct: true });
  });

  it('accepts through punctuation normalization', () => {
    expect(checkAnswer('rock n roll', "Rock 'N' Roll")).toEqual({
      correct: true,
    });
  });

  it('accepts combined article stripping and typo tolerance', () => {
    expect(checkAnswer('The Beatls', 'Beatles')).toEqual({ correct: true });
  });

  it('rejects completely wrong answer', () => {
    expect(checkAnswer('John Smith', 'Whitney Houston')).toEqual({
      correct: false,
    });
  });
});
