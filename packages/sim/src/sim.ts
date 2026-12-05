/**
 * Monte Carlo balance simulator. Bots are deliberately simple; what matters is how win
 * rates *move* as config knobs change, not the absolute numbers. Tune `BotParams` to
 * match what real playtests show (e.g. if humans read each other well, raise `tell`).
 */
import {
  alivePlayers,
  aliveBadEggs,
  apply,
  createGame,
  crewSize,
  type GameConfig,
  type GameState,
  type PlayerId,
  type Team,
} from '../../engine/src/index.js';
import { nextRandom } from '../../engine/src/rng.js';

export interface BotParams {
  /** How strongly a Bad Egg "leaks" through table talk each round (0 = perfect poker faces). */
  tell: number;
  /** Noise on each social read. */
  noise: number;
  /** Weight of a salted Pantry Run on its crew's suspicion. */
  pantryWeight: number;
  /** Chance a Bad Egg on the crew salts the bake (one salter per crew). */
  saltChance: number;
  /** How much each Faithful follows the room's consensus vs. their own read. */
  herd: number;
  /**
   * How sharply a Faithful turns suspicion into belief at the Final Table. About 0.3 is
   * well calibrated for the default tell and noise; higher means overconfident bakers.
   */
  conviction: number;
  /** A Faithful votes "Serve the Cake" once they are this sure every Bad Egg is gone. */
  serveConfidence: number;
  /** Chance an offered Faithful accepts recruitment. */
  acceptRecruit: number;
  /** Chance someone claims the Golden Whisk after a good bake. */
  shieldChance: number;
  /** 1 = Bad Eggs use Double Batch the first night it is offered; 0 = they never do. */
  useDoubleBatch: number;
}

export const DEFAULT_BOTS: BotParams = {
  tell: 0.35,
  noise: 1,
  pantryWeight: 1.5,
  saltChance: 0.6,
  herd: 0.6,
  conviction: 0.3,
  serveConfidence: 0.6,
  acceptRecruit: 0.5,
  shieldChance: 0.5,
  useDoubleBatch: 1,
};

export interface GameResult {
  winner: Team;
  servedWithEgg: boolean;
  /** The game ended on a unanimous "Serve the Cake" vote. */
  served: boolean;
  rounds: number;
  pot: number;
  eggBanishedRound1: boolean;
  recruited: boolean;
}

class Rand {
  constructor(private state: number) {}
  next(): number {
    const [v, s] = nextRandom(this.state);
    this.state = s;
    return v;
  }
  gauss(): number {
    const u = Math.max(this.next(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }
  pick<T>(xs: readonly T[]): T {
    return xs[Math.floor(this.next() * xs.length)]!;
  }
}

/** suspicion[observer][target], only meaningful for Faithful observers. */
type Suspicion = Map<PlayerId, Map<PlayerId, number>>;

function bump(sus: Suspicion, observer: PlayerId, target: PlayerId, by: number) {
  const row = sus.get(observer)!;
  row.set(target, (row.get(target) ?? 0) + by);
}

const isEgg = (s: GameState, id: PlayerId) => s.players.find((p) => p.id === id)!.role === 'badEgg';

/** Room consensus: average Faithful suspicion of each living player. */
function publicSuspicion(s: GameState, sus: Suspicion): Map<PlayerId, number> {
  const out = new Map<PlayerId, number>();
  const observers = alivePlayers(s).filter((p) => p.role === 'faithful');
  for (const t of alivePlayers(s)) {
    let sum = 0;
    for (const o of observers) if (o.id !== t.id) sum += sus.get(o.id)!.get(t.id) ?? 0;
    out.set(t.id, observers.length ? sum / observers.length : 0);
  }
  return out;
}

/** Sum over every k-subset of `ids` of the product of its weights. */
function subsetWeight(ids: PlayerId[], k: number, w: (id: PlayerId) => number): number {
  if (k === 0) return 1;
  let total = 0;
  for (let i = 0; i <= ids.length - k; i++) total += w(ids[i]!) * subsetWeight(ids.slice(i + 1), k - 1, w);
  return total;
}

/**
 * A Faithful's belief that every Bad Egg has already left the Final Table. Everyone knew how
 * many eggs were in the room when it began (ovens were open until then); what they don't know
 * is what was inside the ovens that have stayed shut since. So: of all the ways the eggs could
 * be spread over the bakers who sat down, weighted by how suspicious each one looked to me,
 * how much of that weight has every egg among the banished?
 */
function beliefEggsGone(s: GameState, sus: Suspicion, me: PlayerId, seated: PlayerId[], conviction: number): number {
  const opened = s.players.filter((p) => !p.alive && !p.sealed && p.role === 'badEgg').length;
  // The game would be over if no egg had been in the room, whatever the count says (a recruit).
  const eggs = Math.max(1, s.config!.badEggs - opened);
  const others = seated.filter((id) => id !== me);
  const gone = others.filter((id) => !s.players.find((p) => p.id === id)!.alive);
  if (gone.length < eggs) return 0;
  const w = (id: PlayerId) => Math.exp(conviction * (sus.get(me)!.get(id) ?? 0));
  return subsetWeight(gone, eggs, w) / subsetWeight(others, eggs, w);
}

function argmax(ids: PlayerId[], score: (id: PlayerId) => number): PlayerId {
  return ids.reduce((best, id) => (score(id) > score(best) ? id : best));
}

/** Optional hook for checking how well calibrated the bots' Final Table beliefs are. */
export type BeliefProbe = (belief: number, eggsReallyGone: boolean) => void;

export function simulateGame(
  players: number,
  seed: number,
  bots: BotParams,
  config?: Partial<GameConfig>,
  probe?: BeliefProbe,
): GameResult {
  const r = new Rand(seed * 7919 + 1);
  let s = createGame(seed);
  for (let i = 0; i < players; i++) s = apply(s, { type: 'join', id: `p${i}`, name: `p${i}` });
  s = apply(s, { type: 'start', ...(config ? { config } : {}) });

  const sus: Suspicion = new Map(s.players.map((p) => [p.id, new Map()]));
  let eggBanishedRound1 = false;
  let recruited = false;
  /** Who sat down at the Final Table. */
  let seated: PlayerId[] | null = null;

  for (let guard = 0; guard < 500 && s.phase !== 'END'; guard++) {
    switch (s.phase) {
      case 'ROLE_REVEAL':
      case 'BREAKFAST':
      case 'PANTRY_RESULT':
      case 'REVEAL': {
        if (s.phase === 'PANTRY_RESULT' && s.pantry!.success && r.next() < bots.shieldChance) {
          s = apply(s, { type: 'claimShield', by: r.pick(alivePlayers(s)).id });
        }
        if (s.phase === 'REVEAL' && s.round === 1 && s.lastBanished?.role === 'badEgg') eggBanishedRound1 = true;
        s = apply(s, { type: 'advance' });
        break;
      }

      case 'PANTRY_NOMINATE': {
        const head = s.pantry!.headBaker;
        const size = crewSize(alivePlayers(s).length, s.config);
        const pub = publicSuspicion(s, sus);
        const trust = (id: PlayerId) =>
          isEgg(s, head) ? (pub.get(id) ?? 0) : (sus.get(head)!.get(id) ?? 0) * (1 - bots.herd) + (pub.get(id) ?? 0) * bots.herd;
        const others = alivePlayers(s)
          .map((p) => p.id)
          .filter((id) => id !== head)
          .sort((a, b) => trust(a) - trust(b));
        s = apply(s, { type: 'nominateCrew', by: head, crew: [head, ...others.slice(0, size - 1)] });
        break;
      }

      case 'PANTRY_BAKE': {
        const crew = s.pantry!.crew;
        const crewEggs = crew.filter((id) => isEgg(s, id));
        const salter = crewEggs.length && r.next() < bots.saltChance ? r.pick(crewEggs) : null;
        for (const id of crew) s = apply(s, { type: 'addIngredient', by: id, ingredient: id === salter ? 'salt' : 'sugar' });
        // Faithful update suspicion from the public result.
        const salts = s.pantry!.salts!;
        for (const o of alivePlayers(s).filter((p) => p.role === 'faithful')) {
          const suspects = crew.filter((id) => id !== o.id);
          for (const id of suspects) bump(sus, o.id, id, salts > 0 ? (bots.pantryWeight * salts) / suspects.length : -0.2);
        }
        break;
      }

      case 'TABLE': {
        if (s.finalTable) seated ??= alivePlayers(s).map((p) => p.id);
        // Table talk: everyone hears the same arguments, so most of the noise is a shared
        // "room impression" of each player (a confident liar fools the whole table), plus a
        // smaller personal gut feeling. Independent-only noise would average away and make
        // the room unrealistically psychic.
        const impression = new Map(alivePlayers(s).map((t) => [t.id, r.gauss() * bots.noise]));
        for (const o of alivePlayers(s).filter((p) => p.role === 'faithful')) {
          for (const t of alivePlayers(s)) {
            if (t.id === o.id) continue;
            const signal = t.role === 'badEgg' ? bots.tell : 0;
            bump(sus, o.id, t.id, signal + impression.get(t.id)! + r.gauss() * bots.noise * 0.5);
          }
        }
        s = apply(s, { type: 'advance' });
        break;
      }

      case 'VOTE': {
        const pub = publicSuspicion(s, sus);
        const candidates = s.vote!.candidates ?? alivePlayers(s).map((p) => p.id);
        // Bad Eggs pile onto the most-suspected Faithful.
        const faithfulCands = candidates.filter((id) => !isEgg(s, id));
        const eggTarget = faithfulCands.length ? argmax(faithfulCands, (id) => pub.get(id) ?? 0) : null;
        for (const p of alivePlayers(s)) {
          if (s.phase !== 'VOTE') break;
          const options = candidates.filter((id) => id !== p.id);
          if (!options.length) continue;
          let target: PlayerId;
          if (p.role === 'badEgg') {
            target = eggTarget ?? options[0]!;
          } else {
            const own = sus.get(p.id)!;
            target = argmax(options, (id) => (own.get(id) ?? 0) * (1 - bots.herd) + (pub.get(id) ?? 0) * bots.herd);
          }
          s = apply(s, { type: 'vote', by: p.id, target });
        }
        break;
      }

      case 'NIGHT': {
        const eggs = aliveBadEggs(s);
        const victims = alivePlayers(s).filter((p) => p.role === 'faithful');
        if (s.night!.recruitAvailable) {
          // Recruit the most trusted Faithful.
          const pub = publicSuspicion(s, sus);
          const target = victims.reduce((a, b) => ((pub.get(a.id) ?? 0) < (pub.get(b.id) ?? 0) ? a : b)).id;
          for (const e of eggs) s = apply(s, { type: 'nightChoice', by: e.id, choice: { kind: 'recruit', target } });
          break;
        }
        // Spoil the sharpest unshielded Faithful: the one who most suspects the eggs.
        const sharpness = (id: PlayerId) => eggs.reduce((sum, e) => sum + (sus.get(id)!.get(e.id) ?? 0), 0);
        const open = victims.filter((p) => !p.shielded);
        const target = argmax((open.length ? open : victims).map((p) => p.id), sharpness);
        if (s.night!.doubleBatchAvailable && bots.useDoubleBatch) {
          // Use the power as soon as it is offered: take the two sharpest Faithful.
          const pool = (open.length >= 2 ? open : victims).map((p) => p.id).sort((a, b) => sharpness(b) - sharpness(a));
          const targets: [PlayerId, PlayerId] = [pool[0]!, pool[1]!];
          for (const e of eggs) s = apply(s, { type: 'nightChoice', by: e.id, choice: { kind: 'doubleSpoil', targets } });
          break;
        }
        for (const e of eggs) s = apply(s, { type: 'nightChoice', by: e.id, choice: { kind: 'spoil', target } });
        break;
      }

      case 'RECRUIT_OFFER': {
        const target = s.recruit.offeredTo!;
        const accept = r.next() < bots.acceptRecruit;
        if (accept) {
          recruited = true;
          sus.set(target, new Map()); // they know the truth now; their reads no longer matter
        }
        s = apply(s, { type: 'recruitResponse', by: target, accept });
        break;
      }

      case 'FINAL_VOTE': {
        for (const p of alivePlayers(s)) {
          if (s.phase !== 'FINAL_VOTE') break;
          // Bad Eggs always want the cake served. A Faithful serves only when confident.
          let choice: 'end' | 'continue' = 'end';
          if (p.role === 'faithful') {
            const belief = beliefEggsGone(s, sus, p.id, seated!, bots.conviction);
            probe?.(belief, aliveBadEggs(s).length === 0);
            if (belief < bots.serveConfidence) choice = 'continue';
          }
          s = apply(s, { type: 'finalVote', by: p.id, choice });
        }
        break;
      }

      default:
        throw new Error(`Sim stuck in ${s.phase}`);
    }
  }
  if (s.phase !== 'END') throw new Error('Sim did not terminate');
  return { winner: s.winner!, servedWithEgg: s.winner === 'badEggs' && s.log.at(-2)?.t === 'finalVote', served: s.log.at(-2)?.t === 'finalVote', rounds: s.round, pot: s.pot, eggBanishedRound1, recruited };
}

export interface Summary {
  players: number;
  games: number;
  faithfulWinRate: number;
  avgRounds: number;
  avgPot: number;
  eggBanishedRound1Rate: number;
  recruitRate: number;
  /** Share of games that ended with a unanimous "Serve the Cake" while a Bad Egg was alive. */
  servedWithEggRate: number;
  /** Share of games that ended on any unanimous "Serve the Cake" vote. */
  servedRate: number;
}

export function simulate(players: number, games: number, bots: BotParams, config?: Partial<GameConfig>, seed = 1): Summary {
  let fw = 0, rounds = 0, pot = 0, r1 = 0, rec = 0, served = 0, servedAny = 0;
  for (let g = 0; g < games; g++) {
    const res = simulateGame(players, seed + g, bots, config);
    if (res.winner === 'faithful') fw++;
    rounds += res.rounds;
    pot += res.pot;
    if (res.eggBanishedRound1) r1++;
    if (res.recruited) rec++;
    if (res.servedWithEgg) served++;
    if (res.served) servedAny++;
  }
  return {
    players,
    games,
    faithfulWinRate: fw / games,
    avgRounds: rounds / games,
    avgPot: pot / games,
    eggBanishedRound1Rate: r1 / games,
    recruitRate: rec / games,
    servedWithEggRate: served / games,
    servedRate: servedAny / games,
  };
}
