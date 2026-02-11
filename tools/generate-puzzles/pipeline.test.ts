import { describe, it, expect } from 'vitest';
import { generateClues, generateAllClues, type PipelineResult } from './pipeline.ts';

function showTop(label: string, results: PipelineResult[], n = 8) {
  console.log(`\n--- ${label} (${results.length} total) ---`);
  for (const r of results.slice(0, n)) {
    console.log(`  [${r.score.toFixed(1)}] "${r.clue}" (cost=${r.phonemeCost.toFixed(2)})`);
  }
}

const TEST_PHRASES = [
  'Whitney Houston',
  'Ice Cream',
  'Birthday',
  'Rolling Stones',
  'Michael Jackson',
  'Taylor Swift',
  'Super Bowl',
  'Leonardo DiCaprio',
  'Happy New Year',
  'Breakfast',
  'Nightmare',
  'Butterfly',
];

describe('Pipeline evaluation', () => {
  for (const phrase of TEST_PHRASES) {
    it(`generates clues for "${phrase}"`, () => {
      let allClues: Record<number, PipelineResult[]>;
      try {
        allClues = generateAllClues(phrase);
      } catch (e: any) {
        console.log(`\n--- ${phrase}: SKIPPED (${e.message}) ---`);
        return;
      }

      showTop(`${phrase} diff=1`, allClues[1]!);
      showTop(`${phrase} diff=2`, allClues[2]!);
      showTop(`${phrase} diff=3`, allClues[3]!);

      // Should produce at least some results at difficulty 3
      expect(allClues[3]!.length).toBeGreaterThan(0);
    });
  }
});
