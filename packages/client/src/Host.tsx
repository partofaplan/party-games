import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { MIN_PLAYERS, MAX_PLAYERS } from '../../engine/src/config.js';
import type { StateMessage } from '../../server/src/protocol.js';
import { AvatarArt } from './avatar.js';
import { useRoom, type RoomConnection } from './net.js';
import { Show } from './Show.js';
import { nameOf, OfflineBanner, Splash } from './ui.js';

/** The TV. It only ever receives what the whole room is allowed to see. */
export function Host() {
  const room = useRoom('host');
  if (!room.state) return <Splash>{room.notice ?? 'Preheating the oven…'}</Splash>;
  return (
    <div className="tv">
      <OfflineBanner online={room.online} />
      {room.state.view.phase === 'LOBBY' ? <Lobby msg={room.state} room={room} /> : <Show msg={room.state} room={room} />}
    </div>
  );
}

function useQrCode(text: string): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(text, { margin: 1, width: 480, color: { dark: '#1B1340', light: '#FFFFFF' } })
      .then((url) => current && setSrc(url))
      .catch(() => current && setSrc(null));
    return () => {
      current = false;
    };
  }, [text]);
  return src;
}

function Lobby({ msg, room: conn }: { msg: StateMessage; room: RoomConnection }) {
  const { view, room } = msg;
  const qr = useQrCode(room.joinUrl);
  const [error, setError] = useState<string | null>(null);
  const missing = MIN_PLAYERS - view.players.length;
  const address = new URL(room.joinUrl).host;

  return (
    <div className="lobby">
      <header className="logo">
        The Great <span>Bake Betrayal</span>
      </header>

      <section className="card join-card">
        <div>
          <p className="eyebrow">Join on your phone</p>
          <p className="address">{address}</p>
          <p className="eyebrow">Room code</p>
          <p className="code" aria-label={`Room code ${room.code.split('').join(' ')}`}>
            {room.code}
          </p>
        </div>
        {qr && <img className="qr" src={qr} alt="QR code to join this game" />}
      </section>

      <section className="bakers">
        <p className="eyebrow">
          Bakers in the kitchen: {view.players.length} of {MAX_PLAYERS}
        </p>
        <ul className="lobby-bakers">
          {view.players.map((p) => (
            <li key={p.id} className={`baker pop-in ${room.connected.includes(p.id) ? '' : 'away'}`}>
              <AvatarArt avatar={conn.avatars[p.id]} />
              <span className="baker-name">
                {p.id === room.vipId && <span title="Can start the game">👑 </span>}
                {p.name}
              </span>
              <button className="kick" aria-label={`Remove ${p.name}`} onClick={() => void conn.act({ type: 'kick', id: p.id })}>
                ×
              </button>
            </li>
          ))}
          {view.players.length === 0 && <li className="chip ghost">Waiting for bakers…</li>}
        </ul>
      </section>

      <footer className="lobby-footer">
        <button className="big" disabled={missing > 0} onClick={async () => setError(await conn.act({ type: 'start' }))}>
          {missing > 0 ? `Need ${missing} more baker${missing === 1 ? '' : 's'}` : 'Start baking!'}
        </button>
        {missing <= 0 && <p className="hint">{nameOf(view, room.vipId)} can also start from their phone.</p>}
        {error && <p className="error">{error}</p>}
      </footer>
    </div>
  );
}
