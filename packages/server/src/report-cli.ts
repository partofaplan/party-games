/**
 * npm run report                 every recording in ./recordings
 * npm run report -- --last 3     only the three most recent files
 * npm run report -- path/to/file.jsonl [more files]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { oldRulesGames, parseRecording, renderGame, renderOverall, summarize, type GameSummary } from './report.js';

const args = process.argv.slice(2);
const lastAt = args.indexOf('--last');
const last = lastAt >= 0 ? Number(args[lastAt + 1]) : null;
const named = args.filter((a, i) => !a.startsWith('--') && (lastAt < 0 || i !== lastAt + 1));
const dir = process.env.RECORDINGS && process.env.RECORDINGS !== 'off' ? process.env.RECORDINGS : fileURLToPath(new URL('../../../recordings', import.meta.url));

let files = named;
if (files.length === 0) {
  files = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.jsonl'))
        .sort()
        .map((f) => join(dir, f))
    : [];
  if (last) files = files.slice(-last);
}
if (files.length === 0) {
  console.log(`No recordings found in ${dir}. Play a game first: npm run dev, then open /host.`);
  process.exit(0);
}

const all: GameSummary[] = [];
let skipped = 0;
for (const file of files) {
  const events = parseRecording(readFileSync(file, 'utf8'));
  skipped += oldRulesGames(events);
  const games = summarize(events);
  games.forEach((game, i) => {
    all.push(game);
    console.log(renderGame(game, `${basename(file)}${games.length > 1 ? ` · game ${i + 1}` : ''}`));
    console.log();
  });
}
if (skipped) console.log(`Left out ${skipped} game(s) recorded under the old rules (searches and a prize).\n`);
console.log(renderOverall(all));
