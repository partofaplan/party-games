import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { MIN_PLAYERS, MAX_PLAYERS } from '../../engine/src/config.js';
import type { StateMessage } from '../../server/src/protocol.js';
import { audio } from './audio.js';
import { AvatarArt } from './avatar.js';
import { useRoom, type RoomConnection } from './net.js';
import { Show } from './Show.js';
import { Brand, nameOf, OfflineBanner, Splash } from './ui.js';
import './tv.css';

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
  useEffect(() => {
    // Fetched while the guests are still arriving, so no scene opens on a blank wall while its painting loads.
    for (const art of ['parlour', 'morning', 'cellar', 'graves']) new Image().src = `${import.meta.env.BASE_URL}art/${art}.webp`;
  }, []);
  if (!room.state) return <Splash>{room.notice ?? 'Lighting the candles…'}</Splash>;
  return (
    <div className="tv">
      <OfflineBanner online={room.online} />
      {room.state.view.phase === 'LOBBY' ? <Lobby msg={room.state} room={room} /> : <Show msg={room.state} room={room} />}
      <SoundControls />
    </div>
  );
}

function useQrCode(text: string): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(text, { margin: 4, width: 480, color: { dark: '#1c1318', light: '#fff8ed' } })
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
    <main className="tv-lobby">
      <div className="tv-lobby-intro">
        <header className="tv-lobby-heading">
          <Brand />
          <p>A party game of suspicion for {MIN_PLAYERS}–{MAX_PLAYERS} guests.</p>
        </header>

        <section className="tv-join" aria-labelledby="tv-join-heading">
          <div>
            <h2 className="tv-eyebrow" id="tv-join-heading">Join on your phone</h2>
            <p className="tv-address">{address}</p>
            <p className="tv-eyebrow">Room code</p>
            <p className="tv-code" aria-label={`Room code ${room.code.split('').join(' ')}`}>
              {room.code}
            </p>
          </div>
          <div className="tv-qr">
            {qr && <img src={qr} alt="QR code to join this game" />}
          </div>
        </section>

        <footer className="tv-lobby-controls">
          <button className="big" disabled={missing > 0} onClick={async () => setError(await conn.act({ type: 'start', tutorial: intro }))}>
            {missing > 0 ? `Waiting for ${missing} more guest${missing === 1 ? '' : 's'}` : 'Lock the doors!'}
          </button>
          <label className="tv-tutorial-toggle">
            <input type="checkbox" checked={intro} onChange={(e) => setIntroChoice(e.target.checked)} />
            Explain the rules first
          </label>
          {missing <= 0 && room.vipId && <p className="tv-control-note">{nameOf(view, room.vipId)} can also start from their phone.</p>}
          {view.players.length < MAX_PLAYERS && (
            <div className="tv-practice-actions">
              <button className="small-btn" onClick={async () => setError(await conn.act({ type: 'addBots', count: 1 }))}>
                Add a practice bot
              </button>
              {missing > 0 && (
                <button className="small-btn" onClick={async () => setError(await conn.act({ type: 'addBots', count: missing }))}>
                  Fill to {MIN_PLAYERS} with bots
                </button>
              )}
            </div>
          )}
          {room.bots.length > 0 && <p className="tv-control-note">Playtest mode · Players can flag moments from their phones.</p>}
          {error && <p className="error" role="alert">{error}</p>}
        </footer>
      </div>

      <div className="tv-lobby-estate">
        <figure className="tv-estate">
          <div className="tv-estate-painting" aria-hidden="true" />
          <div className="tv-estate-mist" aria-hidden="true" />
          <figcaption>Mothwick Manor</figcaption>
        </figure>

        <section className="tv-lobby-roster" aria-labelledby="tv-roster-heading">
          <div className="tv-roster-heading">
            <h2 id="tv-roster-heading">Guest list</h2>
            <span>{view.players.length} / {MAX_PLAYERS}</span>
          </div>
          {view.players.length === 0 ? <p className="tv-roster-empty">Waiting for guests to arrive…</p> : (
            <ul className="tv-lobby-guests">
              {view.players.map((p) => (
                <li key={p.id} className={`tv-guest ${room.connected.includes(p.id) ? '' : 'is-away'}`}>
                  <AvatarArt avatar={conn.avatars[p.id]} />
                  {p.id === room.vipId && <span className="tv-roster-badge" title="Can start the game" aria-label="Can start the game">♛</span>}
                  {room.bots.includes(p.id) && <span className="tv-roster-badge" title="Practice bot" aria-label="Practice bot">BOT</span>}
                  <span className="tv-guest-name" title={p.name}>{p.name}</span>
                  <button className="tv-kick" aria-label={`Remove ${p.name}`} onClick={() => void conn.act({ type: 'kick', id: p.id })}>×</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

/** Music and effects switches in the corner of the TV, or a nudge to click if the browser is still holding sound back. */
function SoundControls() {
  const [, refresh] = useState(0);
  useEffect(() => audio.subscribe(() => refresh((n) => n + 1)), []);
  if (!audio.unlocked) {
    return (
      <div className="tv-sound">
        <button className="small-btn tv-sound-nudge" onClick={() => audio.unlock()}>
          Enable sound
        </button>
      </div>
    );
  }
  return (
    <div className="tv-sound">
      <button className="small-btn" aria-pressed={audio.musicOn} onClick={() => audio.setMusic(!audio.musicOn)}>
        Music {audio.musicOn ? 'on' : 'off'}
      </button>
      <button className="small-btn" aria-pressed={audio.effectsOn} onClick={() => audio.setEffects(!audio.effectsOn)}>
        Effects {audio.effectsOn ? 'on' : 'off'}
      </button>
    </div>
  );
}
