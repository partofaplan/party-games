/**
 * npm run sim -- [--players 6..16] [--games 2000] [--tell 0.35] [--saltChance 0.6] ...
 * Any BotParams key can be overridden as a flag. Target: Faithful win rate 45-55%.
 */
import { defaultConfig } from '../../engine/src/index.js';
import { DEFAULT_BOTS, simulate, type BotParams } from './sim.js';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const [lo, hi] = (flag('players') ?? '6..16').split('..').map(Number) as [number, number?];
const games = Number(flag('games') ?? 2000);
const bots: BotParams = { ...DEFAULT_BOTS };
for (const key of Object.keys(bots) as (keyof BotParams)[]) {
  const v = flag(key);
  if (v !== undefined) bots[key] = Number(v);
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(6);
console.log(`bots: ${JSON.stringify(bots)}\n`);
console.log('players  eggs  final@  recruit  double  sleepy  faithful-win  rounds  avg-pot  egg-out-R1  recruited  served  served-with-egg');
for (let n = lo; n <= (hi ?? lo); n++) {
  const c = defaultConfig(n);
  const r = simulate(n, games, bots);
  const balanced = r.faithfulWinRate >= 0.45 && r.faithfulWinRate <= 0.55 ? '✓' : '✗';
  console.log(
    `${String(n).padStart(7)}  ${String(c.badEggs).padStart(4)}  ${String(c.finalTableAt).padStart(6)}  ${String(c.recruitment).padStart(7)}  ${String(c.doubleBatch).padStart(6)}  ${String(c.quietFirstNight).padStart(6)}  ` +
      `${pct(r.faithfulWinRate)} ${balanced}     ${r.avgRounds.toFixed(1).padStart(5)}  ${String(Math.round(r.avgPot)).padStart(7)}  ` +
      `${pct(r.eggBanishedRound1Rate)}      ${pct(r.recruitRate)}  ${pct(r.servedRate)}     ${pct(r.servedWithEggRate)}`,
  );
}
