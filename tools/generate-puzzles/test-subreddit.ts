import { generateFromPosts } from './generate.ts';
import { extractPhrasesFromPosts } from './extract.ts';

async function main() {
  const sub = process.argv[2] || 'leagueoflegends';
  const res = await fetch(`https://www.reddit.com/r/${sub}/top.json?t=day&limit=50`, {
    headers: { 'User-Agent': 'trageideigh-test/1.0' },
  });
  const data = await res.json();
  const posts = data.data.children.map((c: any) => ({
    title: c.data.title,
    body: c.data.selftext || undefined,
    score: c.data.score,
  }));

  console.log(`=== Top 15 posts from r/${sub} (with scores) ===`);
  for (const p of posts.slice(0, 15)) {
    console.log(`  [${p.score}] ${p.title.slice(0, 90)}`);
  }

  console.log('\n=== Extracted phrases (top 20) ===');
  const phrases = extractPhrasesFromPosts(posts);
  for (const p of phrases.slice(0, 20)) {
    console.log(`  [posts:${p.postCount ?? '?'}] ${p.phrase} (${p.phonemeCount} ph, ${p.source})`);
  }

  console.log('\n=== Generated puzzles ===');
  const result = generateFromPosts(posts);
  if (result) {
    console.log(`Easy:   "${result.easy.clue}" -> ${result.easy.answer} (score: ${result.easy.score.toFixed(1)})`);
    console.log(`Medium: "${result.medium.clue}" -> ${result.medium.answer} (score: ${result.medium.score.toFixed(1)})`);
    console.log(`Hard:   "${result.hard.clue}" -> ${result.hard.answer} (score: ${result.hard.score.toFixed(1)})`);
  } else {
    console.log('No puzzles generated');
  }
}

main().catch(console.error);
