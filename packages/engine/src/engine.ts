import { crewSize, defaultConfig, DOUBLE_BATCH_MIN_ALIVE, MAX_PLAYERS, MIN_PLAYERS, type GameConfig } from './config.js';
import { nextRandom } from './rng.js';
import type { Action, GameState, NightChoice, Player, PlayerId, Team } from './types.js';

export class GameError extends Error {}

export function createGame(seed: number): GameState {
  return {
    phase: 'LOBBY',
    round: 0,
    players: [],
    pot: 0,
    rng: seed | 0,
    config: null,
    headBakerCursor: 0,
    pantry: null,
    vote: null,
    lastBanished: null,
    points: {},
    lastNight: null,
    night: null,
    doubleBatchUsed: false,
    recruit: { used: false, offeredTo: null },
    finalTable: false,
    finalVotes: {},
    winner: null,
    endReason: null,
    payouts: {},
    log: [],
  };
}

// ---------- helpers ----------

export const alivePlayers = (s: GameState): Player[] => s.players.filter((p) => p.alive);
export const aliveBadEggs = (s: GameState): Player[] => alivePlayers(s).filter((p) => p.role === 'badEgg');

function player(s: GameState, id: PlayerId): Player {
  const p = s.players.find((x) => x.id === id);
  if (!p) throw new GameError(`Unknown player ${id}`);
  return p;
}

function requireAlive(s: GameState, id: PlayerId): Player {
  const p = player(s, id);
  if (!p.alive) throw new GameError(`${p.name} is a Crumb and can't do that`);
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
  // Only winners still at the table get a slice. This is what makes "Keep Baking" a real gamble
  // at the Final Table: every extra banishment might be the one that costs you your share.
  const winners = alivePlayers(s).filter((p) => (p.role === 'badEgg') === (winner === 'badEggs'));
  s.payouts = {};
  for (const p of winners) s.payouts[p.id] = Math.floor(s.pot / winners.length);
  s.log.push({ t: 'end', winner, reason });
}

/** Checks after any elimination. Returns true if the game ended. */
function checkWin(s: GameState): boolean {
  const alive = alivePlayers(s);
  const eggs = alive.filter((p) => p.role === 'badEgg').length;
  if (s.finalTable && eggs === 0) {
    // The ovens are shut, so nobody knows the last Bad Egg is gone. The game runs until the
    // bakers choose to serve the cake, or until only two are left.
    if (alive.length > 2) return false;
    end(s, 'faithful', 'The last two bakers were both Faithful. The cake is safe!');
    return true;
  }
  if (eggs === 0) {
    end(s, 'faithful', 'Every Bad Egg has been cracked!');
    return true;
  }
  if (eggs >= alive.length - eggs) {
    end(s, 'badEggs', 'The Bad Eggs now control the kitchen.');
    return true;
  }
  return false;
}

function nextHeadBaker(s: GameState): PlayerId {
  const n = s.players.length;
  for (let i = 0; i < n; i++) {
    const idx = (s.headBakerCursor + i) % n;
    const p = s.players[idx]!;
    if (p.alive) {
      s.headBakerCursor = (idx + 1) % n;
      return p.id;
    }
  }
  throw new GameError('No alive players');
}

function expect(s: GameState, ...phases: GameState['phase'][]): void {
  if (!phases.includes(s.phase)) throw new GameError(`Not allowed during ${s.phase}`);
}

// ---------- phase entry ----------

function enterBreakfast(s: GameState): void {
  s.phase = 'BREAKFAST';
  s.round += 1;
  s.pantry = null;
  s.vote = null;
  s.night = null;
}

function leaveBreakfast(s: GameState): void {
  for (const p of s.players) p.shielded = false;
  if (alivePlayers(s).length <= s.config!.finalTableAt) {
    // The Final Table: no more bakes and no more nights. Everyone knows a Bad Egg is still
    // in the room, so it opens with a banishment, not a vote to end.
    s.finalTable = true;
    return enterTable(s);
  }
  s.pantry = { headBaker: nextHeadBaker(s), crew: [], submissions: {} };
  s.phase = 'PANTRY_NOMINATE';
}

function enterFinalVote(s: GameState): void {
  s.phase = 'FINAL_VOTE';
  s.finalVotes = {};
}

function enterTable(s: GameState): void {
  s.phase = 'TABLE';
  s.points = {};
}

function enterVote(s: GameState, candidates: PlayerId[] | null): void {
  s.phase = 'VOTE';
  s.vote = { candidates, ballots: {}, isRevote: candidates !== null };
}

function enterNight(s: GameState): void {
  const recruitAvailable =
    !!s.config!.recruitment &&
    !s.recruit.used &&
    s.lastBanished?.role === 'badEgg' &&
    aliveBadEggs(s).length < s.config!.badEggs;
  const doubleBatchAvailable =
    s.config!.doubleBatch && !s.doubleBatchUsed && alivePlayers(s).length >= DOUBLE_BATCH_MIN_ALIVE;
  s.phase = 'NIGHT';
  s.night = { choices: {}, recruitAvailable, doubleBatchAvailable };
}

// ---------- resolution ----------

function resolvePantry(s: GameState): void {
  const pantry = s.pantry!;
  const salts = pantry.crew.filter((id) => pantry.submissions[id] === 'salt').length;
  pantry.salts = salts;
  pantry.success = salts === 0;
  if (pantry.success) s.pot += s.config!.pantryReward;
  s.log.push({ t: 'pantry', round: s.round, crew: [...pantry.crew], salts });
  s.phase = 'PANTRY_RESULT';
}

function resolveVote(s: GameState): void {
  const vote = s.vote!;
  s.log.push({ t: 'vote', round: s.round, ballots: { ...vote.ballots }, revote: vote.isRevote });
  const counts = new Map<string, number>();
  for (const target of Object.values(vote.ballots)) counts.set(target, (counts.get(target) ?? 0) + 1);
  let top = topVoted(counts);
  // Nobody voted at all: everyone alive is tied.
  if (top.length === 0) top = (vote.candidates ?? alivePlayers(s).map((p) => p.id));

  let banishedId: PlayerId;
  if (top.length === 1) {
    banishedId = top[0]!;
  } else if (!vote.isRevote) {
    return enterVote(s, top);
  } else {
    banishedId = pick(s, top);
    s.log.push({ t: 'tieSpin', round: s.round, candidates: top, picked: banishedId });
  }

  const p = player(s, banishedId);
  p.alive = false;
  p.eliminatedBy = 'banished';
  if (s.finalTable) p.sealed = true;
  s.lastBanished = { id: p.id, role: p.role, sealed: s.finalTable };
  s.log.push({ t: 'banished', round: s.round, id: p.id, role: p.role, sealed: s.finalTable });
  s.phase = 'REVEAL';
}

function resolveNight(s: GameState): void {
  const night = s.night!;
  // Bad Eggs who disagree are settled by majority, then at random among the tied plans.
  const counts = new Map<string, number>();
  for (const c of Object.values(night.choices)) {
    const key = JSON.stringify(c);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = topVoted(counts);
  let choice: NightChoice;
  if (top.length === 0) {
    // No Bad Egg chose in time: the oven picks a random Faithful to spoil.
    const victims = alivePlayers(s).filter((p) => p.role === 'faithful');
    choice = { kind: 'spoil', target: pick(s, victims).id };
  } else {
    choice = JSON.parse(pick(s, top)) as NightChoice;
  }

  if (choice.kind === 'recruit') {
    s.recruit = { used: true, offeredTo: choice.target };
    s.phase = 'RECRUIT_OFFER';
    return;
  }
  s.lastNight = { spoiled: [], shieldSaved: [], recruited: false };
  if (choice.kind === 'doubleSpoil') {
    s.doubleBatchUsed = true;
    s.log.push({ t: 'doubleBatch', round: s.round, targets: [...choice.targets] });
    for (const id of choice.targets) spoil(s, id);
  } else {
    spoil(s, choice.target);
  }
  if (!checkWin(s)) enterBreakfast(s);
}

/** Records into s.lastNight, which the caller has just reset. */
function spoil(s: GameState, id: PlayerId): void {
  const victim = player(s, id);
  if (victim.shielded) {
    s.lastNight!.shieldSaved.push(id);
    s.log.push({ t: 'shieldSaved', round: s.round, id });
    return;
  }
  victim.alive = false;
  victim.eliminatedBy = 'spoiled';
  s.lastNight!.spoiled.push(id);
  s.log.push({ t: 'spoiled', round: s.round, id });
}

function resolveRecruit(s: GameState, accept: boolean): void {
  const id = s.recruit.offeredTo!;
  s.log.push({ t: 'recruited', round: s.round, id, accepted: accept });
  if (accept) {
    player(s, id).role = 'badEgg';
    s.lastNight = { spoiled: [], shieldSaved: [], recruited: true };
  } else {
    // An ultimatum: refusing the offer means being spoiled, and the shield doesn't help.
    const p = player(s, id);
    p.alive = false;
    p.eliminatedBy = 'spoiled';
    s.lastNight = { spoiled: [id], shieldSaved: [], recruited: false };
    s.log.push({ t: 'spoiled', round: s.round, id });
  }
  s.recruit.offeredTo = null;
  if (!checkWin(s)) enterBreakfast(s);
}

function resolveFinalVote(s: GameState): void {
  const alive = alivePlayers(s);
  const votes = { ...s.finalVotes };
  s.log.push({ t: 'finalVote', round: s.round, votes });
  const unanimous = alive.every((p) => votes[p.id] === 'end');
  if (unanimous) {
    const eggs = aliveBadEggs(s).length;
    if (eggs > 0) end(s, 'badEggs', 'The cake was served... with a Bad Egg baked inside!');
    else end(s, 'faithful', 'A perfectly Faithful cake. The bakers split the pot!');
    return;
  }
  s.round += 1;
  enterTable(s);
}

// ---------- reducer ----------

/** Pure: returns a new state. Throws GameError for illegal actions. */
export function apply(state: GameState, action: Action): GameState {
  const s = structuredClone(state);
  step(s, action);
  return s;
}

function step(s: GameState, a: Action): void {
  if (s.phase === 'END') throw new GameError('The game is over');

  switch (a.type) {
    case 'join': {
      expect(s, 'LOBBY');
      if (s.players.length >= MAX_PLAYERS) throw new GameError('The kitchen is full');
      if (s.players.some((p) => p.id === a.id)) throw new GameError('Already joined');
      s.players.push({ id: a.id, name: a.name, role: 'faithful', alive: true, shielded: false });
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
      if (s.players.length < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} bakers`);
      const config: GameConfig = { ...defaultConfig(s.players.length), ...a.config };
      s.config = config;
      const eggs = shuffle(s, s.players).slice(0, config.badEggs);
      for (const e of eggs) player(s, e.id).role = 'badEgg';
      s.headBakerCursor = Math.floor(random(s) * s.players.length);
      s.log.push({ t: 'roles', badEggs: eggs.map((e) => e.id) });
      s.phase = 'ROLE_REVEAL';
      return;
    }

    case 'advance': {
      switch (s.phase) {
        case 'ROLE_REVEAL':
          return enterBreakfast(s);
        case 'BREAKFAST':
          return leaveBreakfast(s);
        case 'PANTRY_RESULT':
          return enterTable(s);
        case 'TABLE':
          return enterVote(s, null);
        case 'REVEAL':
          if (checkWin(s)) return;
          if (s.finalTable) return enterFinalVote(s);
          if (s.round === 1 && s.config!.quietFirstNight) {
            // Sleepy Start: the Bad Eggs get no first night.
            s.lastNight = { spoiled: [], shieldSaved: [], recruited: false };
            return enterBreakfast(s);
          }
          return enterNight(s);
        default:
          throw new GameError(`Can't advance from ${s.phase}`);
      }
    }

    case 'nominateCrew': {
      expect(s, 'PANTRY_NOMINATE');
      const pantry = s.pantry!;
      if (a.by !== pantry.headBaker) throw new GameError('Only the Head Baker picks the crew');
      const size = crewSize(alivePlayers(s).length, s.config);
      const crew = [...new Set(a.crew)];
      if (crew.length !== size) throw new GameError(`Pick exactly ${size} bakers`);
      crew.forEach((id) => requireAlive(s, id));
      pantry.crew = crew;
      s.phase = 'PANTRY_BAKE';
      return;
    }

    case 'addIngredient': {
      expect(s, 'PANTRY_BAKE');
      const pantry = s.pantry!;
      if (!pantry.crew.includes(a.by)) throw new GameError("You're not on the crew");
      if (a.ingredient === 'salt' && player(s, a.by).role !== 'badEgg') {
        throw new GameError('Faithful bakers only have sugar');
      }
      pantry.submissions[a.by] = a.ingredient;
      if (pantry.crew.every((id) => pantry.submissions[id])) resolvePantry(s);
      return;
    }

    case 'claimShield': {
      expect(s, 'PANTRY_RESULT');
      requireAlive(s, a.by);
      const pantry = s.pantry!;
      if (!pantry.success) throw new GameError('No Golden Whisk from a ruined bake');
      if (pantry.shieldClaimedBy) throw new GameError('The Golden Whisk is already taken');
      if (s.pot < s.config!.shieldCost) throw new GameError("The pot can't afford it");
      pantry.shieldClaimedBy = a.by;
      s.pot -= s.config!.shieldCost;
      player(s, a.by).shielded = true;
      s.log.push({ t: 'shield', round: s.round, by: a.by });
      return;
    }

    case 'point': {
      expect(s, 'TABLE');
      requireAlive(s, a.by);
      if (a.target === null) {
        delete s.points[a.by];
        return;
      }
      requireAlive(s, a.target);
      if (a.by === a.target) throw new GameError("You can't point at yourself");
      s.points[a.by] = a.target;
      return;
    }

    case 'vote': {
      expect(s, 'VOTE');
      const vote = s.vote!;
      requireAlive(s, a.by);
      requireAlive(s, a.target);
      if (a.by === a.target) throw new GameError("You can't banish yourself");
      if (vote.candidates && !vote.candidates.includes(a.target)) throw new GameError('Not a re-vote candidate');
      vote.ballots[a.by] = a.target;
      const voters = eligibleVoters(s);
      if (voters.every((id) => vote.ballots[id])) resolveVote(s);
      return;
    }

    case 'finalVote': {
      expect(s, 'FINAL_VOTE');
      requireAlive(s, a.by);
      s.finalVotes[a.by] = a.choice;
      if (alivePlayers(s).every((p) => s.finalVotes[p.id])) resolveFinalVote(s);
      return;
    }

    case 'nightChoice': {
      expect(s, 'NIGHT');
      const night = s.night!;
      const me = requireAlive(s, a.by);
      if (me.role !== 'badEgg') throw new GameError('Faithful bakers sleep at night');
      const c = a.choice;
      let choice: NightChoice;
      if (c.kind === 'doubleSpoil') {
        if (!night.doubleBatchAvailable) throw new GameError('Double Batch is unavailable');
        const [first, second] = c.targets;
        if (first === second) throw new GameError('Pick two different bakers');
        // Sorted so two Bad Eggs picking the same pair in a different order still agree.
        choice = { kind: 'doubleSpoil', targets: [first, second].sort() as [PlayerId, PlayerId] };
      } else {
        if (c.kind === 'recruit' && !night.recruitAvailable) throw new GameError('Recruitment is unavailable');
        choice = { kind: c.kind, target: c.target };
      }
      for (const id of choice.kind === 'doubleSpoil' ? choice.targets : [choice.target]) {
        if (requireAlive(s, id).role === 'badEgg') throw new GameError("Bad Eggs can't target each other");
      }
      night.choices[a.by] = choice;
      if (aliveBadEggs(s).every((p) => night.choices[p.id])) resolveNight(s);
      return;
    }

    case 'recruitResponse': {
      expect(s, 'RECRUIT_OFFER');
      if (a.by !== s.recruit.offeredTo) throw new GameError('No offer for you');
      return resolveRecruit(s, a.accept);
    }

    case 'timeout': {
      switch (s.phase) {
        case 'PANTRY_NOMINATE': {
          const crew = shuffle(s, alivePlayers(s)).slice(0, crewSize(alivePlayers(s).length, s.config));
          s.pantry!.crew = crew.map((p) => p.id);
          s.phase = 'PANTRY_BAKE';
          return;
        }
        case 'PANTRY_BAKE': {
          const pantry = s.pantry!;
          for (const id of pantry.crew) pantry.submissions[id] ??= 'sugar';
          return resolvePantry(s);
        }
        case 'VOTE':
          return resolveVote(s);
        case 'FINAL_VOTE':
          for (const p of alivePlayers(s)) s.finalVotes[p.id] ??= 'continue';
          return resolveFinalVote(s);
        case 'NIGHT':
          return resolveNight(s);
        case 'RECRUIT_OFFER':
          return resolveRecruit(s, false);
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
