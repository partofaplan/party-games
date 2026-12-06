import { describe, expect, it } from 'vitest';
import {
  alivePlayers,
  apply,
  createGame,
  defaultConfig,
  GameError,
  isKillerRole,
  MAX_PLAYERS,
  MIN_PLAYERS,
  rolesFor,
  viewFor,
  type GameConfig,
  type GameState,
  type PlayerId,
  type Role,
} from '../src/index.js';

/** Spelled out, so these tests do not move when the balance table does. */
const PLAIN: GameConfig = { killers: 2, inspector: true, doctor: true, mastermind: false, opening: 'murder', doctorSelf: true };

function lobby(n: number, seed = 7): GameState {
  let s = createGame(seed);
  for (let i = 0; i < n; i++) s = apply(s, { type: 'join', id: `p${i}`, name: `P${i}` });
  return s;
}

/** A game of `n` on its first night (or in the parlour, with a 'day' opening). */
function started(n: number, seed = 7, config: Partial<GameConfig> = {}): GameState {
  return apply(apply(lobby(n, seed), { type: 'start', config: { ...PLAIN, ...config } }), { type: 'advance' });
}

const ids = (s: GameState, role: Role) => s.players.filter((p) => p.role === role).map((p) => p.id);
const one = (s: GameState, role: Role) => ids(s, role)[0]!;
const killers = (s: GameState) => s.players.filter((p) => isKillerRole(p.role)).map((p) => p.id);
const living = (s: GameState) => alivePlayers(s).map((p) => p.id);

/** Everybody picks: Killers `victim`, the Doctor `patient`, the Inspector `suspect`; plain Guests pick anyone. */
function night(s: GameState, plan: { victim?: PlayerId; patient?: PlayerId; suspect?: PlayerId } = {}): GameState {
  const victim = plan.victim ?? living(s).find((id) => !killers(s).includes(id))!;
  for (const p of alivePlayers(s)) {
    if (s.phase !== 'NIGHT') break;
    const others = living(s).filter((id) => id !== p.id);
    let target = others[0]!;
    if (isKillerRole(p.role)) target = victim;
    // Left to themselves, the Doctor never gets in the way.
    else if (p.role === 'doctor') target = plan.patient ?? others.find((id) => id !== s.lastGuarded && id !== victim)!;
    else if (p.role === 'inspector') target = plan.suspect ?? target;
    s = apply(s, { type: 'nightPick', by: p.id, target });
  }
  return s;
}

/** Morning, parlour, and a vote in which everybody locks up `target` (who votes for someone else). */
function lockUp(s: GameState, target: PlayerId): GameState {
  if (s.phase === 'MORNING') s = apply(s, { type: 'advance' });
  if (s.phase === 'PARLOUR') s = apply(s, { type: 'advance' });
  for (const id of living(s)) {
    if (s.phase !== 'VOTE') break;
    s = apply(s, { type: 'vote', by: id, target: id === target ? living(s).find((x) => x !== target)! : target });
  }
  return s;
}

describe('lobby and start', () => {
  it('needs enough guests and holds no more than the maximum', () => {
    expect(() => apply(lobby(MIN_PLAYERS - 1), { type: 'start' })).toThrow(GameError);
    expect(() => apply(lobby(MAX_PLAYERS), { type: 'join', id: 'x', name: 'X' })).toThrow(/full/);
  });

  it('deals exactly the roles the config asks for', () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      const config = defaultConfig(n);
      const s = apply(lobby(n, n), { type: 'start' });
      expect(s.players.map((p) => p.role).sort()).toEqual(rolesFor(config, n).sort());
      expect(killers(s)).toHaveLength(config.killers);
      expect(ids(s, 'inspector')).toHaveLength(config.inspector ? 1 : 0);
      expect(ids(s, 'doctor')).toHaveLength(config.doctor ? 1 : 0);
      expect(ids(s, 'mastermind')).toHaveLength(config.mastermind ? 1 : 0);
      // Never so many Killers that one bad day ends it before anybody has spoken twice.
      expect(config.killers * 3).toBeLessThanOrEqual(n);
    }
  });

  it('is deterministic for a seed', () => {
    const play = () => lockUp(night(started(9, 42)), 'p3');
    expect(play()).toEqual(play());
  });

  it('can open with the how-to-play intro', () => {
    const s = apply(lobby(6), { type: 'start', tutorial: true });
    expect(s.phase).toBe('TUTORIAL');
    expect(apply(s, { type: 'advance' }).phase).toBe('ROLE_REVEAL');
  });

  it('lets a guest leave the lobby, but not a game', () => {
    expect(apply(lobby(6), { type: 'leave', id: 'p2' }).players).toHaveLength(5);
    expect(() => apply(started(6), { type: 'leave', id: 'p2' })).toThrow(GameError);
  });
});

describe('the night', () => {
  it('waits for every living player, so busy thumbs give nothing away', () => {
    let s = started(8);
    const everyone = living(s);
    for (const id of everyone.slice(0, -1)) {
      const target = everyone.find((t) => t !== id && !(killers(s).includes(id) && killers(s).includes(t)))!;
      s = apply(s, { type: 'nightPick', by: id, target });
      expect(s.phase).toBe('NIGHT');
    }
    const last = everyone.at(-1)!;
    s = apply(s, { type: 'nightPick', by: last, target: everyone.find((t) => t !== last && !(killers(s).includes(last) && killers(s).includes(t)))! });
    expect(s.phase).toBe('MORNING');
  });

  it('murders the Killers\' victim and shows the room who died', () => {
    const s0 = started(8);
    const victim = one(s0, 'guest');
    const s = night(s0, { victim });
    expect(s.phase).toBe('MORNING');
    expect(s.players.find((p) => p.id === victim)).toMatchObject({ alive: false, eliminatedBy: 'murdered' });
    expect(viewFor(s, 'host').lastNight).toEqual({ round: 1, murdered: victim, survived: false });
    // The dead show their role.
    expect(viewFor(s, 'host').players.find((p) => p.id === victim)!.role).toBe('guest');
  });

  it('lets the Doctor save the victim, and tells only the right people the details', () => {
    const s0 = started(8);
    const victim = one(s0, 'guest');
    const s = night(s0, { victim, patient: victim });
    expect(living(s)).toHaveLength(8);
    expect(viewFor(s, 'host').lastNight).toEqual({ round: 1, murdered: null, survived: true });
    expect(viewFor(s, one(s, 'doctor')).lastNight).toMatchObject({ iSavedThem: true });
    expect(viewFor(s, killers(s)[0]!).lastNight).toMatchObject({ attacked: victim });
    expect(viewFor(s, victim).lastNight).toEqual({ round: 1, murdered: null, survived: true });
  });

  it('stops the Doctor guarding the same guest two nights running', () => {
    let s = started(9);
    const doctor = one(s, 'doctor');
    const patient = ids(s, 'guest')[0]!;
    const victim = ids(s, 'guest')[1]!;
    s = night(s, { victim, patient });
    s = lockUp(s, ids(s, 'guest')[2]!);
    s = apply(s, { type: 'advance' });
    expect(s.phase).toBe('NIGHT');
    expect(viewFor(s, doctor).night!.cantGuard).toBe(patient);
    expect(viewFor(s, 'host').night!.cantGuard).toBeUndefined();
    expect(() => apply(s, { type: 'nightPick', by: doctor, target: patient })).toThrow(/last night/);
    expect(() => apply(s, { type: 'nightPick', by: doctor, target: doctor })).not.toThrow();
  });

  it('can forbid the Doctor from being their own patient', () => {
    const s = started(8, 7, { doctorSelf: false });
    expect(() => apply(s, { type: 'nightPick', by: one(s, 'doctor'), target: one(s, 'doctor') })).toThrow(/own patient/);
  });

  it('tells the Inspector the truth about a Killer and about a Guest', () => {
    let s = started(9);
    const inspector = one(s, 'inspector');
    const killer = one(s, 'killer');
    s = night(s, { suspect: killer, victim: ids(s, 'guest')[0]! });
    expect(viewFor(s, inspector).findings).toEqual([{ round: 1, target: killer, killer: true }]);
    // Nobody else gets to see it.
    expect(viewFor(s, 'host').findings).toBeNull();
    expect(viewFor(s, killer).findings).toBeNull();
    s = lockUp(s, ids(s, 'guest')[1]!);
    s = night(apply(s, { type: 'advance' }), { suspect: one(s, 'doctor'), victim: ids(s, 'guest')[2]! });
    expect(viewFor(s, inspector).findings).toHaveLength(2);
    expect(viewFor(s, inspector).findings![1]).toMatchObject({ killer: false });
  });

  it('hides the Mastermind from the Inspector', () => {
    const s0 = started(9, 7, { mastermind: true });
    expect(ids(s0, 'mastermind')).toHaveLength(1);
    expect(ids(s0, 'killer')).toHaveLength(1);
    const s = night(s0, { suspect: one(s0, 'mastermind'), victim: ids(s0, 'guest')[0]! });
    expect(s.findings).toEqual([{ round: 1, target: one(s0, 'mastermind'), killer: false }]);
  });

  it('keeps Killers off each other and everyone else off themselves', () => {
    const s = started(8);
    const [a, b] = killers(s);
    expect(() => apply(s, { type: 'nightPick', by: a!, target: b! })).toThrow(/each other/);
    expect(() => apply(s, { type: 'nightPick', by: one(s, 'guest'), target: one(s, 'guest') })).toThrow(/somebody else/);
    expect(() => apply(s, { type: 'nightPick', by: one(s, 'inspector'), target: one(s, 'inspector') })).toThrow(GameError);
  });

  it('settles disagreeing Killers by majority, and lets fate pick when they sleep through it', () => {
    let s = started(12, 3, { killers: 3 });
    const [a, b, c] = killers(s);
    const [x, y] = ids(s, 'guest');
    s = apply(s, { type: 'nightPick', by: a!, target: x! });
    s = apply(s, { type: 'nightPick', by: b!, target: y! });
    s = apply(s, { type: 'nightPick', by: c!, target: y! });
    s = apply(s, { type: 'timeout' });
    expect(s.lastNight!.attacked).toBe(y);

    const asleep = apply(started(8), { type: 'timeout' });
    expect(asleep.lastNight!.murdered).not.toBeNull();
    expect(killers(asleep)).not.toContain(asleep.lastNight!.murdered);
  });

  it('lets everybody change their mind until the night is over', () => {
    let s = started(8);
    const k = killers(s)[0]!;
    const [x, y] = ids(s, 'guest');
    s = apply(s, { type: 'nightPick', by: k, target: x! });
    s = apply(s, { type: 'nightPick', by: k, target: y! });
    expect(viewFor(s, k).night).toMatchObject({ myPick: y, killerPicks: { [k]: y } });
    expect(viewFor(s, x!).night!.killerPicks).toBeUndefined();
    expect(viewFor(s, 'host').night!.ready).toEqual([k]);
  });

  it('has a quiet first night when asked: nobody dies, but the Inspector still looks', () => {
    let s = started(6, 7, { opening: 'quiet' });
    expect(viewFor(s, 'host').night!.quiet).toBe(true);
    s = night(s, { suspect: one(s, 'killer') });
    expect(living(s)).toHaveLength(6);
    expect(viewFor(s, 'host').lastNight).toEqual({ round: 1, murdered: null, survived: false });
    expect(s.findings).toHaveLength(1);
    s = lockUp(s, one(s, 'guest'));
    s = apply(s, { type: 'advance' });
    expect(s.night!.quiet).toBe(false);
  });

  it("can skip the first night altogether with a 'day' opening", () => {
    let s = started(7, 7, { opening: 'day' });
    expect(s).toMatchObject({ phase: 'PARLOUR', round: 1, lastNight: null });
    s = lockUp(s, one(s, 'guest'));
    s = apply(s, { type: 'advance' });
    expect(s).toMatchObject({ phase: 'NIGHT', round: 2 });
  });
});

describe('the parlour and the vote', () => {
  it('locks up the guest with the most votes and opens the door on their role', () => {
    const s0 = night(started(8));
    const killer = one(s0, 'killer');
    const s = lockUp(s0, killer);
    expect(s.phase).toBe('REVEAL');
    expect(s.lastCellar).toEqual({ id: killer, role: 'killer' });
    expect(viewFor(s, 'host').lastCellar).toEqual({ id: killer, role: 'killer' });
    expect(Object.keys(viewFor(s, 'host').revealedBallots!)).toHaveLength(living(s0).length);
  });

  it('keeps ballots secret until they are all in', () => {
    let s = apply(apply(night(started(8)), { type: 'advance' }), { type: 'advance' });
    const [a, b, c] = living(s);
    s = apply(s, { type: 'vote', by: a!, target: b! });
    expect(viewFor(s, c!).vote).toEqual({ candidates: null, isRevote: false, voted: [a] });
    expect(viewFor(s, a!).vote!.myBallot).toBe(b);
    expect(viewFor(s, c!).revealedBallots).toBeNull();
    expect(() => apply(s, { type: 'vote', by: a!, target: a! })).toThrow(/yourself/);
  });

  it('re-votes between tied guests, then lets the cellar door pick', () => {
    let s = apply(apply(night(started(9)), { type: 'advance' }), { type: 'advance' });
    const everyone = living(s);
    const [a, b] = everyone;
    everyone.forEach((id, i) => {
      if (s.phase === 'VOTE' && !s.vote!.isRevote) s = apply(s, { type: 'vote', by: id, target: id === a ? b! : id === b ? a! : i % 2 ? a! : b! });
    });
    expect(s.vote!.isRevote).toBe(true);
    expect([...s.vote!.candidates!].sort()).toEqual([a, b].sort());
    expect(() => apply(s, { type: 'vote', by: everyone[2]!, target: everyone[3]! })).toThrow(/re-vote/);
    s = apply(s, { type: 'timeout' });
    expect(s.phase).toBe('REVEAL');
    expect([a, b]).toContain(s.lastCellar!.id);
    expect(s.log.some((e) => e.t === 'tieSpin')).toBe(true);
  });

  it('refuses ghosts', () => {
    const s0 = started(8);
    const victim = one(s0, 'guest');
    const s = apply(apply(night(s0, { victim }), { type: 'advance' }), { type: 'advance' });
    expect(() => apply(s, { type: 'vote', by: victim, target: living(s)[0]! })).toThrow(/ghost/);
  });
});

describe('winning', () => {
  it('goes to the Guests once every Killer is in the cellar', () => {
    let s = night(started(8));
    const [a, b] = killers(s);
    s = apply(lockUp(s, a!), { type: 'advance' });
    expect(s.phase).toBe('NIGHT');
    s = night(s);
    s = apply(lockUp(s, b!), { type: 'advance' });
    expect(s).toMatchObject({ phase: 'END', winner: 'guests' });
  });

  it('goes to the Killers once they are no longer outnumbered, after the room has seen the body', () => {
    let s = started(7);
    const guests = s.players.filter((p) => !isKillerRole(p.role)).map((p) => p.id);
    s = night(s, { victim: guests[0]! });
    s = apply(lockUp(s, guests[1]!), { type: 'advance' });
    expect(s.phase).toBe('NIGHT');
    // Two Killers and three Guests go to bed; two of each wake up.
    s = night(s, { victim: guests[2]! });
    expect(s.phase).toBe('MORNING');
    expect(s.winner).toBeNull();
    s = apply(s, { type: 'advance' });
    expect(s).toMatchObject({ phase: 'END', winner: 'killers' });
    expect(() => apply(s, { type: 'advance' })).toThrow(/over/);
  });

  it('always finishes, whatever the seats do', () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      let s = apply(lobby(n, n * 31), { type: 'start' });
      for (let i = 0; i < 200 && s.phase !== 'END'; i++) s = apply(s, { type: 'timeout' });
      expect(s.phase).toBe('END');
    }
  });
});

describe('what each seat can see', () => {
  it('shows a living Guest no role but their own', () => {
    const s = started(9);
    const guest = one(s, 'guest');
    const view = viewFor(s, guest);
    expect(view.me).toEqual({ id: guest, role: 'guest', alive: true });
    expect(view.players.filter((p) => p.role).map((p) => p.id)).toEqual([guest]);
    expect(viewFor(s, 'host').players.some((p) => p.role)).toBe(false);
  });

  it('shows Killers each other, Mastermind included', () => {
    const s = started(12, 5, { killers: 3, mastermind: true });
    const view = viewFor(s, one(s, 'killer'));
    expect(view.players.filter((p) => p.role).map((p) => p.role).sort()).toEqual(['killer', 'killer', 'mastermind']);
  });

  it('shows a ghost everything, and everyone everything at the end', () => {
    const s0 = started(8);
    const victim = one(s0, 'guest');
    const s = night(s0, { victim });
    expect(viewFor(s, victim).players.every((p) => p.role)).toBe(true);
    expect(viewFor(s, living(s).find((id) => s.players.find((p) => p.id === id)!.role === 'guest')!).players.filter((p) => p.role)).toHaveLength(2);
    let end = s;
    for (let i = 0; i < 100 && end.phase !== 'END'; i++) end = apply(end, { type: 'timeout' });
    expect(viewFor(end, 'host').players.every((p) => p.role)).toBe(true);
  });

  it('keeps the guest being locked up in the dark until the reveal is over', () => {
    const s0 = started(8);
    const accused = one(s0, 'guest');
    const reveal = lockUp(night(s0, { victim: ids(s0, 'guest')[1]! }), accused);
    expect(reveal.phase).toBe('REVEAL');
    // Their phone must not list every role while the TV is still reading out ballots.
    const stairs = viewFor(reveal, accused);
    expect(stairs.me).toMatchObject({ alive: false });
    expect(stairs.players.filter((p) => p.role && p.alive).map((p) => p.id)).toEqual([]);
    const after = apply(reveal, { type: 'advance' });
    expect(after.phase).toBe('NIGHT');
    expect(viewFor(after, accused).players.every((p) => p.role)).toBe(true);
  });

  it('makes the dealt roles public knowledge', () => {
    expect(viewFor(started(8), 'host').rules).toEqual(PLAIN);
    expect(viewFor(lobby(6), 'host').rules).toBeNull();
  });
});
