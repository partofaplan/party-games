import { describe, expect, it } from 'vitest';
import {
  alivePlayers,
  aliveBadEggs,
  apply,
  createGame,
  crewSize,
  defaultConfig,
  GameError,
  viewFor,
  type Action,
  type GameState,
  type GameConfig,
} from '../src/index.js';

function lobby(n: number, seed = 1): GameState {
  let s = createGame(seed);
  for (let i = 0; i < n; i++) s = apply(s, { type: 'join', id: `p${i}`, name: `Baker ${i}` });
  return s;
}

function run(s: GameState, ...actions: Action[]): GameState {
  return actions.reduce(apply, s);
}

function started(n: number, seed = 1, config?: Partial<GameConfig>): GameState {
  return run(lobby(n, seed), { type: 'start', ...(config ? { config } : {}) });
}

/** One Bad Egg and no twists, whatever the balance table currently says for this size. */
const PLAIN: Partial<GameConfig> = { badEggs: 1, finalTableAt: 4, recruitment: false, doubleBatch: false, quietFirstNight: false };

const eggs = (s: GameState) => s.players.filter((p) => p.role === 'badEgg').map((p) => p.id);
const faithful = (s: GameState) => alivePlayers(s).filter((p) => p.role === 'faithful').map((p) => p.id);

/** ROLE_REVEAL -> PANTRY_NOMINATE */
function toPantry(s: GameState): GameState {
  return run(s, { type: 'advance' }, { type: 'advance' });
}

/** Nominate the first N alive players, everyone adds sugar. */
function sweetBake(s: GameState): GameState {
  const crew = alivePlayers(s).slice(0, crewSize(alivePlayers(s).length)).map((p) => p.id);
  s = apply(s, { type: 'nominateCrew', by: s.pantry!.headBaker, crew });
  for (const id of crew) s = apply(s, { type: 'addIngredient', by: id, ingredient: 'sugar' });
  return s;
}

/** All alive players vote for `target` (target votes for someone else). */
function banish(s: GameState, target: string): GameState {
  for (const p of alivePlayers(s)) {
    const t = p.id === target ? alivePlayers(s).find((x) => x.id !== target)!.id : target;
    s = apply(s, { type: 'vote', by: p.id, target: t });
  }
  return s;
}

describe('setup', () => {
  it('requires 6-16 players', () => {
    expect(() => run(lobby(5), { type: 'start' })).toThrow(GameError);
    let s = lobby(16);
    expect(() => apply(s, { type: 'join', id: 'x', name: 'x' })).toThrow(/full/);
  });

  it.each([
    [6, 2],
    [8, 2],
    [12, 3],
    [14, 2],
    [16, 4],
  ])('%i players get %i Bad Egg(s)', (n, expected) => {
    expect(eggs(started(n))).toHaveLength(expected);
  });

  it('is deterministic for a seed', () => {
    expect(eggs(started(10, 42))).toEqual(eggs(started(10, 42)));
  });
});

describe('pantry run', () => {
  it('adds to the pot when all sugar', () => {
    const s = sweetBake(toPantry(started(8)));
    expect(s.phase).toBe('PANTRY_RESULT');
    expect(s.pantry!.success).toBe(true);
    expect(s.pot).toBe(1000);
  });

  it('a single salt ruins the bake and reports the count', () => {
    let s = toPantry(started(8));
    const egg = eggs(s)[0]!;
    const others = faithful(s).slice(0, crewSize(8) - 1);
    s = apply(s, { type: 'nominateCrew', by: s.pantry!.headBaker, crew: [egg, ...others] });
    s = apply(s, { type: 'addIngredient', by: egg, ingredient: 'salt' });
    for (const id of others) s = apply(s, { type: 'addIngredient', by: id, ingredient: 'sugar' });
    expect(s.pantry!.salts).toBe(1);
    expect(s.pot).toBe(0);
  });

  it('faithful cannot add salt and only the head baker nominates', () => {
    let s = toPantry(started(8));
    const notHead = alivePlayers(s).find((p) => p.id !== s.pantry!.headBaker)!.id;
    expect(() => apply(s, { type: 'nominateCrew', by: notHead, crew: ['p0', 'p1', 'p2'] })).toThrow(/Head Baker/);
    const f = faithful(s).slice(0, 3);
    s = apply(s, { type: 'nominateCrew', by: s.pantry!.headBaker, crew: f });
    expect(() => apply(s, { type: 'addIngredient', by: f[0]!, ingredient: 'salt' })).toThrow(/sugar/);
  });

  it('golden whisk costs the pot and blocks a spoil', () => {
    let s = sweetBake(toPantry(started(8)));
    const target = faithful(s)[0]!;
    s = apply(s, { type: 'claimShield', by: target });
    expect(s.pot).toBe(500);
    expect(() => apply(s, { type: 'claimShield', by: faithful(s)[1]! })).toThrow(/taken/);
    s = run(s, { type: 'advance' }, { type: 'advance' });
    s = banish(s, faithful(s)[1]!);
    s = apply(s, { type: 'advance' });
    expect(s.phase).toBe('NIGHT');
    for (const e of aliveBadEggs(s)) s = apply(s, { type: 'nightChoice', by: e.id, choice: { kind: 'spoil', target } });
    expect(s.phase).toBe('BREAKFAST');
    expect(s.lastNight).toEqual({ spoiled: [], shieldSaved: [target], recruited: false });
    expect(s.players.find((p) => p.id === target)!.alive).toBe(true);
  });
});

describe('banishment', () => {
  it('an exact tie goes to a re-vote restricted to the tied players', () => {
    let s = run(sweetBake(toPantry(started(6, 1, PLAIN))), { type: 'advance' }, { type: 'advance' });
    const ids = alivePlayers(s).map((p) => p.id); // p0..p5
    const ballots: [string, string][] = [
      ['p0', 'p1'], ['p1', 'p0'], ['p2', 'p0'], ['p3', 'p1'], ['p4', 'p2'], ['p5', 'p3'],
    ];
    expect(ids).toHaveLength(6);
    for (const [by, target] of ballots) s = apply(s, { type: 'vote', by, target });
    expect(s.phase).toBe('VOTE');
    expect(s.vote!.isRevote).toBe(true);
    expect(s.vote!.candidates!.sort()).toEqual(['p0', 'p1']);
    expect(() => apply(s, { type: 'vote', by: 'p2', target: 'p3' })).toThrow(/candidate/);
    // Tie again: oven decides.
    for (const [by, target] of [['p0', 'p1'], ['p1', 'p0'], ['p2', 'p0'], ['p3', 'p1'], ['p4', 'p0'], ['p5', 'p1']]) {
      s = apply(s, { type: 'vote', by: by!, target: target! });
    }
    expect(s.phase).toBe('REVEAL');
    expect(s.log.some((e) => e.t === 'tieSpin')).toBe(true);
  });

  it('banishing the last Bad Egg wins for the Faithful', () => {
    let s = run(sweetBake(toPantry(started(6, 1, PLAIN))), { type: 'advance' }, { type: 'advance' });
    s = banish(s, eggs(s)[0]!);
    expect(s.phase).toBe('REVEAL');
    s = apply(s, { type: 'advance' });
    expect(s.phase).toBe('END');
    expect(s.winner).toBe('faithful');
  });
});

describe('night & recruitment', () => {
  it('bad eggs cannot target each other and faithful cannot act', () => {
    let s = run(sweetBake(toPantry(started(10))), { type: 'advance' }, { type: 'advance' });
    s = apply(banish(s, faithful(s)[0]!), { type: 'advance' });
    const [e1, e2] = eggs(s);
    expect(() => apply(s, { type: 'nightChoice', by: e1!, choice: { kind: 'spoil', target: e2! } })).toThrow();
    expect(() => apply(s, { type: 'nightChoice', by: faithful(s)[0]!, choice: { kind: 'spoil', target: e1! } })).toThrow(/sleep/);
    expect(() => apply(s, { type: 'nightChoice', by: e1!, choice: { kind: 'recruit', target: faithful(s)[0]! } })).toThrow(/unavailable/);
  });

  it('after a Bad Egg is banished, recruitment can flip a Faithful', () => {
    let s = run(sweetBake(toPantry(started(11))), { type: 'advance' }, { type: 'advance' });
    const [gone, stays] = eggs(s);
    s = apply(banish(s, gone!), { type: 'advance' });
    expect(s.night!.recruitAvailable).toBe(true);
    const target = faithful(s)[0]!;
    s = apply(s, { type: 'nightChoice', by: stays!, choice: { kind: 'recruit', target } });
    expect(s.phase).toBe('RECRUIT_OFFER');
    // The TV and bystanders just see night.
    expect(viewFor(s, 'host').phase).toBe('NIGHT');
    expect(viewFor(s, target).recruitOffer).toBe(true);
    s = apply(s, { type: 'recruitResponse', by: target, accept: true });
    expect(s.players.find((p) => p.id === target)!.role).toBe('badEgg');
    expect(s.phase).toBe('BREAKFAST');
  });

  it('refusing the recruitment ultimatum spoils you', () => {
    let s = run(sweetBake(toPantry(started(11))), { type: 'advance' }, { type: 'advance' });
    const [gone, stays] = eggs(s);
    s = apply(banish(s, gone!), { type: 'advance' });
    const target = faithful(s)[0]!;
    s = run(s,
      { type: 'nightChoice', by: stays!, choice: { kind: 'recruit', target } },
      { type: 'recruitResponse', by: target, accept: false },
    );
    expect(s.players.find((p) => p.id === target)!.alive).toBe(false);
  });
});

describe('final table', () => {
  function toFinal(): GameState {
    // 6 players, 1 egg; final table at 4. Banish one faithful, spoil one → 4 alive.
    let s = run(sweetBake(toPantry(started(6, 7, PLAIN))), { type: 'advance' }, { type: 'advance' });
    s = apply(banish(s, faithful(s)[0]!), { type: 'advance' });
    s = apply(s, { type: 'nightChoice', by: eggs(s)[0]!, choice: { kind: 'spoil', target: faithful(s)[0]! } });
    return apply(s, { type: 'advance' });
  }

  /** TABLE -> VOTE -> REVEAL -> whatever follows the reveal. */
  const banishAtTable = (s: GameState, id: string) => apply(banish(apply(s, { type: 'advance' }), id), { type: 'advance' });

  it('opens with a banishment, not a vote to end', () => {
    const s = toFinal();
    expect(alivePlayers(s)).toHaveLength(4);
    expect(s.finalTable).toBe(true);
    expect(s.phase).toBe('TABLE');
  });

  it('keeps the oven shut: nobody learns what a Final Table banishment was', () => {
    let s = toFinal();
    const out = faithful(s)[0]!;
    const witness = faithful(s)[1]!;
    s = banish(apply(s, { type: 'advance' }), out);
    expect(s.phase).toBe('REVEAL');
    for (const viewer of ['host', witness] as const) {
      const v = viewFor(s, viewer);
      expect(v.lastBanished).toEqual({ id: out });
      expect(v.players.find((p) => p.id === out)).toMatchObject({ alive: false, sealed: true });
      expect(v.players.find((p) => p.id === out)!.role).toBeUndefined();
    }
    // Bakers banished before the Final Table stay revealed.
    const earlier = s.players.find((p) => p.eliminatedBy === 'banished' && !p.sealed)!;
    expect(viewFor(s, 'host').players.find((p) => p.id === earlier.id)!.role).toBe('faithful');
    // The banished baker still knows their own role.
    expect(viewFor(s, out).lastBanished).toEqual({ id: out, role: 'faithful' });
  });

  it('does not end when the last Bad Egg is banished: the bakers must choose to serve', () => {
    let s = toFinal();
    s = banishAtTable(s, eggs(s)[0]!);
    expect(s.phase).toBe('FINAL_VOTE');
    expect(s.winner).toBeNull();
    for (const p of alivePlayers(s)) s = apply(s, { type: 'finalVote', by: p.id, choice: 'end' });
    expect(s.winner).toBe('faithful');
    // Only the three still at the table share the pot.
    expect(Object.keys(s.payouts).sort()).toEqual(alivePlayers(s).map((p) => p.id).sort());
    expect(Object.values(s.payouts).every((d) => d === Math.floor(s.pot / 3))).toBe(true);
    expect(viewFor(s, 'host').players.every((p) => p.role)).toBe(true);
  });

  it('unanimous end with an egg alive: Bad Eggs win and take the whole pot', () => {
    let s = toFinal();
    s = banishAtTable(s, faithful(s)[0]!);
    for (const p of alivePlayers(s)) s = apply(s, { type: 'finalVote', by: p.id, choice: 'end' });
    expect(s.winner).toBe('badEggs');
    expect(s.payouts).toEqual({ [eggs(s)[0]!]: s.pot });
  });

  it('any "keep baking" vote goes to another banishment, and only the split is public', () => {
    let s = toFinal();
    s = banishAtTable(s, faithful(s)[0]!);
    const round = s.round;
    const [first, ...rest] = alivePlayers(s);
    s = apply(s, { type: 'finalVote', by: first!.id, choice: 'continue' });
    for (const p of rest) s = apply(s, { type: 'finalVote', by: p.id, choice: 'end' });
    expect(s.phase).toBe('TABLE');
    expect(s.round).toBe(round + 1);
    const v = viewFor(s, 'host');
    expect(v.finalTally).toEqual({ end: 2, continue: 1 });
    expect(JSON.stringify(v)).not.toContain('"votes"');
  });

  it('ends on its own when two bakers are left', () => {
    // Egg caught first: two more Faithful banishments leave two Faithful.
    let s = toFinal();
    s = banishAtTable(s, eggs(s)[0]!);
    for (const p of alivePlayers(s)) s = apply(s, { type: 'finalVote', by: p.id, choice: 'continue' });
    s = banishAtTable(s, faithful(s)[0]!);
    expect(alivePlayers(s)).toHaveLength(2);
    expect(s.winner).toBe('faithful');

    // Egg never caught: the last two include the egg.
    s = toFinal();
    s = banishAtTable(s, faithful(s)[0]!);
    for (const p of alivePlayers(s)) s = apply(s, { type: 'finalVote', by: p.id, choice: 'continue' });
    s = banishAtTable(s, faithful(s)[0]!);
    expect(s.winner).toBe('badEggs');
  });
});

describe('sleepy start', () => {
  it('skips the first night only', () => {
    let s = run(sweetBake(toPantry(started(6, 5))), { type: 'advance' }, { type: 'advance' });
    expect(s.config!.quietFirstNight).toBe(true);
    s = apply(banish(s, faithful(s)[0]!), { type: 'advance' });
    expect(s.phase).toBe('BREAKFAST');
    expect(s.round).toBe(2);
    expect(alivePlayers(s)).toHaveLength(5);
    expect(viewFor(s, 'host').lastNight).toEqual({ spoiled: [] });
    // Round two ends with a real night.
    s = run(sweetBake(apply(s, { type: 'advance' })), { type: 'advance' }, { type: 'advance' });
    s = apply(banish(s, eggs(s)[0]!), { type: 'advance' });
    expect(s.phase).toBe('NIGHT');
  });
});

describe('kitchen table', () => {
  it('lets bakers point their whisk in public, and clears it for the next table', () => {
    let s = run(sweetBake(toPantry(started(6, 7, PLAIN))), { type: 'advance' });
    expect(s.phase).toBe('TABLE');
    const [a, b] = alivePlayers(s).map((p) => p.id);
    s = run(s, { type: 'point', by: a!, target: b! }, { type: 'point', by: b!, target: a! }, { type: 'point', by: b!, target: null });
    expect(viewFor(s, 'host').points).toEqual({ [a!]: b });
    expect(() => apply(s, { type: 'point', by: a!, target: a! })).toThrow(GameError);
    s = apply(s, { type: 'advance' });
    expect(() => apply(s, { type: 'point', by: a!, target: b! })).toThrow(GameError);
  });
});

describe('views keep secrets', () => {
  it('the TV and faithful never see living roles; eggs see each other', () => {
    const s = toPantry(started(10));
    const host = viewFor(s, 'host');
    expect(host.players.every((p) => p.role === undefined)).toBe(true);
    const f = faithful(s)[0]!;
    const fv = viewFor(s, f);
    expect(fv.players.filter((p) => p.role).map((p) => p.id)).toEqual([f]);
    const [e1, e2] = eggs(s);
    const ev = viewFor(s, e1!);
    expect(ev.players.filter((p) => p.role === 'badEgg').map((p) => p.id).sort()).toEqual([e1, e2].sort());
  });

  it('salt submissions are never exposed, only the count', () => {
    let s = toPantry(started(8));
    const egg = eggs(s)[0]!;
    const crew = [egg, ...faithful(s).slice(0, 2)];
    s = apply(s, { type: 'nominateCrew', by: s.pantry!.headBaker, crew });
    s = apply(s, { type: 'addIngredient', by: egg, ingredient: 'salt' });
    const json = JSON.stringify(viewFor(s, crew[1]!));
    expect(json).not.toContain('salt');
  });

  it('defaultConfig is sane for every size', () => {
    for (let n = 6; n <= 16; n++) {
      const c = defaultConfig(n);
      expect(c.badEggs).toBeGreaterThan(0);
      expect(c.finalTableAt).toBeLessThan(n);
    }
  });
});

describe('double batch', () => {
  /** 7 players with the power on, at the first night with a Faithful already banished. */
  function firstNight(): GameState {
    let s = run(sweetBake(toPantry(started(7, 3, { ...PLAIN, doubleBatch: true }))), { type: 'advance' }, { type: 'advance' });
    return apply(banish(s, faithful(s)[0]!), { type: 'advance' });
  }

  it('spoils two bakers in one night, once per game', () => {
    let s = firstNight();
    expect(s.night!.doubleBatchAvailable).toBe(true);
    const [a, b] = faithful(s);
    s = apply(s, { type: 'nightChoice', by: eggs(s)[0]!, choice: { kind: 'doubleSpoil', targets: [b!, a!] } });
    expect(s.phase).toBe('BREAKFAST');
    expect(s.lastNight!.spoiled.sort()).toEqual([a, b].sort());
    expect(alivePlayers(s)).toHaveLength(4);
    expect(s.doubleBatchUsed).toBe(true);
  });

  it('a Golden Whisk still saves one of the two', () => {
    let s = sweetBake(toPantry(started(7, 3, { ...PLAIN, doubleBatch: true })));
    const [safe, other, out] = faithful(s);
    s = run(s, { type: 'claimShield', by: safe! }, { type: 'advance' }, { type: 'advance' });
    s = apply(banish(s, out!), { type: 'advance' });
    s = apply(s, { type: 'nightChoice', by: eggs(s)[0]!, choice: { kind: 'doubleSpoil', targets: [safe!, other!] } });
    expect(s.lastNight).toEqual({ spoiled: [other], shieldSaved: [safe], recruited: false });
    // The room only hears who was spoiled, not that a shield was hit.
    expect(viewFor(s, 'host').lastNight).toEqual({ spoiled: [other] });
    expect(viewFor(s, eggs(s)[0]!).lastNight!.shieldSaved).toEqual([safe]);
  });

  it('is rejected when off, when too few bakers remain, or with bad targets', () => {
    let off = run(sweetBake(toPantry(started(7, 3, PLAIN))), { type: 'advance' }, { type: 'advance' });
    off = apply(banish(off, faithful(off)[0]!), { type: 'advance' });
    const [a, b] = faithful(off);
    expect(() => apply(off, { type: 'nightChoice', by: eggs(off)[0]!, choice: { kind: 'doubleSpoil', targets: [a!, b!] } })).toThrow(/unavailable/);

    const s = firstNight();
    const egg = eggs(s)[0]!;
    const f = faithful(s)[0]!;
    expect(() => apply(s, { type: 'nightChoice', by: egg, choice: { kind: 'doubleSpoil', targets: [f, f] } })).toThrow(/different/);
    expect(() => apply(s, { type: 'nightChoice', by: egg, choice: { kind: 'doubleSpoil', targets: [f, egg] } })).toThrow(/each other/);

    // 6 players: only 5 are alive on night one, below the 6-baker minimum.
    let small = run(sweetBake(toPantry(started(6, 3, { ...PLAIN, doubleBatch: true }))), { type: 'advance' }, { type: 'advance' });
    small = apply(banish(small, faithful(small)[0]!), { type: 'advance' });
    expect(small.night!.doubleBatchAvailable).toBe(false);
  });
});

describe('lobby', () => {
  it('lets a baker leave before the game starts, but not after', () => {
    let s = apply(lobby(7), { type: 'leave', id: 'p3' });
    expect(s.players.map((p) => p.id)).not.toContain('p3');
    s = apply(s, { type: 'start' });
    expect(() => apply(s, { type: 'leave', id: 'p0' })).toThrow(GameError);
  });
});
