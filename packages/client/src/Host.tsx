import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { MIN_PLAYERS, MAX_PLAYERS } from '../../engine/src/config.js';
import type { StateMessage } from '../../server/src/protocol.js';
import { audio } from './audio.js';
import { AvatarArt } from './avatar.js';
import { useRoom, type RoomConnection } from './net.js';
import { Show } from './Show.js';
import { nameOf, OfflineBanner, Splash } from './ui.js';

/** The TV. It only ever receives what the whole room is allowed to see. */
export function Host() {
  const room = useRoom('host');
  const inLobby = room.state?.view.phase === 'LOBBY';
  useEffect(() => {
    // Browsers stay silent until somebody touches the page, so the first click or key press anywhere counts.
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
  useEffect(() => {
    if (inLobby) audio.setMood('lobby');
  }, [inLobby]);
  if (!room.state) return <Splash>{room.notice ?? 'Lighting the candles…'}</Splash>;
  return (
    <div className="tv">
      <OfflineBanner online={room.online} />
      <SoundControls />
      {room.state.view.phase === 'LOBBY' ? <Lobby msg={room.state} room={room} /> : <Show msg={room.state} room={room} />}
    </div>
  );
}

function useQrCode(text: string): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(text, { margin: 1, width: 480, color: { dark: '#140f2d', light: '#FFFFFF' } })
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
  // Null until somebody touches the box: the room's own default plays the intro before its first game only.
  const [introChoice, setIntroChoice] = useState<boolean | null>(null);
  const intro = introChoice ?? room.tutorialNext;
  const missing = MIN_PLAYERS - view.players.length;
  const address = new URL(room.joinUrl).host;

  return (
    <div className="lobby">
      <header className="logo">
        Murder at <span>Mothwick Manor</span>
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

      <section className="guests">
        <p className="eyebrow">
          Guests at the manor: {view.players.length} of {MAX_PLAYERS}
        </p>
        <ul className="lobby-guests">
          {view.players.map((p) => (
            <li key={p.id} className={`guest pop-in ${room.connected.includes(p.id) ? '' : 'away'}`}>
              <AvatarArt avatar={conn.avatars[p.id]} />
              {p.id === room.vipId && (
                <span className="badge" title="Can start the game">
                  👑
                </span>
              )}
              {room.bots.includes(p.id) && (
                <span className="badge" title="Practice bot">
                  🤖
                </span>
              )}
              <span className="guest-name">{p.name}</span>
              <button className="kick" aria-label={`Remove ${p.name}`} onClick={() => void conn.act({ type: 'kick', id: p.id })}>
                ×
              </button>
            </li>
          ))}
          {view.players.length === 0 && <li className="chip empty">Waiting for guests to arrive…</li>}
        </ul>
      </section>

      <footer className="lobby-footer">
        <button className="big" disabled={missing > 0} onClick={async () => setError(await conn.act({ type: 'start', tutorial: intro }))}>
          {missing > 0 ? `Need ${missing} more guest${missing === 1 ? '' : 's'}` : 'Lock the doors!'}
        </button>
        <label className="toggle">
          <input type="checkbox" checked={intro} onChange={(e) => setIntroChoice(e.target.checked)} />
          Explain the rules first (about a minute, and you can skip it)
        </label>
        {missing <= 0 && room.vipId && <p className="hint">{nameOf(view, room.vipId)} can also start from their phone.</p>}
        {view.players.length < MAX_PLAYERS && (
          <div className="row">
            <button className="small-btn" onClick={async () => setError(await conn.act({ type: 'addBots', count: 1 }))}>
              🤖 Add a practice bot
            </button>
            {missing > 0 && (
              <button className="small-btn" onClick={async () => setError(await conn.act({ type: 'addBots', count: missing }))}>
                Fill to {MIN_PLAYERS} with bots
              </button>
            )}
          </div>
        )}
        {room.bots.length > 0 && <p className="hint">Playtest mode: phones get a 🚩 button to flag anything odd.</p>}
        {error && <p className="error">{error}</p>}
      </footer>
    </div>
  );
}

/** Music and effects switches in the corner of the TV, or a nudge to click if the browser is still holding sound back. */
function SoundControls() {
  const [, refresh] = useState(0);
  useEffect(() => audio.subscribe(() => refresh((n) => n + 1)), []);
  if (!audio.unlocked) {
    return (
      <div className="sound">
        <button className="small-btn nudge" onClick={() => audio.unlock()}>
          🔇 Click anywhere for sound
        </button>
      </div>
    );
  }
  return (
    <div className="sound">
      <button className={`small-btn ${audio.musicOn ? '' : 'off'}`} aria-pressed={audio.musicOn} onClick={() => audio.setMusic(!audio.musicOn)}>
        🎵 Music {audio.musicOn ? 'on' : 'off'}
      </button>
      <button className={`small-btn ${audio.effectsOn ? '' : 'off'}`} aria-pressed={audio.effectsOn} onClick={() => audio.setEffects(!audio.effectsOn)}>
        🔔 Effects {audio.effectsOn ? 'on' : 'off'}
      </button>
    </div>
  );
}
