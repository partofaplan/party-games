/**
 * npm run sweep -- [--players 6..16] [--games 1500] [--top 4]
 * For each player count, tries every sensible mix of Killers and roles and prints the ones
 * whose Guests win rate lands closest to 50%. Use it to refresh defaultConfig() in
 * packages/engine/src/config.ts after changing rules or bot params.
 */
import type { GameConfig } from '../../engine/src/index.js';
import { DEFAULT_BOTS, simulate } from './sim.js';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const [lo, hi] = (flag('players') ?? '6..16').split('..').map(Number) as [number, number?];
const games = Number(flag('games') ?? 1500);
const top = Number(flag('top') ?? 4);
const yn = (b: boolean) => (b ? 'y' : 'n');

for (let n = lo; n <= (hi ?? lo); n++) {
  const results: { label: string; rate: number; rounds: number }[] = [];
  for (let killers = 1; killers <= 4; killers++) {
    if (killers * 3 > n) continue; // keep the Killers well short of parity
    for (const inspector of [true, false]) {
      for (const doctor of [true, false]) {
        for (const mastermind of [false, true]) {
          if (mastermind && !inspector) continue; // nothing for the Mastermind to hide from
          for (const opening of ['murder', 'quiet', 'day'] as const) {
            for (const doctorSelf of doctor ? [true, false] : [true]) {
              const config: GameConfig = { killers, inspector, doctor, mastermind, opening, doctorSelf };
              const r = simulate(n, games, DEFAULT_BOTS, config);
              const label = `killers=${killers} inspector=${yn(inspector)} doctor=${yn(doctor)}${doctor && !doctorSelf ? '(not self)' : ''} mastermind=${yn(mastermind)} opening=${opening}`;
              results.push({ label, rate: r.guestsWinRate, rounds: r.avgRounds });
            }
          }
        }
      }
    }
  }
  results.sort((a, b) => Math.abs(a.rate - 0.5) - Math.abs(b.rate - 0.5));
  console.log(`${n} players:`);
  for (const r of results.slice(0, top)) console.log(`    ${r.label.padEnd(74)} guests ${(r.rate * 100).toFixed(1)}%  nights ${r.rounds.toFixed(1)}`);
}
