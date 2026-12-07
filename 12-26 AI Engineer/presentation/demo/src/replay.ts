/**
 * Play the last agents run back, at the speed it happened, under a banner that says it is a
 * replay. For a stage with no network. Never present it as a live run.
 *
 *   npm run replay                 the last agents run
 *   npm run replay -- --fast       gaps capped at half a second
 *   npm run replay -- <run dir>    another run
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { cfg } from './config.ts';
import { bold, box, red, yellow } from './console.ts';
import { W } from './screen.ts';

const argv = process.argv.slice(2);
const fast = argv.includes('--fast');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function latest(): string | undefined {
  if (!existsSync(cfg.runsDir)) return undefined;
  const dirs = readdirSync(cfg.runsDir).filter((d) => d.endsWith('-agents') && existsSync(path.join(cfg.runsDir, d, 'transcript.jsonl'))).sort();
  return dirs.length ? path.join(cfg.runsDir, dirs[dirs.length - 1]) : undefined;
}

async function main(): Promise<void> {
  const given = argv.find((a) => !a.startsWith('--'));
  const dir = given ? path.resolve(given) : latest();
  if (!dir) {
    console.log(red('No recorded agents run in runs/.'));
    process.exit(1);
  }
  const lines = readFileSync(path.join(dir, 'transcript.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { t: number; s: string });
  const banner = (note: string) => console.log(`${box([bold(yellow(`REPLAY of a recorded run (${path.basename(dir)}). Not live.`)), note], { title: 'replay', edge: yellow, width: W }).join('\n')}\n`);
  banner(`${fast ? 'Played back with pauses shortened.' : 'Played back at the speed it happened.'} The live command is npm run agents.`);
  let last = 0;
  for (const { t, s } of lines) {
    const gap = Math.min(t - last, fast ? 500 : 2500);
    if (gap > 0) await sleep(gap);
    last = t;
    console.log(s);
  }
  banner('End of the replay.');
}

main();
