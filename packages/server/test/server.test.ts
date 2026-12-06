import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { AVATAR_BODIES, NAME_MAX, type Avatar, type ClientAction, type ClientToServerEvents, type ServerToClientEvents, type StateMessage } from '../src/protocol.js';
import { isKillerRole, MAX_PLAYERS, type GameConfig } from '../../engine/src/index.js';
import { BOT_NAMES } from '../src/bots.js';
import type { RecordedEvent } from '../src/recorder.js';
import { oldRulesGames, parseRecording, renderGame, renderOverall, signals, summarize } from '../src/report.js';
import { startServer } from '../src/server.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type Server = Awaited<ReturnType<typeof startServer>>;

/** Every phase lasts a few milliseconds, so a whole game runs in well under a second. */
const FAST = {
  TUTORIAL: 10, ROLE_REVEAL: 10, NIGHT: 500, MORNING: 10, PARLOUR: 10, VOTE: 500, REVOTE: 500, REVEAL: 10,
};

let server: Server;
let sockets: ClientSocket[] = [];

beforeEach(async () => {
  server = await startServer({ port: 0, timers: FAST, publicUrl: 'http://tv.test' });
});

afterEach(async () => {
  for (const s of sockets) s.disconnect();
  sockets = [];
  await server.close();
});

/** A connected client that remembers every state message it was sent. */
class Client {
  readonly history: StateMessage[] = [];
  closedReason: string | null = null;
  token = '';
  playerId = '';
  private waiters: (() => void)[] = [];

  constructor(readonly socket: ClientSocket) {
    socket.on('state', (msg) => {
      this.history.push(msg);
      this.waiters.splice(0).forEach((w) => w());
    });
    socket.on('room:closed', (reason) => {
      this.closedReason = reason;
      this.waiters.splice(0).forEach((w) => w());
    });
  }

  get latest(): StateMessage {
    return this.history.at(-1)!;
  }

  /** A test may end mid-game, with answers still in flight: those just count as refused. */
  act(action: ClientAction) {
    return this.socket.emitWithAck('game:action', action).catch(() => ({ ok: false as const, error: 'disconnected' }));
  }

  /** Resolves once `check` passes against this client's latest state. */
  async until(check: (c: Client) => boolean, ms = 4000): Promise<void> {
    const giveUp = Date.now() + ms;
    while (!check(this)) {
      const left = giveUp - Date.now();
      if (left <= 0) throw new Error(`Timed out waiting; last phase ${this.history.at(-1)?.view.phase}`);
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, left);
        this.waiters.push(() => (clearTimeout(t), resolve()));
      });
    }
  }
}

async function connect(): Promise<Client> {
  const socket: ClientSocket = io(`http://localhost:${server.port}`, { transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return new Client(socket);
}

async function createRoom(): Promise<{ host: Client; code: string }> {
  const host = await connect();
  const res = await host.socket.emitWithAck('room:create');
  if (!res.ok) throw new Error(res.error);
  host.token = res.token;
  return { host, code: res.code };
}

async function join(code: string, name: string): Promise<Client> {
  const client = await connect();
  const res = await client.socket.emitWithAck('room:join', { code, name });
  if (!res.ok) throw new Error(res.error);
  client.token = res.token;
  client.playerId = res.playerId;
  return client;
}

async function roomWith(n: number) {
  const { host, code } = await createRoom();
  const players: Client[] = [];
  for (let i = 0; i < n; i++) players.push(await join(code, `Guest${i}`));
  await host.until((h) => h.latest?.view.players.length === n);
  return { host, code, players };
}

/**
 * Makes a client play: whenever it is sent a state, it does whatever is being asked of it.
 * `killerIds` is the test's own all-seeing list. Clients use it to spare the Killers in the
 * first vote, which guarantees every game reaches a murder.
 */
function autoplay(c: Client, killerIds: Set<string>): void {
  c.socket.on('state', ({ view }) => {
    const me = view.me;
    if (me && isKillerRole(me.role)) killerIds.add(me.id);
    if (!me?.alive) return;
    const others = view.players.filter((p) => p.alive && p.id !== me.id);
    const { vote, night } = view;
    switch (view.phase) {
      case 'VOTE':
        if (vote && !vote.myBallot) {
          const options = others.filter((p) => !vote.candidates || vote.candidates.includes(p.id));
          const pickFrom = view.round === 1 ? options.filter((p) => !killerIds.has(p.id)) : options;
          const target = pickFrom[0] ?? options[0];
          if (target) void c.act({ type: 'vote', target: target.id });
        }
        break;
      case 'NIGHT':
        if (night && !night.myPick) {
          // Killers see each other's roles and must not pick one another; nobody else sees any.
          const target = others.find((p) => !(p.role && isKillerRole(p.role)) && p.id !== night.cantGuard);
          if (target) void c.act({ type: 'nightPick', target: target.id });
        }
        break;
    }
  });
}

describe('lobby', () => {
  it('creates a room with a 4-letter code and a join link', async () => {
    const { host, code } = await createRoom();
    expect(code).toMatch(/^[A-Z]{4}$/);
    await host.until((h) => h.history.length > 0);
    expect(host.latest.view.phase).toBe('LOBBY');
    expect(host.latest.room).toMatchObject({ code, joinUrl: `http://tv.test/?room=${code}`, hostConnected: true, vipId: null });
  });

  it('seats guests, tidies their names, and makes the first one the VIP', async () => {
    const { host, code } = await createRoom();
    const first = await join(code.toLowerCase(), '  Chef   Zed  ');
    const second = await join(code, 'An extremely long guest name');
    await host.until((h) => h.latest.room.connected.length === 2);
    expect(host.latest.view.players.map((p) => p.name)).toEqual(['Chef Zed', 'An extremely']);
    expect(host.latest.room.vipId).toBe(first.playerId);
    expect(host.latest.room.connected.sort()).toEqual([first.playerId, second.playerId].sort());
  });

  it('turns away bad codes, blank names, duplicate names, and a 17th guest', async () => {
    const { code, players } = await roomWith(16);
    const stranger = await connect();
    const tryJoin = (c: string, name: string) => stranger.socket.emitWithAck('room:join', { code: c, name });
    expect(await tryJoin('ZZZZ', 'Sam')).toMatchObject({ ok: false, error: expect.stringMatching(/find that room/) });
    expect(await tryJoin('nope!', 'Sam')).toMatchObject({ ok: false });
    expect(await tryJoin(code, '   ')).toMatchObject({ ok: false, error: 'Enter a name' });
    expect(await tryJoin(code, 'guest3')).toMatchObject({ ok: false, error: 'That name is taken' });
    expect(await tryJoin(code, 'Sam')).toMatchObject({ ok: false, error: 'The manor is full' });
    expect(players).toHaveLength(16);
  });

  it('lets guests leave and the VIP kick, passing VIP along', async () => {
    const { host, players } = await roomWith(3);
    const [vip, second, third] = players as [Client, Client, Client];
    expect(await second.act({ type: 'kick', id: third.playerId })).toMatchObject({ ok: false });
    expect(await vip.act({ type: 'kick', id: third.playerId })).toEqual({ ok: true });
    await third.until((c) => c.closedReason !== null);
    expect(await third.act({ type: 'start' })).toMatchObject({ ok: false, error: "You're not in a room" });

    expect(await vip.act({ type: 'leave' })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.players.length === 1);
    expect(host.latest.room.vipId).toBe(second.playerId);
    // A kicked or departed seat can't be resumed.
    const ghost = await connect();
    expect(await ghost.socket.emitWithAck('room:resume', { code: host.latest.room.code, token: vip.token })).toMatchObject({ ok: false });
  });

  it('only the TV or the VIP can start, and only with enough guests', async () => {
    const { host, code, players } = await roomWith(5);
    expect(await host.act({ type: 'start' })).toMatchObject({ ok: false, error: expect.stringMatching(/at least 6/) });
    players.push(await join(code, 'Late'));
    expect(await players[3]!.act({ type: 'start' })).toMatchObject({ ok: false, error: expect.stringMatching(/Only the TV/) });
    expect(await players[0]!.act({ type: 'start' })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.phase !== 'LOBBY');
    // Nobody new once the game is on, and nobody can walk out.
    const late = await connect();
    expect(await late.socket.emitWithAck('room:join', { code, name: 'TooLate' })).toMatchObject({ ok: false, error: expect.stringMatching(/already started/) });
    expect(await players[1]!.act({ type: 'leave' })).toMatchObject({ ok: false });
  });

  it('deletes an empty lobby as soon as the TV goes away', async () => {
    const { host } = await createRoom();
    expect(server.roomCount()).toBe(1);
    host.socket.disconnect();
    await expect.poll(() => server.roomCount()).toBe(0);
  });
});

describe('secrets on the wire', () => {
  it('sends each device only what it may know', async () => {
    const { host, players } = await roomWith(8);
    await host.act({ type: 'start' });
    await Promise.all([host, ...players].map((c) => c.until((x) => x.latest.view.phase === 'ROLE_REVEAL')));

    expect(host.latest.view.players.every((p) => p.role === undefined)).toBe(true);
    expect(host.latest.view.me).toBeNull();

    const killers = players.filter((p) => isKillerRole(p.latest.view.me!.role));
    const guests = players.filter((p) => !isKillerRole(p.latest.view.me!.role));
    expect(killers).toHaveLength(2);
    expect(guests.map((p) => p.latest.view.me!.role).sort()).toEqual(['doctor', 'guest', 'guest', 'guest', 'guest', 'inspector']);
    for (const g of guests) {
      const known = g.latest.view.players.filter((p) => p.role !== undefined);
      expect(known.map((p) => p.id)).toEqual([g.playerId]);
      expect(JSON.stringify(g.history)).not.toContain('"role":"killer"');
    }
    for (const k of killers) {
      const seen = k.latest.view.players.filter((p) => p.role === 'killer').map((p) => p.id);
      expect(seen.sort()).toEqual(killers.map((x) => x.playerId).sort());
    }
  });

  it('ignores attempts to act as someone else or send junk', async () => {
    const { host, players } = await roomWith(6);
    await host.act({ type: 'start' });
    await Promise.all(players.map((p) => p.until((x) => x.latest.view.phase === 'NIGHT')));
    const killer = players.find((p) => isKillerRole(p.latest.view.me!.role))!;
    const imposter = players.find((p) => p.latest.view.me!.role === 'guest')!;
    const head = players.find((p) => p !== imposter && p !== killer)!.playerId;
    // Extra fields such as `by` are dropped: the server knows who each socket is, so this is
    // only ever the imposter's own harmless hunch, never the Killer's pick.
    const forged = { type: 'nightPick', by: killer.playerId, target: head } as unknown as ClientAction;
    expect(await imposter.act(forged)).toEqual({ ok: true });
    await killer.until((k) => k.latest.view.night?.ready.includes(imposter.playerId) ?? false);
    expect(killer.latest.view.night!.killerPicks).toEqual({});
    for (const junk of [null, 42, { type: 'timeout' }, { type: 'advance' }, { type: 'vote', target: { $ne: 1 } }, { type: 'nightPick', target: 7 }, { type: 'claimShield' }]) {
      expect(await imposter.act(junk as unknown as ClientAction)).toEqual({ ok: false, error: 'Unknown action' });
    }
    expect(await host.act({ type: 'vote', target: head })).toMatchObject({ ok: false, error: 'Only guests can do that' });
  });
});

describe('reconnecting', () => {
  it('gives a guest their seat back and shows who is offline', async () => {
    const { host, code, players } = await roomWith(6);
    await host.act({ type: 'start' });
    const dropped = players[2]!;
    await dropped.until((c) => c.latest.view.phase === 'ROLE_REVEAL');
    const role = dropped.latest.view.me!.role;

    dropped.socket.disconnect();
    await host.until((h) => !h.latest.room.connected.includes(dropped.playerId));

    const back = await connect();
    const res = await back.socket.emitWithAck('room:resume', { code, token: dropped.token });
    expect(res).toEqual({ ok: true, role: 'player', playerId: dropped.playerId });
    await back.until((c) => c.history.length > 0);
    expect(back.latest.view.me).toMatchObject({ id: dropped.playerId, role });
    await host.until((h) => h.latest.room.connected.includes(dropped.playerId));
  });

  it('gives the TV its room back, and rejects made-up tokens', async () => {
    const { host, code } = await roomWith(2);
    host.socket.disconnect();
    const tv = await connect();
    expect(await tv.socket.emitWithAck('room:resume', { code, token: 'not-a-real-token' })).toMatchObject({ ok: false });
    expect(await tv.socket.emitWithAck('room:resume', { code, token: host.token })).toEqual({ ok: true, role: 'host', playerId: null });
    await tv.until((c) => c.history.length > 0);
    expect(tv.latest.view.me).toBeNull();
    expect(tv.latest.view.players).toHaveLength(2);
  });
});

describe('playing', () => {
  it('moves through timed phases on its own and shares a deadline', async () => {
    const { host } = await roomWith(6);
    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'ROLE_REVEAL');
    expect(host.latest.deadline).toBeGreaterThan(host.latest.serverNow);
    await host.until((h) => h.latest.view.phase === 'NIGHT');
    // Nobody presses anything: the night times out, and the game carries on regardless.
    await host.until((h) => h.latest.view.phase === 'MORNING');
    await host.until((h) => h.latest.view.phase === 'VOTE');
  });

  it.each([6, 7, 11, 16])('plays a full %i-guest game to the end, then resets for another', async (n) => {
    const { host, players } = await roomWith(n);
    const killerIds = new Set<string>();
    players.forEach((p) => autoplay(p, killerIds));
    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'END', 15_000);

    expect(host.latest.view.winner).toMatch(/guests|killers/);
    expect(host.latest.deadline).toBeNull();
    // Roles come out at the end, for everyone.
    expect(host.latest.view.players.every((p) => p.role !== undefined)).toBe(true);

    // The reveal lasts long enough to read out every ballot.
    const reveal = host.history.find((m) => m.view.phase === 'REVEAL')!;
    expect(reveal.phaseDuration).toBeGreaterThan(FAST.REVEAL);

    // Night stays secret: everybody is busy, the TV only counts heads, and nobody but a
    // Killer ever receives the Killers' picks.
    const nights = host.history.filter((m) => m.view.phase === 'NIGHT');
    expect(nights.length).toBeGreaterThan(0);
    expect(nights.every((m) => m.view.night && !('killerPicks' in m.view.night) && !('myPick' in m.view.night) && !('cantGuard' in m.view.night))).toBe(true);
    expect(host.history.every((m) => m.view.findings === null)).toBe(true);
    for (const p of players) {
      const mine = p.history.filter((m) => m.view.phase === 'NIGHT' && m.view.me!.alive && !isKillerRole(m.view.me!.role));
      expect(mine.every((m) => m.view.night && !('killerPicks' in m.view.night))).toBe(true);
    }

    expect(await players[1]!.act({ type: 'playAgain' })).toMatchObject({ ok: false });
    expect(await host.act({ type: 'playAgain' })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.phase === 'LOBBY');
    expect(host.latest.view.players).toHaveLength(n);
    expect(host.latest.view.players.every((p) => p.alive && p.role === undefined)).toBe(true);
  }, 20_000);
});

describe('avatars', () => {
  it('gives every guest a different character, and shares drawn faces with the room', async () => {
    const { host, players } = await roomWith(3);
    /** Everyone's look as a newly connected screen is told it: a late joiner, or a refreshed TV. */
    const looks = async () => {
      const fresh = await connect();
      const got = new Promise<Record<string, Avatar>>((resolve) => fresh.socket.once('avatars', resolve));
      await fresh.socket.emitWithAck('room:resume', { code: host.latest.room.code, token: host.token });
      return got;
    };
    const face = [[10, 10, 20, 20], [50, 50]];
    const before = await looks();
    expect(new Set(players.map((p) => before[p.playerId]!.body)).size).toBe(3);
    // Each character can be played by one guest: pick one nobody has, and it is yours alone.
    const free = AVATAR_BODIES.find((b) => !players.some((p) => before[p.playerId]!.body === b))!;
    expect(await players[0]!.act({ type: 'setAvatar', avatar: { body: free, face } })).toEqual({ ok: true });
    expect((await looks())[players[0]!.playerId]).toEqual({ body: free, face });
    expect(await players[1]!.act({ type: 'setAvatar', avatar: { body: free, face: [] } })).toEqual({ ok: false, error: 'Guest0 got there first. Pick another character.' });
    // Redrawing your own face keeps your character, and the character you left is free again.
    expect(await players[0]!.act({ type: 'setAvatar', avatar: { body: free, face: [] } })).toEqual({ ok: true });
    expect(await players[1]!.act({ type: 'setAvatar', avatar: { body: before[players[0]!.playerId]!.body, face: [] } })).toEqual({ ok: true });
    const after = await looks();
    expect(new Set(players.map((p) => after[p.playerId]!.body)).size).toBe(3);
  });

  it('gives every bot its own character and the matching name', async () => {
    expect(AVATAR_BODIES.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
    const { host } = await createRoom();
    await host.act({ type: 'addBots', count: 15 });
    await host.act({ type: 'addBots', count: 1 });
    const fresh = await connect();
    const got = new Promise<Record<string, Avatar>>((resolve) => fresh.socket.once('avatars', resolve));
    await fresh.socket.emitWithAck('room:resume', { code: host.latest.room.code, token: host.token });
    const avatars = await got;
    const all = Object.values(avatars);
    expect(all).toHaveLength(MAX_PLAYERS);
    expect(new Set(all.map((a) => a.body)).size).toBe(MAX_PLAYERS);
    for (const p of fresh.latest.view.players) expect(p.name).toBe(BOT_NAMES[avatars[p.id]!.body]);
  });

  it('keeps portrait names distinct from names guests already use', async () => {
    const { host, code } = await createRoom();
    const first = await join(code, 'sir reggie');
    expect(await first.act({ type: 'setAvatar', avatar: { body: 'maid', face: [] } })).toEqual({ ok: true });
    const second = await join(code, 'Sir Reggie 2');
    expect(await second.act({ type: 'setAvatar', avatar: { body: 'cook', face: [] } })).toEqual({ ok: true });

    expect(await host.act({ type: 'addBots', count: MAX_PLAYERS - 2 })).toEqual({ ok: true });
    await host.until((h) => h.latest.room.bots.length === MAX_PLAYERS - 2);
    const names = host.latest.view.players.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(['sir reggie', 'Sir Reggie 2', 'Sir Reggie 3']));
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(MAX_PLAYERS);
    expect(names.every((name) => name.length <= NAME_MAX)).toBe(true);
  });

  it('rejects oversized or malformed drawings, and anything from the TV', async () => {
    const { host, players } = await roomWith(1);
    const p = players[0]!;
    const bad = [
      { body: 'dragon', face: [] },
      { body: 'maid', face: [[1, 2, 3]] },
      { body: 'maid', face: [[1, 200]] },
      { body: 'maid', face: [[1.5, 2]] },
      { body: 'maid', face: Array.from({ length: 30 }, () => [1, 1]) },
      { body: 'maid', face: [Array.from({ length: 1000 }, () => 5)] },
      { body: 'maid', face: 'smile' },
    ];
    for (const avatar of bad) expect(await p.act({ type: 'setAvatar', avatar } as never)).toMatchObject({ ok: false });
    expect(await host.act({ type: 'setAvatar', avatar: { body: 'maid', face: [] } })).toMatchObject({ ok: false });
  });
});

describe('how-to-play intro', () => {
  it("plays before a room's first game only, unless asked for, and the first guest can skip it", async () => {
    await server.close();
    server = await startServer({ port: 0, timers: { ...FAST, TUTORIAL: 60_000 }, publicUrl: 'http://tv.test', botSpeed: 0.002 });
    const { host, code } = await createRoom();
    const vip = await join(code, 'Ada');
    const other = await join(code, 'Bo');
    await host.act({ type: 'addBots', count: 5 });
    await host.until((h) => h.latest.view.players.length === 7);
    expect(host.latest.room.tutorialNext).toBe(true);

    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'TUTORIAL');
    expect(host.latest.phaseDuration).toBe(60_000);
    expect(host.latest.room.tutorialNext).toBe(false);
    expect(await other.act({ type: 'skipTutorial' })).toMatchObject({ ok: false });
    expect(await vip.act({ type: 'skipTutorial' })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.phase === 'ROLE_REVEAL');
    expect(await vip.act({ type: 'skipTutorial' })).toMatchObject({ ok: false });

    // Second game in the same room: straight to the roles. A third, asked for by name: intro again.
    autoplay(vip, new Set());
    autoplay(other, new Set());
    await host.until((h) => h.latest.view.phase === 'END', 15_000);
    await host.act({ type: 'playAgain' });
    await host.until((h) => h.latest.view.phase === 'LOBBY');
    const mark = host.history.length;
    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'END', 15_000);
    expect(host.history.slice(mark).some((m) => m.view.phase === 'TUTORIAL')).toBe(false);
    await host.act({ type: 'playAgain' });
    await host.until((h) => h.latest.view.phase === 'LOBBY');
    await host.act({ type: 'start', tutorial: true });
    await host.until((h) => h.latest.view.phase === 'TUTORIAL');
  }, 40_000);
});

describe('playtesting with bots', () => {
  let dir: string;
  beforeEach(async () => {
    // A second server for these tests: it records to a temp folder, and its bots don't dawdle.
    await server.close();
    dir = mkdtempSync(joinPath(tmpdir(), 'gbb-rec-'));
    server = await startServer({ port: 0, timers: FAST, publicUrl: 'http://tv.test', recordingsDir: dir, botSpeed: 0.002 });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const recording = (): RecordedEvent[] => {
    const [file] = readdirSync(dir);
    return file ? parseRecording(readFileSync(joinPath(dir, file), 'utf8')) : [];
  };

  it('seats bots from the TV, keeps a person as VIP, and never overfills', async () => {
    const { host, code } = await createRoom();
    expect(await host.act({ type: 'addBots', count: 3 })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.players.length === 3);
    expect(host.latest.room.bots).toHaveLength(3);
    expect(host.latest.room.vipId).toBeNull();
    expect(new Set(host.latest.view.players.map((p) => p.name)).size).toBe(3);

    const person = await join(code, 'Ada');
    await host.until((h) => h.latest.room.vipId === person.playerId);
    expect(await person.act({ type: 'addBots', count: 15 })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.players.length === 16);
    expect(await host.act({ type: 'addBots', count: 1 })).toMatchObject({ ok: false });
    // Bots can be removed like anyone else.
    expect(await host.act({ type: 'kick', id: host.latest.room.bots[0]! })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.players.length === 15 && h.latest.room.bots.length === 14);
  });

  it('plays a whole game with one person and five bots, and records it', async () => {
    const { host, code } = await createRoom();
    const person = await join(code, 'Ada');
    const lines: string[] = [];
    host.socket.on('chatter', (line) => lines.push(line.text));
    autoplay(person, new Set());
    await host.act({ type: 'addBots', count: 5 });
    await person.act({ type: 'flag', note: '  what   is a Mastermind?  ' });
    await person.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'END', 15_000);
    expect(await person.act({ type: 'feedback', rating: 4, note: 'fun' })).toEqual({ ok: true });
    expect(await person.act({ type: 'feedback', rating: 9, note: '' })).toMatchObject({ ok: false });

    const events = recording();
    const [game] = summarize(events);
    expect(game).toMatchObject({ finished: true, players: 6, bots: 5, winner: host.latest.view.winner });
    expect(game!.humans).toHaveLength(1);
    expect(game!.humans[0]).toMatchObject({ name: 'Ada', feedback: { rating: 4, note: 'fun' } });
    expect(game!.botRejections).toEqual({});
    // Bots really played: they voted, and nobody had to be timed out of a vote.
    const botVotes = events.filter((e) => e.t === 'action' && e.bot && e.action.type === 'vote');
    expect(botVotes.length).toBeGreaterThan(0);
    expect(events.find((e) => e.t === 'flag')).toMatchObject({ by: person.playerId, phase: 'LOBBY', note: 'what is a Mastermind?' });
    expect(events.filter((e) => e.t === 'chatter').length).toBe(lines.length);
    expect(renderGame(game!, 'test')).toContain('Ada');
    expect(renderOverall([game!])).toContain('1 finished game');
  }, 20_000);

  it('lets a room of only bots play itself out, and refuses a vote called from the lobby', async () => {
    const { host } = await createRoom();
    await host.act({ type: 'addBots', count: 7 });
    expect(await host.act({ type: 'callVote' })).toMatchObject({ ok: false }); // not at the table yet
    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'END', 15_000);
    const [game] = summarize(recording());
    expect(game).toMatchObject({ finished: true, bots: 7, humans: [] });
    // The game's opening phase is filed under this game, not lost ahead of its start line.
    expect(Object.keys(game!.phases)).toContain('TUTORIAL');
  }, 20_000);

  it('leaves out games recorded under the old rules instead of misreading them', () => {
    const old = [
      { at: 1, t: 'start', config: { badEggs: 2, finalTableAt: 4 }, timers: {}, players: [{ id: 'h', name: 'Ada', bot: false, role: 'faithful' }] },
      { at: 2, t: 'end', winner: 'faithful', reason: 'x', rounds: 1, log: [] },
    ] as unknown as RecordedEvent[];
    expect(summarize(old)).toEqual([]);
    expect(oldRulesGames(old)).toBe(1);
  });

  it('turns a rough game into signals', () => {
    const at = 1_000_000;
    const config: GameConfig = { killers: 1, inspector: true, doctor: true, mastermind: false, opening: 'day', doctorSelf: true };
    const events: RecordedEvent[] = [
      { at, t: 'start', config, timers: {}, players: [{ id: 'h', name: 'Ada', bot: false, role: 'guest' }, { id: 'b', name: 'Monty', bot: true, role: 'killer' }] },
      { at: at + 1000, t: 'phase', phase: 'PARLOUR', round: 1, duration: 90_000, alive: 2 },
      { at: at + 91_000, t: 'phase', phase: 'VOTE', round: 1, duration: 45_000, alive: 2 },
      { at: at + 100_000, t: 'rejected', by: 'h', bot: false, phase: 'VOTE', round: 1, ms: 9000, action: { type: 'vote', target: 'h' }, error: "You can't vote for yourself" },
      { at: at + 136_000, t: 'timeout', phase: 'VOTE', round: 1, waitingOn: ['h'] },
      { at: at + 136_000, t: 'phase', phase: 'REVEAL', round: 1, duration: 9000, alive: 1 },
      { at: at + 400_000, t: 'end', winner: 'killers', reason: 'x', rounds: 1, log: [{ t: 'cellar', round: 1, id: 'h', role: 'guest' }] },
    ];
    const [game] = summarize(events);
    expect(game!.humans[0]).toMatchObject({ fate: 'cellar', outRound: 1, won: false, ghostMs: 264_000 });
    const found = signals(game!).join('\n');
    expect(found).toMatch(/ran out of time in VOTE/);
    expect(found).toMatch(/told no 1 time\(s\): vote in VOTE/);
    expect(found).toMatch(/watched as a ghost for 4:24 \(66% of the game\)/);
  });
});
