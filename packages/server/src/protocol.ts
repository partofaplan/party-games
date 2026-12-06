/**
 * The wire protocol between the game server and the TV / phone clients.
 * Types and plain constants only: the client imports this file, so no Node imports here.
 */
import type { GameView, PlayerId } from '../../engine/src/index.js';

export const NAME_MAX = 12;
export const CODE_LENGTH = 4;
/** How many slides the how-to-play intro has. The TV splits the TUTORIAL clock evenly between them. */
export const TUTORIAL_SLIDES = 6;
/** Longest note a playtester can attach to a flag or to their end-of-game feedback. */
export const NOTE_MAX = 280;

/**
 * A guest's look: the character they picked from the menu, plus a face they drew on their
 * phone. There is one character per seat (16), and each can be played by one guest at a time.
 * A character is only a costume: it has nothing to do with the secret role dealt at the start.
 */
export const AVATAR_BODIES = [
  'gent', 'duchess', 'sleuth', 'maid', 'medium', 'colonel', 'heiress', 'gardener',
  'admiral', 'cook', 'vicar', 'aviator', 'widow', 'artist', 'baron', 'soprano',
] as const;
export type AvatarBody = (typeof AVATAR_BODIES)[number];
export interface Avatar {
  body: AvatarBody;
  /** Pen strokes, each a flat list of x,y pairs on a 0-100 grid. Empty means the default face. */
  face: number[][];
}
export const FACE_MAX_STROKES = 24;
export const FACE_MAX_POINTS = 400;

/**
 * The cellar reveal lasts longer the more ballots there are to read out. The server and
 * the TV both use this, so the show always fits the clock.
 */
export const REVEAL_BALLOT_SHARE = 1 / 12;
export function revealTiming(duration: number, ballots: number) {
  const base = duration / (1 + ballots * REVEAL_BALLOT_SHARE);
  const perBallot = base * REVEAL_BALLOT_SHARE;
  const ballotsEnd = perBallot * ballots;
  return { perBallot, ballotsEnd, doorOpens: ballotsEnd + base / 3 };
}

/** What a phone or the TV may ask for. The server works out *who* is asking from the socket. */
export type ClientAction =
  /** `tutorial` forces the how-to-play intro on or off; left out, it plays before a room's first game only. */
  | { type: 'start'; tutorial?: boolean }
  | { type: 'skipTutorial' }
  | { type: 'leave' }
  | { type: 'kick'; id: PlayerId }
  | { type: 'playAgain' }
  /** Lobby: seat this many practice bots (the TV or the first guest only). */
  | { type: 'addBots'; count: number }
  /** Parlour: the TV or the first guest ends the discussion early. */
  | { type: 'callVote' }
  /** Playtesting: "something was off just now". Recorded with the moment it was pressed. */
  | { type: 'flag'; note: string }
  /** Playtesting: how the game felt, 1 (bad) to 4 (great), after it ends. */
  | { type: 'feedback'; rating: number; note: string }
  | { type: 'setAvatar'; avatar: Avatar }
  | { type: 'vote'; target: PlayerId }
  /** Night: a Killer's victim, the Inspector's suspect, the Doctor's patient, or a Guest's private hunch. */
  | { type: 'nightPick'; target: PlayerId };

export interface RoomInfo {
  code: string;
  /** Link the TV shows (and encodes as a QR code) for phones to join. */
  joinUrl: string;
  /** The first guest in the lobby. They can start the game from their phone. */
  vipId: PlayerId | null;
  /** Guests with at least one live connection. */
  connected: PlayerId[];
  /** Seats filled by practice bots. A room with any bots is in playtest mode. */
  bots: PlayerId[];
  hostConnected: boolean;
  /** Whether pressing Start will play the how-to-play intro, unless told otherwise. */
  tutorialNext: boolean;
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

/** Something a practice bot "said" at the parlour. */
export interface ChatterLine {
  from: PlayerId;
  text: string;
  at: number;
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
  chatter: (line: ChatterLine) => void;
  /** You were kicked, or the room expired. Forget your saved session. */
  'room:closed': (reason: string) => void;
}
