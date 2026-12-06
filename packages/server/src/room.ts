import { randomBytes, randomInt } from 'node:crypto';
import {
  alivePlayers,
  apply,
  createGame,
  eligibleVoters,
  isKillerRole,
  MAX_PLAYERS,
  viewFor,
  type Action,
  type GameState,
  type Phase,
  type PlayerId,
} from '../../engine/src/index.js';
import { AVATAR_BODIES, NAME_MAX, REVEAL_BALLOT_SHARE, TUTORIAL_SLIDES, type Avatar, type ClientAction, type RoomInfo, type ServerToClientEvents, type StateMessage } from './protocol.js';
import { Bot, BOT_NAMES, botAvatar, BotTable, partnerPicks } from './bots.js';
import type { RecordedEvent, Recorder } from './recorder.js';
import { cleanName, toEngineAction } from './validate.js';

/** A problem worth showing to the person who caused it ("That name is taken"). */
export class RoomError extends Error {}

export type TimedPhase = Exclude<Phase, 'LOBBY' | 'END'> | 'REVOTE';

/** How long each phase lasts before the server moves the game along on its own (ms). */
export const DEFAULT_TIMERS: Record<TimedPhase, number> = {
  TUTORIAL: TUTORIAL_SLIDES * 9_000,
  ROLE_REVEAL: 20_000,
  NIGHT: 45_000,
  MORNING: 14_000,
  // The heart of the game. The TV or the first guest can call the vote early.
  PARLOUR: 180_000,
  VOTE: 45_000,
  REVOTE: 20_000,
  // Plus a little for every ballot read out: see revealTiming().
  REVEAL: 9_000,
};

export type Who = { role: 'host' } | { role: 'player'; id: PlayerId };

/** The slice of a Socket.IO socket the room needs; keeps Room testable without a network. */
export interface Connection {
  id: string;
  emit<E extends keyof ServerToClientEvents>(event: E, ...args: Parameters<ServerToClientEvents[E]>): unknown;
}

export interface RoomOptions {
  /** Where to log gameplay for later study. Omit to record nothing. */
  recorder?: Recorder;
  /** Multiplies every bot pause: 1 is human pace, tests use a tiny number. */
  botSpeed?: number;
}

/** Distributive, so each event keeps its own fields once `at` is stamped on. */
type Unstamped = RecordedEvent extends infer E ? (E extends unknown ? Omit<E, 'at'> : never) : never;

const newToken = () => randomBytes(24).toString('base64url');
const newSeed = () => randomInt(1, 2 ** 31 - 1);

export class Room {
  readonly hostToken = newToken();
  lastActivity = Date.now();

  private state: GameState = createGame(newSeed());
  /** Secret session token -> the guest it belongs to. Tokens are how a phone gets its seat back. */
  private readonly sessions = new Map<string, PlayerId>();
  private readonly connections = new Map<string, { conn: Connection; who: Who }>();
  /** Looks are decoration, not rules, so they live here and not in the game engine. */
  private readonly avatars = new Map<PlayerId, Avatar>();
  private readonly bots = new Map<PlayerId, Bot>();
  /** What the bots at this table have "heard" so far: see BotTable. */
  private readonly botTable = new BotTable({
    say: (from, text) => this.say(from, text),
    isBot: (id) => this.bots.has(id),
    isKiller: (id) => isKillerRole(this.state.players.find((p) => p.id === id)?.role ?? 'guest'),
    nameOf: (id) => this.state.players.find((p) => p.id === id)?.name ?? 'someone',
  });
  private timer: NodeJS.Timeout | null = null;
  private deadline: number | null = null;
  private duration: number | null = null;
  private phaseStart = Date.now();
  /** The how-to-play intro runs before a room's first game; after that only if asked for. */
  private tutorialShown = false;

  constructor(
    readonly code: string,
    private readonly joinUrl: string,
    private readonly timers: Record<TimedPhase, number>,
    private readonly options: RoomOptions = {},
  ) {
    this.record({ t: 'room', code });
  }

  private record(event: Unstamped): void {
    this.options.recorder?.write({ at: Date.now(), ...event } as RecordedEvent);
  }

  get phase(): Phase {
    return this.state.phase;
  }

  get connectionCount(): number {
    return this.connections.size;
  }

  /** A lobby nobody is looking at, with no people seated in it: safe to delete straight away. */
  get abandoned(): boolean {
    const people = this.state.players.filter((p) => !this.bots.has(p.id)).length;
    return this.connections.size === 0 && this.state.phase === 'LOBBY' && people === 0;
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
    this.record({ t: 'conn', who: who.role === 'host' ? 'host' : who.id, event: 'attach' });
    conn.emit('avatars', Object.fromEntries(this.avatars));
    this.broadcast();
  }

  detach(connId: string): void {
    const gone = this.connections.get(connId);
    if (!gone) return;
    this.connections.delete(connId);
    this.record({ t: 'conn', who: gone.who.role === 'host' ? 'host' : gone.who.id, event: 'detach' });
    this.broadcast();
  }

  /** Adds a new guest to the lobby and returns the token their phone must keep. */
  join(rawName: unknown): { token: string; playerId: PlayerId } {
    if (this.state.phase !== 'LOBBY') throw new RoomError('That game has already started');
    const name = cleanName(rawName);
    if (!name) throw new RoomError('Enter a name');
    if (this.nameTaken(name)) throw new RoomError('That name is taken');
    if (this.state.players.length >= MAX_PLAYERS) throw new RoomError('The manor is full');

    // Everyone arrives as a character nobody else has; they can pick another from the menu
    // and draw a face in the lobby.
    const playerId = this.seat(name, { body: this.freeBody(), face: [] }, false);
    const token = newToken();
    this.sessions.set(token, playerId);
    return { token, playerId };
  }

  /** A character no seated guest is playing, chosen at random. There are as many characters as seats. */
  private freeBody(): Avatar['body'] {
    const used = new Set([...this.avatars.values()].map((a) => a.body));
    const free = AVATAR_BODIES.filter((b) => !used.has(b));
    const pool = free.length ? free : AVATAR_BODIES;
    return pool[randomInt(pool.length)]!;
  }

  private nameTaken(name: string): boolean {
    return this.state.players.some((p) => p.name.toLowerCase() === name.toLowerCase());
  }

  private seat(name: string, avatar: Avatar, bot: boolean): PlayerId {
    const playerId = `p_${randomBytes(6).toString('base64url')}`;
    this.avatars.set(playerId, avatar);
    this.record({ t: 'seat', id: playerId, name, bot });
    this.dispatch({ type: 'join', id: playerId, name });
    this.sendAvatars();
    return playerId;
  }

  /** Seats practice bots until `count` have been added or the manor is full. */
  private addBots(count: number): void {
    if (this.state.phase !== 'LOBBY') throw new RoomError('Bots can only join before the game starts');
    if (this.state.players.length >= MAX_PLAYERS) throw new RoomError('The manor is full');
    for (let i = 0; i < count && this.state.players.length < MAX_PLAYERS; i++) {
      const body = this.freeBody();
      const preferredName = BOT_NAMES[body];
      let name = preferredName;
      for (let number = 2; this.nameTaken(name); number++) {
        const suffix = ` ${number}`;
        name = preferredName.slice(0, NAME_MAX - suffix.length).trimEnd() + suffix;
      }
      const id = this.seat(name, botAvatar(Math.random, body), true);
      const who: Who = { role: 'player', id };
      const bot = new Bot(
        id,
        {
          act: (action) => {
            try {
              this.handle(who, action);
            } catch {
              // Recorded by handle(); a bot being told "no" must never hurt the room.
            }
          },
          say: (text) => this.say(id, text),
          timeLeft: () => (this.deadline === null ? null : this.deadline - Date.now()),
          table: this.botTable,
        },
        this.options.botSpeed ?? 1,
      );
      this.bots.set(id, bot);
    }
    this.broadcast();
  }

  private say(from: PlayerId, text: string): void {
    const line = { from, text, at: Date.now() };
    this.record({ t: 'chatter', from, text });
    for (const { conn } of this.connections.values()) conn.emit('chatter', line);
  }

  // ---------- actions ----------

  /** Runs something a client asked for. Throws RoomError / GameError with a player-facing message. */
  handle(who: Who, action: ClientAction): void {
    const by = who.role === 'host' ? ('host' as const) : who.id;
    const moment = {
      by,
      bot: who.role === 'player' && this.bots.has(who.id),
      phase: this.timerKey() ?? this.state.phase,
      round: this.state.round,
      ms: Date.now() - this.phaseStart,
      // A drawn face is hundreds of numbers; the log only needs to know it happened.
      action: (action.type === 'setAvatar' ? { type: action.type, body: action.avatar.body, strokes: action.avatar.face.length } : action) as Record<string, unknown>,
    };
    try {
      this.perform(who, action);
    } catch (err) {
      if (err instanceof Error) this.record({ t: 'rejected', ...moment, error: err.message });
      throw err;
    }
    if (action.type !== 'flag' && action.type !== 'feedback') this.record({ t: 'action', ...moment });
  }

  private perform(who: Who, action: ClientAction): void {
    switch (action.type) {
      case 'start':
        this.requireManager(who, 'start the game');
        {
          const before = this.tutorialShown;
          // Set first: the dispatch broadcasts, and the lobby's "intro next" hint must already be off.
          this.tutorialShown = true;
          this.botTable.reset();
          try {
            // Recorded before the first phase is, so the report files that phase under this game.
            this.dispatch({ type: 'start', tutorial: action.tutorial ?? !before }, () =>
              this.record({
                t: 'start',
                config: this.state.config!,
                timers: this.timers,
                players: this.state.players.map((p) => ({ id: p.id, name: p.name, bot: this.bots.has(p.id), role: p.role })),
              }),
            );
          } catch (err) {
            this.tutorialShown = before;
            throw err;
          }
        }
        return;

      case 'addBots':
        this.requireManager(who, 'add bots');
        return this.addBots(action.count);

      case 'skipTutorial':
        this.requireManager(who, 'skip the intro');
        if (this.state.phase !== 'TUTORIAL') throw new RoomError('The intro is already over');
        return this.dispatch({ type: 'advance' });

      case 'callVote':
        this.requireManager(who, 'call the vote');
        if (this.state.phase !== 'PARLOUR') throw new RoomError('There is no discussion to end right now');
        return this.dispatch({ type: 'advance' });

      case 'flag':
        if (who.role !== 'player') throw new RoomError('Only guests can flag a moment');
        return this.record({ t: 'flag', by: who.id, phase: this.timerKey() ?? this.state.phase, round: this.state.round, note: action.note });

      case 'feedback':
        if (who.role !== 'player') throw new RoomError('Only guests can leave feedback');
        return this.record({ t: 'feedback', by: who.id, rating: action.rating, note: action.note });

      case 'leave':
        if (who.role !== 'player') throw new RoomError('Only guests can leave');
        return this.remove(who.id, 'You left the manor');

      case 'kick':
        this.requireManager(who, 'remove guests');
        return this.remove(action.id, 'You were shown the door');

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
        if (who.role !== 'player') throw new RoomError('Only guests have a look');
        if (this.state.phase !== 'LOBBY') throw new RoomError('Too late to change your look');
        for (const [id, other] of this.avatars) {
          if (id === who.id || other.body !== action.avatar.body) continue;
          const name = this.state.players.find((p) => p.id === id)?.name ?? 'Somebody';
          throw new RoomError(`${name} got there first. Pick another character.`);
        }
        this.avatars.set(who.id, action.avatar);
        this.lastActivity = Date.now();
        return this.sendAvatars();

      default: {
        if (who.role !== 'player') throw new RoomError('Only guests can do that');
        const engineAction = toEngineAction(action, who.id);
        if (!engineAction) throw new RoomError('Unknown action');
        const follow = engineAction.type === 'nightPick' ? partnerPicks(this.state, who.id, engineAction.target, (id) => this.bots.has(id)) : [];
        // A pick the game would refuse is refused before any bot copies it.
        if (follow.length) apply(this.state, engineAction);
        return this.dispatch([...follow, engineAction]);
      }
    }
  }

  /** The TV and the first guest in the lobby (the VIP) run the room. */
  private requireManager(who: Who, what: string): void {
    const isVip = who.role === 'player' && who.id === this.vipId();
    if (who.role !== 'host' && !isVip) throw new RoomError(`Only the TV or the first guest can ${what}`);
  }

  /** The first person (never a bot) in the lobby. */
  private vipId(): PlayerId | null {
    return this.state.players.find((p) => !this.bots.has(p.id))?.id ?? null;
  }

  private remove(id: PlayerId, reason: string): void {
    if (this.state.phase !== 'LOBBY') throw new RoomError('Guests can only leave before the game starts');
    this.dispatch({ type: 'leave', id });
    this.record({ t: 'unseat', id });
    this.bots.get(id)?.stop();
    this.bots.delete(id);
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

  /** Applies one action, or several as a single step: all of them or none. */
  private dispatch(action: Action | Action[], applied?: () => void): void {
    const prev = this.timerKey();
    this.state = [action].flat().reduce(apply, this.state);
    this.lastActivity = Date.now();
    applied?.();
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
      this.phaseStart = Date.now();
      if (key) {
        const ms = this.durationOf(key);
        this.duration = ms;
        this.deadline = this.phaseStart + ms;
        this.timer = setTimeout(() => this.onTimeout(), ms);
        this.timer.unref();
        this.record({ t: 'phase', phase: key, round: this.state.round, duration: ms, alive: alivePlayers(this.state).length });
      } else if (this.state.phase === 'END') {
        const { winner, endReason, round, log } = this.state;
        this.record({ t: 'end', winner: winner!, reason: endReason ?? '', rounds: round, log });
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

  /** Who the game is still waiting for an answer from, in the current phase. */
  private waitingOn(): PlayerId[] {
    const s = this.state;
    switch (s.phase) {
      case 'VOTE':
        return eligibleVoters(s).filter((id) => !s.vote?.ballots[id]);
      case 'NIGHT':
        return alivePlayers(s).filter((p) => !s.night?.picks[p.id]).map((p) => p.id);
      default:
        return [];
    }
  }

  private onTimeout(): void {
    this.timer = null;
    this.record({ t: 'timeout', phase: this.timerKey() ?? this.state.phase, round: this.state.round, waitingOn: this.waitingOn() });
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
    for (const id of this.bots.keys()) connected.add(id);
    return { code: this.code, joinUrl: this.joinUrl, vipId: this.vipId(), connected: [...connected], bots: [...this.bots.keys()], hostConnected, tutorialNext: !this.tutorialShown };
  }

  private messageFor(who: Who, room: RoomInfo): StateMessage {
    const deadline = this.deadline;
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
    // Bots get exactly the view a phone in their seat would.
    for (const [id, bot] of this.bots) bot.onState(viewFor(this.state, id));
  }

  private sendAvatars(): void {
    const all = Object.fromEntries(this.avatars);
    for (const { conn } of this.connections.values()) conn.emit('avatars', all);
  }

  close(reason: string): void {
    this.clearTimer();
    for (const bot of this.bots.values()) bot.stop();
    for (const { conn } of this.connections.values()) conn.emit('room:closed', reason);
    this.connections.clear();
  }
}
