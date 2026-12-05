/**
 * npm run sweep -- [--players 6..16] [--games 1500]
 * For each player count, tries every sensible (badEggs, finalTableAt, recruitment, doubleBatch) combo and
 * prints the ones whose Faithful win rate lands closest to 50%. Use it to refresh
 * defaultConfig() in packages/engine/src/config.ts after changing rules or bot params.
 */
import { DEFAULT_BOTS, simulate } from './sim.js';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const [lo, hi] = (flag('players') ?? '6..16').split('..').map(Number) as [number, number?];
const games = Number(flag('games') ?? 1500);
const top = Number(flag('top') ?? 3);

for (let n = lo; n <= (hi ?? lo); n++) {
  const rows: string[] = [];
  const results: { label: string; rate: number; rounds: number }[] = [];
  for (let badEggs = 1; badEggs <= 4; badEggs++) {
    if (badEggs * 3 > n) continue; // keep eggs well short of parity
    for (let finalTableAt = 2; finalTableAt <= 6 && finalTableAt < n - 1; finalTableAt++) {
      for (const recruitment of [false, true]) {
        for (const doubleBatch of [false, true]) {
          const r = simulate(n, games, DEFAULT_BOTS, { badEggs, finalTableAt, recruitment, doubleBatch });
          const label = `eggs=${badEggs} final@${finalTableAt} recruit=${recruitment ? 'y' : 'n'} double=${doubleBatch ? 'y' : 'n'}`;
          results.push({ label, rate: r.faithfulWinRate, rounds: r.avgRounds });
        }
      }
    }
  }
  results.sort((a, b) => Math.abs(a.rate - 0.5) - Math.abs(b.rate - 0.5));
  for (const r of results.slice(0, top)) rows.push(`    ${r.label.padEnd(36)} faithful ${(r.rate * 100).toFixed(1)}%  rounds ${r.rounds.toFixed(1)}`);
  console.log(`${n} players:\n${rows.join('\n')}`);
}
