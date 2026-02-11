import { Hono } from 'hono';
import type { OnAppInstallRequest, OnAppUpgradeRequest, TriggerResponse } from '@devvit/web/shared';
import { context, scheduler, redis } from '@devvit/web/server';
import type { ScheduledJob } from '@devvit/web/server';
import { createPost } from '../core/post';
import { getTodayDate } from '../core/puzzles';
import type { DailyPuzzles, PuzzleWithAnswer } from '../../shared/types';

/** Pre-generated puzzles for demo subreddits (keyed by base subreddit name). */
const DEMO_PUZZLES: Record<string, { puzzles: [PuzzleWithAnswer, PuzzleWithAnswer, PuzzleWithAnswer]; color: string }> = {
  nba: {
    color: '#F58426',
    puzzles: [
      { round: 1, clue: 'Car Why Lens Nerd', answer: 'Kawhi Leonard', id: '', category: undefined, hint: 'Clippers star known for giant hands' },
      { round: 2, clue: 'Coup Birth Lack', answer: 'Cooper Flagg', id: '', category: undefined, hint: 'Top 2025 NBA draft pick from Duke' },
      { round: 3, clue: 'Lay Branch Aims', answer: 'LeBron James', id: '', category: undefined, hint: 'All-time NBA scoring leader' },
    ],
  },
  leagueoflegends: {
    color: '#C8AA6E',
    puzzles: [
      { round: 1, clue: 'Kay Drill', answer: 'Caedrel', id: '', category: undefined, hint: 'Popular LoL caster and streamer' },
      { round: 2, clue: 'Time And Deal', answer: 'Diamond Tier', id: '', category: undefined, hint: 'Ranked level above Platinum' },
      { round: 3, clue: 'Car Mean Core', answer: 'Karmine Corp', id: '', category: undefined, hint: 'French esports org in LEC' },
    ],
  },
  lanadelrey: {
    color: '#C11B17',
    puzzles: [
      { round: 1, clue: 'Four Bees', answer: 'Forbes', id: '', category: undefined, hint: 'Business magazine with rich lists' },
      { round: 2, clue: 'Fish Earn Wake', answer: 'Fashion Week', id: '', category: undefined, hint: 'Annual runway event in major cities' },
      { round: 3, clue: 'Real Floor Earn', answer: 'Ralph Lauren', id: '', category: undefined, hint: 'Polo shirt luxury fashion brand' },
    ],
  },
  formula1: {
    color: '#E10600',
    puzzles: [
      { round: 1, clue: 'You Key Sue Node Ah', answer: 'Yuki Tsunoda', id: '', category: undefined, hint: 'Japanese F1 driver for RB' },
      { round: 2, clue: 'May Clay Run', answer: 'McLaren', id: '', category: undefined, hint: 'Papaya-colored British F1 team' },
      { round: 3, clue: 'Circa Trap', answer: 'Circuit Map', id: '', category: undefined, hint: 'Diagram showing a race track layout' },
    ],
  },
};

export const triggers = new Hono();

triggers.post('/on-app-install', async (c) => {
  try {
    const date = getTodayDate();
    const rawName = context.subredditName ?? '';

    // Determine base subreddit name (strip test suffixes)
    const TEST_SUFFIXES = ['_tragedeightest', '_trageideightest', '_tdh'];
    const matchedSuffix = TEST_SUFFIXES.find((s) => rawName.endsWith(s));
    const baseName = matchedSuffix ? rawName.slice(0, -matchedSuffix.length) : rawName;

    // Check for pre-generated demo puzzles
    const demo = DEMO_PUZZLES[baseName];
    if (demo) {
      // Stamp IDs with today's date
      const puzzles = demo.puzzles.map((p, i) => ({ ...p, id: `${date}-${i + 1}` })) as [PuzzleWithAnswer, PuzzleWithAnswer, PuzzleWithAnswer];
      const daily: DailyPuzzles = { date, puzzles };
      await redis.set(`puzzles:${date}`, JSON.stringify(daily));
      await redis.set('theme_color', demo.color);
      console.log(`Seeded demo puzzles for r/${rawName} (base: ${baseName}): ${puzzles.map(p => `${p.clue} → ${p.answer}`).join(', ')}`);
    } else {
      // Generic seed for unknown subreddits
      const { seedPuzzlesForDate } = await import('../core/puzzles');
      await seedPuzzlesForDate(date);
    }

    // Schedule dynamic generation to replace seeds later
    const fiveSecondsFromNow = new Date(Date.now() + 5000);
    const job: ScheduledJob = {
      id: `install-generate-${date}`,
      name: 'daily-puzzles',
      runAt: fiveSecondsFromNow,
    };
    await scheduler.runJob(job);
    console.log(`Scheduled dynamic puzzle generation for ${date}`);

    const post = await createPost();
    const input = await c.req.json<OnAppInstallRequest>();

    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `Post created in ${context.subredditName} (id: ${post.id}), puzzles seeded for ${baseName} (trigger: ${input.type})`,
      },
      200
    );
  } catch (error) {
    console.error(`Error in on-app-install: ${error}`);
    return c.json<TriggerResponse>(
      { status: 'error', message: 'Failed to initialize app' },
      400
    );
  }
});

/** On upgrade: re-run dynamic puzzle generation pipeline + generate hints for existing puzzles. */
triggers.post('/on-app-upgrade', async (c) => {
  try {
    const date = getTodayDate();
    const input = await c.req.json<OnAppUpgradeRequest>();
    console.log(`[Upgrade] Triggering puzzle generation for ${date}`);

    const job: ScheduledJob = {
      id: `upgrade-generate-${date}`,
      name: 'daily-puzzles',
      runAt: new Date(Date.now() + 5000),
    };
    await scheduler.runJob(job);

    // Clear existing hints so they get regenerated with latest prompt/context
    const puzzlesJson = await redis.get(`puzzles:${date}`);
    if (puzzlesJson) {
      const daily = JSON.parse(puzzlesJson);
      for (const p of daily.puzzles) p.hint = undefined;
      await redis.set(`puzzles:${date}`, JSON.stringify(daily));
      console.log(`[Upgrade] Cleared existing hints for ${date}`);
    }

    // Generate fresh hints
    const hintJob: ScheduledJob = {
      id: `upgrade-hints-${date}`,
      name: 'generate-hints',
      runAt: new Date(Date.now() + 3000),
    };
    await scheduler.runJob(hintJob);
    console.log(`[Upgrade] Scheduled hint generation for ${date}`);

    return c.json<TriggerResponse>({ status: 'ok' }, 200);
  } catch (error) {
    console.error(`Error in on-app-upgrade: ${error}`);
    return c.json<TriggerResponse>({ status: 'ok' }, 200);
  }
});
