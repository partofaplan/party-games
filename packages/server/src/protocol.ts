/**
 * The wire protocol between the game server and the TV / phone clients.
 * Types and plain constants only: the client imports this file, so no Node imports here.
 */
import type { GameView, Ingredient, NightChoice, PlayerId } from '../../engine/src/index.js';

export const NAME_MAX = 12;
export const CODE_LENGTH = 4;

/** A baker's look: a pastry body plus a face they drew on their phone. */
export const AVATAR_BODIES = ['bun', 'cupcake', 'cookie', 'toast', 'macaron', 'pie', 'muffin', 'loaf'] as const;
export type AvatarBody = (typeof AVATAR_BODIES)[number];
export interface Avatar {
  body: AvatarBody;
  /** Pen strokes, each a flat list of x,y pairs on a 0-100 grid. Empty means the default face. */
  face: number[][];
}
export const FACE_MAX_STROKES = 24;
export const FACE_MAX_POINTS = 400;

/**
 * The banishment reveal lasts longer the more ballots there are to read out. The server and
 * the TV both use this, so the show always fits the clock.
 */
export const REVEAL_BALLOT_SHARE = 1 / 12;
export function revealTiming(duration: number, ballots: number) {
  const base = duration / (1 + ballots * REVEAL_BALLOT_SHARE);
  const perBallot = base * REVEAL_BALLOT_SHARE;
  const ballotsEnd = perBallot * ballots;
  return { perBallot, ballotsEnd, ovenOpens: ballotsEnd + base / 3 };
}

/** What a phone or the TV may ask for. The server works out *who* is asking from the socket. */
export type ClientAction =
  | { type: 'start' }
  | { type: 'leave' }
  | { type: 'kick'; id: PlayerId }
  | { type: 'playAgain' }
  | { type: 'setAvatar'; avatar: Avatar }
  | { type: 'point'; target: PlayerId | null }
  | { type: 'nominateCrew'; crew: PlayerId[] }
  | { type: 'addIngredient'; ingredient: Ingredient }
  | { type: 'claimShield' }
  | { type: 'vote'; target: PlayerId }
  | { type: 'finalVote'; choice: 'end' | 'continue' }
  | { type: 'nightChoice'; choice: NightChoice }
  | { type: 'recruitResponse'; accept: boolean };

export interface RoomInfo {
  code: string;
  /** Link the TV shows (and encodes as a QR code) for phones to join. */
  joinUrl: string;
  /** The first baker in the lobby. They can start the game from their phone. */
  vipId: PlayerId | null;
  /** Bakers with at least one live connection. */
  connected: PlayerId[];
  hostConnected: boolean;
}

export interface StateMessage {
  room: RoomInfo;
  view: GameView;
  /** Server clock (ms since epoch) when the current phase times out; null if untimed or secret. */
  deadline: number | null;
  /** How long the current phase lasts in total (ms), so screens can stage their animations. */
  phaseDuration: number | null;
  /** Server clock when this message was sent, so clients can correct for clock skew. */
  serverNow: number;
}

export type Ack<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };

export interface ClientToServerEvents {
  'room:create': (cb: (res: Ack<{ code: string; token: string }>) => void) => void;
  'room:join': (
    req: { code: string; name: string },
    cb: (res: Ack<{ code: string; token: string; playerId: PlayerId }>) => void,
  ) => void;
  /** Reattach after a refresh, a locked phone, or a dropped connection. */
  'room:resume': (
    req: { code: string; token: string },
    cb: (res: Ack<{ role: 'host' | 'player'; playerId: PlayerId | null }>) => void,
  ) => void;
  'game:action': (action: ClientAction, cb: (res: Ack) => void) => void;
}

export interface ServerToClientEvents {
  state: (msg: StateMessage) => void;
  /** Everyone's look. Sent on connect and whenever somebody changes theirs. */
  avatars: (all: Record<PlayerId, Avatar>) => void;
  /** You were kicked, or the room expired. Forget your saved session. */
  'room:closed': (reason: string) => void;
}
