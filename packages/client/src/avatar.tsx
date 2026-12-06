import { useRef, useState, type PointerEvent, type SVGProps } from 'react';
import {
  AVATAR_BODIES,
  FACE_MAX_POINTS,
  FACE_MAX_STROKES,
  type Avatar,
  type AvatarBody,
} from '../../server/src/protocol.js';

import './avatar.css';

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

function Face({ strokes }: { strokes: number[][] }) {
  return (
    <g fill="none" stroke="#512c31" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
      {strokes.map((stroke, i) => {
        // A lone point still shows up as a dot, thanks to the round line caps.
        const points = stroke.length === 2 ? [...stroke, stroke[0]! + 0.01, stroke[1]!] : stroke;
        const path = points.reduce((d, n, j) => d + (j % 2 === 0 ? `${j === 0 ? 'M' : 'L'}${n}` : ` ${n} `), '');
        return <path key={i} d={path} />;
      })}
    </g>
  );
}

/**
 * The painted costume with the player's doodle. Also works as a nested SVG on the TV.
 * Until a guest's look has arrived it is an empty frame: never somebody else's portrait.
 */
export function AvatarArt({ avatar, ...svg }: { avatar?: Avatar } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" {...svg}>
      <rect width="120" height="120" fill="#241c22" />
      {avatar && <image href={`${import.meta.env.BASE_URL}art/cast/${avatar.body}.webp`} width="120" height="120" />}
      {avatar && avatar.face.length > 0 && (
        <g transform="translate(71 71) rotate(6 22 22)">
          <rect x="1" y="2" width="46" height="46" rx="4" fill="#150f14" opacity="0.7" />
          <rect width="46" height="46" rx="4" fill="#e5c99b" stroke="#8d593c" strokeWidth="1" />
          <rect x="3" y="3" width="40" height="40" rx="3" fill="none" stroke="#a67755" strokeWidth="0.7" />
          <g transform="translate(6 6) scale(.34)">
            <Face strokes={avatar.face} />
          </g>
        </g>
      )}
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
    const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
    return [
      clamp(((e.clientX - r.left) / r.width) * 100),
      clamp(((e.clientY - r.top) / r.height) * 100),
    ];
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

  const preview = live ? { ...avatar, face: [...avatar.face, live] } : avatar;

  return (
    <section className="avatar-editor" aria-labelledby="character-heading">
      <div className="character-card">
        <div className="character-portrait-spread">
          <AvatarArt key={avatar.body} avatar={preview} className="character-portrait-preview" />
          <svg
            className="draw-pad"
            viewBox="0 0 100 100"
            role="img"
            aria-label="Draw your face here"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            <rect x="4" y="4" width="92" height="92" rx="3" fill="none" stroke="#8d593c" strokeWidth=".6" />
            {preview.face.length === 0 && (
              <text className="draw-pad-prompt" x="50" y="50" textAnchor="middle" aria-hidden="true">
                <tspan x="50" dy="-0.3em">Draw a face</tspan>
                <tspan x="50" dy="1.25em">here</tspan>
              </text>
            )}
            <Face strokes={preview.face} />
          </svg>
        </div>
        <div className="character-details">
          <h2>{BODY_NAMES[avatar.body]}</h2>
          <p>{BODY_BIOS[avatar.body]}</p>
        </div>
        <p className="character-sketch-hint">Your drawing is pinned to the corner of your portrait.</p>
        <div className="character-sketch-actions">
          <button type="button" className="small-btn" disabled={!avatar.face.length} onClick={() => commit({ ...avatar, face: avatar.face.slice(0, -1) })}>
            Undo
          </button>
          <button type="button" className="small-btn" disabled={!avatar.face.length} onClick={() => commit({ ...avatar, face: [] })}>
            Clear drawing
          </button>
        </div>
      </div>
      <div className="character-menu-heading">
        <h2 id="character-heading" className="menu-title">Choose your character</h2>
        <p className="hint">Your secret role is dealt at random.</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="character-menu" role="radiogroup" aria-label="Choose your character">
        {AVATAR_BODIES.map((body) => {
          const mine = avatar.body === body;
          const owner = mine ? undefined : taken[body];
          return (
            <button
              key={body}
              type="button"
              role="radio"
              aria-checked={mine}
              disabled={!!owner}
              className={mine ? 'chosen' : owner ? 'taken' : ''}
              onClick={() => !mine && commit({ ...avatar, body })}
            >
              <AvatarArt avatar={owner ? owner.avatar : { body, face: mine ? avatar.face : [] }} />
              <span className="character-name">{BODY_NAMES[body]}</span>
              <span className="character-who">{mine ? 'Selected' : owner ? `Taken by ${owner.name}` : BODY_BIOS[body]}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
