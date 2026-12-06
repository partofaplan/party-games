import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import {
  AVATAR_BODIES,
  FACE_MAX_POINTS,
  FACE_MAX_STROKES,
  type Avatar,
  type AvatarBody,
} from '../../server/src/protocol.js';

const INK = '#0b0720';
const outline = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** Where the drawn face sits: a square on the 120x120 canvas, the same for every guest. */
const FACE_BOX = { x: 32, y: 48, s: 56 };

/**
 * The cast: who each guest is pretending to be for the evening. A character is a costume and
 * a joke, nothing more: secret roles are dealt at random, whoever you came as.
 */
export const BODY_NAMES: Record<AvatarBody, string> = {
  gent: 'The Gent',
  duchess: 'The Duchess',
  // Named for the hat, and so nobody mistakes the costume for the Inspector's role.
  sleuth: 'The Gamekeeper',
  maid: 'The Maid',
  medium: 'The Medium',
  colonel: 'The Colonel',
  heiress: 'The Heiress',
  gardener: 'The Gardener',
  admiral: 'The Admiral',
  cook: 'The Cook',
  vicar: 'The Vicar',
  aviator: 'The Aviator',
  widow: 'The Widow',
  artist: 'The Artist',
  baron: 'The Oil Baron',
  soprano: 'The Soprano',
};

/** One line each, for the character menu. */
export const BODY_BIOS: Record<AvatarBody, string> = {
  gent: 'Old money. No idea where it went.',
  duchess: 'Has outlived four husbands. Coincidence.',
  sleuth: 'Knows the grounds, and what is buried in them.',
  maid: 'Hears everything. Dusts nothing.',
  medium: 'Talks to the dead. They will not stop complaining.',
  colonel: 'Fought in a war nobody can find on a map.',
  heiress: 'Next in line. Terribly sad about it.',
  gardener: 'Suspiciously good with a shovel.',
  admiral: 'Has never actually seen the sea.',
  cook: 'The soup was fine when it left the kitchen.',
  vicar: 'Forgives everybody. In advance.',
  aviator: 'Landed on the lawn. Was not invited.',
  widow: 'Arrived already dressed for the funeral.',
  artist: 'Painted the crime scene. Yesterday.',
  baron: 'Has offered to buy the manor twice tonight.',
  soprano: 'Was mid-aria at the time. Everybody heard.',
};

/** Candy-coloured on purpose: these are cartoon suspects, not portraits of anybody. */
const LOOK: Record<AvatarBody, { skin: string; coat: string }> = {
  gent: { skin: '#9fe8d2', coat: '#3a2d5c' },
  duchess: { skin: '#ffd3a8', coat: '#8e6bff' },
  sleuth: { skin: '#c9bcff', coat: '#b98050' },
  maid: { skin: '#ffb3c7', coat: '#2a2152' },
  medium: { skin: '#ffe08a', coat: '#ff4f6d' },
  colonel: { skin: '#ff9f7a', coat: '#6b8f4e' },
  heiress: { skin: '#a8e6ff', coat: '#ff7ab8' },
  gardener: { skin: '#c5f08a', coat: '#4f7d8c' },
  admiral: { skin: '#ffc4a3', coat: '#24407a' },
  cook: { skin: '#d4f5b0', coat: '#f6efe0' },
  vicar: { skin: '#ffd9e8', coat: '#2b2b3a' },
  aviator: { skin: '#fff0a8', coat: '#7a5a3a' },
  widow: { skin: '#dcd0ff', coat: '#1c1530' },
  artist: { skin: '#ffcba4', coat: '#3d6fb5' },
  baron: { skin: '#ffab8f', coat: '#7b1e3a' },
  soprano: { skin: '#b5ecff', coat: '#d6336c' },
};

function Hat({ body }: { body: AvatarBody }): ReactNode {
  switch (body) {
    case 'gent':
      return (
        <>
          <rect x="36" y="4" width="48" height="36" rx="5" fill="#3a2d5c" {...outline} />
          <rect x="38" y="28" width="44" height="7" fill="#ff4f6d" />
          <rect x="20" y="36" width="80" height="10" rx="5" fill="#3a2d5c" {...outline} />
        </>
      );
    case 'duchess':
      return (
        <>
          <ellipse cx="60" cy="27" rx="26" ry="17" fill="#8e6bff" {...outline} />
          <ellipse cx="60" cy="40" rx="48" ry="11" fill="#a78bff" {...outline} />
          <path d="M78 26 Q96 2 110 14 Q98 14 92 30" fill="#ff7ab8" {...outline} />
        </>
      );
    case 'sleuth':
      return (
        <>
          <path d="M26 46 Q24 12 60 12 Q96 12 94 46 Z" fill="#b98050" {...outline} />
          <path d="M26 44 Q12 44 8 54 L32 50 Z M94 44 Q108 44 112 54 L88 50 Z" fill="#8f5f38" {...outline} />
          <path d="M44 18 L40 44 M60 13 L60 45 M76 18 L80 44" stroke={INK} strokeWidth="2.5" opacity="0.35" />
          <circle cx="60" cy="11" r="5" fill="#8f5f38" {...outline} />
        </>
      );
    case 'maid':
      return (
        <>
          <g fill="#fff8ec" {...outline}>
            {[30, 45, 60, 75, 90].map((x) => (
              <circle key={x} cx={x} cy={x === 60 ? 28 : x === 45 || x === 75 ? 31 : 37} r="11" />
            ))}
          </g>
          <rect x="26" y="38" width="68" height="9" rx="4.5" fill="#2a2152" {...outline} />
        </>
      );
    case 'medium':
      return (
        <>
          <ellipse cx="60" cy="30" rx="42" ry="22" fill="#ff4f6d" {...outline} />
          <path d="M24 34 Q60 6 96 34 M30 44 Q60 22 90 44" fill="none" stroke={INK} strokeWidth="2.5" opacity="0.4" />
          <circle cx="60" cy="38" r="8" fill="#7df9c1" {...outline} />
        </>
      );
    case 'colonel':
      return (
        <>
          <path d="M24 44 Q22 8 60 8 Q98 8 96 44 Z" fill="#f1e3c0" {...outline} />
          <rect x="14" y="39" width="92" height="10" rx="5" fill="#e0cfa3" {...outline} />
          <circle cx="60" cy="8" r="5" fill="#ffc857" {...outline} />
        </>
      );
    case 'heiress':
      return (
        <>
          <path d="M20 78 Q14 20 60 20 Q106 20 100 78 Q96 46 60 44 Q24 46 20 78 Z" fill="#2a2152" {...outline} />
          <rect x="26" y="36" width="68" height="8" rx="4" fill="#ffc857" {...outline} />
          <path d="M84 36 Q88 10 104 8 Q100 24 92 38" fill="#7df9c1" {...outline} />
        </>
      );
    case 'gardener':
      return (
        <>
          <path d="M36 40 Q34 12 60 12 Q86 12 84 40 Z" fill="#ffd84d" {...outline} />
          <ellipse cx="60" cy="41" rx="52" ry="11" fill="#ffe27a" {...outline} />
          <path d="M37 33 Q60 40 83 33" fill="none" stroke="#6b8f4e" strokeWidth="6" />
        </>
      );
    case 'admiral':
      return (
        <>
          <path d="M6 46 Q22 2 60 8 Q98 2 114 46 Q60 28 6 46 Z" fill="#24407a" {...outline} />
          <path d="M18 38 Q60 20 102 38" fill="none" stroke="#ffc857" strokeWidth="4" strokeLinecap="round" />
          <circle cx="60" cy="19" r="6" fill="#ff4f6d" {...outline} />
        </>
      );
    case 'cook':
      return (
        <>
          <g fill="#fff8ec" {...outline}>
            <circle cx="40" cy="20" r="15" />
            <circle cx="80" cy="20" r="15" />
            <circle cx="60" cy="14" r="17" />
          </g>
          <rect x="34" y="24" width="52" height="24" rx="4" fill="#fff8ec" {...outline} />
          <path d="M47 29 L47 44 M60 29 L60 44 M73 29 L73 44" stroke={INK} strokeWidth="2.5" opacity="0.3" />
        </>
      );
    case 'vicar':
      return (
        <>
          <path d="M36 40 Q34 14 60 14 Q86 14 84 40 Z" fill="#2b2b3a" {...outline} />
          <ellipse cx="60" cy="41" rx="50" ry="9" fill="#2b2b3a" {...outline} />
          <rect x="49" y="106" width="22" height="9" rx="2" fill="#fff8ec" {...outline} />
        </>
      );
    case 'aviator':
      return (
        <>
          <path d="M21 80 Q14 16 60 16 Q106 16 99 80 Q96 48 60 46 Q24 48 21 80 Z" fill="#a8642f" {...outline} />
          <path d="M52 32 L68 32" stroke={INK} strokeWidth="5" />
          <circle cx="42" cy="32" r="11" fill="#a8e6ff" {...outline} />
          <circle cx="78" cy="32" r="11" fill="#a8e6ff" {...outline} />
        </>
      );
    case 'widow':
      return (
        <>
          <path d="M30 44 L90 44 L88 66 Q60 76 32 66 Z" fill={INK} opacity="0.22" />
          <path d="M34 50 L86 50 M33 58 L87 58 M44 44 L42 70 M60 44 L60 73 M76 44 L78 70" stroke={INK} strokeWidth="1.5" opacity="0.3" />
          <rect x="34" y="18" width="52" height="26" rx="7" fill="#1c1530" {...outline} />
          <circle cx="78" cy="22" r="8" fill="#ff4f6d" {...outline} />
        </>
      );
    case 'artist':
      return (
        <>
          <path d="M18 42 Q10 12 58 10 Q108 10 104 34 Q98 46 60 46 Q30 48 18 42 Z" fill="#1fb5a8" {...outline} />
          <path d="M60 10 L64 2" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        </>
      );
    case 'baron':
      return (
        <>
          <path d="M36 42 Q30 4 48 10 Q60 20 72 10 Q90 4 84 42 Z" fill="#c98a4b" {...outline} />
          <path d="M4 34 Q18 48 60 44 Q102 48 116 34 Q110 54 60 52 Q10 54 4 34 Z" fill="#b5773c" {...outline} />
          <path d="M38 34 Q60 41 82 34" fill="none" stroke="#2a2152" strokeWidth="5" />
        </>
      );
    case 'soprano':
      return (
        <>
          <path d="M32 34 Q8 32 6 4 Q22 18 42 20 Z" fill="#fff8ec" {...outline} />
          <path d="M88 34 Q112 32 114 4 Q98 18 78 20 Z" fill="#fff8ec" {...outline} />
          <path d="M26 46 Q24 12 60 12 Q96 12 94 46 Z" fill="#c9ccd6" {...outline} />
          <rect x="24" y="38" width="72" height="9" rx="4.5" fill="#ffc857" {...outline} />
        </>
      );
  }
}

function Body({ body }: { body: AvatarBody }): ReactNode {
  const { skin, coat } = LOOK[body];
  return (
    <>
      <path d="M18 124 Q18 100 44 97 L76 97 Q102 100 102 124 Z" fill={coat} {...outline} />
      <ellipse cx="60" cy="74" rx="37" ry="38" fill={skin} {...outline} />
      <Hat body={body} />
    </>
  );
}

function Face({ strokes }: { strokes: number[][] }) {
  if (strokes.length === 0) {
    return (
      <g>
        <circle cx="33" cy="40" r="6" fill={INK} />
        <circle cx="67" cy="40" r="6" fill={INK} />
        <path d="M34 62 Q50 80 66 62" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      </g>
    );
  }
  return (
    <g fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
      {strokes.map((s, i) => {
        // A lone point still shows up as a dot, thanks to the round line caps.
        const pts = s.length === 2 ? [...s, s[0]! + 0.01, s[1]!] : s;
        const d = pts.reduce((acc, n, j) => acc + (j % 2 === 0 ? `${j === 0 ? 'M' : 'L'}${n}` : ` ${n} `), '');
        return <path key={i} d={d} />;
      })}
    </g>
  );
}

const FALLBACK: Avatar = { body: 'gent', face: [] };

/** A guest's character with their hand-drawn face. Works as a nested <svg> inside bigger drawings too. */
export function AvatarArt({ avatar = FALLBACK, ...svg }: { avatar?: Avatar } & React.SVGProps<SVGSVGElement>) {
  const box = FACE_BOX;
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" {...svg}>
      <Body body={avatar.body} />
      <g transform={`translate(${box.x} ${box.y}) scale(${box.s / 100})`}>
        <Face strokes={avatar.face} />
      </g>
    </svg>
  );
}

/** Who is already playing a character, so the menu can show it as taken. */
export type Cast = Partial<Record<AvatarBody, { name: string; avatar: Avatar }>>;

/**
 * Phone lobby: pick a character from the menu and draw their face with a finger. `taken` is
 * everybody else's choice; `onChange` resolves to an error message if the server said no
 * (somebody else tapped the same character a moment earlier).
 */
export function AvatarEditor({ initial, taken, onChange }: { initial: Avatar; taken: Cast; onChange: (a: Avatar) => Promise<string | null> }) {
  const [avatar, setAvatar] = useState<Avatar>(initial);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<number[] | null>(null);
  const liveRef = useRef<number[] | null>(null);
  const box = FACE_BOX;
  const points = avatar.face.reduce((n, s) => n + s.length / 2, 0);
  const full = avatar.face.length >= FACE_MAX_STROKES || points >= FACE_MAX_POINTS - 2;

  const commit = (next: Avatar) => {
    const before = avatar;
    setAvatar(next);
    setError(null);
    void onChange(next).then((problem) => {
      if (!problem) return;
      // Only a change of character can be refused: put the old one back, keep the drawing.
      setAvatar((now) => ({ ...now, body: before.body }));
      setError(problem);
    });
  };

  /** Screen position -> the 0-100 face grid. */
  const toGrid = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * 120;
    const sy = ((e.clientY - r.top) / r.height) * 120;
    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
    return [clamp(((sx - box.x) / box.s) * 100), clamp(((sy - box.y) / box.s) * 100)];
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (full) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    liveRef.current = toGrid(e);
    setLive(liveRef.current);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const cur = liveRef.current;
    if (!cur) return;
    const [x, y] = toGrid(e);
    const dx = x - cur.at(-2)!;
    const dy = y - cur.at(-1)!;
    if (dx * dx + dy * dy < 9 || points + cur.length / 2 >= FACE_MAX_POINTS) return;
    liveRef.current = [...cur, x, y];
    setLive(liveRef.current);
  };
  const up = () => {
    const cur = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (cur) commit({ ...avatar, face: [...avatar.face, cur] });
  };

  return (
    <div className="avatar-editor">
      <svg
        className="draw-pad"
        viewBox="0 0 120 120"
        role="img"
        aria-label="Draw your face here"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <Body body={avatar.body} />
        <g transform={`translate(${box.x} ${box.y}) scale(${box.s / 100})`}>
          <rect x="0" y="0" width="100" height="100" rx="12" fill="none" stroke={INK} strokeWidth="1.5" strokeDasharray="5 5" opacity="0.35" />
          <Face strokes={live ? [...avatar.face, live] : avatar.face} />
        </g>
      </svg>
      <p className="hint">{avatar.face.length || live ? 'Looking good.' : 'Draw your own face on it with your finger!'}</p>
      <div className="row">
        <button className="small-btn" disabled={avatar.face.length === 0} onClick={() => commit({ ...avatar, face: avatar.face.slice(0, -1) })}>
          Undo
        </button>
        <button className="small-btn" disabled={avatar.face.length === 0} onClick={() => commit({ ...avatar, face: [] })}>
          Start over
        </button>
      </div>
      <div className="character-card">
        <strong>You are {BODY_NAMES[avatar.body]}</strong>
        <span>{BODY_BIOS[avatar.body]}</span>
      </div>
      <h2 className="menu-title">Choose your character</h2>
      <p className="hint">Only a costume: your secret role is still dealt at random.</p>
      {error && <p className="error">{error}</p>}
      <div className="character-menu" role="radiogroup" aria-label="Choose your character">
        {AVATAR_BODIES.map((body) => {
          const mine = avatar.body === body;
          const owner = mine ? undefined : taken[body];
          return (
            <button
              key={body}
              role="radio"
              aria-checked={mine}
              disabled={!!owner}
              className={mine ? 'chosen' : owner ? 'taken' : ''}
              onClick={() => !mine && commit({ ...avatar, body })}
            >
              <AvatarArt avatar={owner ? owner.avatar : { body, face: mine ? avatar.face : [] }} />
              <span className="character-name">{BODY_NAMES[body]}</span>
              <span className="character-who">{mine ? 'You' : owner ? owner.name : BODY_BIOS[body]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
