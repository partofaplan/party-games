/**
 * Monte Carlo balance simulator. Bots are deliberately simple; what matters is how win
 * rates *move* as config knobs change, not the absolute numbers. Tune `BotParams` to
 * match what real playtests show (e.g. if humans read each other well, raise `tell`).
 */
import {
  alivePlayers,
  aliveKillers,
  applyInPlace,
  createGame,
  isKillerRole,
  type GameConfig,
  type GameState,
  type PlayerId,
  type Role,
  type Team,
} from '../../engine/src/index.js';
import { nextRandom } from '../../engine/src/rng.js';

export interface BotParams {
  /** How strongly a Killer "leaks" through each day's talk (0 = perfect poker faces). */
  tell: number;
  /** Noise on each social read. */
  noise: number;
  /** How much each Guest follows the room's consensus vs. their own read. */
  herd: number;
  /** How much the room reads into who voted for whom, once the cellar shows what they were. */
  ballots: number;
  /** Chance per day that an Inspector who has found a living Killer says so out loud. */
  claim: number;
  /** How hard the room swings when somebody claims a role or names a Killer. */
  belief: number;
  /** Chance the accused Killer answers "no, I am the Inspector", which splits the room. */
  counterClaim: number;
  /** Chance an Inspector or Doctor about to be voted out reveals their role to save themselves. */
  plea: number;
  /** Chance a Killer about to be voted out talks their way off the hook with a made-up role. */
  bluff: number;
  /** Chance the Killers go straight for a guest who has claimed a role. */
  hunt: number;
  /** Chance the Doctor guards a guest who has claimed to be the Inspector. */
  escort: number;
  /** Chance the Doctor is their own patient on a night with nobody to escort. */
  selfCare: number;
}

export const DEFAULT_BOTS: BotParams = {
  tell: 0.3,
  noise: 1,
  herd: 0.6,
  ballots: 1,
  claim: 0.85,
  belief: 4,
  counterClaim: 0.3,
  plea: 0.5,
  bluff: 0.2,
  hunt: 0.85,
  escort: 0.75,
  selfCare: 0.3,
};

export interface GameResult {
  winner: Team;
  /** Rounds played. A 'day' opening has no first night, so it has one night fewer than this. */
  rounds: number;
  /** The first cellar vote caught a Killer. */
  killerOutDay1: boolean;
  /** Nights the Doctor's patient was the one attacked. */
  saves: number;
  /** Killers the Inspector was told about. */
  found: number;
  /** The Inspector was murdered (as opposed to surviving or being voted out). */
  inspectorMurdered: boolean;
  /** Guests voted into the cellar by mistake. */
  misfires: number;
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

/** suspicion[observer][target], only meaningful for observers on the Guests' side. */
type Suspicion = Map<PlayerId, Map<PlayerId, number>>;

function argmax(ids: PlayerId[], score: (id: PlayerId) => number): PlayerId {
  return ids.reduce((best, id) => (score(id) > score(best) ? id : best));
}

export function simulateGame(players: number, seed: number, bots: BotParams, config?: Partial<GameConfig>): GameResult {
  const r = new Rand(seed * 7919 + 1);
  const s: GameState = createGame(seed);
  const act = (a: Parameters<typeof applyInPlace>[1]) => applyInPlace(s, a);
  for (let i = 0; i < players; i++) act({ type: 'join', id: `p${i}`, name: `p${i}` });
  act({ type: 'start', ...(config ? { config } : {}) });

  const roleOf = new Map<PlayerId, Role>(s.players.map((p) => [p.id, p.role]));
  const kills = (id: PlayerId) => isKillerRole(roleOf.get(id)!);
  const sus: Suspicion = new Map(s.players.map((p) => [p.id, new Map()]));
  const living = () => alivePlayers(s).map((p) => p.id);
  const town = () => living().filter((id) => !kills(id));
  const bump = (observer: PlayerId, target: PlayerId, by: number) => {
    const row = sus.get(observer)!;
    row.set(target, (row.get(target) ?? 0) + by);
  };
  /** Something the whole room heard: every Guest's read of `target` moves. */
  const sway = (target: PlayerId, by: number) => {
    for (const o of town()) if (o !== target) bump(o, target, by);
  };
  /** Room consensus: the average Guest's suspicion of each living player. */
  const consensus = (): Map<PlayerId, number> => {
    const observers = town();
    const out = new Map<PlayerId, number>();
    for (const t of living()) {
      let sum = 0;
      for (const o of observers) if (o !== t) sum += sus.get(o)!.get(t) ?? 0;
      out.set(t, observers.length ? sum / observers.length : 0);
    }
    return out;
  };

  const inspector = s.players.find((p) => p.role === 'inspector')?.id;
  const doctor = s.players.find((p) => p.role === 'doctor')?.id;
  const alive = (id: PlayerId | undefined): id is PlayerId => !!id && s.players.find((p) => p.id === id)!.alive;
  /**
   * What the Inspector knows for certain. Kept apart from `sus` on purpose: until it is said
   * out loud it must not move the room, only the Inspector's own accusation and ballot.
   */
  const known = new Map<PlayerId, boolean>();
  /** How suspicious `observer` finds `target`, certain knowledge included. */
  const read = (observer: PlayerId, target: PlayerId) => {
    if (observer === inspector && known.has(target)) return known.get(target) ? 99 : -99;
    return sus.get(observer)!.get(target) ?? 0;
  };
  /** Guests whose role claim the room currently accepts. */
  const claimed = new Set<PlayerId>();
  /** Killers the Inspector has named in public. */
  const named = new Set<PlayerId>();
  const cleared = new Set<PlayerId>();
  const pleaded = new Set<PlayerId>();
  /** An accused Killer who answered with a claim of their own: the cellar door will settle it. */
  let duel = null as { accused: PlayerId } | null;
  const result: GameResult = { winner: 'guests', rounds: 0, killerOutDay1: false, saves: 0, found: 0, inspectorMurdered: false, misfires: 0 };

  /** The Inspector tells the room everything they know. */
  const comeClean = () => {
    if (!alive(inspector)) return;
    for (const f of s.findings) {
      if (!alive(f.target)) continue;
      if (f.killer && !named.has(f.target)) {
        named.add(f.target);
        if (!duel && r.next() < bots.counterClaim) {
          duel = { accused: f.target };
          sway(f.target, bots.belief / 2);
          sway(inspector, bots.belief / 2);
          continue;
        }
        sway(f.target, bots.belief);
      } else if (!f.killer && !cleared.has(f.target)) {
        cleared.add(f.target);
        sway(f.target, -bots.belief / 2);
      }
    }
    if (!duel && !claimed.has(inspector)) {
      claimed.add(inspector);
      sway(inspector, -bots.belief);
    }
  };

  for (let guard = 0; guard < 500 && s.phase !== 'END'; guard++) {
    switch (s.phase) {
      case 'ROLE_REVEAL':
        act({ type: 'advance' });
        break;

      case 'NIGHT': {
        const pub = consensus();
        const killers = aliveKillers(s).map((p) => p.id);
        const prey = town();
        // The Killers go for a guest with a known role, or else for the sharpest Guest:
        // the one who suspects them most.
        const sharpness = (id: PlayerId) => killers.reduce((sum, k) => sum + (sus.get(id)!.get(k) ?? 0), 0);
        const exposed = [inspector, doctor].filter((id): id is PlayerId => alive(id) && claimed.has(id));
        const victim = exposed.length && r.next() < bots.hunt ? exposed[0]! : argmax(prey, sharpness);
        // The Doctor escorts a claimed Inspector when allowed, sometimes looks after
        // themselves, and otherwise watches over whoever the room trusts most.
        let patient: PlayerId | null = null;
        if (alive(doctor)) {
          const allowed = living().filter((id) => id !== s.lastGuarded && (id !== doctor || s.config!.doctorSelf));
          if (alive(inspector) && claimed.has(inspector) && allowed.includes(inspector) && r.next() < bots.escort) patient = inspector;
          else if (allowed.includes(doctor) && r.next() < bots.selfCare) patient = doctor;
          else {
            const others = allowed.filter((id) => id !== doctor);
            patient = others.length ? argmax(others, (id) => -(sus.get(doctor)!.get(id) ?? 0) + r.next()) : allowed[0] ?? null;
          }
        }
        for (const id of living()) {
          if (s.phase !== 'NIGHT') break;
          let target: PlayerId;
          if (kills(id)) target = victim;
          else if (id === doctor && patient) target = patient;
          else if (id === inspector) {
            const seen = new Set(s.findings.map((f) => f.target));
            const fresh = living().filter((t) => t !== id && !seen.has(t));
            const pool = fresh.length ? fresh : living().filter((t) => t !== id);
            target = argmax(pool, (t) => read(id, t) * (1 - bots.herd) + (pub.get(t) ?? 0) * bots.herd);
          } else {
            target = argmax(living().filter((t) => t !== id), (t) => read(id, t));
          }
          act({ type: 'nightPick', by: id, target });
        }
        break;
      }

      case 'MORNING': {
        const night = s.lastNight!;
        if (night.attacked && !night.murdered) result.saves++;
        if (night.murdered === inspector) result.inspectorMurdered = true;
        const finding = s.findings.at(-1);
        if (finding && finding.round === night.round && alive(inspector)) {
          if (finding.killer) result.found++;
          // What the Inspector learns, they believe.
          known.set(finding.target, finding.killer);
        }
        act({ type: 'advance' });
        break;
      }

      case 'PARLOUR': {
        // Table talk: everyone hears the same arguments, so most of the noise is a shared
        // "room impression" of each player (a confident liar fools the whole table), plus a
        // smaller personal gut feeling. Independent-only noise would average away and make
        // the room unrealistically psychic.
        const impression = new Map(living().map((t) => [t, r.gauss() * bots.noise]));
        for (const o of town()) {
          for (const t of living()) {
            if (t === o) continue;
            bump(o, t, (kills(t) ? bots.tell : 0) + impression.get(t)! + r.gauss() * bots.noise * 0.5);
          }
        }
        // The Inspector speaks up once there is a living Killer to name.
        // Once out in the open they keep sharing what each night shows.
        if (alive(inspector)) {
          const news = s.findings.some((f) => f.killer && alive(f.target) && !named.has(f.target));
          if (claimed.has(inspector) || (news && r.next() < bots.claim)) comeClean();
        }
        // Whoever the room is about to lock up gets a last word.
        const pub = consensus();
        const doomed = argmax(living(), (id) => pub.get(id) ?? 0);
        if (!pleaded.has(doomed) && !claimed.has(doomed) && doomed !== duel?.accused) {
          pleaded.add(doomed);
          if (doomed === inspector && r.next() < bots.plea) comeClean();
          else if (doomed === doctor && r.next() < bots.plea) {
            claimed.add(doomed);
            sway(doomed, -bots.belief);
          } else if (kills(doomed) && !named.has(doomed) && r.next() < bots.bluff) sway(doomed, -bots.belief / 2);
        }
        act({ type: 'advance' });
        break;
      }

      case 'VOTE': {
        const pub = consensus();
        const candidates = s.vote!.candidates ?? living();
        // Killers pile onto whichever Guest the room already suspects most.
        const scapegoats = candidates.filter((id) => !kills(id));
        const killerTarget = scapegoats.length ? argmax(scapegoats, (id) => pub.get(id) ?? 0) : null;
        for (const id of living()) {
          if (s.phase !== 'VOTE') break;
          const options = candidates.filter((c) => c !== id);
          if (!options.length) continue;
          let target: PlayerId;
          if (kills(id)) target = killerTarget && killerTarget !== id ? killerTarget : options[0]!;
          else {
            target = argmax(options, (c) => read(id, c) * (1 - bots.herd) + (pub.get(c) ?? 0) * bots.herd);
          }
          act({ type: 'vote', by: id, target });
        }
        break;
      }

      case 'REVEAL': {
        const out = s.lastCellar!;
        const guilty = isKillerRole(out.role);
        if (s.round === 1 && guilty) result.killerOutDay1 = true;
        if (!guilty) result.misfires++;
        // Everyone re-reads the ballots now that they know what was behind the door.
        const vote = [...s.log].reverse().find((e) => e.t === 'vote');
        if (vote?.t === 'vote') {
          for (const voter of living()) {
            const ballot = vote.ballots[voter];
            if (!ballot) continue;
            const shift = ballot === out.id ? (guilty ? -0.15 : 0.1) : guilty ? 0.075 : 0;
            if (shift) sway(voter, shift * bots.ballots);
          }
        }
        // The door settles a duel of claims: whoever is left was lying, or was not.
        if (duel && inspector) {
          if (out.id === inspector) {
            sway(duel.accused, bots.belief * 2);
            duel = null;
          } else if (out.id === duel.accused) {
            claimed.add(inspector);
            sway(inspector, -bots.belief * 2);
            duel = null;
          }
        }
        act({ type: 'advance' });
        break;
      }

      default:
        throw new Error(`Sim stuck in ${s.phase}`);
    }
  }
  if (s.phase !== 'END') throw new Error('Sim did not terminate');
  result.winner = s.winner!;
  result.rounds = s.round;
  return result;
}

export interface Summary {
  players: number;
  games: number;
  guestsWinRate: number;
  avgRounds: number;
  killerOutDay1Rate: number;
  savesPerGame: number;
  foundPerGame: number;
  inspectorMurderedRate: number;
  misfiresPerGame: number;
}

export function simulate(players: number, games: number, bots: BotParams, config?: Partial<GameConfig>, seed = 1): Summary {
  let wins = 0, rounds = 0, day1 = 0, saves = 0, found = 0, murdered = 0, misfires = 0;
  for (let g = 0; g < games; g++) {
    const res = simulateGame(players, seed + g, bots, config);
    if (res.winner === 'guests') wins++;
    rounds += res.rounds;
    if (res.killerOutDay1) day1++;
    saves += res.saves;
    found += res.found;
    if (res.inspectorMurdered) murdered++;
    misfires += res.misfires;
  }
  return {
    players,
    games,
    guestsWinRate: wins / games,
    avgRounds: rounds / games,
    killerOutDay1Rate: day1 / games,
    savesPerGame: saves / games,
    foundPerGame: found / games,
    inspectorMurderedRate: murdered / games,
    misfiresPerGame: misfires / games,
  };
}
