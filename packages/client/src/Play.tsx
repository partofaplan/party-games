import { useState, type FormEvent } from 'react';
import { MIN_PLAYERS } from '../../engine/src/config.js';
import { CODE_LENGTH, NAME_MAX, type StateMessage } from '../../server/src/protocol.js';
import { AvatarEditor, type Cast } from './avatar.js';
import { GameControls } from './GameControls.js';
import { useRoom, type RoomConnection } from './net.js';
import { Brand, OfflineBanner, Splash } from './ui.js';
import './phone.css';

/** A guest's phone. */
export function Play() {
  const room = useRoom('player');
  if (room.restoring) return <Splash>Finding your seat…</Splash>;
  return (
    <main className="phone">
      <OfflineBanner online={room.online} />
      {!room.state ? (
        <JoinForm room={room} />
      ) : room.state.view.phase === 'LOBBY' ? (
        <PhoneLobby msg={room.state} room={room} />
      ) : (
        <GameControls msg={room.state} room={room} />
      )}
    </main>
  );
}

function JoinForm({ room }: { room: RoomConnection }) {
  const [code, setCode] = useState(() => (new URLSearchParams(window.location.search).get('room') ?? '').toUpperCase().slice(0, CODE_LENGTH));
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = code.length === CODE_LENGTH && name.trim().length > 0 && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(await room.join(code, name));
    setBusy(false);
  }

  return (
    <article className="invitation">
      <header className="invitation-cover">
        <div className="invitation-landscape" aria-hidden="true" />
        <div className="invitation-brand">
          <Brand />
          <p>Mothwick Manor</p>
        </div>
      </header>
      <form className="join" onSubmit={submit}>
        <h2>Take your seat</h2>
        {room.notice && <p className="notice">{room.notice}</p>}
        <label>
          Room code from the TV
          <input
            className="code-input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH))}
            placeholder="ABCD"
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
          />
        </label>
        <label>
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} placeholder="Name on the guest list" autoComplete="off" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="big" disabled={!ready}>
          {busy ? 'Joining…' : 'Enter the manor'}
        </button>
      </form>
    </article>
  );
}

function PhoneLobby({ msg, room: conn }: { msg: StateMessage; room: RoomConnection }) {
  const { view, room } = msg;
  const { act } = conn;
  const [error, setError] = useState<string | null>(null);
  const me = view.me;
  const isVip = me?.id === room.vipId;
  const missing = MIN_PLAYERS - view.players.length;
  const myName = view.players.find((p) => p.id === me?.id)?.name;
  const taken: Cast = {};
  for (const p of view.players) {
    const avatar = conn.avatars[p.id];
    if (avatar && p.id !== me?.id) taken[avatar.body] = { name: p.name, avatar };
  }

  return (
    <div className="panel phone-lobby">
      <header className="arrival-letter">
        <div className="arrival-details">
          <span>Room <strong>{room.code}</strong></span>
          <span>{view.players.length} guest{view.players.length === 1 ? '' : 's'}</span>
        </div>
        <h1>Welcome, {myName}</h1>
        <p>Your portrait appears on the TV.</p>
      </header>
      {me && conn.avatars[me.id] && (
        <AvatarEditor key={me.id} initial={conn.avatars[me.id]!} taken={taken} onChange={(avatar) => act({ type: 'setAvatar', avatar })} />
      )}
      {/* Stuck to the bottom of the screen: the character menu is long, and Start must never scroll away. */}
      <div className="lobby-foot">
        {isVip ? (
          <>
            <button className="big" disabled={missing > 0} onClick={async () => setError(await act({ type: 'start' }))}>
              {missing > 0 ? `Need ${missing} more guest${missing === 1 ? '' : 's'} to start` : "Everyone's in. Start!"}
            </button>
          </>
        ) : (
          <p className="hint">Waiting for the game to start…</p>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="quiet" onClick={() => void act({ type: 'leave' })}>
        Leave
      </button>
    </div>
  );
}
