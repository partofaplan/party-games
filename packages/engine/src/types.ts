import type { GameConfig } from './config.js';

/**
 * guest: no power. inspector: learns each night whether one player is a Killer.
 * doctor: guards one player each night. killer: murders. mastermind: a Killer the
 * Inspector's inquiries cannot expose.
 */
export type Role = 'guest' | 'inspector' | 'doctor' | 'killer' | 'mastermind';
export type Team = 'guests' | 'killers';
export type PlayerId = string;

export const teamOf = (role: Role): Team => (role === 'killer' || role === 'mastermind' ? 'killers' : 'guests');
export const isKillerRole = (role: Role): boolean => teamOf(role) === 'killers';

export interface Player {
  id: PlayerId;
  name: string;
  role: Role;
  alive: boolean;
  eliminatedBy?: 'murdered' | 'cellar';
}

export type Phase =
  | 'LOBBY'
  /** Optional how-to-play intro on the TV, before roles are dealt out. */
  | 'TUTORIAL'
  | 'ROLE_REVEAL'
  | 'NIGHT'
  | 'MORNING'
  | 'PARLOUR'
  | 'VOTE'
  | 'REVEAL'
  | 'END';

export interface VoteState {
  /** Restricted to these candidates during a re-vote; null means anyone alive. */
  candidates: PlayerId[] | null;
  ballots: Record<PlayerId, PlayerId>;
  isRevote: boolean;
}

export interface NightState {
  /**
   * One pick per living player. What it means depends on their role: a Killer's victim, the
   * Inspector's suspect, the Doctor's patient, or a plain Guest's private hunch. Everybody
   * picks so that nobody can tell from busy thumbs who has a night job.
   */
  picks: Record<PlayerId, PlayerId>;
  /** Quiet First Night: the Killers stay their hand. Everything else happens as usual. */
  quiet: boolean;
}

/** What the Inspector learned on one night. */
export interface Finding {
  round: number;
  target: PlayerId;
  /** What the Inspector was told, which is wrong about the Mastermind. */
  killer: boolean;
}

export interface NightResult {
  round: number;
  murdered: PlayerId | null;
  /** Who the Killers went for; differs from `murdered` only when the Doctor got there first. */
  attacked: PlayerId | null;
  guarded: PlayerId | null;
}

export type LogEntry =
  | { t: 'roles'; roles: Record<PlayerId, Role> }
  | { t: 'night'; round: number; picks: Record<PlayerId, PlayerId>; attacked: PlayerId | null; guarded: PlayerId | null; inspected: PlayerId | null; murdered: PlayerId | null }
  | { t: 'vote'; round: number; ballots: Record<PlayerId, PlayerId>; revote: boolean }
  | { t: 'tieSpin'; round: number; candidates: PlayerId[]; picked: PlayerId }
  | { t: 'cellar'; round: number; id: PlayerId; role: Role }
  | { t: 'end'; winner: Team; reason: string };

export interface GameState {
  phase: Phase;
  /** Counts nights: round 1 is the first night and the day that follows it. */
  round: number;
  players: Player[];
  rng: number;
  config: GameConfig | null;
  vote: VoteState | null;
  lastCellar: { id: PlayerId; role: Role } | null;
  night: NightState | null;
  /** Result of the most recent night, shown in the morning. */
  lastNight: NightResult | null;
  /** The Doctor may not guard the same guest two nights running. */
  lastGuarded: PlayerId | null;
  findings: Finding[];
  winner: Team | null;
  endReason: string | null;
  log: LogEntry[];
}

export type Action =
  | { type: 'join'; id: PlayerId; name: string }
  /** Lobby only: once the game starts, a guest who walks away simply times out. */
  | { type: 'leave'; id: PlayerId }
  | { type: 'start'; config?: Partial<GameConfig>; tutorial?: boolean }
  | { type: 'advance' }
  | { type: 'vote'; by: PlayerId; target: PlayerId }
  /** Night: murder, investigate, guard or (for a plain Guest) privately suspect `target`. */
  | { type: 'nightPick'; by: PlayerId; target: PlayerId }
  /** Server timer expired: resolve the current phase with whatever input has arrived. */
  | { type: 'timeout' };
