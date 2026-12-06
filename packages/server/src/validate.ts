import type { Action, PlayerId } from '../../engine/src/index.js';
import { AVATAR_BODIES, CODE_LENGTH, FACE_MAX_POINTS, FACE_MAX_STROKES, NAME_MAX, NOTE_MAX, type Avatar, type ClientAction } from './protocol.js';

const isId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64;

/** Trims, collapses whitespace, strips control characters, and caps the length. Null if nothing is left. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = [...raw.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('').trim();
  return name.length > 0 ? name : null;
}

/** Free text from a playtester: control characters out, whitespace tidied, length capped. May be empty. */
export function cleanNote(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  return [...raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, NOTE_MAX).join('');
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
      return typeof a.tutorial === 'boolean' ? { type: 'start', tutorial: a.tutorial } : { type: 'start' };
    case 'skipTutorial':
    case 'leave':
    case 'playAgain':
    case 'callVote':
      return { type: a.type };
    case 'addBots':
      return Number.isInteger(a.count) && (a.count as number) >= 1 && (a.count as number) <= 15 ? { type: 'addBots', count: a.count as number } : null;
    case 'flag': {
      const note = cleanNote(a.note ?? '');
      return note === null ? null : { type: 'flag', note };
    }
    case 'feedback': {
      const note = cleanNote(a.note ?? '');
      const ok = note !== null && Number.isInteger(a.rating) && (a.rating as number) >= 1 && (a.rating as number) <= 4;
      return ok ? { type: 'feedback', rating: a.rating as number, note } : null;
    }
    case 'kick':
      return isId(a.id) ? { type: 'kick', id: a.id } : null;
    case 'vote':
      return isId(a.target) ? { type: 'vote', target: a.target } : null;
    case 'setAvatar': {
      const avatar = cleanAvatar(a.avatar);
      return avatar ? { type: 'setAvatar', avatar } : null;
    }
    case 'nightPick':
      return isId(a.target) ? { type: 'nightPick', target: a.target } : null;
    default:
      return null;
  }
}

/** In-game actions map straight onto the engine, stamped with the sender's identity. */
export function toEngineAction(a: ClientAction, by: PlayerId): Action | null {
  switch (a.type) {
    case 'vote':
      return { type: 'vote', by, target: a.target };
    case 'nightPick':
      return { type: 'nightPick', by, target: a.target };
    default:
      return null;
  }
}
