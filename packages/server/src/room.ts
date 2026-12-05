import { randomBytes, randomInt } from 'node:crypto';
import {
  apply,
  createGame,
  MAX_PLAYERS,
  viewFor,
  type Action,
  type GameState,
  type Phase,
  type PlayerId,
} from '../../engine/src/index.js';
import { AVATAR_BODIES, REVEAL_BALLOT_SHARE, type Avatar, type ClientAction, type RoomInfo, type ServerToClientEvents, type StateMessage } from './protocol.js';
import { cleanName, toEngineAction } from './validate.js';

/** A problem worth showing to the person who caused it ("That name is taken"). */
export class RoomError extends Error {}

export type TimedPhase = Exclude<Phase, 'LOBBY' | 'END'> | 'REVOTE';

/** How long each phase lasts before the server moves the game along on its own (ms). */
export const DEFAULT_TIMERS: Record<TimedPhase, number> = {
  ROLE_REVEAL: 15_000,
  BREAKFAST: 12_000,
  PANTRY_NOMINATE: 45_000,
  PANTRY_BAKE: 30_000,
  PANTRY_RESULT: 15_000,
  TABLE: 90_000,
  VOTE: 45_000,
  REVOTE: 20_000,
  // Plus a little for every ballot read out: see revealTiming().
  REVEAL: 9_000,
  NIGHT: 45_000,
  RECRUIT_OFFER: 30_000,
  FINAL_VOTE: 30_000,
};

export type Who = { role: 'host' } | { role: 'player'; id: PlayerId };

/** The slice of a Socket.IO socket the room needs; keeps Room testable without a network. */
export interface Connection {
  id: string;
  emit<E extends keyof ServerToClientEvents>(event: E, ...args: Parameters<ServerToClientEvents[E]>): unknown;
}

const newToken = () => randomBytes(24).toString('base64url');
const newSeed = () => randomInt(1, 2 ** 31 - 1);

export class Room {
  readonly hostToken = newToken();
  lastActivity = Date.now();

  private state: GameState = createGame(newSeed());
  /** Secret session token -> the baker it belongs to. Tokens are how a phone gets its seat back. */
  private readonly sessions = new Map<string, PlayerId>();
  private readonly connections = new Map<string, { conn: Connection; who: Who }>();
  /** Looks are decoration, not rules, so they live here and not in the game engine. */
  private readonly avatars = new Map<PlayerId, Avatar>();
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;
  private duration: number | null = null;

  constructor(
    readonly code: string,
    private readonly joinUrl: string,
    private readonly timers: Record<TimedPhase, number>,
  ) {}

  get phase(): Phase {
    return this.state.phase;
  }

  get connectionCount(): number {
    return this.connections.size;
  }

  /** An empty lobby nobody is looking at: safe to delete straight away. */
  get abandoned(): boolean {
    return this.connections.size === 0 && this.state.phase === 'LOBBY' && this.state.players.length === 0;
  }

  // ---------- connections ----------

  whoIs(token: string): Who | null {
    if (token === this.hostToken) return { role: 'host' };
    const id = this.sessions.get(token);
    return id ? { role: 'player', id } : null;
  }

  whoOf(connId: string): Who | null {
    return this.connections.get(connId)?.who ?? null;
  }

  attach(conn: Connection, who: Who): void {
    this.connections.set(conn.id, { conn, who });
    this.lastActivity = Date.now();
    conn.emit('avatars', Object.fromEntries(this.avatars));
    this.broadcast();
  }

  detach(connId: string): void {
    if (this.connections.delete(connId)) this.broadcast();
  }

  /** Adds a new baker to the lobby and returns the token their phone must keep. */
  join(rawName: unknown): { token: string; playerId: PlayerId } {
    if (this.state.phase !== 'LOBBY') throw new RoomError('That game has already started');
    const name = cleanName(rawName);
    if (!name) throw new RoomError('Enter a name');
    const taken = this.state.players.some((p) => p.name.toLowerCase() === name.toLowerCase());
    if (taken) throw new RoomError('That name is taken');
    if (this.state.players.length >= MAX_PLAYERS) throw new RoomError('The kitchen is full');

    const playerId = `p_${randomBytes(6).toString('base64url')}`;
    const token = newToken();
    // Everyone starts as a different pastry; they can change it and draw a face in the lobby.
    const used = new Set([...this.avatars.values()].map((a) => a.body));
    const body = AVATAR_BODIES.find((b) => !used.has(b)) ?? AVATAR_BODIES[this.avatars.size % AVATAR_BODIES.length]!;
    this.avatars.set(playerId, { body, face: [] });
    this.sessions.set(token, playerId);
    this.dispatch({ type: 'join', id: playerId, name });
    this.sendAvatars();
    return { token, playerId };
  }

  // ---------- actions ----------

  /** Runs something a client asked for. Throws RoomError / GameError with a player-facing message. */
  handle(who: Who, action: ClientAction): void {
    switch (action.type) {
      case 'start':
        this.requireManager(who, 'start the game');
        return this.dispatch({ type: 'start' });

      case 'leave':
        if (who.role !== 'player') throw new RoomError('Only bakers can leave');
        return this.remove(who.id, 'You left the kitchen');

      case 'kick':
        this.requireManager(who, 'remove bakers');
        return this.remove(action.id, 'You were removed from the kitchen');

      case 'playAgain': {
        this.requireManager(who, 'start a new game');
        if (this.state.phase !== 'END') throw new RoomError('The game is still going');
        const prev = this.timerKey();
        let fresh = createGame(newSeed());
        for (const p of this.state.players) fresh = apply(fresh, { type: 'join', id: p.id, name: p.name });
        this.state = fresh;
        return this.afterChange(prev);
      }

      case 'setAvatar':
        if (who.role !== 'player') throw new RoomError('Only bakers have a look');
        if (this.state.phase !== 'LOBBY') throw new RoomError('Too late to change your look');
        this.avatars.set(who.id, action.avatar);
        this.lastActivity = Date.now();
        return this.sendAvatars();

      default: {
        if (who.role !== 'player') throw new RoomError('Only bakers can do that');
        const engineAction = toEngineAction(action, who.id);
        if (!engineAction) throw new RoomError('Unknown action');
        return this.dispatch(engineAction);
      }
    }
  }

  /** The TV and the first baker in the lobby (the VIP) run the room. */
  private requireManager(who: Who, what: string): void {
    const isVip = who.role === 'player' && who.id === this.vipId();
    if (who.role !== 'host' && !isVip) throw new RoomError(`Only the TV or the first baker can ${what}`);
  }

  private vipId(): PlayerId | null {
    return this.state.players[0]?.id ?? null;
  }

  private remove(id: PlayerId, reason: string): void {
    if (this.state.phase !== 'LOBBY') throw new RoomError('Bakers can only leave before the game starts');
    this.dispatch({ type: 'leave', id });
    this.avatars.delete(id);
    this.sendAvatars();
    for (const [token, playerId] of this.sessions) if (playerId === id) this.sessions.delete(token);
    for (const [connId, { conn, who }] of this.connections) {
      if (who.role === 'player' && who.id === id) {
        this.connections.delete(connId);
        conn.emit('room:closed', reason);
      }
    }
    this.broadcast();
  }

  private dispatch(action: Action): void {
    const prev = this.timerKey();
    this.state = apply(this.state, action);
    this.lastActivity = Date.now();
    this.afterChange(prev);
  }

  // ---------- timers ----------

  private timerKey(): TimedPhase | null {
    const phase = this.state.phase;
    if (phase === 'LOBBY' || phase === 'END') return null;
    return phase === 'VOTE' && this.state.vote?.isRevote ? 'REVOTE' : phase;
  }

  /** Restarts the clock whenever the game moves to a different phase, then tells everyone. */
  private afterChange(prev: TimedPhase | null): void {
    const key = this.timerKey();
    if (key !== prev) {
      this.clearTimer();
      if (key) {
        const ms = this.durationOf(key);
        this.duration = ms;
        this.deadline = Date.now() + ms;
        this.timer = setTimeout(() => this.onTimeout(), ms);
        this.timer.unref();
      }
    }
    this.broadcast();
  }

  private durationOf(key: TimedPhase): number {
    const base = this.timers[key];
    if (key !== 'REVEAL') return base;
    const ballots = Object.keys(viewFor(this.state, 'host').revealedBallots ?? {}).length;
    return Math.round(base * (1 + ballots * REVEAL_BALLOT_SHARE));
  }

  private onTimeout(): void {
    this.timer = null;
    try {
      this.dispatch({ type: 'timeout' });
    } catch (err) {
      console.error(`[room ${this.code}] timeout failed in ${this.state.phase}:`, err);
    }
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
    this.duration = null;
  }

  // ---------- output ----------

  private info(): RoomInfo {
    const connected = new Set<PlayerId>();
    let hostConnected = false;
    for (const { who } of this.connections.values()) {
      if (who.role === 'host') hostConnected = true;
      else connected.add(who.id);
    }
    return { code: this.code, joinUrl: this.joinUrl, vipId: this.vipId(), connected: [...connected], hostConnected };
  }

  /**
   * Night is secret business. Only the Bad Eggs (and anyone holding a recruitment offer) see
   * its countdown, so a restarted clock can't tip off the room that an offer is being made.
   */
  private deadlineFor(who: Who): number | null {
    const { phase } = this.state;
    if (phase !== 'NIGHT' && phase !== 'RECRUIT_OFFER') return this.deadline;
    if (who.role !== 'player') return null;
    const me = this.state.players.find((p) => p.id === who.id);
    const involved = me?.role === 'badEgg' || this.state.recruit.offeredTo === who.id;
    return involved ? this.deadline : null;
  }

  private messageFor(who: Who, room: RoomInfo): StateMessage {
    const deadline = this.deadlineFor(who);
    return {
      room,
      view: viewFor(this.state, who.role === 'host' ? 'host' : who.id),
      deadline,
      phaseDuration: deadline === null ? null : this.duration,
      serverNow: Date.now(),
    };
  }

  /** Sends every connection its own filtered view. Secrets never leave the server otherwise. */
  broadcast(): void {
    const room = this.info();
    for (const { conn, who } of this.connections.values()) conn.emit('state', this.messageFor(who, room));
  }

  private sendAvatars(): void {
    const all = Object.fromEntries(this.avatars);
    for (const { conn } of this.connections.values()) conn.emit('avatars', all);
  }

  close(reason: string): void {
    this.clearTimer();
    for (const { conn } of this.connections.values()) conn.emit('room:closed', reason);
    this.connections.clear();
  }
}
