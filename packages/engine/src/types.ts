import type { GameConfig } from './config.js';

export type Role = 'faithful' | 'badEgg';
export type PlayerId = string;
export type Ingredient = 'sugar' | 'salt';
export type Team = 'faithful' | 'badEggs';

export interface Player {
  id: PlayerId;
  name: string;
  role: Role;
  alive: boolean;
  shielded: boolean;
  eliminatedBy?: 'spoiled' | 'banished';
  /** Banished at the Final Table: their oven stays shut, so the room doesn't learn their role. */
  sealed?: boolean;
}

export type Phase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'BREAKFAST'
  | 'FINAL_VOTE'
  | 'PANTRY_NOMINATE'
  | 'PANTRY_BAKE'
  | 'PANTRY_RESULT'
  | 'TABLE'
  | 'VOTE'
  | 'REVEAL'
  | 'NIGHT'
  | 'RECRUIT_OFFER'
  | 'END';

export type NightChoice =
  | { kind: 'spoil'; target: PlayerId }
  | { kind: 'recruit'; target: PlayerId }
  /** Double Batch: the once-per-game Bad Egg power that spoils two bakers in one night. */
  | { kind: 'doubleSpoil'; targets: [PlayerId, PlayerId] };

export interface PantryState {
  headBaker: PlayerId;
  crew: PlayerId[];
  submissions: Record<PlayerId, Ingredient>;
  salts?: number;
  success?: boolean;
  shieldClaimedBy?: PlayerId;
}

export interface VoteState {
  /** Restricted to these candidates during a re-vote; null means anyone alive. */
  candidates: PlayerId[] | null;
  ballots: Record<PlayerId, PlayerId>;
  isRevote: boolean;
}

export type LogEntry =
  | { t: 'roles'; badEggs: PlayerId[] }
  | { t: 'pantry'; round: number; crew: PlayerId[]; salts: number }
  | { t: 'shield'; round: number; by: PlayerId }
  | { t: 'vote'; round: number; ballots: Record<PlayerId, PlayerId>; revote: boolean }
  | { t: 'tieSpin'; round: number; candidates: PlayerId[]; picked: PlayerId }
  | { t: 'banished'; round: number; id: PlayerId; role: Role; sealed: boolean }
  | { t: 'spoiled'; round: number; id: PlayerId }
  | { t: 'doubleBatch'; round: number; targets: PlayerId[] }
  | { t: 'shieldSaved'; round: number; id: PlayerId }
  | { t: 'recruited'; round: number; id: PlayerId; accepted: boolean }
  | { t: 'finalVote'; round: number; votes: Record<PlayerId, 'end' | 'continue'> }
  | { t: 'end'; winner: Team; reason: string };

export interface GameState {
  phase: Phase;
  round: number;
  players: Player[];
  pot: number;
  rng: number;
  config: GameConfig | null;
  headBakerCursor: number;
  pantry: PantryState | null;
  vote: VoteState | null;
  lastBanished: { id: PlayerId; role: Role; sealed: boolean } | null;
  /** Kitchen Table: who each baker is publicly pointing their whisk at. */
  points: Record<PlayerId, PlayerId>;
  /** Result of the most recent night, shown at Breakfast. */
  lastNight: { spoiled: PlayerId[]; shieldSaved: PlayerId[]; recruited: boolean } | null;
  night: {
    choices: Record<PlayerId, NightChoice>;
    recruitAvailable: boolean;
    doubleBatchAvailable: boolean;
  } | null;
  doubleBatchUsed: boolean;
  recruit: { used: boolean; offeredTo: PlayerId | null };
  finalTable: boolean;
  finalVotes: Record<PlayerId, 'end' | 'continue'>;
  winner: Team | null;
  endReason: string | null;
  /** Dough each baker takes home. Only winners still at the table when the game ends get a slice. */
  payouts: Record<PlayerId, number>;
  log: LogEntry[];
}

export type Action =
  | { type: 'join'; id: PlayerId; name: string }
  /** Lobby only: once the game starts, a baker who walks away simply times out. */
  | { type: 'leave'; id: PlayerId }
  | { type: 'start'; config?: Partial<GameConfig> }
  | { type: 'advance' }
  | { type: 'nominateCrew'; by: PlayerId; crew: PlayerId[] }
  | { type: 'addIngredient'; by: PlayerId; ingredient: Ingredient }
  | { type: 'claimShield'; by: PlayerId }
  /** Kitchen Table: point your whisk at a suspect for the whole room to see (null puts it down). */
  | { type: 'point'; by: PlayerId; target: PlayerId | null }
  | { type: 'vote'; by: PlayerId; target: PlayerId }
  | { type: 'finalVote'; by: PlayerId; choice: 'end' | 'continue' }
  | { type: 'nightChoice'; by: PlayerId; choice: NightChoice }
  | { type: 'recruitResponse'; by: PlayerId; accept: boolean }
  /** Server timer expired: resolve the current phase with whatever input has arrived. */
  | { type: 'timeout' };
