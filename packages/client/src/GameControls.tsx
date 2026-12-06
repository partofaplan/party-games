import { useEffect, useState, type ReactNode } from 'react';
import { isKillerRole, teamOf, type GameView, type PlayerId, type PublicPlayer, type Role } from '../../engine/src/index.js';
import { NOTE_MAX, type Avatar, type ClientAction, type StateMessage } from '../../server/src/protocol.js';
import { AvatarArt } from './avatar.js';
import { useCountdown, type RoomConnection } from './net.js';
import { listNames, nameOf, nightNumber, RoleMark, ROLE_NAMES, RoleTag } from './ui.js';

type Avatars = Record<PlayerId, Avatar>;

const PHONE_SCENE: Partial<Record<GameView['phase'], string>> = {
  TUTORIAL: 'graves',
  MORNING: 'morning',
  PARLOUR: 'parlour',
  REVEAL: 'cellar',
};

/** A guest's phone during the game: one clear job per screen, and the secret role a hold away. */
export function GameControls({ msg, room }: { msg: StateMessage; room: RoomConnection }) {
  const { view } = msg;
  const seconds = useCountdown(msg.deadline, room.clockOffset);
  const [error, setError] = useState<string | null>(null);
  // An error belongs to the moment it happened in; don't carry it into the next phase.
  useEffect(() => setError(null), [view.phase, view.round]);
  // A buzz in the pocket whenever the game moves on.
  useEffect(() => void navigator.vibrate?.(view.phase === 'REVEAL' || view.phase === 'MORNING' ? [60, 60, 120] : 40), [view.phase]);
  const me = view.me;
  if (!me) return null;

  const send = async (action: ClientAction) => setError(await room.act(action));
  const isVip = me.id === msg.room.vipId;
  const avatars = room.avatars;
  // A room with practice bots in it is a playtest: phones can flag moments and rate the game.
  const playtest = msg.room.bots.length > 0;
  // The guest being locked up watches the reveal with everybody else before turning ghost.
  const ghost = !me.alive && view.phase !== 'END' && !(view.phase === 'REVEAL' && view.lastCellar?.id === me.id);
  const scene = PHONE_SCENE[view.phase];
  const phaseKey = `${view.phase}-${view.round}`;

  return (
    <div className="panel phone-game" data-phase={view.phase}>
      <header className="phone-bar">
        <span className="me">
          <AvatarArt avatar={avatars[me.id]} />
          <span>{nameOf(view, me.id)}</span>
        </span>
        <span className="phase-date">{view.round < 1 ? 'Mothwick Manor' : `${view.phase === 'NIGHT' ? `Night ${nightNumber(view)}` : `Day ${view.round}`}`}</span>
        {seconds !== null && <span className={`clock${seconds <= 5 ? ' urgent' : ''}`} role="timer">{seconds}s</span>}
      </header>
      {playtest && <FlagButton send={room.act} />}
      <div className="phone-phase" key={ghost ? 'ghost' : phaseKey}>
        {scene && !ghost && <div className={`phone-scene phone-scene-${scene}`} aria-hidden="true" />}
        {ghost ? (
          <div className="info">
            <h1>You're a ghost now</h1>
            <p>You can see everything now. Keep it to yourself: watch the TV, and no hints from beyond the grave.</p>
            <WhoIsWho view={view} avatars={avatars} />
          </div>
        ) : (
          <PhaseControls view={view} send={send} isVip={isVip} avatars={avatars} />
        )}
      </div>
      {playtest && view.phase === 'END' && <Feedback send={room.act} />}
      {error && <p className="error" role="alert">{error}</p>}
      {view.phase !== 'TUTORIAL' && view.phase !== 'END' && !ghost && <RolePeek key={`peek-${phaseKey}`} view={view} big={view.phase === 'ROLE_REVEAL'} />}
    </div>
  );
}

/** Two taps, because one stray thumb would otherwise wipe the results off the TV for everyone. */
function PlayAgain({ onConfirm }: { onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="small-btn" onClick={() => setAsking(true)}>
        Play again…
      </button>
    );
  }
  return (
    <button className="big" onClick={onConfirm}>
      Back to the lobby, everyone
    </button>
  );
}

/** Playtesting: one tap to say "something was off just now", with an optional note. */
function FlagButton({ send }: { send: RoomConnection['act'] }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 2500);
    return () => clearTimeout(t);
  }, [sent]);

  if (!open) {
    return (
      <button className="flag" onClick={() => setOpen(true)}>
        {sent ? '✓ Flagged, thanks!' : '🚩 Something off? Flag this moment'}
      </button>
    );
  }
  const submit = async () => {
    await send({ type: 'flag', note });
    setNote('');
    setOpen(false);
    setSent(true);
  };
  return (
    <form
      className="flag-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} placeholder="What happened? (optional)" aria-label="What happened?" />
      <div className="row">
        <button className="small-btn">Send flag</button>
        <button type="button" className="small-btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Playtesting: how did that game feel? */
function Feedback({ send }: { send: RoomConnection['act'] }) {
  const [rating, setRating] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) return <p className="notice">Thanks! Your feedback is saved with the recording.</p>;
  return (
    <form
      className="feedback"
      onSubmit={async (e) => {
        e.preventDefault();
        if (rating !== null && (await send({ type: 'feedback', rating, note })) === null) setSent(true);
      }}
    >
      <p>How was that game?</p>
      <div className="row" role="radiogroup" aria-label="Rate the game">
        {['😡', '😐', '🙂', '🤩'].map((face, i) => (
          <button key={face} type="button" role="radio" aria-checked={rating === i + 1} aria-label={`${i + 1} out of 4`} className={`face ${rating === i + 1 ? 'chosen' : ''}`} onClick={() => setRating(i + 1)}>
            {face}
          </button>
        ))}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} placeholder="Anything confusing, slow or unfair?" aria-label="Notes" />
      <button className="small-btn" disabled={rating === null}>
        Send feedback
      </button>
    </form>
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

/** What each role does and how its side wins, in a sentence or two. */
const ROLE_BRIEF: Record<Role, string> = {
  guest: 'No special power, only your wits. Work out who the Killers are and vote every one of them into the cellar.',
  inspector: 'Each night you look into one person and learn whether they are a Killer. You are on the Guests\' side: get every Killer into the cellar.',
  doctor: 'Each night you watch over one person, and the Killers cannot murder them that night. You are on the Guests\' side: get every Killer into the cellar.',
  killer: 'Each night you and your partners murder one guest. By day, act innocent. You win once the Killers are no longer outnumbered.',
  mastermind: 'You are a Killer, and the Inspector will be told you are innocent. Murder by night, act innocent by day. You win once the Killers are no longer outnumbered.',
};

const ROLE_TITLE: Record<Role, string> = {
  guest: 'You are an innocent GUEST',
  inspector: 'You are the INSPECTOR',
  doctor: 'You are the DOCTOR',
  killer: 'You are a KILLER',
  mastermind: 'You are the MASTERMIND',
};

/** What this phone privately learned from the night that has just ended, if anything. */
function nightNews(view: GameView): string | null {
  const me = view.me!;
  const night = view.lastNight;
  if (view.phase === 'NIGHT' || view.phase === 'ROLE_REVEAL' || !night || night.round !== view.round) return null;
  if (me.role === 'inspector') {
    const latest = view.findings?.find((f) => f.round === view.round);
    if (!latest) return null;
    const who = nameOf(view, latest.target);
    if (latest.killer) return `Last night you learned: ${who} is a KILLER.`;
    return `Last night you learned: ${who} is not a Killer${view.rules?.mastermind ? ' (unless they are the Mastermind)' : ''}.`;
  }
  if (me.role === 'doctor' && night.iSavedThem) return 'Your patient was attacked last night. You saved them!';
  if (isKillerRole(me.role) && night.survived && night.attacked) return `${nameOf(view, night.attacked)} survived your attack. Somebody was watching over them.`;
  return null;
}

/**
 * Everything secret lives here and is only shown while a finger is held down, so a glance at
 * your screen gives nothing away: your role, your partners, and whatever you learned at night.
 */
function RolePeek({ view, big }: { view: GameView; big: boolean }) {
  const [showing, setShowing] = useState(false);
  useEffect(() => {
    const hide = () => setShowing(false);
    window.addEventListener('blur', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('blur', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  const me = view.me!;
  // Only for Killers: a caught Killer's role is public, and is nobody else's "fellow".
  const partners = isKillerRole(me.role) ? view.players.filter((p) => p.role && isKillerRole(p.role) && p.id !== me.id) : [];
  const news = nightNews(view);
  const findings = (view.findings ?? []).filter((f) => !news || f.round !== view.round);
  const morning = view.phase === 'MORNING';
  const hide = () => setShowing(false);
  return (
    <button
      type="button"
      // One look for every role: a card that changed colour for Killers could be read from across the table.
      className={`role-peek${big ? ' card-size' : ''}${showing ? '' : ' sealed'}`}
      onPointerDown={(e) => {
        if (e.isPrimary && e.button === 0) setShowing(true);
      }}
      onPointerUp={hide}
      onPointerLeave={hide}
      onPointerCancel={hide}
      onLostPointerCapture={hide}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (!e.repeat) setShowing(true);
        }
        if (e.key === 'Escape') hide();
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') hide();
      }}
      onBlur={hide}
      onContextMenu={(e) => e.preventDefault()}
    >
      {!showing ? (
        <>
          <span className="role-seal" aria-hidden="true">
            <span className="role-seal-mark">M</span>
          </span>
          <span className="role-action">{morning ? 'Hold to read your night notes' : big ? 'Hold to reveal your role' : 'Hold to see your secrets'}</span>
        </>
      ) : (
        <>
          {big && (
            <span className="role-icon" aria-hidden="true">
              <RoleMark role={me.role} />
            </span>
          )}
          <span className="role-action">{ROLE_TITLE[me.role]}</span>
          {big && <small>{ROLE_BRIEF[me.role]}</small>}
          {partners.length > 0 && (
            <small>
              Your fellow Killer{partners.length === 1 ? '' : 's'}:{' '}
              {listNames(partners.map((p) => `${p.name}${p.role === 'mastermind' ? ' (the Mastermind)' : ''}${p.alive ? '' : ' 👻'}`))}
            </small>
          )}
          {news && <strong className="news">{news}</strong>}
          {morning && !news && <small>You learned nothing in the night.{me.role === 'guest' ? ' Nobody expected you to.' : ''}</small>}
          {findings.length > 0 && (
            <small className="findings">
              {findings.map((f) => (
                <span key={f.round}>
                  Night {nightNumber(view, f.round)}: {nameOf(view, f.target)} {f.killer ? 'is a KILLER' : 'is not a Killer'}
                </span>
              ))}
            </small>
          )}
        </>
      )}
    </button>
  );
}

/** A tappable guest: their face and their name. */
function GuestButton({ player, avatars, chosen, onClick, extra, disabled }: { player: PublicPlayer; avatars: Avatars; chosen: boolean; onClick: () => void; extra?: string; disabled?: boolean }) {
  return (
    <button className={chosen ? 'chosen' : ''} aria-pressed={chosen} disabled={disabled} onClick={onClick}>
      <AvatarArt avatar={avatars[player.id]} />
      <span>
        {player.name}
        {extra}
      </span>
      {chosen && <span className="choice-mark" aria-hidden="true">✓</span>}
    </button>
  );
}

/** Every role the phone is allowed to know, in one compact list: for ghosts, and for everyone at the end. */
function WhoIsWho({ view, avatars }: { view: GameView; avatars: Avatars }) {
  return (
    <ul className="who">
      {view.players.map((p) => (
        <li key={p.id} className={`${p.role && isKillerRole(p.role) ? 'killers' : ''} ${p.alive ? '' : 'out'}`}>
          <AvatarArt avatar={avatars[p.id]} />
          <span className="who-name">{p.name}</span>
          <span className="who-role">{p.role ? <RoleTag role={p.role} /> : '?'}</span>
          <span className="who-fate">{p.alive ? '' : p.eliminatedBy === 'murdered' ? '💀' : '🔒'}</span>
        </li>
      ))}
    </ul>
  );
}

function PhaseControls({ view, send, isVip, avatars }: { view: GameView; send: (a: ClientAction) => Promise<void>; isVip: boolean; avatars: Avatars }) {
  const me = view.me!;
  const name = (id: PlayerId | null | undefined) => nameOf(view, id);
  const alive = view.players.filter((p) => p.alive);
  const others = alive.filter((p) => p.id !== me.id);
  const { vote } = view;

  switch (view.phase) {
    case 'ROLE_REVEAL':
      return <Info title="For your eyes only" />;

    case 'TUTORIAL':
      return (
        <div className="info">
          <h1>How to play</h1>
          <p>Watch the TV: Graves the butler is explaining the evening. It takes under a minute.</p>
          {isVip && (
            <button className="small-btn" onClick={() => send({ type: 'skipTutorial' })}>
              Everyone knows how to play: skip ▸
            </button>
          )}
        </div>
      );

    case 'NIGHT':
      return <NightControls view={view} send={send} avatars={avatars} />;

    case 'MORNING':
      return <Info title="Morning">Watch the TV to see who made it through the night.</Info>;

    case 'PARLOUR': {
      return (
        <div className="info">
          <h1>The Parlour</h1>
          <p>Phones down. Talk it out, out loud: accuse, defend, bluff. The vote comes next.</p>
          {isVip && (
            <button className="small-btn" onClick={() => send({ type: 'callVote' })}>
              Everyone's done talking: call the vote ▸
            </button>
          )}
        </div>
      );
    }

    case 'VOTE': {
      const options = others.filter((p) => !vote?.candidates || vote.candidates.includes(p.id));
      return (
        <div className="info">
          <h1>{vote?.isRevote ? 'Tie! Vote again' : 'Who goes in the cellar?'}</h1>
          <div className="choices">
            {options.map((p) => (
              <GuestButton key={p.id} player={p} avatars={avatars} chosen={vote?.myBallot === p.id} onClick={() => send({ type: 'vote', target: p.id })} />
            ))}
          </div>
          {options.length === 0 && <p className="hint">You are one of the tied, and there is nobody left for you to vote for. Sit tight.</p>}
          {vote?.myBallot && <p className="hint">Voted for {name(vote.myBallot)}. You can change it until everyone is in.</p>}
        </div>
      );
    }

    case 'REVEAL':
      return <Info title="The votes are being read out">Watch the TV to see who is locked away, and what they were.</Info>;

    case 'END': {
      const iWon = teamOf(me.role) === view.winner;
      return (
        <div className="info">
          <h1>{iWon ? 'Your side wins!' : 'Your side loses'}</h1>
          <p>{view.endReason}</p>
          <p className="notice">
            You were {me.role === 'guest' || me.role === 'killer' ? 'a' : 'the'} {ROLE_NAMES[me.role]}. Here is everybody else:
          </p>
          <WhoIsWho view={view} avatars={avatars} />
          {isVip && <PlayAgain onConfirm={() => send({ type: 'playAgain' })} />}
        </div>
      );
    }

    default:
      return null;
  }
}

/**
 * At night every living guest picks one person, whatever their role, so the room cannot spot
 * the Killers by who is tapping. The screens share one layout and one headline: only the
 * small print says what the pick is for.
 */
function NightControls({ view, send, avatars }: { view: GameView; send: (a: ClientAction) => Promise<void>; avatars: Avatars }) {
  const me = view.me!;
  const night = view.night;
  if (!night) return <Info title="Night falls">Eyes on your own phone.</Info>;
  const alive = view.players.filter((p) => p.alive);
  const killing = isKillerRole(me.role);
  const canPickSelf = me.role === 'doctor' && !!view.rules?.doctorSelf;
  const options = alive.filter((p) => p.id !== me.id || canPickSelf);
  const blocked = (p: PublicPlayer) => (killing && !!p.role && isKillerRole(p.role)) || (me.role === 'doctor' && p.id === night.cantGuard);

  const prompt =
    me.role === 'inspector'
      ? 'Who do you want to look into? You will have your answer in the morning.'
      : me.role === 'doctor'
        ? 'Who will you watch over tonight? The Killers cannot murder them.'
        : !killing
          ? 'Who do you suspect? Nobody sees this. It keeps every thumb busy.'
          : night.quiet
            ? 'No murder tonight: the first night is quiet. Tap anyone, just for show.'
            : "Choose tonight's victim. Agree with your partners: if you split, it is a coin toss.";
  const partnerPicks = Object.entries(night.killerPicks ?? {}).filter(([id]) => id !== me.id);

  return (
    <div className="info">
      <h1>Pick one guest</h1>
      <p>{prompt}</p>
      <div className="choices">
        {options.map((p) => (
          <GuestButton
            key={p.id}
            player={p}
            avatars={avatars}
            chosen={night.myPick === p.id}
            disabled={blocked(p)}
            extra={p.id === me.id ? ' (you)' : killing && p.role && isKillerRole(p.role) ? ' 🔪' : ''}
            onClick={() => send({ type: 'nightPick', target: p.id })}
          />
        ))}
      </div>
      {me.role === 'doctor' && night.cantGuard && <p className="hint">You watched over {nameOf(view, night.cantGuard)} last night, so not them again.</p>}
      <p className="hint">{night.myPick ? `Your pick: ${nameOf(view, night.myPick)}. You can change it until everyone is in.` : 'Everybody picks. The night ends when all the picks are in.'}</p>
      {!night.quiet &&
        partnerPicks.map(([id, target]) => (
          <p key={id} className="hint">
            {nameOf(view, id)} wants {nameOf(view, target)}.
          </p>
        ))}
    </div>
  );
}
