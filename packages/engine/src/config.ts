/** Balance knobs. Tune these with `npm run sim`; see docs/DESIGN.md §2 and §6. */
export interface GameConfig {
  badEggs: number;
  /** Final Table begins once this many (or fewer) players remain. */
  finalTableAt: number;
  /** Whether Bad Eggs may recruit once after losing a member. */
  recruitment: boolean;
  /**
   * Double Batch: once per game, Bad Eggs may spoil two bakers in one night, as long as at
   * least DOUBLE_BATCH_MIN_ALIVE bakers are in the kitchen (so it can't end the game outright).
   */
  doubleBatch: boolean;
  /**
   * Sleepy Start: nobody is spoiled on the first night. Gives the Faithful a second vote
   * before the kitchen starts shrinking, which is what makes two Bad Eggs fair in a tiny game.
   */
  quietFirstNight: boolean;
  /** Added to the base Pantry crew size. A bigger crew blurs who salted the bake (helps Bad Eggs). */
  crewBonus: number;
  pantryReward: number;
  shieldCost: number;
}

export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 16;
export const DOUBLE_BATCH_MIN_ALIVE = 6;

type Balance = Pick<GameConfig, 'badEggs' | 'finalTableAt'> & Partial<Pick<GameConfig, 'recruitment' | 'doubleBatch' | 'quietFirstNight'>>;

/**
 * Tuned with `npm run sweep` and checked with `npm run sim` (DEFAULT_BOTS, 4000 games each);
 * the Faithful win rate is in the comment. Each regular round removes two bakers, so only
 * every other headcount is ever reached: a Final Table "at 5" in an 8-player game starts at 4.
 * Double Batch is not used by default: it stays available as an optional twist.
 */
const BALANCE: Record<number, Balance> = {
  // One Bad Egg is hopeless in a tiny kitchen (64-76% Faithful) and two would win by round
  // two (32%), so there are two eggs and the Faithful get a Sleepy Start.
  6: { badEggs: 2, finalTableAt: 4, quietFirstNight: true },
  7: { badEggs: 2, finalTableAt: 5 },
  8: { badEggs: 2, finalTableAt: 6, recruitment: true },
  9: { badEggs: 2, finalTableAt: 4 },
  10: { badEggs: 2, finalTableAt: 6, recruitment: true },
  11: { badEggs: 2, finalTableAt: 6, recruitment: true },
  12: { badEggs: 3, finalTableAt: 6 },
  13: { badEggs: 3, finalTableAt: 5 },
  14: { badEggs: 2, finalTableAt: 5, recruitment: true },
  15: { badEggs: 2, finalTableAt: 5, recruitment: true },
  16: { badEggs: 4, finalTableAt: 6 },
};

export function defaultConfig(playerCount: number): GameConfig {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, playerCount));
  return { pantryReward: 1000, shieldCost: 500, crewBonus: 0, recruitment: false, doubleBatch: false, quietFirstNight: false, ...BALANCE[n]! };
}

/** Pantry Run crew size scales with how many bakers are still in the kitchen. */
export function crewSize(aliveCount: number, config?: Pick<GameConfig, 'crewBonus'> | null): number {
  const base = aliveCount <= 6 ? 2 : aliveCount <= 10 ? 3 : 4;
  return Math.max(2, Math.min(aliveCount - 1, base + (config?.crewBonus ?? 0)));
}
