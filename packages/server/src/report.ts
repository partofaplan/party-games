/**
 * Turns gameplay recordings into a playtest report: what happened, how the people at the
 * table coped with the clock and the controls, and a list of signals worth acting on.
 * Bots are in the numbers only as background; every "signal" is about a human.
 */
import { isKillerRole, teamOf, type PlayerId, type Role, type Team } from '../../engine/src/index.js';
import type { RecordedEvent } from './recorder.js';

type Of<T extends RecordedEvent['t']> = Extract<RecordedEvent, { t: T }>;

/** The actions that answer a question the game is waiting on. */
const DECISIONS = ['nightPick', 'vote'] as const;
type Decision = (typeof DECISIONS)[number];

export interface HumanSummary {
  id: PlayerId;
  name: string;
  role: Role;
  won: boolean;
  /** How their game ended: still in at the end, or out in a given round. */
  fate: 'survived' | 'murdered' | 'cellar';
  outRound: number | null;
  /** Milliseconds between being eliminated and the end of the game, spent watching. */
  ghostMs: number;
  /** Time from the start of a phase to their (first) answer, by kind of decision. */
  responseMs: Partial<Record<Decision, number[]>>;
  /** Share of the phase clock used by their slowest answer of each kind (0-1). */
  clockUsed: Partial<Record<Decision, number>>;
  timeouts: { phase: string; round: number }[];
  rejections: { phase: string; action: string; error: string }[];
  voteChanges: number;
  flags: { atMs: number; phase: string; round: number; note: string }[];
  feedback: { rating: number; note: string } | null;
}

export interface GameSummary {
  startedAt: number;
  finished: boolean;
  players: number;
  bots: number;
  killers: number;
  extras: string[];
  winner: Team | null;
  reason: string;
  rounds: number;
  durationMs: number;
  /** Seconds spent in each kind of phase, and how many of them ran to the buzzer. */
  phases: Record<string, { count: number; totalMs: number; ranOut: number }>;
  tableEndedEarly: number;
  chatter: number;
  botRejections: Record<string, number>;
  humans: HumanSummary[];
}

/**
 * Recordings made before the game was rebuilt around night roles (it had searches and a
 * prize then) use other role and phase names. They are left out, not misread.
 */
function isOldRules(start: RecordedEvent): boolean {
  return start.t === 'start' && !('killers' in (start.config as object));
}

/** How many games in a recording were played under the old rules, and so are not summarized. */
export function oldRulesGames(events: RecordedEvent[]): number {
  return events.filter((e) => e.t === 'start' && isOldRules(e)).length;
}

/** Splits a recording into games (a room can host several) and summarizes each. */
export function summarize(events: RecordedEvent[]): GameSummary[] {
  const games: GameSummary[] = [];
  let i = 0;
  while (i < events.length) {
    if (events[i]!.t !== 'start') {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < events.length && events[j]!.t !== 'start') j++;
    if (!isOldRules(events[i]!)) games.push(summarizeGame(events.slice(i, j)));
    i = j;
  }
  return games;
}

function summarizeGame(events: RecordedEvent[]): GameSummary {
  const start = events[0] as Of<'start'>;
  const end = events.find((e): e is Of<'end'> => e.t === 'end');
  const endAt = end?.at ?? events.at(-1)!.at;
  const phaseEvents = events.filter((e): e is Of<'phase'> => e.t === 'phase');
  const timeouts = events.filter((e): e is Of<'timeout'> => e.t === 'timeout');
  const actions = events.filter((e): e is Of<'action'> => e.t === 'action');
  const rejected = events.filter((e): e is Of<'rejected'> => e.t === 'rejected');

  const phases: GameSummary['phases'] = {};
  phaseEvents.forEach((p, n) => {
    const until = phaseEvents[n + 1]?.at ?? endAt;
    const entry = (phases[p.phase] ??= { count: 0, totalMs: 0, ranOut: 0 });
    entry.count++;
    entry.totalMs += until - p.at;
    // Only decision phases count: a reveal or a morning always runs its full clock.
    if (timeouts.some((t) => t.waitingOn.length > 0 && t.phase === p.phase && t.round === p.round && t.at >= p.at && t.at <= until)) entry.ranOut++;
  });

  /** When the phase a moment belongs to began, and how long its clock was. */
  const phaseOf = (at: number) => [...phaseEvents].reverse().find((p) => p.at <= at);
  /** When a guest left the game, worked out from the engine's own log. */
  const eliminatedAt = (id: PlayerId): { fate: 'murdered' | 'cellar'; round: number; at: number } | null => {
    for (const entry of end?.log ?? []) {
      if (entry.t === 'cellar' && entry.id === id) {
        const reveal = phaseEvents.find((p) => p.phase === 'REVEAL' && p.round === entry.round);
        return { fate: 'cellar', round: entry.round, at: reveal?.at ?? endAt };
      }
      if (entry.t === 'night' && entry.murdered === id) {
        const morning = phaseEvents.find((p) => p.phase === 'MORNING' && p.round === entry.round);
        return { fate: 'murdered', round: entry.round, at: morning?.at ?? endAt };
      }
    }
    return null;
  };

  const humans = start.players
    .filter((p) => !p.bot)
    .map((p): HumanSummary => {
      const mine = actions.filter((a) => a.by === p.id);
      const responseMs: HumanSummary['responseMs'] = {};
      const clockUsed: HumanSummary['clockUsed'] = {};
      let voteChanges = 0;
      const answered = new Set<string>();
      for (const a of mine) {
        const kind = a.action.type as Decision;
        if (!DECISIONS.includes(kind)) continue;
        const moment = `${kind}:${a.phase}:${a.round}`;
        if (answered.has(moment)) {
          voteChanges++;
          continue;
        }
        answered.add(moment);
        (responseMs[kind] ??= []).push(a.ms);
        const clock = phaseOf(a.at)?.duration;
        if (clock) clockUsed[kind] = Math.max(clockUsed[kind] ?? 0, a.ms / clock);
      }
      const out = eliminatedAt(p.id);
      const role: Role = p.role;
      const feedback = events.find((e): e is Of<'feedback'> => e.t === 'feedback' && e.by === p.id);
      return {
        id: p.id,
        name: p.name,
        role,
        won: !!end && end.winner === teamOf(role),
        fate: out?.fate ?? 'survived',
        outRound: out?.round ?? null,
        ghostMs: out ? Math.max(0, endAt - out.at) : 0,
        responseMs,
        clockUsed,
        timeouts: timeouts.filter((t) => t.waitingOn.includes(p.id)).map((t) => ({ phase: t.phase, round: t.round })),
        rejections: rejected.filter((r) => r.by === p.id).map((r) => ({ phase: r.phase, action: String(r.action.type), error: r.error })),
        voteChanges,
        flags: events
          .filter((e): e is Of<'flag'> => e.t === 'flag' && e.by === p.id)
          .map((f) => ({ atMs: f.at - start.at, phase: f.phase, round: f.round, note: f.note })),
        feedback: feedback ? { rating: feedback.rating, note: feedback.note } : null,
      };
    });

  const botRejections: Record<string, number> = {};
  for (const r of rejected) if (r.bot) botRejections[r.error] = (botRejections[r.error] ?? 0) + 1;
  const { config } = start;
  return {
    startedAt: start.at,
    finished: !!end,
    players: start.players.length,
    bots: start.players.filter((p) => p.bot).length,
    killers: config.killers,
    extras: [
      config.inspector && 'Inspector',
      config.doctor && 'Doctor',
      config.mastermind && 'Mastermind',
      config.opening === 'quiet' && 'quiet first night',
      config.opening === 'day' && 'no first night',
    ].filter((x): x is string => !!x),
    winner: end?.winner ?? null,
    reason: end?.reason ?? 'not finished',
    rounds: end?.rounds ?? Math.max(0, ...phaseEvents.map((p) => p.round)),
    durationMs: endAt - start.at,
    phases,
    tableEndedEarly: actions.filter((a) => a.action.type === 'callVote').length,
    chatter: events.filter((e) => e.t === 'chatter').length,
    botRejections,
    humans,
  };
}

// ---------- rendering ----------

const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const DECISION_NAMES: Record<Decision, string> = {
  nightPick: 'make a night pick',
  vote: 'vote for the cellar',
};
const ROLE_NAMES: Record<Role, string> = { guest: 'Guest', inspector: 'Inspector', doctor: 'Doctor', killer: 'Killer', mastermind: 'Mastermind' };

/** Things in one game that deserve a second look. Every line is about a person, not a bot. */
export function signals(game: GameSummary): string[] {
  const out: string[] = [];
  if (!game.finished) out.push('The game was abandoned before it ended.');
  if (game.finished && game.durationMs < 5 * 60_000) out.push(`Short game: ${clock(game.durationMs)} and ${game.rounds} round(s).`);
  for (const h of game.humans) {
    for (const [phase, n] of Object.entries(countBy(h.timeouts.map((t) => t.phase)))) {
      out.push(`${h.name} ran out of time in ${phase} ${n} time(s): the clock is too short, or the screen didn't make the job clear.`);
    }
    for (const kind of DECISIONS) {
      const used = h.clockUsed[kind];
      if (used !== undefined && used > 0.75) out.push(`${h.name} needed ${Math.round(used * 100)}% of the clock to ${DECISION_NAMES[kind]}: tight.`);
    }
    for (const [error, n] of Object.entries(countBy(h.rejections.map((r) => `${r.action} in ${r.phase}: "${r.error}"`)))) {
      out.push(`${h.name} was told no ${n} time(s): ${error}`);
    }
    if (h.ghostMs > 0.5 * game.durationMs && h.ghostMs > 120_000) {
      out.push(`${h.name} was out in round ${h.outRound} and watched as a ghost for ${clock(h.ghostMs)} (${Math.round((100 * h.ghostMs) / game.durationMs)}% of the game).`);
    }
    if (h.feedback && h.feedback.rating <= 2) out.push(`${h.name} rated the game ${h.feedback.rating}/4${h.feedback.note ? `: "${h.feedback.note}"` : ''}.`);
    for (const f of h.flags) out.push(`${h.name} flagged ${f.phase} (round ${f.round}, ${clock(f.atMs)} in)${f.note ? `: "${f.note}"` : ''}.`);
  }
  const botErrors = Object.entries(game.botRejections);
  if (botErrors.length) out.push(`Bots were refused ${botErrors.map(([e, n]) => `${n}× "${e}"`).join(', ')} (a bot bug, not a design problem).`);
  return out;
}

function countBy(xs: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const x of xs) counts[x] = (counts[x] ?? 0) + 1;
  return counts;
}

export function renderGame(game: GameSummary, label: string): string {
  const lines: string[] = [];
  const when = new Date(game.startedAt).toLocaleString();
  lines.push(`━━ ${label} · ${when}`);
  lines.push(
    `   ${game.players} guests (${game.players - game.bots} human, ${game.bots} bots), ${game.killers} Killer(s)${game.extras.length ? `, ${game.extras.join(' + ')}` : ''}`,
  );
  lines.push(
    game.finished
      ? `   ${game.winner === 'guests' ? 'Guests' : 'Killers'} won in ${game.rounds} round(s), ${clock(game.durationMs)}. ${game.reason}`
      : `   Not finished (${clock(game.durationMs)} recorded, reached round ${game.rounds}).`,
  );
  for (const h of game.humans) {
    const fate = h.fate === 'survived' ? 'survived' : `${h.fate === 'murdered' ? 'murdered' : 'locked in the cellar'} in round ${h.outRound}, ghost for ${clock(h.ghostMs)}`;
    lines.push(`   ${h.name}: ${ROLE_NAMES[h.role]}, ${h.won ? 'won' : 'lost'}, ${fate}`);
    const times = DECISIONS.filter((k) => h.responseMs[k]?.length).map(
      (k) => `${DECISION_NAMES[k]} ${secs(median(h.responseMs[k]!))} (×${h.responseMs[k]!.length}, up to ${Math.round((h.clockUsed[k] ?? 0) * 100)}% of the clock)`,
    );
    if (times.length) lines.push(`      typical answer time: ${times.join('; ')}`);
    lines.push(`      changed an answer ${h.voteChanges}×${h.feedback ? `, rated ${h.feedback.rating}/4${h.feedback.note ? ` "${h.feedback.note}"` : ''}` : ''}`);
  }
  const phaseLine = Object.entries(game.phases)
    .sort((a, b) => b[1].totalMs - a[1].totalMs)
    .map(([name, p]) => `${name} ${clock(p.totalMs)}${p.ranOut ? ` (${p.ranOut}/${p.count} ended with someone still deciding)` : ''}`);
  lines.push(`   where the time went: ${phaseLine.join(', ')}`);
  lines.push(`   bots said ${game.chatter} line(s); the vote was called early ${game.tableEndedEarly}×`);
  const found = signals(game);
  lines.push(found.length ? '   Signals:' : '   Signals: none');
  for (const s of found) lines.push(`    • ${s}`);
  return lines.join('\n');
}

export function renderOverall(games: GameSummary[]): string {
  const done = games.filter((g) => g.finished);
  if (done.length === 0) return 'No finished games recorded yet.';
  const humans = done.flatMap((g) => g.humans);
  const ratings = humans.flatMap((h) => (h.feedback ? [h.feedback.rating] : []));
  const lines = [`━━ Across ${done.length} finished game(s)`];
  lines.push(
    `   Guests won ${done.filter((g) => g.winner === 'guests').length} of ${done.length}; typical game ${clock(median(done.map((g) => g.durationMs)))}, ${median(done.map((g) => g.rounds))} round(s)`,
  );
  if (humans.length) {
    const asKiller = humans.filter((h) => isKillerRole(h.role));
    lines.push(
      `   People: won ${humans.filter((h) => h.won).length} of ${humans.length} seats (${asKiller.length} as a Killer), ran out of time ${humans.reduce((n, h) => n + h.timeouts.length, 0)}×, were refused ${humans.reduce((n, h) => n + h.rejections.length, 0)}×`,
    );
    const ghostShare = done.flatMap((g) => g.humans.map((h) => h.ghostMs / Math.max(1, g.durationMs)));
    lines.push(`   Typical share of a game spent eliminated: ${Math.round(100 * median(ghostShare))}%`);
    for (const kind of DECISIONS) {
      const all = humans.flatMap((h) => h.responseMs[kind] ?? []);
      if (all.length) lines.push(`   ${DECISION_NAMES[kind]}: typical ${secs(median(all))}, slowest ${secs(Math.max(...all))} (${all.length} answers)`);
    }
  }
  if (ratings.length) lines.push(`   Ratings: ${ratings.join(', ')} (out of 4)`);
  return lines.join('\n');
}

export function parseRecording(text: string): RecordedEvent[] {
  return text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as RecordedEvent);
}
