import { randomInt } from 'node:crypto';
import { CODE_LENGTH } from './protocol.js';

// No vowels, so codes can't spell words (rude or otherwise), and no easily confused letters.
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

export function randomCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += LETTERS[randomInt(LETTERS.length)];
  return code;
}
