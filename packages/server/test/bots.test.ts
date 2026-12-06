import { describe, expect, it } from 'vitest';
import { alivePlayers, apply, createGame, isKillerRole, viewFor, type GameConfig, type GameState, type PlayerId } from '../../engine/src/index.js';
import { Bot, botAvatar, BotTable, BOT_PARAMS, partnerPicks, type BotHost } from '../src/bots.js';
import type { ClientAction } from '../src/protocol.js';
import { cleanAvatar } from '../src/validate.js';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Spelled out, so the tests do not move when the balance table does. */
const CONFIG: GameConfig = { killers: 2, inspector: true, doctor: true, mastermind: false, opening: 'murder', doctorSelf: true };

/** An 8-guest game on its first night: two Killers, an Inspector, a Doctor and four plain Guests. */
function firstNight() {
  let s: GameState = createGame(11);
  for (let i = 0; i < 8; i++) s = apply(s, { type: 'join', id: `p${i}`, name: `B${i}` });
  s = apply(apply(s, { type: 'start', config: CONFIG }), { type: 'advance' });
  expect(s.phase).toBe('NIGHT');
  const of = (role: string) => s.players.filter((p) => p.role === role).map((p) => p.id);
  return { s, killers: of('killer'), guests: of('guest'), inspector: of('inspector')[0]!, doctor: of('doctor')[0]! };
}

/** The same game in the parlour the next morning. The Inspector spent the night on `suspect`. */
function inTheParlour(suspect?: PlayerId) {
  const start = firstNight();
  let { s } = start;
  const victim = start.guests[0]!;
  for (const p of alivePlayers(s)) {
    if (s.phase !== 'NIGHT') break;
    let target = isKillerRole(p.role) ? victim : alivePlayers(s).find((o) => o.id !== p.id && o.id !== victim)!.id;
    if (p.role === 'inspector' && suspect) target = suspect;
    s = apply(s, { type: 'nightPick', by: p.id, target });
  }
  s = apply(s, { type: 'advance' });
  expect(s.phase).toBe('PARLOUR');
  return { ...start, s, guests: start.guests.slice(1) };
}

function tableFor(said: string[], humans: string[], killers: string[] = []): BotTable {
  // A fixed "random" number: every player comes across the same, apart from the tell.
  return new BotTable({ say: (_from, text) => void said.push(text), isBot: (id) => !humans.includes(id), isKiller: (id) => killers.includes(id), nameOf: (id) => id }, () => 0.5);
}

function hostFor(acts: ClientAction[], said: string[], humans: string[], table = tableFor(said, humans)): BotHost {
  return { act: (a) => void acts.push(a), say: (t) => void said.push(t), timeLeft: () => 60_000, table };
}

describe('practice bots', () => {
  it('draws faces the server itself would accept', () => {
    for (let i = 0; i < 50; i++) {
      const avatar = botAvatar();
      expect(cleanAvatar(avatar)).toEqual(avatar);
    }
  });

  it('gives every role something legal to do at night', async () => {
    const { s } = firstNight();
    let state = s;
    for (const p of s.players) {
      const acts: ClientAction[] = [];
      const bot = new Bot(p.id, hostFor(acts, [], []), 0.001);
      bot.onState(viewFor(state, p.id));
      await wait(30);
      bot.stop();
      expect(acts).toHaveLength(1);
      const [act] = acts as Extract<ClientAction, { type: 'nightPick' }>[];
      state = apply(state, { type: 'nightPick', by: p.id, target: act!.target });
    }
    expect(state.phase).toBe('MORNING');
  });

  it('a Killer bot picks a Guest to murder when left alone', async () => {
    const { s, killers } = firstNight();
    const acts: ClientAction[] = [];
    const bot = new Bot(killers[0]!, hostFor(acts, [], []), 0.001);
    bot.onState(viewFor(s, killers[0]!));
    await wait(40);
    expect(acts[0]).toMatchObject({ type: 'nightPick' });
    expect(killers).not.toContain((acts[0] as Extract<ClientAction, { type: 'nightPick' }>).target);
    bot.stop();
  });

  it('a Killer bot with a person for a partner picks on the same clock as everyone else', async () => {
    const { s, killers } = firstNight();
    const [botId, partnerId] = killers as [string, string];
    const acts: ClientAction[] = [];
    const bot = new Bot(botId, hostFor(acts, [], [partnerId]), 0.001);
    bot.onState(viewFor(s, botId));
    await wait(40);
    // Holding back for the person would show on the TV's "ready" count who the Killers are.
    expect(acts).toHaveLength(1);
    bot.stop();
  });

  it('a Killer bot that picks after its partner copies them', async () => {
    const { s, killers, guests } = firstNight();
    const [botId, partnerId] = killers as [string, string];
    const acts: ClientAction[] = [];
    const bot = new Bot(botId, hostFor(acts, [], [partnerId]), 0.001);
    bot.onState(viewFor(apply(s, { type: 'nightPick', by: partnerId, target: guests[2]! }), botId));
    await wait(40);
    expect(acts).toEqual([{ type: 'nightPick', target: guests[2] }]);
    bot.stop();
  });

  it("a Killer bot that already picked switches to a person's victim before their pick lands", () => {
    const { s, killers, guests, inspector } = firstNight();
    const [botId, partnerId] = killers as [string, string];
    const isBot = (id: PlayerId) => id !== partnerId && id !== inspector;
    // Nothing to switch until the bot has picked, and only a person who is a Killer is followed.
    expect(partnerPicks(s, partnerId, guests[2]!, isBot)).toEqual([]);
    let night = apply(s, { type: 'nightPick', by: botId, target: guests[0]! });
    expect(partnerPicks(night, inspector, guests[2]!, isBot)).toEqual([]);
    expect(partnerPicks(night, partnerId, guests[0]!, isBot)).toEqual([]);
    const follow = partnerPicks(night, partnerId, guests[2]!, isBot);
    expect(follow).toEqual([{ type: 'nightPick', by: botId, target: guests[2] }]);
    // Everybody else is in, so the person's pick is the one that ends the night: no split, no coin.
    for (const p of alivePlayers(night)) if (!killers.includes(p.id)) night = apply(night, { type: 'nightPick', by: p.id, target: p.id === guests[2] ? guests[1]! : p.role === 'doctor' ? guests[3]! : guests[2]! });
    night = [...follow, { type: 'nightPick' as const, by: partnerId, target: guests[2]! }].reduce(apply, night);
    expect(night.phase).toBe('MORNING');
    expect(night.lastNight).toMatchObject({ attacked: guests[2] });
  });

  it('a Guest bot acts on what the table talk gave away', async () => {
    const { s, killers, guests } = inTheParlour();
    // The room's read: one Killer let something slip, everybody else came across the same.
    const table = tableFor([], [], [killers[1]!]);
    const bot = new Bot(guests[0]!, hostFor([], [], [], table), 0.001, () => 0.5);
    bot.onState(viewFor(s, guests[0]!));
    await wait(40);
    // Accusations are table talk between bots: nothing is sent to the game, or shown to the room.
    expect(table.accusers(s.round)).toEqual([[guests[0], killers[1]]]);
    bot.stop();
  });

  it("a Killer bot follows the Guests' suspicions, not its partner's accusation", async () => {
    const { s, killers, guests } = inTheParlour();
    const table = tableFor([], []);
    table.accuse(s.round, killers[1]!, guests[0]!);
    table.accuse(s.round, guests[2]!, guests[1]!);
    const bot = new Bot(killers[0]!, hostFor([], [], [], table), 0.001, () => 0.5);
    bot.onState(viewFor(s, killers[0]!));
    await wait(40);
    // Two Killers piling onto one Guest by themselves would win every bot game.
    expect(table.accusers(s.round)).toContainEqual([killers[0], guests[1]]);
    bot.stop();
  });

  it('never sends anything to the game during the discussion', async () => {
    const { s } = inTheParlour();
    const acts: ClientAction[] = [];
    const table = tableFor([], []);
    const bots = alivePlayers(s).map((p) => new Bot(p.id, hostFor(acts, [], [], table), 0.001));
    for (const bot of bots) bot.onState(viewFor(s, bot.id));
    await wait(60);
    expect(acts).toEqual([]);
    expect(table.accusers(s.round).length).toBeGreaterThan(0);
    for (const bot of bots) bot.stop();
  });

  it('an Inspector bot names the Killer it found, and the table turns on them', async () => {
    const start = firstNight();
    const { s, killers, inspector, guests } = inTheParlour(start.killers[0]);
    const said: string[] = [];
    const table = tableFor(said, []);
    const sleuth = new Bot(inspector, hostFor([], said, [], table), 0.001, () => 0.5);
    sleuth.onState(viewFor(s, inspector));
    await wait(40);
    expect(said.join('\n')).toMatch(/I am the Inspector/);
    expect(table.accusers(s.round)).toContainEqual([inspector, killers[0]]);
    expect(table.suspicion(killers[0]!) - table.suspicion(guests[1]!)).toBeCloseTo(BOT_PARAMS.belief);
    expect(table.claimants()).toEqual([[inspector, 'inspector']]);
    // Another Guest at the same table now accuses the Killer too...
    const guest = new Bot(guests[1]!, hostFor([], [], [], table), 0.001, () => 0.5);
    guest.onState(viewFor(s, guests[1]!));
    await wait(40);
    expect(table.accusers(s.round)).toContainEqual([guests[1], killers[0]]);
    sleuth.stop();
    guest.stop();
    // ...and once the day is done, the Killers know exactly who to visit.
    let next = apply(s, { type: 'advance' });
    for (const p of alivePlayers(next)) next = apply(next, { type: 'vote', by: p.id, target: p.id === guests[2] ? guests[1]! : guests[2]! });
    next = apply(next, { type: 'advance' });
    expect(next.phase).toBe('NIGHT');
    const plot: ClientAction[] = [];
    const killer = new Bot(killers[1]!, hostFor(plot, [], [], table), 0.001, () => 0.5);
    killer.onState(viewFor(next, killers[1]!));
    await wait(40);
    expect(plot).toEqual([{ type: 'nightPick', target: inspector }]);
    killer.stop();
  });

  it('stays silent and still once it is a ghost, and starts afresh after the lobby', async () => {
    const { s, killers } = firstNight();
    const acts: ClientAction[] = [];
    const bot = new Bot(killers[0]!, hostFor(acts, [], []), 0.001);
    const view = viewFor(s, killers[0]!);
    bot.onState({ ...view, me: { ...view.me!, alive: false } });
    await wait(40);
    expect(acts).toEqual([]);
    // Back in the lobby it drops whatever it had planned; a new game gets a fresh plan.
    bot.onState(view);
    bot.onState(viewFor(createGame(1), 'host'));
    await wait(40);
    expect(acts).toEqual([]);
    bot.onState(view);
    await wait(40);
    expect(acts).toHaveLength(1);
    bot.stop();
  });
});
