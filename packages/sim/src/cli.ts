/**
 * npm run sim -- [--players 6..16] [--games 4000] [--tell 0.3] [--claim 0.85] ...
 * Any BotParams key can be overridden as a flag. Target: Guests win 45-55% of games.
 */
import { defaultConfig } from '../../engine/src/index.js';
import { DEFAULT_BOTS, simulate, type BotParams } from './sim.js';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const [lo, hi] = (flag('players') ?? '6..16').split('..').map(Number) as [number, number?];
const games = Number(flag('games') ?? 4000);
const bots: BotParams = { ...DEFAULT_BOTS };
for (const key of Object.keys(bots) as (keyof BotParams)[]) {
  const v = flag(key);
  if (v !== undefined) bots[key] = Number(v);
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);
const yn = (b: boolean) => (b ? 'yes' : ' no');
console.log(`bots: ${JSON.stringify(bots)}\n`);
console.log('players  killers  inspector  doctor  mastermind  opening  guests-win  nights  killer-out-day-1  saves  found  inspector-murdered  misfires');
for (let n = lo; n <= (hi ?? lo); n++) {
  const c = defaultConfig(n);
  const r = simulate(n, games, bots);
  const balanced = r.guestsWinRate >= 0.45 && r.guestsWinRate <= 0.55 ? '✓' : '✗';
  console.log(
    `${String(n).padStart(7)}  ${String(c.killers).padStart(7)}  ${yn(c.inspector).padStart(9)}  ${yn(c.doctor).padStart(6)}  ${yn(c.mastermind).padStart(10)}  ${c.opening.padStart(7)}  ` +
      `${pct(r.guestsWinRate)} ${balanced}    ${r.avgRounds.toFixed(1).padStart(6)}  ${pct(r.killerOutDay1Rate).padStart(16)}  ${r.savesPerGame.toFixed(2).padStart(5)}  ${r.foundPerGame.toFixed(2).padStart(5)}  ` +
      `${pct(r.inspectorMurderedRate).padStart(18)}  ${r.misfiresPerGame.toFixed(2).padStart(8)}`,
  );
}
