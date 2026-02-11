import 'dotenv/config';
import { generateLlmClues } from './llm.ts';
import { generateClues } from './pipeline.ts';
import type { PipelineResult } from './pipeline.ts';

async function compare(phrase: string) {
  console.log(`=== ${phrase} ===`);
  const [algo, llm] = await Promise.all([
    Promise.resolve(generateClues(phrase, 2)),
    generateLlmClues(phrase, 2),
  ]);

  const seen = new Set<string>();
  const merged: PipelineResult[] = [];
  for (const r of [...algo, ...llm]) {
    const key = r.words.join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(r);
  }
  merged.sort((a, b) => a.score - b.score);

  console.log(`  Algo: ${algo.length} | LLM: ${llm.length}`);
  console.log('  Top 10:');
  for (const r of merged.slice(0, 10)) {
    const isAlgo = algo.some(a => a.words.join('|') === r.words.join('|'));
    const tag = isAlgo ? 'ALGO' : ' LLM';
    console.log(`    [${tag}] [${r.score.toFixed(1)}] ${r.clue}`);
  }

  const llmOnly = merged.filter(
    r => !algo.some(a => a.words.join('|') === r.words.join('|'))
  );
  if (llmOnly.length > 0) {
    console.log('  Best LLM-unique:');
    for (const r of llmOnly.slice(0, 5)) {
      console.log(`    [${r.score.toFixed(1)}] ${r.clue}`);
    }
  }
  console.log();
}

async function main() {
  await compare('Whitney Houston');
  await compare('Nightmare');
  await compare('Taylor Swift');
  await compare('Happy New Year');
  await compare('Leonardo DiCaprio');
}

main().catch(console.error);
