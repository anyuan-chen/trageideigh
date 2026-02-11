import { redis } from '@devvit/web/server';
import type { DailyPuzzles, PuzzleWithAnswer } from '../../shared/types';

const SEED_PUZZLES: [PuzzleWithAnswer, PuzzleWithAnswer, PuzzleWithAnswer] = [
  {
    round: 1,
    clue: 'Knight Mare',
    answer: 'Nightmare',
    id: 'seed-1',
    category: 'Words',
  },
  {
    round: 2,
    clue: 'I Scream',
    answer: 'Ice Cream',
    id: 'seed-2',
    category: 'Food',
  },
  {
    round: 3,
    clue: 'Berth Day',
    answer: 'Birthday',
    id: 'seed-3',
    category: 'Events',
  },
];

export async function seedPuzzlesForDate(date: string): Promise<boolean> {
  const existing = await redis.get(`puzzles:${date}`);
  if (existing) return false;

  const daily: DailyPuzzles = { date, puzzles: SEED_PUZZLES };
  await redis.set(`puzzles:${date}`, JSON.stringify(daily));
  console.log(`Seeded puzzles for ${date}`);
  return true;
}

export function getTodayDate(): string {
  return new Date().toISOString().split('T')[0];
}
