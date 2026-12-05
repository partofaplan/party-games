import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import {
  AVATAR_BODIES,
  FACE_MAX_POINTS,
  FACE_MAX_STROKES,
  type Avatar,
  type AvatarBody,
} from '../../server/src/protocol.js';

const INK = '#120b2e';
const outline = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

/** Where the drawn face sits on each pastry: a square on the 120x120 body canvas. */
const FACE_BOX: Record<AvatarBody, { x: number; y: number; s: number }> = {
  bun: { x: 30, y: 40, s: 60 },
  cupcake: { x: 34, y: 26, s: 52 },
  cookie: { x: 30, y: 32, s: 60 },
  toast: { x: 34, y: 40, s: 52 },
  macaron: { x: 30, y: 30, s: 60 },
  pie: { x: 32, y: 34, s: 56 },
  muffin: { x: 34, y: 22, s: 52 },
  loaf: { x: 32, y: 44, s: 56 },
};

export const BODY_NAMES: Record<AvatarBody, string> = {
  bun: 'Bun',
  cupcake: 'Cupcake',
  cookie: 'Cookie',
  toast: 'Toast',
  macaron: 'Macaron',
  pie: 'Cherry pie',
  muffin: 'Muffin',
  loaf: 'Loaf',
};

function Body({ body }: { body: AvatarBody }): ReactNode {
  switch (body) {
    case 'bun':
      return (
        <>
          <ellipse cx="60" cy="68" rx="48" ry="40" fill="#f2b66b" {...outline} />
          <path d="M26 50 Q60 14 94 50" fill="none" stroke="#ffe2a8" strokeWidth="7" strokeLinecap="round" />
          <g fill="#fff8ec">
            <ellipse cx="44" cy="36" rx="3" ry="1.8" />
            <ellipse cx="62" cy="31" rx="3" ry="1.8" />
            <ellipse cx="78" cy="37" rx="3" ry="1.8" />
          </g>
        </>
      );
    case 'cupcake':
      return (
        <>
          <path d="M30 72 L90 72 L82 112 L38 112 Z" fill="#ff8fc2" {...outline} />
          <path d="M46 76 L49 108 M60 76 L60 108 M74 76 L71 108" stroke={INK} strokeWidth="2.5" opacity="0.35" />
          <path d="M20 66 Q14 44 34 38 Q38 16 60 18 Q82 16 86 38 Q106 44 100 66 Q98 78 60 78 Q22 78 20 66 Z" fill="#fff3dc" {...outline} />
          <circle cx="60" cy="14" r="8" fill="#ff5a6e" {...outline} />
        </>
      );
    case 'cookie':
      return (
        <>
          <circle cx="60" cy="62" r="50" fill="#d9a066" {...outline} />
          <g fill="#6b3e26">
            <circle cx="28" cy="48" r="5" />
            <circle cx="92" cy="50" r="5" />
            <circle cx="60" cy="20" r="5" />
            <circle cx="34" cy="92" r="5" />
            <circle cx="86" cy="94" r="5" />
          </g>
        </>
      );
    case 'toast':
      return (
        <>
          <path
            d="M18 44 Q18 14 60 14 Q102 14 102 44 Q102 55 93 59 L93 104 Q93 112 85 112 L35 112 Q27 112 27 104 L27 59 Q18 55 18 44 Z"
            fill="#c98a4b"
            {...outline}
          />
          <path d="M28 45 Q28 24 60 24 Q92 24 92 45 Q92 51 84 54 L84 102 L36 102 L36 54 Q28 51 28 45 Z" fill="#ffe7b8" />
        </>
      );
    case 'macaron':
      return (
        <>
          <path d="M12 60 Q12 20 60 20 Q108 20 108 60 Z" fill="#9fe8d2" {...outline} />
          <path d="M12 76 Q12 108 60 108 Q108 108 108 76 Z" fill="#9fe8d2" {...outline} />
          <rect x="10" y="58" width="100" height="20" rx="10" fill="#fff8ec" {...outline} />
        </>
      );
    case 'pie':
      return (
        <>
          <g fill="#f2c27b" {...outline}>
            {Array.from({ length: 12 }, (_, i) => {
              const a = (i / 12) * Math.PI * 2;
              return <circle key={i} cx={60 + Math.cos(a) * 44} cy={62 + Math.sin(a) * 44} r="11" />;
            })}
          </g>
          <circle cx="60" cy="62" r="42" fill="#ff7a70" {...outline} />
        </>
      );
    case 'muffin':
      return (
        <>
          <path d="M32 70 L88 70 L80 112 L40 112 Z" fill="#ffd84d" {...outline} />
          <path d="M47 76 L50 108 M60 76 L60 108 M73 76 L70 108" stroke={INK} strokeWidth="2.5" opacity="0.35" />
          <path d="M12 58 Q10 14 60 14 Q110 14 108 58 Q108 78 60 78 Q12 78 12 58 Z" fill="#b98050" {...outline} />
          <g fill="#5a3320">
            <circle cx="26" cy="46" r="4" />
            <circle cx="94" cy="44" r="4" />
            <circle cx="44" cy="20" r="3.5" />
            <circle cx="80" cy="21" r="3.5" />
          </g>
        </>
      );
    case 'loaf':
      return (
        <>
          <path d="M12 62 Q12 26 40 26 L80 26 Q108 26 108 62 L104 102 Q104 110 96 110 L24 110 Q16 110 16 102 Z" fill="#e8a85c" {...outline} />
          <path d="M40 30 L46 42 M58 28 L62 40 M76 30 L80 42" stroke="#fff3dc" strokeWidth="5" strokeLinecap="round" />
        </>
      );
  }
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

const FALLBACK: Avatar = { body: 'bun', face: [] };

/** A baker's pastry with their hand-drawn face. Works as a nested <svg> inside bigger drawings too. */
export function AvatarArt({ avatar = FALLBACK, ...svg }: { avatar?: Avatar } & React.SVGProps<SVGSVGElement>) {
  const box = FACE_BOX[avatar.body];
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" {...svg}>
      <Body body={avatar.body} />
      <g transform={`translate(${box.x} ${box.y}) scale(${box.s / 100})`}>
        <Face strokes={avatar.face} />
      </g>
    </svg>
  );
}

/** The cracked green egg that tumbles out of the oven when a Bad Egg is caught. */
export function BadEggArt(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" {...props}>
      <path d="M60 10 Q98 10 104 68 Q106 112 60 112 Q14 112 16 68 Q22 10 60 10 Z" fill="#8be04e" {...outline} />
      <path d="M18 60 L34 50 L46 64 L60 48 L74 64 L88 50 L102 60" fill="none" {...outline} />
      <path d="M36 74 L50 80 M84 74 L70 80" {...outline} />
      <circle cx="46" cy="86" r="5" fill={INK} />
      <circle cx="74" cy="86" r="5" fill={INK} />
      <path d="M48 102 Q60 94 72 102" fill="none" {...outline} />
    </svg>
  );
}

/** Phone lobby: pick a pastry and draw its face with a finger. */
export function AvatarEditor({ initial, onChange }: { initial: Avatar; onChange: (a: Avatar) => void }) {
  const [avatar, setAvatar] = useState<Avatar>(initial);
  const [live, setLive] = useState<number[] | null>(null);
  const liveRef = useRef<number[] | null>(null);
  const box = FACE_BOX[avatar.body];
  const points = avatar.face.reduce((n, s) => n + s.length / 2, 0);
  const full = avatar.face.length >= FACE_MAX_STROKES || points >= FACE_MAX_POINTS - 2;

  const commit = (next: Avatar) => {
    setAvatar(next);
    onChange(next);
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
      <div className="body-picker" role="radiogroup" aria-label="Choose your pastry">
        {AVATAR_BODIES.map((body) => (
          <button
            key={body}
            role="radio"
            aria-checked={avatar.body === body}
            aria-label={BODY_NAMES[body]}
            className={avatar.body === body ? 'chosen' : ''}
            onClick={() => commit({ ...avatar, body })}
          >
            <AvatarArt avatar={{ body, face: avatar.face }} />
          </button>
        ))}
      </div>
    </div>
  );
}
