/** Balance knobs. Tune these with `npm run sweep`, check with `npm run sim`; see docs/DESIGN.md. */
export interface GameConfig {
  /** How many Killers are dealt, the Mastermind included. */
  killers: number;
  /** One Guest is the Inspector, who learns each night whether one player is a Killer. */
  inspector: boolean;
  /** One Guest is the Doctor, who keeps one player alive each night. */
  doctor: boolean;
  /** One Killer is the Mastermind, who looks innocent to the Inspector. */
  mastermind: boolean;
  /**
   * How the evening opens. 'murder': the first night is like any other. 'quiet': nobody is
   * murdered on the first night, but the Inspector still gets a look. 'day': there is no first
   * night at all; the game opens in the parlour with nothing to go on.
   */
  opening: 'murder' | 'quiet' | 'day';
  /** Whether the Doctor may be their own patient. */
  doctorSelf: boolean;
}

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 16;

type Balance = Pick<GameConfig, 'killers'> & Partial<GameConfig>;

/**
 * Tuned with `npm run sweep` and checked with `npm run sim` (DEFAULT_BOTS, 4000 games each).
 * Every table has an Inspector, a Doctor and at least two Killers, so the game people learn
 * at six seats is the game they play at sixteen; the opening and the Mastermind do the
 * fine tuning. docs/DESIGN.md has the win rates.
 */
const BALANCE: Record<number, Balance> = {
  // Two Killers of six would win outright after one bad vote and one murder, so the first
  // night is quiet.
  6: { killers: 2, opening: 'quiet' },
  7: { killers: 2, opening: 'day' },
  8: { killers: 2 },
  9: { killers: 2 },
  // Two plain Killers are too few here and three too many: the Mastermind is the half step.
  10: { killers: 2, mastermind: true, opening: 'quiet' },
  11: { killers: 3, opening: 'quiet' },
  12: { killers: 3, opening: 'quiet' },
  13: { killers: 3, opening: 'quiet' },
  14: { killers: 3 },
  15: { killers: 3 },
  16: { killers: 3, mastermind: true },
};

export function defaultConfig(playerCount: number): GameConfig {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, playerCount));
  return { inspector: true, doctor: true, mastermind: false, opening: 'murder', doctorSelf: true, ...BALANCE[n]! };
}
