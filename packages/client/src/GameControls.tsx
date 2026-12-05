import { useEffect, useState, type ReactNode } from 'react';
import type { GameView, PlayerId, PublicPlayer } from '../../engine/src/index.js';
import type { Avatar, ClientAction, StateMessage } from '../../server/src/protocol.js';
import { AvatarArt } from './avatar.js';
import { useCountdown, type RoomConnection } from './net.js';
import { dough, listNames, nameOf } from './ui.js';

type Avatars = Record<PlayerId, Avatar>;

/** A baker's phone during the game: one clear job per screen, and the secret role a hold away. */
export function GameControls({ msg, room }: { msg: StateMessage; room: RoomConnection }) {
  const { view } = msg;
  const seconds = useCountdown(msg.deadline, room.clockOffset);
  const [error, setError] = useState<string | null>(null);
  // An error belongs to the moment it happened in; don't carry it into the next phase.
  useEffect(() => setError(null), [view.phase, view.round]);
  // A buzz in the pocket whenever the game moves on.
  useEffect(() => void navigator.vibrate?.(view.phase === 'REVEAL' || view.phase === 'BREAKFAST' ? [60, 60, 120] : 40), [view.phase]);
  const me = view.me;
  if (!me) return null;

  const send = async (action: ClientAction) => setError(await room.act(action));
  const isVip = me.id === msg.room.vipId;
  const avatars = room.avatars;
  const showRoleCard = view.phase === 'ROLE_REVEAL';

  return (
    <div className="panel">
      <header className="phone-bar">
        <span className="me">
          <AvatarArt avatar={avatars[me.id]} />
          {nameOf(view, me.id)}
        </span>
        <span>{view.finalTable ? 'Final Table' : `Round ${Math.max(view.round, 1)}`}</span>
        <span className="clock">{seconds === null ? '' : `${seconds}s`}</span>
      </header>
      {!me.alive && view.phase !== 'END' ? (
        <Info title="You're a Crumb now 🍪">You're out of the bake, but stay for the drama. Watch the TV.</Info>
      ) : (
        <PhaseControls view={view} send={send} isVip={isVip} avatars={avatars} />
      )}
      {error && <p className="error">{error}</p>}
      <RolePeek view={view} big={showRoleCard} />
    </div>
  );
}

function Info({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="info">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}

/** Roles are only shown while a finger is held down, so a glance at your screen gives nothing away. */
function RolePeek({ view, big }: { view: GameView; big: boolean }) {
  const [showing, setShowing] = useState(false);
  const me = view.me!;
  const partners = view.players.filter((p) => p.role === 'badEgg' && p.id !== me.id && p.alive).map((p) => p.name);
  const hold = { onPointerDown: () => setShowing(true), onPointerUp: () => setShowing(false), onPointerLeave: () => setShowing(false) };
  return (
    <button className={`role-peek ${big ? 'card-size' : ''} ${showing ? me.role : ''}`} {...hold} onContextMenu={(e) => e.preventDefault()}>
      {!showing ? (
        <>
          {big && <span className="role-icon">🤫</span>}
          <span>Hold to see your secret role</span>
        </>
      ) : me.role === 'badEgg' ? (
        <>
          {big && <span className="role-icon">🥚</span>}
          <span>You are a BAD EGG</span>
          {big && <small>Ruin the bakes, spoil the bakers, and don't get caught.</small>}
          {partners.length > 0 && <small>Your fellow Bad Egg{partners.length === 1 ? '' : 's'}: {listNames(partners)}</small>}
        </>
      ) : (
        <>
          {big && <span className="role-icon">🍞</span>}
          <span>You are a FAITHFUL baker</span>
          {big && <small>Fill the pot, find the Bad Eggs, and banish them.</small>}
        </>
      )}
    </button>
  );
}

/** A tappable baker: their pastry face and their name. */
function BakerButton({ player, avatars, chosen, onClick, extra }: { player: PublicPlayer; avatars: Avatars; chosen: boolean; onClick: () => void; extra?: string }) {
  return (
    <button className={chosen ? 'chosen' : ''} aria-pressed={chosen} onClick={onClick}>
      <AvatarArt avatar={avatars[player.id]} />
      <span>
        {player.name}
        {extra}
      </span>
    </button>
  );
}

/**
 * At night every phone needs busy thumbs, or the room could spot the Bad Eggs by who is
 * tapping. So the Faithful get dough to knead. It does nothing. Don't tell them.
 */
function Decoy() {
  const [taps, setTaps] = useState(0);
  const cheer = taps < 5 ? 'Tap to knead the dough.' : taps < 25 ? 'Lovely. Keep kneading.' : taps < 60 ? 'This dough has never been so kneaded.' : 'Chef is weeping with pride.';
  return (
    <div className="info decoy">
      <h1>Night falls 🌙</h1>
      <p>Keep your eyes on your own phone, and keep your thumbs busy.</p>
      <button className="dough-ball" style={{ scale: String(1 + (taps % 6) * 0.03) }} onClick={() => setTaps((n) => n + 1)} aria-label="Knead the dough">
        🫓
      </button>
      <p className="hint">
        {cheer} {taps > 0 && <strong>{taps}</strong>}
      </p>
    </div>
  );
}

function PhaseControls({ view, send, isVip, avatars }: { view: GameView; send: (a: ClientAction) => Promise<void>; isVip: boolean; avatars: Avatars }) {
  const me = view.me!;
  const name = (id: PlayerId | null | undefined) => nameOf(view, id);
  const alive = view.players.filter((p) => p.alive);
  const others = alive.filter((p) => p.id !== me.id);
  const { pantry, vote, night } = view;

  switch (view.phase) {
    case 'ROLE_REVEAL':
      return <Info title="Your secret role is ready">Hold the card to peek. Don't let anyone see!</Info>;

    case 'BREAKFAST':
      return <Info title="Breakfast">Look at the TV to see who made it through the night.</Info>;

    case 'PANTRY_NOMINATE':
      if (pantry?.headBaker !== me.id) return <Info title="Pantry Run">{name(pantry?.headBaker)} is picking the crew.</Info>;
      return (
        <PickSome
          key={`crew-${view.round}`}
          title={`You're Head Baker! Pick ${pantry.crewSize} for the pantry`}
          players={alive}
          avatars={avatars}
          count={pantry.crewSize}
          label="Send them in"
          onSubmit={(crew) => send({ type: 'nominateCrew', crew })}
        />
      );

    case 'PANTRY_BAKE':
      if (!pantry?.crew.includes(me.id)) return <Info title="The crew is baking">{listNames(pantry?.crew.map(name) ?? [])} are in the pantry.</Info>;
      if (pantry.mySubmission) return <Info title="Ingredient added">Waiting for the rest of the crew…</Info>;
      return (
        <div className="info">
          <h1>Add your ingredient</h1>
          <p>Nobody will see what you chose, only how much salt went in.</p>
          <button className="big" onClick={() => send({ type: 'addIngredient', ingredient: 'sugar' })}>
            🍬 Sugar
          </button>
          {me.role === 'badEgg' && (
            <button className="big sour" onClick={() => send({ type: 'addIngredient', ingredient: 'salt' })}>
              🧂 Salt (ruin the bake)
            </button>
          )}
        </div>
      );

    case 'PANTRY_RESULT':
      if (!pantry?.success) return <Info title="The bake is ruined">Somebody on the crew added salt…</Info>;
      return (
        <div className="info">
          <h1>A perfect bake!</h1>
          {pantry.shieldClaimedBy ? (
            <p>{name(pantry.shieldClaimedBy)} took the Golden Whisk and can't be spoiled tonight.</p>
          ) : (
            <>
              <p>The Golden Whisk keeps you safe tonight, but it costs the pot {dough(view.rules?.shieldCost ?? 0)}.</p>
              <button className="big" onClick={() => send({ type: 'claimShield' })}>
                🥇 Grab the Golden Whisk
              </button>
            </>
          )}
        </div>
      );

    case 'TABLE': {
      const pointing = view.points[me.id];
      return (
        <div className="info">
          <h1>{view.finalTable ? 'The Final Table' : 'Kitchen Table'}</h1>
          <p>Talk it out. Point your whisk at whoever you suspect: the whole room sees it on the TV.</p>
          <div className="choices">
            {others.map((p) => (
              <BakerButton
                key={p.id}
                player={p}
                avatars={avatars}
                chosen={pointing === p.id}
                onClick={() => send({ type: 'point', target: pointing === p.id ? null : p.id })}
              />
            ))}
          </div>
          <p className="hint">{pointing ? `Pointing at ${name(pointing)}. Tap again to put the whisk down.` : 'Pointing is not voting. The real vote comes next.'}</p>
        </div>
      );
    }

    case 'VOTE': {
      const options = others.filter((p) => !vote?.candidates || vote.candidates.includes(p.id));
      return (
        <div className="info">
          <h1>{vote?.isRevote ? 'Tie! Vote again' : 'Who should be banished?'}</h1>
          <div className="choices">
            {options.map((p) => (
              <BakerButton key={p.id} player={p} avatars={avatars} chosen={vote?.myBallot === p.id} onClick={() => send({ type: 'vote', target: p.id })} />
            ))}
          </div>
          {vote?.myBallot && <p className="hint">Voted for {name(vote.myBallot)}. You can change it until everyone is in.</p>}
        </div>
      );
    }

    case 'REVEAL':
      return <Info title="The votes are being read out">Watch the TV. The oven is about to open…</Info>;

    case 'NIGHT':
      if (!night) return <Decoy />;
      return <NightControls key={`night-${view.round}`} view={view} send={send} avatars={avatars} />;

    case 'RECRUIT_OFFER':
      if (me.role === 'badEgg') return <Info title="The offer is made">Waiting for their answer…</Info>;
      return (
        <div className="info">
          <h1>🥚 The Bad Eggs want you</h1>
          <p>Join them and play for their side from now on. Refuse, and you'll be spoiled tonight.</p>
          <button className="big sour" onClick={() => send({ type: 'recruitResponse', accept: true })}>
            Join the Bad Eggs
          </button>
          <button className="big" onClick={() => send({ type: 'recruitResponse', accept: false })}>
            Refuse (and be spoiled)
          </button>
        </div>
      );

    case 'FINAL_VOTE': {
      const voted = view.finalVoted.includes(me.id);
      return (
        <div className="info">
          <h1>Serve the Cake?</h1>
          <p>
            Serve it only if you're sure every Bad Egg is gone: only bakers still at the table share the pot. It takes everyone to end the game. This
            vote is secret.
          </p>
          <button className="big" onClick={() => send({ type: 'finalVote', choice: 'end' })}>
            🍰 Serve the Cake
          </button>
          <button className="big sour" onClick={() => send({ type: 'finalVote', choice: 'continue' })}>
            🔥 Keep Baking (banish again)
          </button>
          {voted && <p className="hint">Vote received. You can change it until everyone is in.</p>}
        </div>
      );
    }

    case 'END': {
      const iWon = (view.winner === 'badEggs') === (me.role === 'badEgg');
      return (
        <div className="info">
          <h1>{iWon ? 'Your team wins! 🎉' : 'Your team loses 💀'}</h1>
          <p>{view.endReason}</p>
          {iWon && (
            <p className="notice">
              {view.payouts[me.id] !== undefined ? `You take home ${dough(view.payouts[me.id]!)}!` : 'No Dough for you, though: only bakers still at the table get a slice.'}
            </p>
          )}
          {isVip && (
            <button className="big" onClick={() => send({ type: 'playAgain' })}>
              Play again
            </button>
          )}
        </div>
      );
    }

    default:
      return null;
  }
}

/** Pick exactly `count` bakers, then confirm. */
function PickSome(props: { title: string; players: PublicPlayer[]; avatars: Avatars; count: number; label: string; onSubmit: (ids: PlayerId[]) => void }) {
  const [picked, setPicked] = useState<PlayerId[]>([]);
  const toggle = (id: PlayerId) =>
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < props.count ? [...cur, id] : cur));
  return (
    <div className="info">
      <h1>{props.title}</h1>
      <div className="choices">
        {props.players.map((p) => (
          <BakerButton key={p.id} player={p} avatars={props.avatars} chosen={picked.includes(p.id)} onClick={() => toggle(p.id)} />
        ))}
      </div>
      <button className="big" disabled={picked.length !== props.count} onClick={() => props.onSubmit(picked)}>
        {props.label} ({picked.length}/{props.count})
      </button>
    </div>
  );
}

type NightPlan = 'spoil' | 'recruit' | 'doubleSpoil';

function NightControls({ view, send, avatars }: { view: GameView; send: (a: ClientAction) => Promise<void>; avatars: Avatars }) {
  const [plan, setPlan] = useState<NightPlan>('spoil');
  const me = view.me!;
  const night = view.night!;
  const targets = view.players.filter((p) => p.alive && p.role !== 'badEgg');
  const mine = night.choices[me.id];
  const partners = Object.entries(night.choices).filter(([id]) => id !== me.id);
  const describe = (c: NonNullable<typeof mine>) =>
    c.kind === 'doubleSpoil'
      ? `Double Batch on ${listNames(c.targets.map((id) => nameOf(view, id)))}`
      : `${c.kind === 'recruit' ? 'recruit' : 'spoil'} ${nameOf(view, c.target)}`;

  return (
    <div className="info">
      <h1>🌙 The Bad Eggs strike</h1>
      {(night.recruitAvailable || night.doubleBatchAvailable) && (
        <div className="choices">
          <button className={plan === 'spoil' ? 'chosen' : ''} onClick={() => setPlan('spoil')}>
            Spoil one
          </button>
          {night.doubleBatchAvailable && (
            <button className={plan === 'doubleSpoil' ? 'chosen' : ''} onClick={() => setPlan('doubleSpoil')}>
              Double Batch (once per game)
            </button>
          )}
          {night.recruitAvailable && (
            <button className={plan === 'recruit' ? 'chosen' : ''} onClick={() => setPlan('recruit')}>
              Recruit (once per game)
            </button>
          )}
        </div>
      )}
      {plan === 'doubleSpoil' ? (
        <PickSome
          title="Spoil two bakers tonight"
          players={targets}
          avatars={avatars}
          count={2}
          label="Spoil both"
          onSubmit={([first, second]) => first && second && send({ type: 'nightChoice', choice: { kind: 'doubleSpoil', targets: [first, second] } })}
        />
      ) : (
        <>
          <p>{plan === 'recruit' ? 'Who gets the offer? If they refuse, they are spoiled.' : 'Who gets spoiled tonight?'}</p>
          <div className="choices">
            {targets.map((p) => (
              <BakerButton
                key={p.id}
                player={p}
                avatars={avatars}
                chosen={!!mine && mine.kind === plan && mine.target === p.id}
                extra={p.shielded ? ' 🥇' : ''}
                onClick={() => send({ type: 'nightChoice', choice: { kind: plan, target: p.id } })}
              />
            ))}
          </div>
        </>
      )}
      {mine && <p className="hint">Your pick: {describe(mine)}.</p>}
      {partners.map(([id, c]) => (
        <p key={id} className="hint">
          {nameOf(view, id)} wants to {describe(c)}.
        </p>
      ))}
    </div>
  );
}
