import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import sirv from 'sirv';
import { Server, type Socket } from 'socket.io';
import { GameError } from '../../engine/src/index.js';
import type { Ack, ClientToServerEvents, ServerToClientEvents } from './protocol.js';
import { DEFAULT_TIMERS, Room, RoomError, type TimedPhase } from './room.js';
import { fileRecorder } from './recorder.js';
import { randomCode } from './roomCodes.js';
import { cleanCode, parseClientAction } from './validate.js';

export interface ServerOptions {
  /** 0 picks a free port (used by tests). */
  port?: number;
  /** Override phase lengths, e.g. tiny values in tests. */
  timers?: Partial<Record<TimedPhase, number>>;
  /** Where phones reach the game, e.g. https://manor.example.com. Defaults to the TV's own address. */
  publicUrl?: string;
  /** Built client to serve (packages/client/dist). Skipped if the folder doesn't exist. */
  clientDir?: string;
  /** A room with nobody connected is deleted after this long (ms). */
  roomIdleMs?: number;
  maxRooms?: number;
  /** Folder for gameplay recordings (one file per room). Omit to record nothing. */
  recordingsDir?: string;
  /** Multiplies every practice-bot pause; tests use a tiny number. */
  botSpeed?: number;
}

interface SocketData {
  room?: Room;
}
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const WRONG_CODE_LIMIT = 30; // per address, per minute: slows down guessing room codes
const SWEEP_MS = 60_000;

/** First non-internal IPv4 address, so a QR code made on "localhost" still works for phones. */
function lanAddress(): string | null {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return null;
}

function joinBase(origin: string | undefined, port: number): string {
  let url: URL;
  try {
    url = new URL(origin ?? '');
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('unsupported');
  } catch {
    url = new URL(`http://localhost:${port}`);
  }
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    const lan = lanAddress();
    if (lan) url.hostname = lan;
  }
  return url.origin;
}

export async function startServer(opts: ServerOptions = {}) {
  const timers = { ...DEFAULT_TIMERS, ...opts.timers };
  const roomIdleMs = opts.roomIdleMs ?? 30 * 60_000;
  const maxRooms = opts.maxRooms ?? 500;
  const rooms = new Map<string, Room>();
  const wrongCodes = new Map<string, { count: number; resetAt: number }>();

  const serveClient = opts.clientDir && existsSync(opts.clientDir) ? sirv(opts.clientDir, { single: true }) : null;
  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url === '/healthz') return void res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    if (serveClient) return serveClient(req, res, () => void res.writeHead(404).end());
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('Murder at Mothwick Manor game server. Run `npm run dev` and open the address it prints.');
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(http, {
    maxHttpBufferSize: 16_384, // every message in this protocol is tiny
  });

  function leaveRoom(socket: GameSocket): void {
    const room = socket.data.room;
    if (!room) return;
    socket.data.room = undefined;
    room.detach(socket.id);
    if (room.abandoned) {
      room.close('This room has closed');
      rooms.delete(room.code);
    }
  }

  /** Looks up a room by code, counting misses so codes can't be guessed in bulk. */
  function findRoom(socket: GameSocket, rawCode: unknown): Room {
    const address = socket.handshake.address;
    const now = Date.now();
    let misses = wrongCodes.get(address);
    if (misses && misses.resetAt <= now) misses = undefined;
    if (misses && misses.count >= WRONG_CODE_LIMIT) throw new RoomError('Too many tries. Wait a minute and try again');
    const code = cleanCode(rawCode);
    const room = code ? rooms.get(code) : undefined;
    if (!room) {
      wrongCodes.set(address, { count: (misses?.count ?? 0) + 1, resetAt: misses?.resetAt ?? now + 60_000 });
      throw new RoomError("Can't find that room. Check the code on the TV");
    }
    return room;
  }

  /** Runs a handler and turns its outcome into an ack. Clients may be buggy or hostile. */
  function respond<T extends object>(cb: unknown, run: () => T): void {
    let result: Ack<T>;
    try {
      result = { ok: true, ...run() };
    } catch (err) {
      if (err instanceof RoomError || err instanceof GameError) {
        result = { ok: false, error: err.message };
      } else {
        console.error('[server] unexpected error:', err);
        result = { ok: false, error: 'Something went wrong' };
      }
    }
    if (typeof cb === 'function') cb(result);
  }

  io.on('connection', (socket: GameSocket) => {
    socket.on('room:create', (cb) =>
      respond(cb, () => {
        if (rooms.size >= maxRooms) throw new RoomError('Every manor is full right now. Try again soon');
        let code = randomCode();
        while (rooms.has(code)) code = randomCode();
        const base = opts.publicUrl ?? joinBase(socket.handshake.headers.origin, (http.address() as AddressInfo).port);
        const room = new Room(code, `${base}/?room=${code}`, timers, {
          ...(opts.recordingsDir ? { recorder: fileRecorder(opts.recordingsDir, code) } : {}),
          ...(opts.botSpeed !== undefined ? { botSpeed: opts.botSpeed } : {}),
        });
        rooms.set(code, room);
        leaveRoom(socket);
        socket.data.room = room;
        room.attach(socket, { role: 'host' });
        return { code, token: room.hostToken };
      }),
    );

    socket.on('room:join', (req, cb) =>
      respond(cb, () => {
        const room = findRoom(socket, req?.code);
        const { token, playerId } = room.join(req?.name);
        leaveRoom(socket);
        socket.data.room = room;
        room.attach(socket, { role: 'player', id: playerId });
        return { code: room.code, token, playerId };
      }),
    );

    socket.on('room:resume', (req, cb) =>
      respond(cb, () => {
        const room = findRoom(socket, req?.code);
        const who = typeof req?.token === 'string' ? room.whoIs(req.token) : null;
        if (!who) throw new RoomError('That seat is no longer saved. Join again');
        leaveRoom(socket);
        socket.data.room = room;
        room.attach(socket, who);
        return { role: who.role, playerId: who.role === 'player' ? who.id : null };
      }),
    );

    socket.on('game:action', (raw, cb) =>
      respond(cb, () => {
        const room = socket.data.room;
        const who = room?.whoOf(socket.id);
        if (!room || !who) throw new RoomError("You're not in a room");
        const action = parseClientAction(raw);
        if (!action) throw new RoomError('Unknown action');
        room.handle(who, action);
        return {};
      }),
    );

    socket.on('disconnect', () => leaveRoom(socket));
  });

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (room.connectionCount === 0 && now - room.lastActivity > roomIdleMs) {
        room.close('This room has closed');
        rooms.delete(code);
      }
    }
    for (const [address, misses] of wrongCodes) if (misses.resetAt <= now) wrongCodes.delete(address);
  }, SWEEP_MS);
  sweeper.unref();

  await new Promise<void>((resolve) => http.listen(opts.port ?? 3001, resolve));
  const port = (http.address() as AddressInfo).port;

  return {
    port,
    lanAddress: lanAddress(),
    roomCount: () => rooms.size,
    async close(): Promise<void> {
      clearInterval(sweeper);
      for (const room of rooms.values()) room.close('The server is shutting down');
      rooms.clear();
      await io.close();
    },
  };
}
