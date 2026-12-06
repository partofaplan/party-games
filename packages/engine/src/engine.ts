import { defaultConfig, MAX_PLAYERS, MIN_PLAYERS, type GameConfig } from './config.js';
import { nextRandom } from './rng.js';
import { isKillerRole, type Action, type GameState, type Player, type PlayerId, type Role, type Team } from './types.js';

export class GameError extends Error {}

export function createGame(seed: number): GameState {
  return {
    phase: 'LOBBY',
    round: 0,
    players: [],
    rng: seed | 0,
    config: null,
    vote: null,
    lastCellar: null,
    night: null,
    lastNight: null,
    lastGuarded: null,
    findings: [],
    winner: null,
    endReason: null,
    log: [],
  };
}

// ---------- helpers ----------

export const alivePlayers = (s: GameState): Player[] => s.players.filter((p) => p.alive);
export const aliveKillers = (s: GameState): Player[] => alivePlayers(s).filter((p) => isKillerRole(p.role));
/** The living holder of a one-of-a-kind role, if there is one. */
export const aliveWith = (s: GameState, role: Role): Player | undefined => alivePlayers(s).find((p) => p.role === role);

function player(s: GameState, id: PlayerId): Player {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new GameError(`Unknown player ${id}`);
  return p;
}

function requireAlive(s: GameState, id: PlayerId): Player {
  const p = player(s, id);
  if (!p.alive) throw new GameError(`${p.name} is a ghost and can't do that`);
  return p;
}

function requireTarget(s: GameState, id: PlayerId): Player {
  const p = player(s, id);
  if (!p.alive) throw new GameError(`${p.name} is already out of the game`);
  return p;
}

function random(s: GameState): number {
  const [v, next] = nextRandom(s.rng);
  s.rng = next;
  return v;
}

function pick<T>(s: GameState, items: readonly T[]): T {
  if (items.length === 0) throw new GameError('pick from empty list');
  return items[Math.floor(random(s) * items.length)]!;
}

function shuffle<T>(s: GameState, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random(s) * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Most-voted keys; several if tied. */
function topVoted(counts: Map<string, number>): string[] {
  let max = 0;
  for (const c of counts.values()) max = Math.max(max, c);
  return [...counts.entries()].filter(([, c]) => c === max && max > 0).map(([k]) => k);
}

function end(s: GameState, winner: Team, reason: string): void {
  s.phase = 'END';
  s.winner = winner;
  s.endReason = reason;
  s.log.push({ t: 'end', winner, reason });
}

/** Checked when the room has seen the latest death. Returns true if the game ended. */
function checkWin(s: GameState): boolean {
  const alive = alivePlayers(s);
  const killers = alive.filter((p) => isKillerRole(p.role)).length;
  if (killers === 0) {
    end(s, 'guests', 'Every Killer is locked in the cellar. The manor is safe!');
    return true;
  }
  if (killers >= alive.length - killers) {
    end(s, 'killers', 'The Killers are no longer outnumbered, so nobody can vote them out.');
    return true;
  }
  return false;
}

function expect(s: GameState, ...phases: GameState['phase'][]): void {
  if (!phases.includes(s.phase)) throw new GameError(`Not allowed during ${s.phase}`);
}

/** The roles dealt at this table, Killers first. Plain Guests fill the remaining seats. */
export function rolesFor(config: GameConfig, players: number): Role[] {
  const roles: Role[] = [];
  for (let i = 0; i < config.killers; i++) roles.push(i === 0 && config.mastermind ? 'mastermind' : 'killer');
  if (config.inspector) roles.push('inspector');
  if (config.doctor) roles.push('doctor');
  if (roles.length > players) throw new GameError('More roles than guests');
  while (roles.length < players) roles.push('guest');
  return roles;
}

// ---------- phase entry ----------

function enterNight(s: GameState): void {
  s.round += 1;
  s.phase = 'NIGHT';
  s.vote = null;
  s.night = { picks: {}, quiet: s.round === 1 && s.config!.opening === 'quiet' };
}

function enterParlour(s: GameState): void {
  s.phase = 'PARLOUR';
}

function enterVote(s: GameState, candidates: PlayerId[] | null): void {
  s.phase = 'VOTE';
  s.vote = { candidates, ballots: {}, isRevote: candidates !== null };
}

// ---------- resolution ----------

function resolveVote(s: GameState): void {
  const vote = s.vote!;
  s.log.push({ t: 'vote', round: s.round, ballots: { ...vote.ballots }, revote: vote.isRevote });
  const counts = new Map<string, number>();
  for (const target of Object.values(vote.ballots)) counts.set(target, (counts.get(target) ?? 0) + 1);
  let top = topVoted(counts);
  // Nobody voted at all: everyone alive is tied.
  if (top.length === 0) top = vote.candidates ?? alivePlayers(s).map((p) => p.id);

  let chosen: PlayerId;
  if (top.length === 1) {
    chosen = top[0]!;
  } else if (!vote.isRevote) {
    return enterVote(s, top);
  } else {
    chosen = pick(s, top);
    s.log.push({ t: 'tieSpin', round: s.round, candidates: top, picked: chosen });
  }

  const p = player(s, chosen);
  p.alive = false;
  p.eliminatedBy = 'cellar';
  s.lastCellar = { id: p.id, role: p.role };
  s.log.push({ t: 'cellar', round: s.round, id: p.id, role: p.role });
  s.phase = 'REVEAL';
}

function resolveNight(s: GameState): void {
  const night = s.night!;
  const killers = aliveKillers(s);
  const inspector = aliveWith(s, 'inspector');
  const doctor = aliveWith(s, 'doctor');

  let attacked: PlayerId | null = null;
  if (!night.quiet) {
    // Killers who disagree are settled by majority, then at random among the tied plans.
    const counts = new Map<string, number>();
    for (const k of killers) {
      const target = night.picks[k.id];
      if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
    }
    const top = topVoted(counts);
    // No Killer chose in time: fate picks the victim.
    attacked = top.length ? pick(s, top) : pick(s, alivePlayers(s).filter((p) => !isKillerRole(p.role))).id;
  }

  const guarded = (doctor && night.picks[doctor.id]) || null;
  const inspected = (inspector && night.picks[inspector.id]) || null;
  if (inspected) s.findings.push({ round: s.round, target: inspected, killer: player(s, inspected).role === 'killer' });
  // A night the Doctor sat out does not hold yesterday's patient against them.
  s.lastGuarded = guarded;

  const murdered = attacked && attacked !== guarded ? attacked : null;
  if (murdered) {
    const victim = player(s, murdered);
    victim.alive = false;
    victim.eliminatedBy = 'murdered';
  }
  s.lastNight = { round: s.round, murdered, attacked, guarded };
  s.log.push({ t: 'night', round: s.round, picks: { ...night.picks }, attacked, guarded, inspected, murdered });
  s.night = null;
  s.phase = 'MORNING';
}

// ---------- reducer ----------

/** Pure: returns a new state. Throws GameError for illegal actions. */
export function apply(state: GameState, action: Action): GameState {
  const s = structuredClone(state);
  step(s, action);
  return s;
}

/** Same rules, but changes `s` itself. For simulators that play millions of actions. */
export function applyInPlace(s: GameState, a: Action): void {
  step(s, a);
}

function step(s: GameState, a: Action): void {
  if (s.phase === 'END') throw new GameError('The game is over');

  switch (a.type) {
    case 'join': {
      expect(s, 'LOBBY');
      if (s.players.length >= MAX_PLAYERS) throw new GameError('The manor is full');
      if (s.players.some((p) => p.id === a.id)) throw new GameError('Already joined');
      s.players.push({ id: a.id, name: a.name, role: 'guest', alive: true });
      return;
    }

    case 'leave': {
      expect(s, 'LOBBY');
      player(s, a.id);
      s.players = s.players.filter((p) => p.id !== a.id);
      return;
    }

    case 'start': {
      expect(s, 'LOBBY');
      if (s.players.length < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} guests`);
      const config: GameConfig = { ...defaultConfig(s.players.length), ...a.config };
      s.config = config;
      const roles = rolesFor(config, s.players.length);
      const seats = shuffle(s, s.players);
      seats.forEach((seat, i) => (player(s, seat.id).role = roles[i]!));
      s.log.push({ t: 'roles', roles: Object.fromEntries(s.players.map((p) => [p.id, p.role])) });
      s.phase = a.tutorial ? 'TUTORIAL' : 'ROLE_REVEAL';
      return;
    }

    case 'advance': {
      switch (s.phase) {
        case 'TUTORIAL':
          s.phase = 'ROLE_REVEAL';
          return;
        case 'ROLE_REVEAL':
          if (s.config!.opening !== 'day') return enterNight(s);
          s.round = 1;
          return enterParlour(s);
        case 'MORNING':
          if (!checkWin(s)) enterParlour(s);
          return;
        case 'PARLOUR':
          return enterVote(s, null);
        case 'REVEAL':
          if (!checkWin(s)) enterNight(s);
          return;
        default:
          throw new GameError(`Can't advance from ${s.phase}`);
      }
    }

    case 'vote': {
      expect(s, 'VOTE');
      const vote = s.vote!;
      requireAlive(s, a.by);
      requireTarget(s, a.target);
      if (a.by === a.target) throw new GameError("You can't vote for yourself");
      if (vote.candidates && !vote.candidates.includes(a.target)) throw new GameError('Not a re-vote candidate');
      vote.ballots[a.by] = a.target;
      const voters = eligibleVoters(s);
      if (voters.every((id) => vote.ballots[id])) resolveVote(s);
      return;
    }

    case 'nightPick': {
      expect(s, 'NIGHT');
      const night = s.night!;
      const me = requireAlive(s, a.by);
      const target = requireTarget(s, a.target);
      if (isKillerRole(me.role)) {
        if (isKillerRole(target.role)) throw new GameError("Killers can't target each other");
      } else if (me.role === 'doctor') {
        if (target.id === me.id && !s.config!.doctorSelf) throw new GameError("The Doctor can't be their own patient");
        if (target.id === s.lastGuarded) throw new GameError(`You guarded ${target.name} last night. Pick somebody else`);
      } else if (target.id === me.id) {
        throw new GameError('Pick somebody else');
      }
      night.picks[a.by] = a.target;
      if (alivePlayers(s).every((p) => night.picks[p.id])) resolveNight(s);
      return;
    }

    case 'timeout': {
      switch (s.phase) {
        case 'VOTE':
          return resolveVote(s);
        case 'NIGHT':
          return resolveNight(s);
        default:
          return step(s, { type: 'advance' });
      }
    }
  }
}

export function eligibleVoters(s: GameState): PlayerId[] {
  const vote = s.vote;
  return alivePlayers(s)
    .map((p) => p.id)
    .filter((id) => {
      // In a two-way re-vote the tied players can only vote for each other, which is fine,
      // but a lone re-vote candidate has nobody left to vote for.
      if (!vote?.candidates) return true;
      return vote.candidates.some((c) => c !== id);
    });
}
