import { Hono } from 'hono';
import { redis, reddit, context, scheduler } from '@devvit/web/server';
import type { ScheduledJob } from '@devvit/web/server';
import { checkAnswer } from '../../shared/validation';
import { getTodayDate } from '../core/puzzles';
import { getTheme } from '../core/themes';
import { createPost } from '../core/post';
import type {
  DailyPuzzles,
  GameInitResponse,
  GameCheckResponse,
  GameCompleteResponse,
  GameResultsResponse,
  PlayerResults,
  RoundResult,
  Difficulty,
} from '../../shared/types';

type ErrorResponse = { status: 'error'; message: string };

export const api = new Hono();

// GET /api/theme — lightweight theme for splash screen
api.get('/theme', async (c) => {
  try {
    const dynamicColor = await redis.get('theme_color');
    const theme = getTheme(context.subredditName ?? 'unknown', dynamicColor);
    return c.json(theme);
  } catch {
    return c.json({ primaryColor: '#d93900' });
  }
});

async function getPercentile(date: string, userId: string): Promise<number> {
  const totalPlayers = await redis.zCard(`times:${date}`);
  if (totalPlayers <= 1) return 100;

  const rank = await redis.zRank(`times:${date}`, userId);
  if (rank === undefined || rank === null) return 0;

  return Math.round(((totalPlayers - 1 - rank) / (totalPlayers - 1)) * 100);
}

// GET /api/game/init
api.get('/game/init', async (c) => {
  try {
    const date = getTodayDate();
    const [puzzlesJson, username, dynamicColor] = await Promise.all([
      redis.get(`puzzles:${date}`),
      reddit.getCurrentUsername(),
      redis.get('theme_color'),
    ]);

    if (!puzzlesJson) {
      return c.json<ErrorResponse>(
        { status: 'error', message: 'No puzzles available for today' },
        404
      );
    }

    const dailyPuzzles: DailyPuzzles = JSON.parse(puzzlesJson);
    const userId = username ?? 'anonymous';
    const resultsJson = await redis.get(`results:${date}:${userId}`);
    const alreadyPlayed = !!resultsJson;

    const theme = getTheme(context.subredditName ?? 'unknown', dynamicColor);

    // Build fallback hints (first letter + underscores) if Gemini hints missing
    const hints = dailyPuzzles.puzzles.map((p) => {
      if (p.hint) return p.hint;
      const words = p.answer.split(/\s+/);
      return words.map(w => `${w[0]?.toUpperCase()}${'_'.repeat(w.length - 1)}`).join(' ');
    }) as [string, string, string];

    const response: GameInitResponse = {
      type: 'game_init',
      puzzles: dailyPuzzles.puzzles.map(({ round, clue, category, postUrl }) => ({
        round,
        clue,
        category,
        postUrl,
      })) as [any, any, any],
      answers: dailyPuzzles.puzzles.map((p) => p.answer) as [string, string, string],
      hints,
      alreadyPlayed,
      theme,
    };

    if (alreadyPlayed && resultsJson) {
      response.previousResults = JSON.parse(resultsJson);
      response.percentile = await getPercentile(date, userId);
    }

    return c.json(response);
  } catch (error) {
    console.error('Game init error:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Failed to initialize game' },
      500
    );
  }
});

// POST /api/game/check
api.post('/game/check', async (c) => {
  try {
    const date = getTodayDate();
    const { round, answer } = await c.req.json<{
      round: Difficulty;
      answer: string;
    }>();

    const puzzlesJson = await redis.get(`puzzles:${date}`);
    if (!puzzlesJson) {
      return c.json<ErrorResponse>(
        { status: 'error', message: 'No puzzles available' },
        404
      );
    }

    const dailyPuzzles: DailyPuzzles = JSON.parse(puzzlesJson);
    const puzzle = dailyPuzzles.puzzles[round - 1];
    if (!puzzle) {
      return c.json<ErrorResponse>(
        { status: 'error', message: 'Invalid round' },
        400
      );
    }

    const result = checkAnswer(answer, puzzle.answer);

    return c.json<GameCheckResponse>({
      type: 'game_check',
      correct: result.correct,
      answer: puzzle.answer,
    });
  } catch (error) {
    console.error('Game check error:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Failed to check answer' },
      500
    );
  }
});

// POST /api/game/complete
api.post('/game/complete', async (c) => {
  try {
    const date = getTodayDate();
    const username = await reddit.getCurrentUsername();
    const userId = username ?? 'anonymous';

    const { rounds, totalTimeMs, penaltyMs } = await c.req.json<{
      rounds: RoundResult[];
      totalTimeMs: number;
      penaltyMs?: number;
    }>();

    const penalty = penaltyMs ?? 0;

    // If already played, return existing results
    const existing = await redis.get(`results:${date}:${userId}`);
    if (existing) {
      const prev: PlayerResults = JSON.parse(existing);
      const percentile = await getPercentile(date, userId);
      return c.json<GameCompleteResponse>({
        type: 'game_complete',
        totalTimeMs: prev.totalTimeMs,
        percentile,
        results: prev,
      });
    }

    const results: PlayerResults = {
      date,
      userId,
      rounds,
      totalTimeMs,
      penaltyMs: penalty,
      completedAt: Date.now(),
    };

    // Leaderboard score includes penalty
    const scoreTimeMs = totalTimeMs + penalty;

    await Promise.all([
      redis.set(`results:${date}:${userId}`, JSON.stringify(results)),
      redis.zAdd(`times:${date}`, { member: userId, score: scoreTimeMs }),
    ]);

    const percentile = await getPercentile(date, userId);

    return c.json<GameCompleteResponse>({
      type: 'game_complete',
      totalTimeMs,
      percentile,
      results,
    });
  } catch (error) {
    console.error('Game complete error:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Failed to save results' },
      500
    );
  }
});

// POST /api/game/reset — clear current user's results for today
api.post('/game/reset', async (c) => {
  try {
    const date = getTodayDate();
    const username = await reddit.getCurrentUsername();
    const userId = username ?? 'anonymous';

    await Promise.all([
      redis.del(`results:${date}:${userId}`),
      redis.zRem(`times:${date}`, [userId]),
    ]);

    return c.json({ status: 'ok', message: `Reset results for ${userId} on ${date}` });
  } catch (error) {
    console.error('Game reset error:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Failed to reset' },
      500
    );
  }
});

// POST /api/post/create — create a new post in the current subreddit
api.post('/post/create', async (c) => {
  try {
    const post = await createPost();
    return c.json({ status: 'ok', postId: post.id });
  } catch (error) {
    console.error('Post create error:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Failed to create post' },
      500
    );
  }
});

// POST /api/admin/seed — seed puzzles directly into Redis (for demo/testing)
api.post('/admin/seed', async (c) => {
  try {
    const { date, puzzles, themeColor } = await c.req.json<{
      date: string;
      puzzles: Array<{ round: number; clue: string; answer: string; id: string; category?: string }>;
      themeColor?: string;
    }>();

    if (!date || !puzzles || puzzles.length !== 3) {
      return c.json<ErrorResponse>({ status: 'error', message: 'Need date and 3 puzzles' }, 400);
    }

    const daily: DailyPuzzles = { date, puzzles: puzzles as any };
    await redis.set(`puzzles:${date}`, JSON.stringify(daily));

    if (themeColor) {
      await redis.set('theme_color', themeColor);
    }

    console.log(`Admin seeded puzzles for ${date}: ${puzzles.map(p => `${p.clue} → ${p.answer}`).join(', ')}`);
    return c.json({ status: 'ok', date, puzzles: puzzles.length, themeColor });
  } catch (error) {
    console.error('Admin seed error:', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Failed to seed' }, 500);
  }
});

// POST /api/admin/generate-hints — trigger hint generation (today + backfill)
// Body: { days?: number, force?: boolean } — how many past days to backfill, force regenerates existing hints
api.post('/admin/generate-hints', async (c) => {
  try {
    const body = await c.req.json<{ days?: number; force?: boolean }>().catch(() => ({}));
    const days = body.days ?? 30;
    const force = body.force ?? false;

    // Build list of dates to check (today + past N days)
    const dates: string[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      dates.push(dateStr);
    }

    // Check which dates have puzzles needing hints
    const needHints: string[] = [];
    for (const date of dates) {
      const json = await redis.get(`puzzles:${date}`);
      if (json) {
        const daily = JSON.parse(json);
        const hasHints = daily.puzzles?.every((p: any) => p.hint);
        if (!hasHints || force) {
          // Clear existing hints if force regenerating
          if (force && hasHints) {
            for (const p of daily.puzzles) p.hint = undefined;
            await redis.set(`puzzles:${date}`, JSON.stringify(daily));
          }
          needHints.push(date);
        }
      }
    }

    if (needHints.length === 0) {
      return c.json({ status: 'ok', message: 'All puzzles already have hints', dates: [] });
    }

    // Queue up: first date goes to hint_backfill_next, rest to queue
    const [first, ...rest] = needHints;
    await redis.set('hint_backfill_next', first);
    if (rest.length > 0) {
      await redis.set('hint_backfill_queue', JSON.stringify(rest));
    }

    const job: ScheduledJob = {
      id: `backfill-hints-${Date.now()}`,
      name: 'generate-hints',
      runAt: new Date(),
    };
    await scheduler.runJob(job);

    return c.json({
      status: 'ok',
      message: `Scheduled hint generation for ${needHints.length} dates`,
      dates: needHints,
    });
  } catch (error) {
    console.error('Generate hints error:', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Failed to trigger hints' }, 500);
  }
});

// GET /api/game/results
api.get('/game/results', async (c) => {
  try {
    const date = getTodayDate();
    const username = await reddit.getCurrentUsername();
    const userId = username ?? 'anonymous';

    const resultsJson = await redis.get(`results:${date}:${userId}`);
    if (!resultsJson) {
      return c.json<ErrorResponse>(
        { status: 'error', message: 'No results found' },
        404
      );
    }

    const results: PlayerResults = JSON.parse(resultsJson);
    const percentile = await getPercentile(date, userId);

    return c.json<GameResultsResponse>({
      type: 'game_results',
      results,
      percentile,
    });
  } catch (error) {
    console.error('Game results error:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Failed to get results' },
      500
    );
  }
});
