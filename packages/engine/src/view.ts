import { crewSize, type GameConfig } from './config.js';
import { alivePlayers } from './engine.js';
import type { GameState, Ingredient, PlayerId, Role } from './types.js';

/** 'host' is the TV: it sees what the whole room sees, and no secrets. */
export type Viewer = PlayerId | 'host';

export interface PublicPlayer {
  id: PlayerId;
  name: string;
  alive: boolean;
  shielded: boolean;
  eliminatedBy?: 'spoiled' | 'banished';
  /**
   * Only known for eliminated players, yourself, fellow Bad Eggs, or at game end. Bakers banished
   * at the Final Table are `sealed`: their role stays hidden until the game is over.
   */
  role?: Role;
  sealed?: boolean;
}

export interface GameView {
  phase: GameState['phase'];
  round: number;
  pot: number;
  finalTable: boolean;
  /** This game's public rules: everyone may know how many Bad Eggs started and which powers exist. */
  rules: Pick<GameConfig, 'badEggs' | 'recruitment' | 'doubleBatch' | 'quietFirstNight' | 'pantryReward' | 'shieldCost'> | null;
  players: PublicPlayer[];
  me: { id: PlayerId; role: Role; alive: boolean } | null;
  pantry: {
    headBaker: PlayerId;
    /** How many bakers the Head Baker must pick. */
    crewSize: number;
    crew: PlayerId[];
    submitted: PlayerId[];
    mySubmission?: Ingredient;
    salts?: number;
    success?: boolean;
    shieldClaimedBy?: PlayerId;
  } | null;
  vote: {
    candidates: PlayerId[] | null;
    isRevote: boolean;
    voted: PlayerId[];
    myBallot?: PlayerId;
  } | null;
  /** The ballots behind the latest banishment; public once revealed. */
  revealedBallots: Record<PlayerId, PlayerId> | null;
  /** No role when the oven stayed shut (Final Table). */
  lastBanished: { id: PlayerId; role?: Role } | null;
  /** Kitchen Table: who is pointing their whisk at whom. Public. */
  points: Record<PlayerId, PlayerId>;
  /** The split of the last "Serve the Cake" vote that didn't pass: counts only, never names. */
  finalTally: { end: number; continue: number } | null;
  /**
   * The room only learns who was spoiled. As on the show, a quiet night could be a Golden
   * Whisk save or a recruitment: only the Bad Eggs know which.
   */
  lastNight: { spoiled: PlayerId[]; shieldSaved?: PlayerId[]; recruited?: boolean } | null;
  /** Bad Eggs only. */
  night: GameState['night'];
  recruitOffer: boolean;
  finalVoted: PlayerId[];
  winner: GameState['winner'];
  endReason: string | null;
  payouts: Record<PlayerId, number>;
}

export function viewFor(s: GameState, viewer: Viewer): GameView {
  const me = viewer === 'host' ? undefined : s.players.find((p) => p.id === viewer);
  const iAmEgg = me?.role === 'badEgg';
  const over = s.phase === 'END';

  const players: PublicPlayer[] = s.players.map((p) => {
    const sealed = !!p.sealed && !over;
    const roleKnown = over || (!p.alive && !sealed) || p.id === me?.id || (iAmEgg && p.role === 'badEgg');
    return {
      id: p.id,
      name: p.name,
      alive: p.alive,
      shielded: p.shielded,
      ...(p.eliminatedBy ? { eliminatedBy: p.eliminatedBy } : {}),
      ...(sealed ? { sealed } : {}),
      ...(roleKnown && s.phase !== 'LOBBY' ? { role: p.role } : {}),
    };
  });

  const lastVoteLog = [...s.log].reverse().find((e) => e.t === 'vote');
  const showBallots = s.phase === 'REVEAL' || (s.phase === 'VOTE' && s.vote?.isRevote);

  const lastFinalVote = [...s.log].reverse().find((e) => e.t === 'finalVote');
  let finalTally: GameView['finalTally'] = null;
  if (s.finalTable && lastFinalVote?.t === 'finalVote') {
    const votes = Object.values(lastFinalVote.votes);
    finalTally = { end: votes.filter((v) => v === 'end').length, continue: votes.filter((v) => v !== 'end').length };
  }
  const banished = s.lastBanished;
  const banishedRoleKnown = !!banished && (over || !banished.sealed || banished.id === me?.id || (iAmEgg && banished.role === 'badEgg'));

  const inOffer = s.phase === 'RECRUIT_OFFER' && (s.recruit.offeredTo === me?.id || iAmEgg);
  return {
    // Everyone outside the deal just sees a quiet night.
    phase: s.phase === 'RECRUIT_OFFER' && !inOffer ? 'NIGHT' : s.phase,
    round: s.round,
    pot: s.pot,
    finalTable: s.finalTable,
    rules: s.config && {
      badEggs: s.config.badEggs,
      recruitment: s.config.recruitment,
      doubleBatch: s.config.doubleBatch,
      quietFirstNight: s.config.quietFirstNight,
      pantryReward: s.config.pantryReward,
      shieldCost: s.config.shieldCost,
    },
    players,
    me: me ? { id: me.id, role: me.role, alive: me.alive } : null,
    pantry: s.pantry && {
      headBaker: s.pantry.headBaker,
      crewSize: crewSize(alivePlayers(s).length, s.config),
      crew: s.pantry.crew,
      submitted: Object.keys(s.pantry.submissions),
      ...(me && s.pantry.submissions[me.id] ? { mySubmission: s.pantry.submissions[me.id] } : {}),
      ...(s.pantry.salts !== undefined ? { salts: s.pantry.salts, success: s.pantry.success! } : {}),
      ...(s.pantry.shieldClaimedBy ? { shieldClaimedBy: s.pantry.shieldClaimedBy } : {}),
    },
    vote: s.vote && {
      candidates: s.vote.candidates,
      isRevote: s.vote.isRevote,
      voted: Object.keys(s.vote.ballots),
      ...(me && s.vote.ballots[me.id] ? { myBallot: s.vote.ballots[me.id] } : {}),
    },
    revealedBallots: showBallots && lastVoteLog?.t === 'vote' ? lastVoteLog.ballots : null,
    lastBanished: banished && { id: banished.id, ...(banishedRoleKnown ? { role: banished.role } : {}) },
    points: s.phase === 'TABLE' || s.phase === 'VOTE' ? s.points : {},
    finalTally,
    lastNight: s.lastNight && (iAmEgg || over ? s.lastNight : { spoiled: s.lastNight.spoiled }),
    night: iAmEgg && s.night ? s.night : null,
    recruitOffer: inOffer,
    finalVoted: Object.keys(s.finalVotes),
    winner: s.winner,
    endReason: s.endReason,
    payouts: s.payouts,
  };
}
