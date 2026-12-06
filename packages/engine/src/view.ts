import type { GameConfig } from './config.js';
import { isKillerRole, type Finding, type GameState, type PlayerId, type Role } from './types.js';

/** 'host' is the TV: it sees what the whole room sees, and no secrets. */
export type Viewer = PlayerId | 'host';

export interface PublicPlayer {
  id: PlayerId;
  name: string;
  alive: boolean;
  eliminatedBy?: 'murdered' | 'cellar';
  /**
   * Known for the dead, yourself, your fellow Killers, and everybody once the game is over.
   * A ghost's phone knows every role: the dead get to watch the living get it wrong.
   */
  role?: Role;
}

export interface GameView {
  phase: GameState['phase'];
  round: number;
  /** This game's public rules: everyone may know which roles were dealt. */
  rules: GameConfig | null;
  players: PublicPlayer[];
  me: { id: PlayerId; role: Role; alive: boolean } | null;
  vote: {
    candidates: PlayerId[] | null;
    isRevote: boolean;
    voted: PlayerId[];
    myBallot?: PlayerId;
  } | null;
  /** The ballots behind the latest cellar vote; public once revealed. */
  revealedBallots: Record<PlayerId, PlayerId> | null;
  lastCellar: { id: PlayerId; role: Role } | null;
  night: {
    /** Living players who have made their night pick. Everybody makes one, so this gives nothing away. */
    ready: PlayerId[];
    quiet: boolean;
    myPick?: PlayerId;
    /** Killers only: what each Killer has picked so far. */
    killerPicks?: Record<PlayerId, PlayerId>;
    /** The Doctor only: last night's patient, who cannot be picked again. */
    cantGuard?: PlayerId;
  } | null;
  /**
   * The room learns who died, or that the victim survived. Only the Killers learn who it
   * was they failed to kill, and only the Doctor learns that their patient was the one.
   */
  lastNight: { round: number; murdered: PlayerId | null; survived: boolean; attacked?: PlayerId; iSavedThem?: boolean } | null;
  /** The Inspector only. */
  findings: Finding[] | null;
  winner: GameState['winner'];
  endReason: string | null;
}

export function viewFor(s: GameState, viewer: Viewer): GameView {
  const me = viewer === 'host' ? undefined : s.players.find((p) => p.id === viewer);
  const iKill = !!me && isKillerRole(me.role);
  const over = s.phase === 'END';
  const dealt = s.phase !== 'LOBBY';
  // The guest just voted into the cellar is told nothing more until the room has watched the
  // door open: their phone would otherwise show every role while the ballots are still being read.
  const onTheStairs = s.phase === 'REVEAL' && s.lastCellar?.id === me?.id;
  const ghost = !!me && !me.alive && !onTheStairs;

  const players: PublicPlayer[] = s.players.map((p) => {
    const roleKnown = over || !p.alive || ghost || p.id === me?.id || (iKill && isKillerRole(p.role));
    return {
      id: p.id,
      name: p.name,
      alive: p.alive,
      ...(p.eliminatedBy ? { eliminatedBy: p.eliminatedBy } : {}),
      ...(roleKnown && dealt ? { role: p.role } : {}),
    };
  });

  const lastVoteLog = [...s.log].reverse().find((e) => e.t === 'vote');
  const showBallots = s.phase === 'REVEAL' || (s.phase === 'VOTE' && s.vote?.isRevote);

  const n = s.lastNight;
  const sawAll = over || ghost;
  return {
    phase: s.phase,
    round: s.round,
    rules: s.config,
    players,
    me: me ? { id: me.id, role: me.role, alive: me.alive } : null,
    vote: s.vote && {
      candidates: s.vote.candidates,
      isRevote: s.vote.isRevote,
      voted: Object.keys(s.vote.ballots),
      ...(me && s.vote.ballots[me.id] ? { myBallot: s.vote.ballots[me.id] } : {}),
    },
    revealedBallots: showBallots && lastVoteLog?.t === 'vote' ? lastVoteLog.ballots : null,
    lastCellar: s.lastCellar,
    night: s.night && {
      ready: Object.keys(s.night.picks),
      quiet: s.night.quiet,
      ...(me && s.night.picks[me.id] ? { myPick: s.night.picks[me.id] } : {}),
      ...(iKill
        ? { killerPicks: Object.fromEntries(Object.entries(s.night.picks).filter(([id]) => isKillerRole(s.players.find((p) => p.id === id)!.role))) }
        : {}),
      ...(me?.role === 'doctor' && s.lastGuarded ? { cantGuard: s.lastGuarded } : {}),
    },
    lastNight: n && {
      round: n.round,
      murdered: n.murdered,
      survived: !!n.attacked && !n.murdered,
      ...(n.attacked && (iKill || sawAll) ? { attacked: n.attacked } : {}),
      ...(me?.role === 'doctor' && n.attacked && !n.murdered ? { iSavedThem: true } : {}),
    },
    findings: me?.role === 'inspector' ? s.findings : null,
    winner: s.winner,
    endReason: s.endReason,
  };
}
