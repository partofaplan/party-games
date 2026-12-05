import { useState, type FormEvent } from 'react';
import { MIN_PLAYERS } from '../../engine/src/config.js';
import { CODE_LENGTH, NAME_MAX, type StateMessage } from '../../server/src/protocol.js';
import { AvatarEditor } from './avatar.js';
import { GameControls } from './GameControls.js';
import { useRoom, type RoomConnection } from './net.js';
import { OfflineBanner, Splash } from './ui.js';

/** A baker's phone. */
export function Play() {
  const room = useRoom('player');
  if (room.restoring) return <Splash>Finding your seat…</Splash>;
  return (
    <div className="phone">
      <OfflineBanner online={room.online} />
      {!room.state ? (
        <JoinForm room={room} />
      ) : room.state.view.phase === 'LOBBY' ? (
        <PhoneLobby msg={room.state} room={room} />
      ) : (
        <GameControls msg={room.state} room={room} />
      )}
    </div>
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
    <form className="join" onSubmit={submit}>
      <div className="logo small">
        The Great <span>Bake Betrayal</span>
      </div>
      {room.notice && <p className="notice">{room.notice}</p>}
      <label>
        Room code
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
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX} placeholder="Chef…" autoComplete="off" />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="big" disabled={!ready}>
        {busy ? 'Joining…' : 'Join the kitchen'}
      </button>
    </form>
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

  return (
    <div className="panel">
      <h1>You're in, {myName}!</h1>
      <p>
        Room <strong>{room.code}</strong> · {view.players.length} baker{view.players.length === 1 ? '' : 's'} so far. You'll show up on the TV like this:
      </p>
      {me && conn.avatars[me.id] && (
        <AvatarEditor key={me.id} initial={conn.avatars[me.id]!} onChange={(avatar) => void act({ type: 'setAvatar', avatar })} />
      )}
      {isVip ? (
        <>
          <p className="hint">You joined first, so you get to start the game once everyone is in.</p>
          <button className="big" disabled={missing > 0} onClick={async () => setError(await act({ type: 'start' }))}>
            {missing > 0 ? `Need ${missing} more baker${missing === 1 ? '' : 's'}` : "Everyone's in. Start!"}
          </button>
        </>
      ) : (
        <p className="hint">Waiting for the game to start…</p>
      )}
      {error && <p className="error">{error}</p>}
      <button className="quiet" onClick={() => void act({ type: 'leave' })}>
        Leave
      </button>
    </div>
  );
}
