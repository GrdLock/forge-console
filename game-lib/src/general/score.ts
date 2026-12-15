/**
 * Score, combos and stars (session 14b). Best scores, stars and levels done are kept in the
 * save by the runtime; these are the pieces a game uses while it plays.
 */

export interface Combo {
  /** Hits in a row. */
  count: number;
  /** Seconds left before the combo drops. */
  left: number;
  best: number;
}

export const combo = (): Combo => ({ count: 0, left: 0, best: 0 });

/** Adds a hit to the combo and gives it `window` seconds before it drops. Returns the new count. */
export function hit(c: Combo, window = 2): number {
  c.count++;
  c.left = window;
  c.best = Math.max(c.best, c.count);
  return c.count;
}

export function breakCombo(c: Combo): void {
  c.count = 0;
  c.left = 0;
}

/** Moves the combo's clock on; it drops to 0 when the time runs out. */
export function stepCombo(c: Combo, dt = 1 / 60): void {
  if (c.left <= 0) return;
  c.left -= dt;
  if (c.left <= 0) breakCombo(c);
}

/** A multiplier from a combo: 1, then up by `per` for every `every` hits, at most `max`. */
export function multiplier(c: Combo, every = 5, per = 1, max = 8): number {
  return Math.min(max, 1 + Math.floor(c.count / every) * per);
}

/**
 * Stars (0 to 3) for a result against three thresholds. With `lowerIsBetter` (a time, moves
 * used) a smaller result earns more.
 */
export function stars(
  result: number,
  thresholds: readonly number[],
  lowerIsBetter = false,
): number {
  let n = 0;
  for (const t of thresholds.slice(0, 3)) if (lowerIsBetter ? result <= t : result >= t) n++;
  return n;
}
