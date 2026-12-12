/** Tile codes in a level's tile grid and in a theme's styles, and what each one does. */

export const TILE = {
  EMPTY: 0,
  SOLID: 1,
  ONEWAY: 2,
  ICE: 3,
  SPIKE: 4,
  WATER: 5,
  CRUMBLE: 6,
  CLOUD: 7,
  /** A secret wall: you can stand on its top, and walk or jump through it from the side or below. */
  FAKE: 8,
  /** A 45 degree slope rising to the right (`/`). */
  SLOPE_R: 9,
  /** A 45 degree slope rising to the left (`\`). */
  SLOPE_L: 10,
  /** Switch blocks: solid and see-through (ghost) for each of three colours. */
  RED_ON: 11,
  RED_OFF: 12,
  BLUE_ON: 13,
  BLUE_OFF: 14,
  GREEN_ON: 15,
  GREEN_OFF: 16,
} as const;
export type TileCode = (typeof TILE)[keyof typeof TILE];
export const MAX_TILE = 16;

/** The characters of a level's `rows` that are tiles. */
export const TILE_CHARS: Readonly<Record<string, number>> = {
  "#": TILE.SOLID,
  "=": TILE.ONEWAY,
  "~": TILE.ICE,
  "^": TILE.SPIKE,
  w: TILE.WATER,
  c: TILE.CRUMBLE,
  o: TILE.CLOUD,
  f: TILE.FAKE,
  "/": TILE.SLOPE_R,
  "\\": TILE.SLOPE_L,
  "[": TILE.RED_ON,
  "]": TILE.RED_OFF,
  "(": TILE.BLUE_ON,
  ")": TILE.BLUE_OFF,
  "{": TILE.GREEN_ON,
  "}": TILE.GREEN_OFF,
};

export const SWITCH_COLORS = ["red", "blue", "green"] as const;
export type SwitchColor = (typeof SWITCH_COLORS)[number];
/** The solid and ghost codes of each switch colour. */
export const SWITCH_CODES: Readonly<Record<SwitchColor, readonly [number, number]>> = {
  red: [TILE.RED_ON, TILE.RED_OFF],
  blue: [TILE.BLUE_ON, TILE.BLUE_OFF],
  green: [TILE.GREEN_ON, TILE.GREEN_OFF],
};

const BLOCKING = new Set<number>([
  TILE.SOLID,
  TILE.ICE,
  TILE.CRUMBLE,
  TILE.CLOUD,
  TILE.RED_ON,
  TILE.BLUE_ON,
  TILE.GREEN_ON,
]);
/** Blocks movement from every side (slopes are handled apart). */
export const isBlocking = (code: number): boolean => BLOCKING.has(code);
export const isSlope = (code: number): boolean => code === TILE.SLOPE_R || code === TILE.SLOPE_L;
/** Something a player can stand on the top of. */
export const isFloor = (code: number): boolean =>
  BLOCKING.has(code) || code === TILE.ONEWAY || code === TILE.FAKE || isSlope(code);
/** Holds water in: water may touch these at its sides and bottom. */
export const holdsWater = (code: number): boolean =>
  BLOCKING.has(code) || isSlope(code) || code === TILE.WATER || code === TILE.FAKE;

/**
 * The height of a slope's surface inside its tile, as a share from the tile's top (0) to its
 * bottom (1), at `fx` (0 left edge to 1 right edge).
 */
export function slopeSurface(code: number, fx: number): number {
  const f = Math.min(1, Math.max(0, fx));
  return code === TILE.SLOPE_R ? 1 - f : f;
}
