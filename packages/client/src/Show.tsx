import type { ReactNode } from 'react';
import type { GameView, PlayerId, PublicPlayer } from '../../engine/src/index.js';
import { revealTiming, type Avatar, type StateMessage } from '../../server/src/protocol.js';
import { AvatarArt, BadEggArt } from './avatar.js';
import { CAUSES, CHEF, pickLine } from './flavor.js';
import { useCountdown, useElapsed, type RoomConnection } from './net.js';
import { dough, listNames, nameOf } from './ui.js';

type Avatars = Record<PlayerId, Avatar>;
interface SceneProps {
  msg: StateMessage;
  view: GameView;
  avatars: Avatars;
  /** Stable per moment of the game, so flavor lines don't change on a refresh. */
  seed: string;
}

/** The TV during a game: a status bar, the host's line, the scene for this phase, and the shelf of bakers. */
export function Show({ msg, room }: { msg: StateMessage; room: RoomConnection }) {
  const { view } = msg;
  const seconds = useCountdown(msg.deadline, room.clockOffset);
  const elapsed = useElapsed(msg, room.clockOffset);
  const seed = `${msg.room.code}:${view.round}`;
  const props: SceneProps = { msg, view, avatars: room.avatars, seed };
  const night = view.phase === 'NIGHT' || view.phase === 'RECRUIT_OFFER';
  // While everyone is seated around the table, the shelf only needs to hold the Crumbs.
  const atTable = view.phase === 'TABLE' || view.phase === 'VOTE' || view.phase === 'FINAL_VOTE';

  const reveal = revealStage(view, msg.phaseDuration, elapsed);
  let inSuspense: PlayerId | null = null;
  let scene: ReactNode;
  let chef: string;
  switch (view.phase) {
    case 'ROLE_REVEAL':
      chef = pickLine(CHEF.roles, seed);
      scene = <RoleRevealScene {...props} />;
      break;
    case 'BREAKFAST': {
      const quiet = view.round > 1 && !view.lastNight?.spoiled.length;
      const lines = view.round <= 1 ? CHEF.firstMorning : !quiet ? CHEF.mourning : view.round === 2 && view.rules?.quietFirstNight ? CHEF.sleepyStart : CHEF.quietNight;
      chef = pickLine(lines, seed);
      scene = <BreakfastScene {...props} />;
      break;
    }
    case 'PANTRY_NOMINATE':
      chef = pickLine(CHEF.nominate, seed);
      scene = <PantryScene {...props} />;
      break;
    case 'PANTRY_BAKE':
      chef = pickLine(CHEF.bake, seed);
      scene = <PantryScene {...props} />;
      break;
    case 'PANTRY_RESULT': {
      const tasting = elapsed !== null && elapsed < 2500;
      chef = tasting ? 'Let me taste…' : pickLine(view.pantry?.success ? CHEF.perfect : CHEF.ruined, seed);
      scene = <PantryResultScene {...props} tasting={tasting} />;
      break;
    }
    case 'TABLE':
      chef = pickLine(view.finalTable ? CHEF.finalTable : CHEF.table, seed);
      scene = <TableScene {...props} />;
      break;
    case 'VOTE':
      chef = pickLine(view.vote?.isRevote ? CHEF.tie : CHEF.vote, seed);
      scene = <VoteScene {...props} />;
      break;
    case 'REVEAL': {
      const role = view.lastBanished?.role;
      chef =
        reveal.stage !== 'oven'
          ? pickLine(CHEF.drumroll, seed)
          : pickLine(!role ? CHEF.sealed : role === 'badEgg' ? CHEF.caughtEgg : CHEF.wrongBaker, seed);
      scene = <RevealScene {...props} reveal={reveal} />;
      // No spoilers: until the oven opens, the shelf still shows the banished baker as one of the gang.
      if (reveal.stage !== 'oven') inSuspense = view.lastBanished?.id ?? null;
      break;
    }
    case 'FINAL_VOTE':
      chef = pickLine(CHEF.finalVote, seed);
      scene = <FinalVoteScene {...props} />;
      break;
    case 'END':
      chef = pickLine(view.winner === 'faithful' ? CHEF.faithfulWin : CHEF.eggsWin, seed);
      scene = <EndScene {...props} onPlayAgain={() => void room.act({ type: 'playAgain' })} />;
      break;
    default:
      chef = pickLine(CHEF.night, seed);
      scene = <NightScene />;
  }

  return (
    <div className={`show ${night ? 'is-night' : ''}`}>
      <header className="show-bar">
        <span className="pill">{view.finalTable ? '🍰 Final Table' : `Round ${Math.max(view.round, 1)}`}</span>
        <span className="pill pot">🪙 {dough(view.pot)}</span>
        <span className={`pill clock ${seconds === null ? 'hidden' : seconds <= 5 ? 'hurry' : ''}`}>{seconds ?? 0}</span>
      </header>
      <p className="chef" key={chef}>
        <span className="chef-face" aria-hidden="true">
          🥐
        </span>
        <span>
          <strong>Chef Crème Brûlée</strong> “{chef}”
        </span>
      </p>
      <main className="scene" key={view.phase + (view.vote?.isRevote ? '-again' : '')}>
        {scene}
      </main>
      {view.phase !== 'END' && <Shelf view={view} avatars={room.avatars} connected={msg.room.connected} crumbsOnly={atTable} inSuspense={inSuspense} />}
    </div>
  );
}

// ---------- shared pieces ----------

function Baker({ player, avatar, tag, className = '' }: { player: PublicPlayer; avatar: Avatar | undefined; tag?: ReactNode; className?: string }) {
  return (
    <div className={`baker ${className}`}>
      <AvatarArt avatar={avatar} />
      <span className="baker-name">{player.name}</span>
      {tag && <span className="baker-tag">{tag}</span>}
    </div>
  );
}

/** What the room knows about a baker who is out. */
function crumbTag(p: PublicPlayer): string {
  if (p.sealed) return '🔒 oven shut';
  if (p.role === 'badEgg') return '🥚 Bad Egg';
  return p.eliminatedBy === 'spoiled' ? '💀 spoiled' : '🍞 Faithful';
}

function Shelf(props: { view: GameView; avatars: Avatars; connected: PlayerId[]; crumbsOnly: boolean; inSuspense: PlayerId | null }) {
  const { view, avatars, connected, crumbsOnly, inSuspense } = props;
  const all = view.players.map((p) => (p.id === inSuspense ? { id: p.id, name: p.name, alive: true, shielded: false } : p));
  const players = crumbsOnly ? all.filter((p) => !p.alive) : all;
  return (
    <footer className={`shelf ${crumbsOnly ? 'compact' : ''}`}>
      {players.map((p) => (
        <Baker
          key={p.id}
          player={p}
          avatar={avatars[p.id]}
          className={`${p.alive ? '' : 'crumb'} ${connected.includes(p.id) ? '' : 'away'}`}
          tag={!p.alive ? crumbTag(p) : p.shielded ? '🥇 Golden Whisk' : undefined}
        />
      ))}
    </footer>
  );
}

interface Arrow {
  from: PlayerId;
  to: PlayerId;
}

/**
 * Bakers seated around the Kitchen Table, with arrows between them: whisks pointed during
 * the discussion, or ballots as they are read out.
 */
function Ring(props: {
  players: PublicPlayer[];
  avatars: Avatars;
  arrows?: Arrow[];
  arrowClass?: string;
  ticked?: PlayerId[];
  dimmed?: PlayerId[];
  counts?: Map<PlayerId, number>;
  spotlight?: PlayerId | null;
}) {
  const { players, avatars, arrows = [], ticked = [], dimmed = [], counts, spotlight } = props;
  const n = players.length;
  const size = n <= 6 ? 190 : n <= 9 ? 165 : n <= 12 ? 140 : 118;
  const W = 1600;
  const H = 700;
  const at = new Map<PlayerId, { x: number; y: number }>();
  players.forEach((p, i) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    at.set(p.id, { x: W / 2 + Math.cos(a) * (W / 2 - size * 0.75), y: H / 2 - 18 + Math.sin(a) * (H / 2 - size * 0.62) });
  });

  return (
    <svg className="ring" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The bakers around the table">
      <defs>
        <marker id="arrowhead" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 Z" fill="context-stroke" />
        </marker>
      </defs>
      <ellipse className="table-top" cx={W / 2} cy={H / 2 - 18} rx={W / 2 - size * 1.7} ry={H / 2 - size * 1.35} />
      {arrows.map(({ from, to }) => {
        const a = at.get(from);
        const b = at.get(to);
        if (!a || !b) return null;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        // A gentle bend, so two bakers pointing at each other get two separate arrows.
        const bend = Math.min(60, len * 0.12);
        const mx = (a.x + b.x) / 2 - uy * bend;
        const my = (a.y + b.y) / 2 + ux * bend;
        const d = `M${a.x + ux * size * 0.5} ${a.y + uy * size * 0.5} Q${mx} ${my} ${b.x - ux * size * 0.58} ${b.y - uy * size * 0.58}`;
        return <path key={`${from}>${to}`} className={`arrow ${props.arrowClass ?? ''}`} d={d} markerEnd="url(#arrowhead)" />;
      })}
      {players.map((p) => {
        const { x, y } = at.get(p.id)!;
        const count = counts?.get(p.id) ?? 0;
        return (
          <g key={p.id} className={`seat ${dimmed.includes(p.id) ? 'dimmed' : ''} ${spotlight === p.id ? 'spotlit' : ''}`}>
            {spotlight === p.id && <circle className="halo" cx={x} cy={y} r={size * 0.62} />}
            <AvatarArt avatar={avatars[p.id]} x={x - size / 2} y={y - size / 2} width={size} height={size} />
            <text className="seat-name" x={x} y={y + size / 2 + 30} textAnchor="middle">
              {p.name}
            </text>
            {ticked.includes(p.id) && (
              <g transform={`translate(${x + size * 0.36} ${y - size * 0.36})`}>
                <circle className="tick" r="26" />
                <path d="M-11 0 L-3 9 L12 -9" className="tick-mark" />
              </g>
            )}
            {count > 0 && (
              <g transform={`translate(${x - size * 0.36} ${y - size * 0.36})`} className="count">
                <circle r="30" />
                <text textAnchor="middle" dy="12">
                  {count}
                </text>
              </g>
            )}
          </g>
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

function RoleRevealScene({ view }: SceneProps) {
  const rules = view.rules;
  const eggs = rules?.badEggs ?? 1;
  return (
    <div className="scene-center">
      <div className="phone-wiggle" aria-hidden="true">
        📱
      </div>
      <h1>Check your phone!</h1>
      <p>Hold the card to see your secret role. Don't let anyone peek.</p>
      <ul className="rule-cards">
        <li className="card egg">
          <strong>🥚 × {eggs}</strong>
          {eggs === 1 ? 'One Bad Egg is hiding among you.' : `${eggs} Bad Eggs are hiding among you.`}
        </li>
        {rules?.quietFirstNight && (
          <li className="card">
            <strong>😴 Sleepy Start</strong>Nobody gets spoiled on the first night.
          </li>
        )}
        {rules?.recruitment && (
          <li className="card">
            <strong>🤝 Recruitment</strong>Catch a Bad Egg, and the rest may try to turn one of you.
          </li>
        )}
        {rules?.doubleBatch && (
          <li className="card">
            <strong>🔥 Double Batch</strong>Once per game, the Bad Eggs can spoil two bakers in one night.
          </li>
        )}
      </ul>
    </div>
  );
}

function BreakfastScene({ view, avatars, seed }: SceneProps) {
  if (view.round <= 1) {
    return (
      <div className="scene-center">
        <h1>Welcome to the kitchen</h1>
        <p>
          Fill the pot with Dough. Find the Bad Eggs. Banish them before they spoil you all. First up: the Pantry Run.
        </p>
      </div>
    );
  }
  const spoiled = (view.lastNight?.spoiled ?? []).map((id) => view.players.find((p) => p.id === id)!).filter(Boolean);
  if (spoiled.length === 0) {
    return (
      <div className="scene-center">
        <div className="big-emoji">☀️</div>
        <h1>Everyone survived the night</h1>
        <p>{view.round === 2 && view.rules?.quietFirstNight ? 'The Bad Eggs slept in. They will not do that again.' : 'Lucky? Or did somebody have a Golden Whisk…'}</p>
      </div>
    );
  }
  return (
    <div className="scene-center">
      <h1>{spoiled.length === 1 ? 'Somebody was spoiled overnight' : 'A terrible night in the kitchen'}</h1>
      <div className="obits">
        {spoiled.map((p, i) => (
          <div key={p.id} className="card obit drop-in" style={{ animationDelay: `${0.5 + i * 0.9}s` }}>
            <AvatarArt avatar={avatars[p.id]} className="tipped" />
            <p>
              <strong>{p.name}</strong> was {pickLine(CAUSES, seed + p.id)}.
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

function PantryScene({ view, avatars }: SceneProps) {
  const pantry = view.pantry;
  if (!pantry) return null;
  const find = (id: PlayerId) => view.players.find((p) => p.id === id)!;
  const head = find(pantry.headBaker);
  if (view.phase === 'PANTRY_NOMINATE') {
    return (
      <div className="scene-center">
        <p className="eyebrow">Pantry Run</p>
        <Baker player={head} avatar={avatars[head.id]} className="huge bob" tag="👨‍🍳 Head Baker" />
        <h1>
          {head.name} is picking a crew of {pantry.crewSize}
        </h1>
        <p>The crew each secretly add sugar… or salt. One pinch of salt ruins the bake.</p>
      </div>
    );
  }
  return (
    <div className="scene-center">
      <p className="eyebrow">Pantry Run</p>
      <h1>The crew is in the pantry</h1>
      <div className="crew">
        {pantry.crew.map((id) => (
          <Baker
            key={id}
            player={find(id)}
            avatar={avatars[id]}
            className={`large ${pantry.submitted.includes(id) ? '' : 'bob'}`}
            tag={pantry.submitted.includes(id) ? '✅ added' : '🤔 choosing…'}
          />
        ))}
      </div>
      <p>Nobody will see who added what. Only how much salt went in.</p>
    </div>
  );
}

function PantryResultScene({ view, avatars, tasting }: SceneProps & { tasting: boolean }) {
  const pantry = view.pantry;
  if (!pantry) return null;
  if (tasting) {
    return (
      <div className="scene-center">
        <div className="big-emoji wobble">🥣</div>
        <h1>Tasting the bake…</h1>
      </div>
    );
  }
  const salts = pantry.salts ?? 0;
  const crew = listNames(pantry.crew.map((id) => nameOf(view, id)));
  if (!pantry.success) {
    return (
      <div className="scene-center shake">
        <div className="big-emoji">{'🧂'.repeat(Math.min(salts, 4))}</div>
        <h1 className="bad">The bake is ruined!</h1>
        <p>
          {salts === 1 ? 'One pinch' : `${salts} pinches`} of salt went in. The crew was {crew}. At least {salts === 1 ? 'one of them is' : `${salts} of them are`} a Bad Egg.
        </p>
      </div>
    );
  }
  const holder = pantry.shieldClaimedBy ? view.players.find((p) => p.id === pantry.shieldClaimedBy) : undefined;
  return (
    <div className="scene-center">
      <div className="big-emoji pop-in">🎂</div>
      <h1 className="good">A perfect bake!</h1>
      <p className="gain pop-in">+{dough(view.rules?.pantryReward ?? 0)}</p>
      {holder ? (
        <div className="card whisk pop-in">
          <AvatarArt avatar={avatars[holder.id]} />
          <p>
            <strong>{holder.name}</strong> grabbed the Golden Whisk and can't be spoiled tonight. It cost the pot {dough(view.rules?.shieldCost ?? 0)}.
          </p>
        </div>
      ) : (
        <p>
          🥇 The Golden Whisk is up for grabs on your phones. It keeps one baker safe tonight, and costs the pot {dough(view.rules?.shieldCost ?? 0)}.
        </p>
      )}
    </div>
  );
}

function TableScene({ view, avatars }: SceneProps) {
  const alive = view.players.filter((p) => p.alive);
  const arrows = toArrows(view.points);
  const counts = tally(arrows);
  const most = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const last = view.finalTally;
  return (
    <div className="scene-ring">
      <div className="ring-title">
        <h1>{view.finalTable ? 'The Final Table' : 'Kitchen Table'}</h1>
        <p>
          {view.finalTable && last
            ? `The cake stays in the oven: ${last.end} voted to serve, ${last.continue} to keep baking. Someone else has to go.`
            : view.finalTable
              ? 'No more bakes, no more nights. From here the ovens stay shut: you will not see what you banish.'
              : 'Who is the Bad Egg? Talk it out, and point your whisk on your phone.'}
        </p>
      </div>
      <Ring players={alive} avatars={avatars} arrows={arrows} counts={counts} spotlight={most && most[1] >= 2 ? most[0] : null} />
    </div>
  );
}

function VoteScene({ view, avatars }: SceneProps) {
  const alive = view.players.filter((p) => p.alive);
  const vote = view.vote;
  const candidates = vote?.candidates;
  const previous = vote?.isRevote ? toArrows(view.revealedBallots) : [];
  return (
    <div className="scene-ring">
      <div className="ring-title">
        <h1>{vote?.isRevote ? "It's a tie! Vote again" : 'Vote to banish'}</h1>
        <p>
          {vote?.isRevote
            ? `Only ${listNames((candidates ?? []).map((id) => nameOf(view, id)))} can be banished now. Tie again and the oven picks.`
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
        arrowClass="faded"
        dimmed={candidates ? alive.filter((p) => !candidates.includes(p.id)).map((p) => p.id) : []}
      />
    </div>
  );
}

interface RevealStage {
  stage: 'ballots' | 'drumroll' | 'oven';
  /** Ballots read out so far, in order. */
  shown: Arrow[];
  /** The banishment was settled by the oven's random pick after two ties. */
  spun: boolean;
}

function revealStage(view: GameView, duration: number | null, elapsed: number | null): RevealStage {
  const all = toArrows(view.revealedBallots);
  const counts = [...tally(all).values()];
  const top = Math.max(0, ...counts);
  const spun = counts.filter((c) => c === top).length !== 1;
  if (duration === null || elapsed === null) return { stage: 'oven', shown: all, spun };
  const t = revealTiming(duration, all.length);
  if (elapsed < t.ballotsEnd) return { stage: 'ballots', shown: all.slice(0, Math.floor(elapsed / t.perBallot) + 1), spun };
  return { stage: elapsed < t.ovenOpens ? 'drumroll' : 'oven', shown: all, spun };
}

function RevealScene({ view, avatars, reveal }: SceneProps & { reveal: RevealStage }) {
  const banished = view.players.find((p) => p.id === view.lastBanished?.id);
  if (!banished) return null;
  if (reveal.stage === 'ballots') {
    const seated = view.players.filter((p) => p.alive || p.id === banished.id);
    const latest = reveal.shown.at(-1);
    return (
      <div className="scene-ring">
        <div className="ring-title">
          <h1>The votes are in</h1>
          <p className="ballot-line" key={latest?.from}>
            {latest ? (
              <>
                <strong>{nameOf(view, latest.from)}</strong> voted for <strong>{nameOf(view, latest.to)}</strong>
              </>
            ) : (
              'Nobody voted at all. The oven will have to decide.'
            )}
          </p>
        </div>
        <Ring players={seated} avatars={avatars} arrows={reveal.shown} arrowClass="ballot" counts={tally(reveal.shown)} />
      </div>
    );
  }
  const role = view.lastBanished?.role;
  const open = reveal.stage === 'oven' && !!role;
  const locked = reveal.stage === 'oven' && !role;
  return (
    <div className="scene-center">
      <h1>
        {banished.name} is banished{reveal.spun ? '. Still tied, so the oven chose' : ''}
      </h1>
      <div className={`oven ${open ? 'open' : ''} ${locked ? 'locked' : ''} ${reveal.stage === 'drumroll' ? 'rattle' : ''}`}>
        <div className={`oven-inside ${role ?? ''}`}>{role === 'badEgg' ? <BadEggArt /> : <AvatarArt avatar={avatars[banished.id]} />}</div>
        <div className="oven-door">
          <span className="oven-window">{locked ? '🔒' : ''}</span>
        </div>
      </div>
      {reveal.stage === 'drumroll' && <p className="verdict">What was baking in there?</p>}
      {open && (
        <p className={`verdict pop-in ${role === 'badEgg' ? 'egg' : 'loaf'}`}>{role === 'badEgg' ? '🥚 A BAD EGG!' : '🍞 A Faithful baker.'}</p>
      )}
      {locked && <p className="verdict pop-in">The oven stays shut. Faithful or rotten? Nobody knows… yet.</p>}
      {open && role === 'badEgg' && <Sprinkles />}
    </div>
  );
}

function NightScene() {
  return (
    <div className="scene-center night">
      <div className="moon" aria-hidden="true">
        🌙
      </div>
      <h1>Night falls on the kitchen</h1>
      <p>Everybody, eyes on your own phone. Keep tapping, so nobody can tell who is plotting.</p>
    </div>
  );
}

function FinalVoteScene({ view, avatars }: SceneProps) {
  const alive = view.players.filter((p) => p.alive);
  return (
    <div className="scene-ring">
      <div className="ring-title">
        <h1>🍰 Serve the Cake, or 🔥 Keep Baking?</h1>
        <p>
          Serve it only if you are sure every Bad Egg is gone. It takes <em>everyone</em> to end the game; one doubter means another banishment.{' '}
          <strong>
            {view.finalVoted.length} of {alive.length} in.
          </strong>
        </p>
      </div>
      <Ring players={alive} avatars={avatars} ticked={view.finalVoted} />
    </div>
  );
}

function EndScene({ view, avatars, onPlayAgain }: SceneProps & { onPlayAgain: () => void }) {
  const faithfulWon = view.winner === 'faithful';
  const paid = Object.values(view.payouts)[0];
  return (
    <div className="scene-center end">
      <h1 className={faithfulWon ? 'good' : 'egg'}>{faithfulWon ? '🍞 The Faithful win!' : '🥚 The Bad Eggs win!'}</h1>
      <p>
        {view.endReason}{' '}
        {paid !== undefined && Object.keys(view.payouts).length > 0 && (
          <strong>
            {Object.keys(view.payouts).length === 1
              ? `${faithfulWon ? 'The last baker standing' : 'The Bad Egg'} takes the whole pot: ${dough(paid)}.`
              : `${dough(paid)} each for the ${faithfulWon ? 'bakers still at the table' : 'surviving Bad Eggs'}.`}
          </strong>
        )}
      </p>
      <div className="cast">
        {view.players.map((p) => (
          <Baker
            key={p.id}
            player={p}
            avatar={avatars[p.id]}
            className={`${p.role === 'badEgg' ? 'was-egg' : 'was-faithful'} ${view.payouts[p.id] !== undefined ? 'paid' : ''} ${p.alive ? '' : 'out'}`}
            tag={`${p.role === 'badEgg' ? '🥚 Bad Egg' : '🍞 Faithful'}${view.payouts[p.id] !== undefined ? ' · 🪙' : ''}`}
          />
        ))}
      </div>
      <button className="big" onClick={onPlayAgain}>
        Play again
      </button>
      <Sprinkles />
    </div>
  );
}

const SPRINKLE_COLORS = ['var(--pink)', 'var(--mint)', 'var(--butter)', 'var(--grape)', 'var(--egg)'];

/** Confetti, bakery style. Purely decorative. */
function Sprinkles() {
  return (
    <div className="sprinkles" aria-hidden="true">
      {Array.from({ length: 40 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: SPRINKLE_COLORS[i % SPRINKLE_COLORS.length],
            animationDelay: `${(i % 10) * 0.18}s`,
            animationDuration: `${2.4 + (i % 5) * 0.5}s`,
            rotate: `${(i * 53) % 180}deg`,
          }}
        />
      ))}
    </div>
  );
}
