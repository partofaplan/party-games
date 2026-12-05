import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import type { Avatar, ClientAction, ClientToServerEvents, ServerToClientEvents, StateMessage } from '../src/protocol.js';
import { startServer } from '../src/server.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type Server = Awaited<ReturnType<typeof startServer>>;

/** Every phase lasts a few milliseconds, so a whole game runs in well under a second. */
const FAST = {
  ROLE_REVEAL: 10, BREAKFAST: 10, PANTRY_NOMINATE: 500, PANTRY_BAKE: 500, PANTRY_RESULT: 10,
  TABLE: 10, VOTE: 500, REVOTE: 500, REVEAL: 10, NIGHT: 500, RECRUIT_OFFER: 500, FINAL_VOTE: 500,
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
  for (let i = 0; i < n; i++) players.push(await join(code, `Baker${i}`));
  await host.until((h) => h.latest?.view.players.length === n);
  return { host, code, players };
}

/**
 * Makes a client play: whenever it is sent a state, it does whatever is being asked of it.
 * `eggIds` is the test's own all-seeing list. Bots use it to spare the Bad Eggs in the first
 * vote, which guarantees every game reaches at least one night.
 */
function autoplay(c: Client, eggIds: Set<string>): void {
  c.socket.on('state', ({ view }) => {
    const me = view.me;
    if (me?.role === 'badEgg') eggIds.add(me.id);
    if (!me?.alive) return;
    const others = view.players.filter((p) => p.alive && p.id !== me.id);
    const { pantry, vote, night } = view;
    switch (view.phase) {
      case 'PANTRY_NOMINATE':
        if (pantry?.headBaker === me.id) {
          void c.act({ type: 'nominateCrew', crew: [me.id, ...others.map((p) => p.id)].slice(0, pantry.crewSize) });
        }
        break;
      case 'PANTRY_BAKE':
        if (pantry?.crew.includes(me.id) && !pantry.mySubmission) {
          void c.act({ type: 'addIngredient', ingredient: me.role === 'badEgg' ? 'salt' : 'sugar' });
        }
        break;
      case 'VOTE':
        if (vote && !vote.myBallot) {
          const options = others.filter((p) => !vote.candidates || vote.candidates.includes(p.id));
          const pickFrom = view.round === 1 ? options.filter((p) => !eggIds.has(p.id)) : options;
          const target = pickFrom[0] ?? options[0];
          if (target) void c.act({ type: 'vote', target: target.id });
        }
        break;
      case 'FINAL_VOTE':
        if (!view.finalVoted.includes(me.id)) void c.act({ type: 'finalVote', choice: 'continue' });
        break;
      case 'NIGHT':
        if (night && !night.choices[me.id]) {
          const victim = others.find((p) => p.role !== 'badEgg');
          if (victim) void c.act({ type: 'nightChoice', choice: { kind: 'spoil', target: victim.id } });
        }
        break;
      case 'RECRUIT_OFFER':
        if (view.recruitOffer && me.role === 'faithful') void c.act({ type: 'recruitResponse', accept: false });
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

  it('seats bakers, tidies their names, and makes the first one the VIP', async () => {
    const { host, code } = await createRoom();
    const first = await join(code.toLowerCase(), '  Chef   Zed  ');
    const second = await join(code, 'An extremely long baker name');
    await host.until((h) => h.latest.room.connected.length === 2);
    expect(host.latest.view.players.map((p) => p.name)).toEqual(['Chef Zed', 'An extremely']);
    expect(host.latest.room.vipId).toBe(first.playerId);
    expect(host.latest.room.connected.sort()).toEqual([first.playerId, second.playerId].sort());
  });

  it('turns away bad codes, blank names, duplicate names, and a 17th baker', async () => {
    const { code, players } = await roomWith(16);
    const stranger = await connect();
    const tryJoin = (c: string, name: string) => stranger.socket.emitWithAck('room:join', { code: c, name });
    expect(await tryJoin('ZZZZ', 'Sam')).toMatchObject({ ok: false, error: expect.stringMatching(/find that room/) });
    expect(await tryJoin('nope!', 'Sam')).toMatchObject({ ok: false });
    expect(await tryJoin(code, '   ')).toMatchObject({ ok: false, error: 'Enter a name' });
    expect(await tryJoin(code, 'baker3')).toMatchObject({ ok: false, error: 'That name is taken' });
    expect(await tryJoin(code, 'Sam')).toMatchObject({ ok: false, error: 'The kitchen is full' });
    expect(players).toHaveLength(16);
  });

  it('lets bakers leave and the VIP kick, passing VIP along', async () => {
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

  it('only the TV or the VIP can start, and only with enough bakers', async () => {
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

    const eggs = players.filter((p) => p.latest.view.me!.role === 'badEgg');
    const faithful = players.filter((p) => p.latest.view.me!.role === 'faithful');
    expect(eggs).toHaveLength(2);
    for (const f of faithful) {
      const known = f.latest.view.players.filter((p) => p.role !== undefined);
      expect(known.map((p) => p.id)).toEqual([f.playerId]);
      expect(JSON.stringify(f.history)).not.toContain('"role":"badEgg"');
    }
    for (const e of eggs) {
      const seen = e.latest.view.players.filter((p) => p.role === 'badEgg').map((p) => p.id);
      expect(seen.sort()).toEqual(eggs.map((x) => x.playerId).sort());
    }
  });

  it('ignores attempts to act as someone else or send junk', async () => {
    const { host, players } = await roomWith(6);
    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'PANTRY_NOMINATE');
    const head = host.latest.view.pantry!.headBaker;
    const imposter = players.find((p) => p.playerId !== head)!;
    const crew = players.slice(0, 2).map((p) => p.playerId);
    // Extra fields such as `by` are dropped: the server knows who each socket is.
    const forged = { type: 'nominateCrew', by: head, crew } as unknown as ClientAction;
    expect(await imposter.act(forged)).toMatchObject({ ok: false, error: expect.stringMatching(/Head Baker/) });
    for (const junk of [null, 42, { type: 'timeout' }, { type: 'advance' }, { type: 'vote', target: { $ne: 1 } }, { type: 'nominateCrew', crew: 'all' }]) {
      expect(await imposter.act(junk as unknown as ClientAction)).toEqual({ ok: false, error: 'Unknown action' });
    }
    expect(await host.act({ type: 'vote', target: head })).toMatchObject({ ok: false, error: 'Only bakers can do that' });
  });
});

describe('reconnecting', () => {
  it('gives a baker their seat back and shows who is offline', async () => {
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
    await host.until((h) => h.latest.view.phase === 'PANTRY_NOMINATE'); // nobody pressed anything
    // Nobody nominates either: the server picks a crew when time runs out.
    await host.until((h) => h.latest.view.phase === 'PANTRY_BAKE');
    expect(host.latest.view.pantry!.crew).toHaveLength(host.latest.view.pantry!.crewSize);
  });

  it.each([6, 7, 11, 16])('plays a full %i-baker game to the end, then resets for another', async (n) => {
    const { host, players } = await roomWith(n);
    const eggIds = new Set<string>();
    players.forEach((p) => autoplay(p, eggIds));
    await host.act({ type: 'start' });
    await host.until((h) => h.latest.view.phase === 'END', 15_000);

    expect(host.latest.view.winner).toMatch(/faithful|badEggs/);
    expect(host.latest.deadline).toBeNull();
    // Roles come out at the end, for everyone.
    expect(host.latest.view.players.every((p) => p.role !== undefined)).toBe(true);

    // Ovens stay shut at the Final Table: a sealed baker's role never reaches the TV before the end.
    const sealedLeak = host.history.some((m) => m.view.phase !== 'END' && m.view.players.some((p) => p.sealed && p.role !== undefined));
    expect(sealedLeak).toBe(false);
    // The reveal lasts long enough to read out every ballot.
    const reveal = host.history.find((m) => m.view.phase === 'REVEAL')!;
    expect(reveal.phaseDuration).toBeGreaterThan(FAST.REVEAL);

    // Night stays secret: the TV and sleeping bakers never get its countdown or the plotting.
    const nights = host.history.filter((m) => m.view.phase === 'NIGHT');
    // (A 6-baker game has no first night, and can be over before the second.)
    if (n > 6) expect(nights.length).toBeGreaterThan(0);
    expect(nights.every((m) => m.deadline === null && m.view.night === null)).toBe(true);
    expect(host.history.some((m) => m.view.phase === 'RECRUIT_OFFER')).toBe(false);
    for (const p of players) {
      const asleep = p.history.filter((m) => m.view.phase === 'NIGHT' && m.view.me!.role === 'faithful' && !m.view.recruitOffer);
      expect(asleep.every((m) => m.deadline === null && m.view.night === null)).toBe(true);
    }

    expect(await players[1]!.act({ type: 'playAgain' })).toMatchObject({ ok: false });
    expect(await host.act({ type: 'playAgain' })).toEqual({ ok: true });
    await host.until((h) => h.latest.view.phase === 'LOBBY');
    expect(host.latest.view.players).toHaveLength(n);
    expect(host.latest.view.players.every((p) => p.alive && p.role === undefined)).toBe(true);
  }, 20_000);

  it('shares pointed whisks with the whole room during the Kitchen Table', async () => {
    // The table only lasts 10ms here, so bakers point the moment it opens.
    const { host, players } = await roomWith(6);
    const eggIds = new Set<string>();
    players.forEach((p) => autoplay(p, eggIds));
    for (const p of players) {
      p.socket.on('state', ({ view }) => {
        const other = view.players.find((x) => x.alive && x.id !== view.me?.id);
        if (view.phase === 'TABLE' && view.me?.alive && other && !view.points[view.me.id]) void p.act({ type: 'point', target: other.id });
      });
    }
    await host.act({ type: 'start' });
    await host.until((h) => h.history.some((m) => Object.keys(m.view.points).length > 0), 8000);
    expect(await host.act({ type: 'point', target: players[0]!.playerId })).toMatchObject({ ok: false });
  });
});

describe('avatars', () => {
  it('gives every baker a different pastry, and shares drawn faces with the room', async () => {
    const { host, players } = await roomWith(3);
    const seen: Record<string, Avatar>[] = [];
    host.socket.on('avatars', (all) => seen.push(all));
    const face = [[10, 10, 20, 20], [50, 50]];
    expect(await players[0]!.act({ type: 'setAvatar', avatar: { body: 'pie', face } })).toEqual({ ok: true });
    await host.until(() => seen.length > 0);
    const all = seen.at(-1)!;
    expect(all[players[0]!.playerId]).toEqual({ body: 'pie', face });
    expect(new Set(players.slice(1).map((p) => all[p.playerId]!.body)).size).toBe(2);

    // A late joiner (or a refreshed TV) is sent everyone's look straight away.
    const late = await connect();
    const got = new Promise<Record<string, Avatar>>((resolve) => late.socket.once('avatars', resolve));
    await late.socket.emitWithAck('room:resume', { code: host.latest.room.code, token: host.token });
    expect((await got)[players[0]!.playerId]!.body).toBe('pie');
  });

  it('rejects oversized or malformed drawings, and anything from the TV', async () => {
    const { host, players } = await roomWith(1);
    const p = players[0]!;
    const bad = [
      { body: 'dragon', face: [] },
      { body: 'bun', face: [[1, 2, 3]] },
      { body: 'bun', face: [[1, 200]] },
      { body: 'bun', face: [[1.5, 2]] },
      { body: 'bun', face: Array.from({ length: 30 }, () => [1, 1]) },
      { body: 'bun', face: [Array.from({ length: 1000 }, () => 5)] },
      { body: 'bun', face: 'smile' },
    ];
    for (const avatar of bad) expect(await p.act({ type: 'setAvatar', avatar } as never)).toMatchObject({ ok: false });
    expect(await host.act({ type: 'setAvatar', avatar: { body: 'bun', face: [] } })).toMatchObject({ ok: false });
  });
});
