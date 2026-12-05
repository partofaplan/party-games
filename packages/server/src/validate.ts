import type { Action, PlayerId } from '../../engine/src/index.js';
import { AVATAR_BODIES, CODE_LENGTH, FACE_MAX_POINTS, FACE_MAX_STROKES, NAME_MAX, type Avatar, type ClientAction } from './protocol.js';

const isId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64;

/** Trims, collapses whitespace, strips control characters, and caps the length. Null if nothing is left. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = [...raw.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  return name.length > 0 ? name : null;
}

export function cleanCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return new RegExp(`^[A-Z]{${CODE_LENGTH}}$`).test(code) ? code : null;
}

/** A drawing from a phone: bounded in size, whole numbers on the 0-100 grid only. */
export function cleanAvatar(raw: unknown): Avatar | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { body, face } = raw as Record<string, unknown>;
  if (!AVATAR_BODIES.includes(body as Avatar['body'])) return null;
  if (!Array.isArray(face) || face.length > FACE_MAX_STROKES) return null;
  let points = 0;
  const strokes: number[][] = [];
  for (const stroke of face as unknown[]) {
    if (!Array.isArray(stroke) || stroke.length < 2 || stroke.length % 2 !== 0) return null;
    points += stroke.length / 2;
    if (points > FACE_MAX_POINTS) return null;
    if (!stroke.every((n) => Number.isInteger(n) && n >= 0 && n <= 100)) return null;
    strokes.push([...(stroke as number[])]);
  }
  return { body: body as Avatar['body'], face: strokes };
}

/**
 * Checks the shape of an untrusted client message. Anything a client sends is treated as
 * hostile: the result contains only fields we copied out by hand.
 */
export function parseClientAction(raw: unknown): ClientAction | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'start':
    case 'leave':
    case 'playAgain':
    case 'claimShield':
      return { type: a.type };
    case 'kick':
      return isId(a.id) ? { type: 'kick', id: a.id } : null;
    case 'nominateCrew':
      return Array.isArray(a.crew) && a.crew.length <= 16 && a.crew.every(isId) ? { type: 'nominateCrew', crew: [...a.crew] } : null;
    case 'addIngredient':
      return a.ingredient === 'sugar' || a.ingredient === 'salt' ? { type: 'addIngredient', ingredient: a.ingredient } : null;
    case 'vote':
      return isId(a.target) ? { type: 'vote', target: a.target } : null;
    case 'point':
      return a.target === null || isId(a.target) ? { type: 'point', target: a.target } : null;
    case 'setAvatar': {
      const avatar = cleanAvatar(a.avatar);
      return avatar ? { type: 'setAvatar', avatar } : null;
    }
    case 'finalVote':
      return a.choice === 'end' || a.choice === 'continue' ? { type: 'finalVote', choice: a.choice } : null;
    case 'recruitResponse':
      return typeof a.accept === 'boolean' ? { type: 'recruitResponse', accept: a.accept } : null;
    case 'nightChoice': {
      const c = a.choice as Record<string, unknown> | null;
      if (typeof c !== 'object' || c === null) return null;
      if ((c.kind === 'spoil' || c.kind === 'recruit') && isId(c.target)) {
        return { type: 'nightChoice', choice: { kind: c.kind, target: c.target } };
      }
      if (c.kind === 'doubleSpoil' && Array.isArray(c.targets) && c.targets.length === 2) {
        const [first, second] = c.targets as unknown[];
        if (isId(first) && isId(second)) return { type: 'nightChoice', choice: { kind: 'doubleSpoil', targets: [first, second] } };
      }
      return null;
    }
    default:
      return null;
  }
}

/** In-game actions map straight onto the engine, stamped with the sender's identity. */
export function toEngineAction(a: ClientAction, by: PlayerId): Action | null {
  switch (a.type) {
    case 'nominateCrew':
      return { type: 'nominateCrew', by, crew: a.crew };
    case 'addIngredient':
      return { type: 'addIngredient', by, ingredient: a.ingredient };
    case 'claimShield':
      return { type: 'claimShield', by };
    case 'vote':
      return { type: 'vote', by, target: a.target };
    case 'point':
      return { type: 'point', by, target: a.target };
    case 'finalVote':
      return { type: 'finalVote', by, choice: a.choice };
    case 'nightChoice':
      return { type: 'nightChoice', by, choice: a.choice };
    case 'recruitResponse':
      return { type: 'recruitResponse', by, accept: a.accept };
    default:
      return null;
  }
}
