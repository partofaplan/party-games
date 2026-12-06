import { useEffect, useRef, type ReactNode } from 'react';
import { isKillerRole, rolesFor, type GameView, type PlayerId, type PublicPlayer, type Role } from '../../engine/src/index.js';
import { revealTiming, TUTORIAL_SLIDES, type Avatar, type ChatterLine, type StateMessage } from '../../server/src/protocol.js';
import { audio, type Mood, type Sfx } from './audio.js';
import { AvatarArt } from './avatar.js';
import { CAUSES, HOST, pickLine, TUTORIAL } from './flavor.js';
import { useCountdown, useElapsed, type RoomConnection } from './net.js';
import { listNames, nameOf, nightNumber, RoleMark, ROLE_NAMES, RoleTag } from './ui.js';

type Avatars = Record<PlayerId, Avatar>;
type SceneArt = 'manor' | 'parlour' | 'morning' | 'cellar';

const TUTORIAL_ART: SceneArt[] = ['manor', 'manor', 'parlour', 'cellar', 'parlour', 'morning'];

interface SceneProps {
  msg: StateMessage;
  view: GameView;
  avatars: Avatars;
  /** Stable per moment of the game, so flavor lines don't change on a refresh. */
  seed: string;
  /** What practice bots have said in the last few seconds: one line per speaker. */
  bubbles: ChatterLine[];
  onCallVote: () => void;
}

/** "a Killer", "an innocent Guest", "the Doctor". */
const aRole = (role: Role): string => (role === 'guest' ? 'an innocent Guest' : role === 'killer' ? 'a Killer' : `the ${ROLE_NAMES[role]}`);

/** The TV during a game: a status bar, the butler's line, the scene for this phase, and the row of guests. */
export function Show({ msg, room }: { msg: StateMessage; room: RoomConnection }) {
  const { view } = msg;
  const seconds = useCountdown(msg.deadline, room.clockOffset);
  const elapsed = useElapsed(msg, room.clockOffset);
  const seed = `${msg.room.code}:${view.round}`;
  const now = Date.now() + room.clockOffset;
  const fresh = room.chatter.filter((line) => now - line.at < 6500);
  // One bubble per speaker, and only the two latest: a big table all talking at once is unreadable.
  const bubbles = fresh.filter((line, i) => !fresh.slice(i + 1).some((later) => later.from === line.from)).slice(-2);
  const props: SceneProps = { msg, view, avatars: room.avatars, seed, bubbles, onCallVote: () => void room.act({ type: 'callVote' }) };
  const night = view.phase === 'NIGHT';

  const reveal = revealStage(view, msg.phaseDuration, elapsed);
  const slide = tutorialSlide(msg.phaseDuration, elapsed);
  // While everyone is seated in the parlour, the row below only needs to hold the ghosts.
  const seated = view.phase === 'PARLOUR' || view.phase === 'VOTE' || (view.phase === 'REVEAL' && reveal.stage === 'ballots');
  useSoundtrack(view, { seconds, elapsed, reveal, slide });

  let inSuspense: PlayerId | null = null;
  let scene: ReactNode;
  let line: string;
  let art: SceneArt = 'manor';
  switch (view.phase) {
    case 'TUTORIAL':
      art = TUTORIAL_ART[slide] ?? 'manor';
      line = pickLine(HOST.tutorial, seed);
      scene = <TutorialScene slide={slide} vip={msg.room.vipId ? nameOf(view, msg.room.vipId) : null} onSkip={() => void room.act({ type: 'skipTutorial' })} />;
      break;
    case 'ROLE_REVEAL':
      art = 'parlour';
      line = pickLine(HOST.roles, seed);
      scene = <RoleRevealScene {...props} />;
      break;
    case 'MORNING':
      art = 'morning';
      line = pickLine(view.lastNight?.murdered ? HOST.mourning : view.lastNight?.survived ? HOST.survived : HOST.quietFirstNight, seed);
      scene = <MorningScene {...props} />;
      break;
    case 'PARLOUR':
      art = 'parlour';
      line = pickLine(HOST.parlour, seed);
      scene = <ParlourScene {...props} />;
      break;
    case 'VOTE':
      art = 'parlour';
      line = pickLine(view.vote?.isRevote ? HOST.tie : HOST.vote, seed);
      scene = <VoteScene {...props} />;
      break;
    case 'REVEAL': {
      art = reveal.stage === 'ballots' ? 'parlour' : 'cellar';
      const role = view.lastCellar?.role ?? 'guest';
      const verdicts: Record<Role, readonly string[]> = { killer: HOST.caughtKiller, mastermind: HOST.caughtMastermind, guest: HOST.wrongGuest, inspector: HOST.wrongInspector, doctor: HOST.wrongDoctor };
      line = pickLine(reveal.stage !== 'door' ? HOST.drumroll : verdicts[role], seed);
      scene = <RevealScene {...props} reveal={reveal} />;
      // No spoilers: until the cellar door opens, the row below still shows them as one of the party.
      if (reveal.stage !== 'door') inSuspense = view.lastCellar?.id ?? null;
      break;
    }
    case 'END':
      art = view.winner === 'guests' ? 'morning' : 'manor';
      line = pickLine(view.winner === 'guests' ? HOST.guestsWin : HOST.killersWin, seed);
      scene = <EndScene {...props} onPlayAgain={() => void room.act({ type: 'playAgain' })} />;
      break;
    default:
      line = pickLine(view.round <= 1 ? HOST.firstNight : HOST.night, seed);
      scene = <NightScene {...props} />;
  }

  // Public knowledge: how many Killers were dealt, less the ones whose roles the room has seen.
  const caught = view.players.filter((p) => !p.alive && p.id !== inSuspense && p.role && isKillerRole(p.role)).length;
  const atLarge = (view.rules?.killers ?? 0) - caught;

  return (
    <div className="tv-show" data-phase={view.phase.toLowerCase()}>
      <div className="tv-show-backdrop" aria-hidden="true">
        <div className="tv-show-painting" data-art={art} key={art} />
        {night && <div className="tv-night-haze" />}
      </div>
      <header className="tv-show-bar">
        <span className="tv-chapter">{view.phase === 'TUTORIAL' ? 'How to play' : view.round < 1 ? 'Mothwick Manor' : `${night ? `Night ${nightNumber(view)}` : `Day ${view.round}`}`}</span>
        <span className={`tv-threat ${view.phase === 'TUTORIAL' || view.phase === 'END' ? 'is-hidden' : ''}`}>
          {atLarge} Killer{atLarge === 1 ? '' : 's'} at large
        </span>
        <span className={`tv-clock ${seconds === null ? 'is-hidden' : seconds <= 5 ? 'is-urgent' : ''}`} aria-label={seconds === null ? undefined : `${seconds} seconds remaining`}>{seconds ?? 0}<small>s</small></span>
      </header>
      <p className="tv-butler" key={line}>
        <span className="tv-butler-portrait" aria-hidden="true" />
        <span><strong>Graves, the butler</strong> “{line}”</span>
      </p>
      <main className="tv-scene" key={view.phase + (view.vote?.isRevote ? '-again' : '')}>
        {scene}
      </main>
      {view.phase !== 'END' && view.phase !== 'TUTORIAL' && (
        <Shelf view={view} avatars={room.avatars} connected={msg.room.connected} ghostsOnly={seated} inSuspense={inSuspense} />
      )}
    </div>
  );
}

// ---------- sound ----------

const MOODS: Partial<Record<GameView['phase'], Mood>> = {
  TUTORIAL: 'lobby',
  ROLE_REVEAL: 'night',
  NIGHT: 'night',
  MORNING: 'day',
  PARLOUR: 'day',
  VOTE: 'tense',
  REVEAL: 'silent',
  END: 'silent',
};

/** Phases where somebody is deciding against the clock, so the last seconds tick out loud. */
const TICKING: GameView['phase'][] = ['NIGHT', 'PARLOUR', 'VOTE'];

/**
 * Runs `fn` whenever `key` changes. The value it had when the screen first loaded only counts
 * if `fresh` says that moment has just begun: a TV refreshed mid-phase should not replay it.
 */
function useCue(key: string | number | null, fn: () => void, fresh = false): void {
  const last = useRef<string | number | null | undefined>(fresh ? undefined : key);
  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    fn();
  });
}

/**
 * Picks the music for each phase and fires the sound effects as things happen on screen.
 * Every cue is tied to something the whole room can already see: sound must never hint at
 * who is doing what in secret.
 */
function useSoundtrack(view: GameView, stage: { seconds: number | null; elapsed: number | null; reveal: RevealStage; slide: number }): void {
  const { phase } = view;
  const { seconds, elapsed, reveal, slide } = stage;

  useEffect(() => {
    audio.setMood(MOODS[phase] ?? 'day');
    if (phase !== 'END') return;
    // Let the final sting ring out before the waltz comes back for the credits.
    const t = setTimeout(() => audio.setMood('lobby'), 4500);
    return () => clearTimeout(t);
  }, [phase]);

  useCue(`${phase}:${view.round}:${view.vote?.isRevote ?? ''}`, () => {
    const cues: Partial<Record<GameView['phase'], Sfx>> = {
      TUTORIAL: 'thunder',
      ROLE_REVEAL: 'sting',
      NIGHT: 'thunder',
      MORNING: view.lastNight?.murdered ? 'bell' : view.lastNight?.survived ? 'chime' : 'page',
      PARLOUR: 'page',
      VOTE: 'knock',
      END: view.winner === 'guests' ? 'win' : 'lose',
    };
    const cue = cues[phase];
    if (cue) audio.play(cue);
  }, elapsed !== null && elapsed < 1500);

  useCue(phase === 'TUTORIAL' ? slide : null, () => slide > 0 && audio.play('page'));

  // Picks made, ballots dropped, ballots read out: one soft pop each.
  // Everybody picks at night, so a pop there says nothing about who has which job.
  useCue(phase === 'NIGHT' ? (view.night?.ready.length ?? 0) : null, () => phase === 'NIGHT' && (view.night?.ready.length ?? 0) > 0 && audio.play('pop'));
  useCue(view.vote?.voted.length ?? 0, () => phase === 'VOTE' && audio.play('pop'));
  useCue(phase === 'REVEAL' ? reveal.shown.length : null, () => phase === 'REVEAL' && reveal.stage === 'ballots' && audio.play('pop'));

  useCue(phase === 'REVEAL' ? reveal.stage : null, () => {
    if (phase !== 'REVEAL') return;
    const role = view.lastCellar?.role;
    if (reveal.stage === 'drumroll') audio.play('drumroll');
    if (reveal.stage === 'door') audio.play(role && isKillerRole(role) ? 'killer' : 'innocent');
  });

  useCue(TICKING.includes(phase) && seconds !== null && seconds <= 5 ? seconds : null, () => {
    if (TICKING.includes(phase) && seconds !== null && seconds > 0 && seconds <= 5) audio.play('tick');
  });
}

// ---------- shared pieces ----------

function Guest({ player, avatar, tag, className = '' }: { player: PublicPlayer; avatar: Avatar | undefined; tag?: ReactNode; className?: string }) {
  return (
    <div className={`tv-guest ${className}`}>
      <AvatarArt avatar={avatar} />
      <span className="tv-guest-name" title={player.name}>{player.name}</span>
      {tag && <span className="tv-guest-tag">{tag}</span>}
    </div>
  );
}

/** What the room knows about a guest who is out: the role they turned out to have. */
function ghostTag(p: PublicPlayer): ReactNode {
  if (!p.role) return p.eliminatedBy === 'murdered' ? 'Murdered' : 'In the cellar';
  return <RoleTag role={p.role} />;
}

function Shelf(props: { view: GameView; avatars: Avatars; connected: PlayerId[]; ghostsOnly: boolean; inSuspense: PlayerId | null }) {
  const { view, avatars, connected, ghostsOnly, inSuspense } = props;
  const all: PublicPlayer[] = view.players.map((p) => (p.id === inSuspense ? { id: p.id, name: p.name, alive: true } : p));
  const players = ghostsOnly ? all.filter((p) => !p.alive) : all;
  return (
    <footer className={`tv-shelf ${ghostsOnly ? 'is-compact' : ''}`}>
      {players.map((p) => (
        <Guest key={p.id} player={p} avatar={avatars[p.id]} className={`${p.alive ? '' : 'is-dead'} ${connected.includes(p.id) ? '' : 'is-away'}`} tag={!p.alive ? ghostTag(p) : undefined} />
      ))}
    </footer>
  );
}

interface Arrow {
  from: PlayerId;
  to: PlayerId;
}

/**
 * Guests seated around the parlour table. The arrows between them are ballots, drawn as
 * each one is read out; the discussion itself has none.
 */
function Ring(props: {
  players: PublicPlayer[];
  avatars: Avatars;
  arrows?: Arrow[];
  arrowClass?: string;
  ticked?: PlayerId[];
  dimmed?: PlayerId[];
  counts?: Map<PlayerId, number>;
  bubbles?: ChatterLine[];
}) {
  const { players, avatars, arrows = [], ticked = [], dimmed = [], counts, bubbles = [] } = props;
  const n = players.length;
  const size = n <= 6 ? 190 : n <= 9 ? 165 : n <= 12 ? 140 : 118;
  const W = 1600;
  const H = 700;
  // Seats are spaced evenly along the table's edge (by distance, not by angle: on a wide
  // oval, equal angles would squash the guests at either end on top of one another).
  const STEPS = 720;
  const edge: { x: number; y: number }[] = [];
  const walked = [0];
  for (let i = 0; i <= STEPS; i++) {
    const a = -Math.PI / 2 + (i / STEPS) * Math.PI * 2;
    edge.push({ x: W / 2 + Math.cos(a) * (W / 2 - size * 0.75), y: H / 2 - 18 + Math.sin(a) * (H / 2 - size * 0.62) });
    if (i > 0) walked.push(walked[i - 1]! + Math.hypot(edge[i]!.x - edge[i - 1]!.x, edge[i]!.y - edge[i - 1]!.y));
  }
  const at = new Map<PlayerId, { x: number; y: number }>();
  players.forEach((p, i) => {
    const target = (i / n) * walked[STEPS]!;
    at.set(p.id, edge[walked.findIndex((d) => d >= target)]!);
  });

  const tableRx = W / 2 - size * 1.7 - 30;
  const tableRy = H / 2 - size * 1.35 - 30;

  return (
    <svg className="tv-ring" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The guests around the parlour table">
      <defs>
        <marker id="tv-ballot-arrowhead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 Z" fill="context-stroke" />
        </marker>
        <radialGradient id="tv-table-felt" cx="50%" cy="45%" r="56%">
          <stop stopColor="#36554e" />
          <stop offset="1" stopColor="#182928" />
        </radialGradient>
      </defs>
      {/* Kept clear of the names under the seats on the far side. */}
      <ellipse className="tv-table-top" cx={W / 2} cy={H / 2 - 18} rx={tableRx} ry={tableRy} />
      <ellipse className="tv-table-inlay" cx={W / 2} cy={H / 2 - 18} rx={tableRx - 20} ry={tableRy - 20} />
      {arrows.map(({ from, to }) => {
        const a = at.get(from);
        const b = at.get(to);
        if (!a || !b) return null;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        // A gentle bend, so two guests who voted for each other get two separate arrows.
        const bend = Math.min(60, len * 0.12);
        const mx = (a.x + b.x) / 2 - uy * bend;
        const my = (a.y + b.y) / 2 + ux * bend;
        const d = `M${a.x + ux * size * 0.5} ${a.y + uy * size * 0.5} Q${mx} ${my} ${b.x - ux * size * 0.58} ${b.y - uy * size * 0.58}`;
        return <path key={`${from}>${to}`} className={`tv-vote-arrow ${props.arrowClass ?? ''}`} d={d} markerEnd="url(#tv-ballot-arrowhead)" />;
      })}
      {players.map((p) => {
        const { x, y } = at.get(p.id)!;
        const count = counts?.get(p.id) ?? 0;
        return (
          <g key={p.id} className={`tv-seat ${dimmed.includes(p.id) ? 'is-dimmed' : ''}`}>
            <AvatarArt avatar={avatars[p.id]} x={x - size / 2} y={y - size / 2} width={size} height={size} />
            <rect className="tv-seat-frame" x={x - size / 2} y={y - size / 2} width={size} height={size} rx="4" />
            <text className="tv-seat-name" x={x} y={y + size / 2 + 30} textAnchor="middle">
              {p.name}
            </text>
            {ticked.includes(p.id) && (
              <g transform={`translate(${x + size * 0.36} ${y - size * 0.36})`}>
                <circle className="tv-vote-check" r="26" />
                <path d="M-11 0 L-3 9 L12 -9" className="tv-vote-mark" />
              </g>
            )}
            {count > 0 && (
              <g transform={`translate(${x - size * 0.36} ${y - size * 0.36})`} className="tv-vote-count">
                <circle r="30" />
                <text textAnchor="middle" dy="12">
                  {count}
                </text>
              </g>
            )}
          </g>
        );
      })}
      {bubbles.map((line) => {
        const seat = at.get(line.from);
        if (!seat) return null;
        // Speech bubbles sit part-way toward the middle, and always over the felt: a bubble
        // from the far side of a full table would otherwise land on its neighbours' names.
        const reach = Math.max(0, tableRy - 45);
        const x = seat.x + (W / 2 - seat.x) * 0.5;
        const y = H / 2 - 18 + Math.max(-reach, Math.min(reach, (seat.y - (H / 2 - 18)) * 0.5));
        return (
          <foreignObject key={`${line.from}:${line.at}`} x={x - 210} y={y - 90} width="420" height="180">
            <div className="tv-bubble-box">
              <p className="tv-bubble">
                <strong>{players.find((p) => p.id === line.from)?.name}:</strong> {line.text}
              </p>
            </div>
          </foreignObject>
        );
      })}
    </svg>
  );
}

function tally(arrows: Arrow[]): Map<PlayerId, number> {
  const counts = new Map<PlayerId, number>();
  for (const { to } of arrows) counts.set(to, (counts.get(to) ?? 0) + 1);
  return counts;
}

const toArrows = (pairs: Record<PlayerId, PlayerId> | null | undefined): Arrow[] =>
  Object.entries(pairs ?? {}).map(([from, to]) => ({ from, to }));

// ---------- scenes ----------

/** Which how-to-play slide is up: the intro's clock is split evenly between them. */
function tutorialSlide(duration: number | null, elapsed: number | null): number {
  if (duration === null || elapsed === null) return 0;
  return Math.max(0, Math.min(TUTORIAL_SLIDES - 1, Math.floor((elapsed / duration) * TUTORIAL_SLIDES)));
}

function TutorialScene({ slide, vip, onSkip }: { slide: number; vip: string | null; onSkip: () => void }) {
  const page = TUTORIAL[slide]!;
  return (
    <div className="tv-scene-center tv-tutorial">
      <div className="tv-tutorial-page" key={slide}>
        <p className="tv-eyebrow">Step {slide + 1} of {TUTORIAL.length}</p>
        <h1>{page.title}</h1>
        <p>{page.body}</p>
      </div>
      <ol className="tv-step-marks" aria-hidden="true">
        {TUTORIAL.map((t, i) => (
          <li key={t.title} className={i === slide ? 'is-current' : i < slide ? 'is-done' : ''} />
        ))}
      </ol>
      <p className="tv-skip">
        <button className="small-btn" onClick={onSkip}>
          Skip intro
        </button>
        {vip && <span>{vip} can also skip it from their phone.</span>}
      </p>
    </div>
  );
}

function RoleRevealScene({ view }: SceneProps) {
  const rules = view.rules;
  const dealt = rules ? rolesFor(rules, view.players.length) : [];
  const count = (role: Role) => dealt.filter((r) => r === role).length;
  const killers = dealt.filter(isKillerRole).length;
  const guests = count('guest');
  return (
    <div className="tv-scene-center tv-role-scene">
      <div className="tv-role-prop" aria-hidden="true">
        <i /><i /><i />
      </div>
      <h1>Check your phone</h1>
      <p>Hold the card to see your secret role. Don't let anyone peek.</p>
      <ul className="tv-role-cards" aria-label="Tonight's cast">
        <li className="tv-antagonist">
          <strong>
            <RoleMark role="killer" /> {killers} Killer{killers === 1 ? '' : 's'}
          </strong>
          {count('mastermind') ? 'One is the Mastermind, who fools the Inspector.' : 'They murder one guest every night.'}
        </li>
        {count('inspector') > 0 && (
          <li>
            <strong><RoleMark role="inspector" /> 1 Inspector</strong>Checks one person a night: Killer or not?
          </li>
        )}
        {count('doctor') > 0 && (
          <li>
            <strong><RoleMark role="doctor" /> 1 Doctor</strong>Keeps one person safe each night.
          </li>
        )}
        <li>
          <strong>
            <RoleMark role="guest" /> {guests} Guest{guests === 1 ? '' : 's'}
          </strong>
          No powers. Just wits and a vote.
        </li>
        {rules?.opening === 'quiet' && (
          <li>
            <strong>🌙 Quiet first night</strong>Nobody is murdered tonight.
          </li>
        )}
        {rules?.opening === 'day' && (
          <li>
            <strong>☀️ Straight to the parlour</strong>No first night: the talking starts now.
          </li>
        )}
      </ul>
    </div>
  );
}

function NightScene({ view }: SceneProps) {
  const alive = view.players.filter((p) => p.alive).length;
  const ready = view.night?.ready.length ?? 0;
  return (
    <div className="tv-scene-center tv-night-scene">
      <h1>Night falls on Mothwick Manor</h1>
      <p>
        Everyone, pick one guest on your phone. Eyes on your own screen.
        {view.night?.quiet && ' The first night is quiet: nobody will be murdered.'}
      </p>
      <div className="tv-night-progress">
        <p><strong>{ready} of {alive}</strong> guests are ready</p>
        <progress value={ready} max={alive || 1} aria-label="Guests ready" />
      </div>
    </div>
  );
}

function MorningScene({ view, avatars, seed }: SceneProps) {
  const night = view.lastNight;
  const victim = view.players.find((p) => p.id === night?.murdered);
  if (!victim) {
    return (
      <div className="tv-scene-center tv-morning-scene">
        <h1>Everyone survived the night</h1>
        <p>{night?.survived ? 'The Killers struck, but their victim survived. Somebody was watching over them.' : 'The Killers lay low on the first night. They will not do that again.'}</p>
      </div>
    );
  }
  return (
    <div className="tv-scene-center tv-morning-scene">
      <h1>There has been a murder</h1>
      <div className="tv-obituary">
        <AvatarArt avatar={avatars[victim.id]} />
        <p>
          <strong>{victim.name}</strong> was {pickLine(CAUSES, seed + victim.id)}.{victim.role && <em> They were {aRole(victim.role)}.</em>}
        </p>
      </div>
    </div>
  );
}

function ParlourScene({ view, avatars, bubbles, onCallVote }: SceneProps) {
  const alive = view.players.filter((p) => p.alive);
  return (
    <div className="tv-ring-scene">
      <div className="tv-ring-heading">
        <h1>The Parlour</h1>
        <p>
          Who is the Killer? Phones down. Talk it out, out loud.{' '}
          <button className="small-btn" onClick={onCallVote}>
            Call the vote
          </button>
        </p>
      </div>
      <Ring players={alive} avatars={avatars} bubbles={bubbles} />
    </div>
  );
}

function VoteScene({ view, avatars }: SceneProps) {
  const alive = view.players.filter((p) => p.alive);
  const vote = view.vote;
  const candidates = vote?.candidates;
  const previous = vote?.isRevote ? toArrows(view.revealedBallots) : [];
  return (
    <div className="tv-ring-scene">
      <div className="tv-ring-heading">
        <h1>{vote?.isRevote ? "It's a tie! Vote again" : 'Who goes in the cellar?'}</h1>
        <p>
          {vote?.isRevote
            ? `Only ${listNames((candidates ?? []).map((id) => nameOf(view, id)))} can be locked up now. Tie again and Graves flips a coin.`
            : 'Vote in secret on your phone. Every ballot is read out afterwards.'}{' '}
          <strong>
            {vote?.voted.length ?? 0} of {alive.length} in.
          </strong>
        </p>
      </div>
      <Ring
        players={alive}
        avatars={avatars}
        ticked={vote?.voted}
        arrows={previous}
        arrowClass="is-previous"
        dimmed={candidates ? alive.filter((p) => !candidates.includes(p.id)).map((p) => p.id) : []}
      />
    </div>
  );
}

interface RevealStage {
  stage: 'ballots' | 'drumroll' | 'door';
  /** Ballots read out so far, in order. */
  shown: Arrow[];
  /** The vote tied twice, so the choice was made at random. */
  coinFlip: boolean;
}

function revealStage(view: GameView, duration: number | null, elapsed: number | null): RevealStage {
  const all = toArrows(view.revealedBallots);
  const counts = [...tally(all).values()];
  const top = Math.max(0, ...counts);
  const coinFlip = counts.filter((c) => c === top).length !== 1;
  if (duration === null || elapsed === null) return { stage: 'door', shown: all, coinFlip };
  const t = revealTiming(duration, all.length);
  if (elapsed < t.ballotsEnd) return { stage: 'ballots', shown: all.slice(0, Math.floor(elapsed / t.perBallot) + 1), coinFlip };
  return { stage: elapsed < t.doorOpens ? 'drumroll' : 'door', shown: all, coinFlip };
}

const VERDICTS: Record<Role, string> = {
  killer: 'A Killer!',
  mastermind: 'The Mastermind!',
  guest: 'An innocent Guest.',
  inspector: 'Innocent… and the Inspector!',
  doctor: 'Innocent… and the Doctor!',
};

function RevealScene({ view, avatars, reveal }: SceneProps & { reveal: RevealStage }) {
  const accused = view.players.find((p) => p.id === view.lastCellar?.id);
  if (!accused || !view.lastCellar) return null;
  if (reveal.stage === 'ballots') {
    const seated = view.players.filter((p) => p.alive || p.id === accused.id);
    const latest = reveal.shown.at(-1);
    return (
      <div className="tv-ring-scene">
        <div className="tv-ring-heading">
          <h1>The votes are in</h1>
          <p className="tv-ballot-line" key={latest?.from}>
            {latest ? (
              <>
                <strong>{nameOf(view, latest.from)}</strong> voted for <strong>{nameOf(view, latest.to)}</strong>
              </>
            ) : (
              'Nobody voted at all. Graves will have to flip a coin.'
            )}
          </p>
        </div>
        <Ring players={seated} avatars={avatars} arrows={reveal.shown} counts={tally(reveal.shown)} />
      </div>
    );
  }
  const role = view.lastCellar.role;
  const guilty = isKillerRole(role);
  const open = reveal.stage === 'door';
  return (
    <div className="tv-scene-center tv-cellar-scene">
      <h1>{accused.name} goes to the cellar</h1>
      <div className="tv-cellar-picture" aria-hidden="true">
        <div className={`tv-cellar-arch ${open ? 'is-open' : ''}`}>
          <div className={`tv-cellar-passage ${open && guilty ? 'is-guilty' : ''}`}>
            {open && <AvatarArt avatar={avatars[accused.id]} />}
          </div>
          <div className="tv-cellar-door" />
        </div>
      </div>
      {!open && <p className="tv-cellar-suspense">{reveal.coinFlip ? 'Still tied, so Graves flipped a coin. Now, their pockets…' : 'Graves is searching their pockets…'}</p>}
      {open && <p className={`tv-cellar-verdict ${guilty ? 'is-guilty' : ''}`}>{VERDICTS[role]}</p>}
      {open && guilty && <Sparks />}
    </div>
  );
}

function EndScene({ view, avatars, onPlayAgain }: SceneProps & { onPlayAgain: () => void }) {
  const guestsWon = view.winner === 'guests';
  return (
    <div className={`tv-scene-center tv-finale ${guestsWon ? 'is-vindicated' : ''}`}>
      <h1>{guestsWon ? 'The Guests win!' : 'The Killers win!'}</h1>
      <p>{view.endReason}</p>
      <div className="tv-cast">
        {view.players.map((p) => (
          <Guest
            key={p.id}
            player={p}
            avatar={avatars[p.id]}
            className={`${p.role && isKillerRole(p.role) ? 'was-killer' : ''} ${p.alive ? '' : 'is-dead'}`}
            tag={p.role ? <RoleTag role={p.role} /> : undefined}
          />
        ))}
      </div>
      <button className="big" onClick={onPlayAgain}>
        Play again
      </button>
      <Sparks />
    </div>
  );
}

/** Purely decorative. */
function Sparks() {
  return (
    <div className="tv-sparks" aria-hidden="true">
      {Array.from({ length: 24 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            top: `${45 + (i * 13) % 52}%`,
            animationDelay: `${(i % 10) * 0.12}s`,
            animationDuration: `${1.9 + (i % 5) * 0.3}s`,
          }}
        />
      ))}
    </div>
  );
}
