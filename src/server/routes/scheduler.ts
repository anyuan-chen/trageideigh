import { Hono } from 'hono';
import type { TaskRequest, TaskResponse } from '@devvit/web/server';
import { redis, reddit, context, settings, scheduler } from '@devvit/web/server';
import type { ScheduledJob } from '@devvit/web/server';
import { getTodayDate } from '../core/puzzles';
import { extractTopics, generateCmuCandidates, selectFromCmuCandidates, pickBestThreeByScore } from '../../../tools/generate-puzzles/topics';
import type { CmuCandidate } from '../../../tools/generate-puzzles/topics';
import type { DailyPuzzles, PuzzleWithAnswer } from '../../shared/types';

const GEMINI_MODEL = 'gemini-2.5-flash';
const HINT_MODEL = 'gemini-3-flash-preview';

const HINT_PROMPT = `You are generating hints for a word puzzle game. Each answer is a topic being discussed on a specific subreddit. Use Google Search to look up what each answer is in the context of that subreddit, then write a short crossword-style hint (4-8 words) that helps identify it without giving it away.

Do NOT include the answer or any part of the answer in the hint.
Reply with JSON: {"hints":["hint1","hint2","hint3"]}`;

/** Call Gemini with Google Search grounding for hint generation. */
async function callGeminiForHints(
  userPrompt: string,
  apiKey: string,
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${HINT_MODEL}:generateContent?key=${apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: HINT_PROMPT }] },
      contents: [{ parts: [{ text: userPrompt }] }],
      tools: [{ google_search: {} }],
      generationConfig: { temperature: 0.5 },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API error ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  // With grounding, text may be spread across multiple parts
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p: any) => p.text ?? '').join('');
}

export const schedulerRoutes = new Hono();

/** Convert 3 picked puzzles into the DailyPuzzles format stored in Redis. */
function toDailyPuzzles(
  date: string,
  picks: { answer: string; clue: string; postUrl?: string }[],
): DailyPuzzles {
  const puzzles = picks.map((p, i) => ({
    round: (i + 1) as 1 | 2 | 3,
    clue: p.clue,
    answer: p.answer,
    id: `${date}-${i + 1}`,
    category: undefined,
    postUrl: p.postUrl,
  })) as [PuzzleWithAnswer, PuzzleWithAnswer, PuzzleWithAnswer];

  return { date, puzzles };
}

/** Load previously used answers from Redis to avoid repeats. */
async function getUsedAnswers(): Promise<Set<string>> {
  const members = await redis.zRange('used_words', 0, -1);
  return new Set(members.map((m) => m.member.toLowerCase()));
}

/** Record new answers as used. */
async function markAnswersUsed(puzzles: DailyPuzzles): Promise<void> {
  const now = Date.now();
  const entries = puzzles.puzzles.map((p) => ({
    member: p.answer.toLowerCase(),
    score: now,
  }));
  await redis.zAdd('used_words', ...entries);
}

function getSubredditName(): { rawName: string; baseName: string } | null {
  const TEST_SUFFIXES = ['_tragedeightest', '_trageideightest', '_tdh'];
  const rawName = context.subredditName;
  if (!rawName) return null;
  const matchedSuffix = TEST_SUFFIXES.find((s) => rawName.endsWith(s));
  const baseName = matchedSuffix ? rawName.slice(0, -matchedSuffix.length) : rawName;
  return { rawName, baseName };
}

/**
 * Job 1 (cron): Fetch posts from Reddit, store in Redis, schedule Job 2.
 * No Gemini calls — just Reddit API + Redis. Fast.
 */
schedulerRoutes.post('/daily-puzzles', async (c) => {
  try {
    const _input = await c.req.json<TaskRequest>();
    const date = getTodayDate();
    const sub = getSubredditName();

    if (!sub) {
      console.log(`[Job 1] No subreddit context — keeping existing puzzles`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    const geminiApiKey = await settings.get('geminiApiKey') as string | undefined;
    console.log(`[Job 1] Starting for r/${sub.baseName}, API key: ${geminiApiKey ? 'present' : 'NOT SET'}`);

    // Fetch posts
    const posts = await reddit.getTopPosts({
      subredditName: sub.baseName,
      timeframe: 'day',
      limit: 50,
      pageSize: 50,
    }).all();
    console.log(`[Job 1] Fetched ${posts.length} posts from r/${sub.baseName}`);

    if (posts.length === 0 || !geminiApiKey) {
      console.log(`[Job 1] No posts or API key — keeping existing puzzles`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    // Store top 10 posts in Redis for Job 2
    const postContent = posts.slice(0, 10).map((p) => ({
      title: p.title,
      score: p.score,
      url: `https://reddit.com${p.permalink}`,
    }));
    await redis.set(`pending_posts:${date}`, JSON.stringify(postContent));

    // Schedule Job 2: extract topics
    const job: ScheduledJob = {
      id: `extract-topics-${date}`,
      name: 'extract-topics',
      runAt: new Date(),
    };
    await scheduler.runJob(job);
    console.log(`[Job 1] Stored ${postContent.length} posts, scheduled Job 2`);

    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (error) {
    console.log(`[Job 1] Error: ${error} — keeping existing puzzles`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  }
});

/**
 * Job 2: Extract topics from stored posts via Gemini (Call 1).
 */
schedulerRoutes.post('/extract-topics', async (c) => {
  try {
    const _input = await c.req.json<TaskRequest>();
    const date = getTodayDate();

    const postsJson = await redis.get(`pending_posts:${date}`);
    if (!postsJson) {
      console.log(`[Job 2] No pending posts for ${date}`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    const geminiApiKey = await settings.get('geminiApiKey') as string | undefined;
    if (!geminiApiKey) {
      console.log(`[Job 2] No API key, skipping`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    const postContent = JSON.parse(postsJson) as { title: string; score: number; url?: string }[];
    console.log(`[Job 2] Extracting topics from ${postContent.length} posts`);

    const { topics, color } = await extractTopics(postContent, geminiApiKey);
    console.log(`[Job 2] Extracted ${topics.length} topics, color: ${color}`);

    if (topics.length === 0) {
      console.log(`[Job 2] No topics — keeping existing puzzles`);
      await redis.del(`pending_posts:${date}`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    // Store topics + post data (with URLs) for Job 3
    const posts = postContent.map((p) => ({ title: p.title, url: p.url }));
    await redis.set(`pending_topics:${date}`, JSON.stringify({ topics, color, posts }));
    await redis.del(`pending_posts:${date}`);

    // Schedule Job 3: CMU generation + LLM selection
    const job: ScheduledJob = {
      id: `generate-clues-${date}`,
      name: 'generate-clues',
      runAt: new Date(),
    };
    await scheduler.runJob(job);
    console.log(`[Job 2] Stored ${topics.length} topics, scheduled Job 3`);

    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (error) {
    console.log(`[Job 2] Error: ${error}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  }
});

/**
 * Job 3: Run CMU phoneme pipeline on topics (fast, no API calls).
 * Stores candidates in Redis, then schedules Job 4 for LLM selection.
 */
schedulerRoutes.post('/generate-clues', async (c) => {
  try {
    const _input = await c.req.json<TaskRequest>();
    const date = getTodayDate();

    const pendingJson = await redis.get(`pending_topics:${date}`);
    if (!pendingJson) {
      console.log(`[Job 3] No pending topics for ${date}`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    const { topics: allTopics, color, posts } = JSON.parse(pendingJson) as {
      topics: string[];
      color?: string;
      posts?: { title: string; url?: string }[];
    };
    console.log(`[Job 3] Running CMU pipeline on ${allTopics.length} topics`);

    const candidates = generateCmuCandidates(allTopics);
    console.log(`[Job 3] ${candidates.length} topics have CMU clue candidates`);

    if (candidates.length < 3) {
      console.log(`[Job 3] Not enough candidates (${candidates.length}) — keeping existing puzzles`);
      await redis.del(`pending_topics:${date}`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    // Store candidates + posts for Job 4
    await redis.set(`pending_candidates:${date}`, JSON.stringify({ candidates, color, posts }));
    await redis.del(`pending_topics:${date}`);

    // Schedule Job 4: LLM selection (gets its own fresh 30s timeout)
    const job: ScheduledJob = {
      id: `select-puzzles-${date}`,
      name: 'select-puzzles',
      runAt: new Date(),
    };
    await scheduler.runJob(job);
    console.log(`[Job 3] Stored ${candidates.length} candidates, scheduled Job 4`);

    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (error) {
    console.log(`[Job 3] Error: ${error}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  }
});

/**
 * Job 4: LLM picks best 3 puzzles from CMU candidates (Call 2).
 * Gets its own fresh 30s timeout so Gemini has the full window.
 * Falls back to algorithmic scoring if LLM times out.
 */
schedulerRoutes.post('/select-puzzles', async (c) => {
  try {
    const _input = await c.req.json<TaskRequest>();
    const date = getTodayDate();

    const pendingJson = await redis.get(`pending_candidates:${date}`);
    if (!pendingJson) {
      console.log(`[Job 4] No pending candidates for ${date}`);
      return c.json<TaskResponse>({ status: 'ok' }, 200);
    }

    const { candidates, color, posts } = JSON.parse(pendingJson) as {
      candidates: CmuCandidate[];
      color?: string;
      posts?: { title: string; url?: string }[];
    };
    const sub = getSubredditName();
    console.log(`[Job 4] Selecting from ${candidates.length} candidates`);

    // Try LLM selection (Call 2)
    let picks: { answer: string; clue: string }[] | null = null;
    const geminiApiKey = await settings.get('geminiApiKey') as string | undefined;
    if (geminiApiKey) {
      try {
        picks = await selectFromCmuCandidates(candidates, geminiApiKey, sub?.baseName);
      } catch (error) {
        console.log(`[Job 4] LLM selection failed: ${error} — using algorithmic fallback`);
      }
    }

    // Fallback: algorithmic top-3
    if (!picks || picks.length < 3) {
      console.log(`[Job 4] Using algorithmic scoring fallback`);
      picks = pickBestThreeByScore(candidates);
    }

    if (picks.length >= 3) {
      // Match each answer to the best post (case-insensitive substring match on title)
      if (posts && posts.length > 0) {
        for (const pick of picks) {
          const answerLower = pick.answer.toLowerCase();
          const match = posts.find((p) => p.title.toLowerCase().includes(answerLower));
          if (match?.url) {
            (pick as any).postUrl = match.url;
          }
        }
      }
      const daily = toDailyPuzzles(date, picks);
      await redis.set(`puzzles:${date}`, JSON.stringify(daily));
      await markAnswersUsed(daily);
      if (color) {
        await redis.set('theme_color', color);
      }
      console.log(
        `[Job 4] Puzzles: ` +
        picks.map((p, i) => `${i + 1}. "${p.clue}" (${p.answer})`).join(', ')
      );

      // Schedule Job 5: generate hints
      const hintJob: ScheduledJob = {
        id: `generate-hints-${date}`,
        name: 'generate-hints',
        runAt: new Date(),
      };
      await scheduler.runJob(hintJob);
      console.log(`[Job 4] Scheduled Job 5 (hints)`);
    } else {
      console.log(`[Job 4] Not enough valid puzzles — keeping existing`);
    }

    // Clean up
    await redis.del(`pending_candidates:${date}`);

    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (error) {
    console.log(`[Job 4] Error: ${error}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  }
});

/**
 * Generate hints for a single date's puzzles.
 * Returns true if hints were generated, false if skipped.
 */
async function generateHintsForDate(date: string, geminiApiKey: string | undefined, subredditName?: string): Promise<boolean> {
  const puzzlesJson = await redis.get(`puzzles:${date}`);
  if (!puzzlesJson) {
    console.log(`[Job 5] No puzzles for ${date}`);
    return false;
  }

  const daily: DailyPuzzles = JSON.parse(puzzlesJson);

  // Skip if hints already exist
  if (daily.puzzles.every(p => p.hint)) {
    console.log(`[Job 5] Hints already exist for ${date}`);
    return false;
  }

  if (!geminiApiKey) {
    // Fallback: first-letter + underscore hints
    for (const puzzle of daily.puzzles) {
      if (!puzzle.hint) {
        const words = puzzle.answer.split(/\s+/);
        puzzle.hint = words.map(w => `${w[0]?.toUpperCase()}${'_'.repeat(w.length - 1)}`).join(' ');
      }
    }
    await redis.set(`puzzles:${date}`, JSON.stringify(daily));
    console.log(`[Job 5] Fallback hints saved for ${date}`);
    return true;
  }

  const answers = daily.puzzles.map((p, i) => `${i + 1}. ${p.answer}`).join('\n');
  const subContext = subredditName ? `These answers are from the r/${subredditName} subreddit community. Hints must be relevant to that community.\n\n` : '';
  const userPrompt = `${subContext}Generate a hint for each of these 3 answers:\n\n${answers}`;

  console.log(`[Job 5] Generating hints for ${date}: ${daily.puzzles.map(p => p.answer).join(', ')}`);
  const content = await callGeminiForHints(userPrompt, geminiApiKey);
  console.log(`[Job 5] Response: ${content.slice(0, 300)}`);

  // Parse hints
  let cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) cleaned = match[0];
  const parsed = JSON.parse(cleaned);

  if (Array.isArray(parsed.hints) && parsed.hints.length >= 3) {
    for (let i = 0; i < 3; i++) {
      daily.puzzles[i].hint = String(parsed.hints[i]).trim();
    }
    await redis.set(`puzzles:${date}`, JSON.stringify(daily));
    console.log(`[Job 5] Hints saved for ${date}: ${parsed.hints.map((h: string) => `"${h}"`).join(', ')}`);
    return true;
  } else {
    console.log(`[Job 5] Invalid hint response for ${date}`);
    return false;
  }
}

/**
 * Job 5: Generate descriptive hints for puzzles via Gemini.
 * Checks the backfill queue first (for previous days), then defaults to today.
 * If more dates remain in the queue, re-schedules itself.
 */
schedulerRoutes.post('/generate-hints', async (c) => {
  try {
    const _input = await c.req.json<TaskRequest>();
    const geminiApiKey = await settings.get('geminiApiKey') as string | undefined;

    // Check backfill queue first
    const queuedDate = await redis.get('hint_backfill_next');
    let date: string;

    if (queuedDate) {
      date = queuedDate;
      await redis.del('hint_backfill_next');
      console.log(`[Job 5] Processing backfill date: ${date}`);
    } else {
      date = getTodayDate();
    }

    const sub = getSubredditName();
    await generateHintsForDate(date, geminiApiKey, sub?.baseName);

    // Check if more dates in queue
    const remainingJson = await redis.get('hint_backfill_queue');
    if (remainingJson) {
      const remaining: string[] = JSON.parse(remainingJson);
      if (remaining.length > 0) {
        const next = remaining.shift()!;
        await redis.set('hint_backfill_next', next);
        if (remaining.length > 0) {
          await redis.set('hint_backfill_queue', JSON.stringify(remaining));
        } else {
          await redis.del('hint_backfill_queue');
        }
        // Chain to self for next date
        const job: ScheduledJob = {
          id: `backfill-hints-${next}`,
          name: 'generate-hints',
          runAt: new Date(),
        };
        await scheduler.runJob(job);
        console.log(`[Job 5] Chaining to next backfill date: ${next} (${remaining.length} remaining)`);
      }
    }

    return c.json<TaskResponse>({ status: 'ok' }, 200);
  } catch (error) {
    console.log(`[Job 5] Error: ${error}`);
    return c.json<TaskResponse>({ status: 'ok' }, 200);
  }
});
