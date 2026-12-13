/** Top-down tile codes, the characters a level's rows use for them, and what each one does. */

export const T = {
  VOID: 0,
  GRASS: 1,
  PATH: 2,
  SAND: 3,
  STONE: 4,
  WOOD: 5,
  SNOW: 6,
  ICE: 7,
  WALL: 8,
  TREE: 9,
  HEDGE: 10,
  CRACKED: 11,
  BUSH: 12,
  BOULDER: 13,
  PIT: 14,
  LEDGE_S: 15,
  LEDGE_N: 16,
  LEDGE_W: 17,
  LEDGE_E: 18,
  DEEP: 19,
  SHALLOW: 20,
  BRIDGE: 21,
  SPIKES: 22,
  CLOD: 23,
  STAIRS: 24,
  LADDER: 25,
  PEG_A_UP: 26,
  PEG_A_DOWN: 27,
  PEG_B_UP: 28,
  PEG_B_DOWN: 29,
  DOOR: 30,
  LOCK: 31,
  BIGLOCK: 32,
  SHUTTER: 33,
  TIDE_LOW: 34,
  TIDE_HIGH: 35,
  OPEN: 36,
} as const;
export type TileCode = (typeof T)[keyof typeof T];
export const MAX_TILE = 36;

/** The characters of an area's `rows` that are tiles (anything else must be in its `legend`). */
export const TILE_CHARS: Readonly<Record<string, number>> = {
  " ": T.VOID,
  ".": T.GRASS,
  ",": T.PATH,
  ":": T.SAND,
  _: T.STONE,
  "'": T.WOOD,
  ";": T.SNOW,
  i: T.ICE,
  "#": T.WALL,
  T: T.TREE,
  h: T.HEDGE,
  "%": T.CRACKED,
  B: T.BUSH,
  R: T.BOULDER,
  o: T.PIT,
  v: T.LEDGE_S,
  "^": T.LEDGE_N,
  "<": T.LEDGE_W,
  ">": T.LEDGE_E,
  "~": T.DEEP,
  "-": T.SHALLOW,
  "=": T.BRIDGE,
  x: T.SPIKES,
  "&": T.CLOD,
  s: T.STAIRS,
  l: T.LADDER,
  "[": T.PEG_A_UP,
  "]": T.PEG_A_DOWN,
  "(": T.PEG_B_UP,
  ")": T.PEG_B_DOWN,
  u: T.TIDE_LOW,
};

/** Tiles you can stand and walk on (the floors). */
const FLOORS = new Set<number>([
  T.GRASS,
  T.PATH,
  T.SAND,
  T.STONE,
  T.WOOD,
  T.SNOW,
  T.ICE,
  T.SHALLOW,
  T.BRIDGE,
  T.STAIRS,
  T.LADDER,
  T.PEG_A_DOWN,
  T.PEG_B_DOWN,
  T.TIDE_LOW,
  T.OPEN,
  T.PIT,
  T.SPIKES,
  T.LEDGE_S,
  T.LEDGE_N,
  T.LEDGE_W,
  T.LEDGE_E,
]);

/** Tiles nothing walks into. */
export const isBlocking = (c: number): boolean => !FLOORS.has(c);
export const isLedge = (c: number): boolean => c >= T.LEDGE_S && c <= T.LEDGE_E;
/** The direction a ledge tile lets you go (down, up, left, right). */
export const LEDGE_DIR: Readonly<Record<number, readonly [number, number]>> = {
  [T.LEDGE_S]: [0, 1],
  [T.LEDGE_N]: [0, -1],
  [T.LEDGE_W]: [-1, 0],
  [T.LEDGE_E]: [1, 0],
};
/** Floors that are not a plain safe place to stand: pits and spikes hurt. */
export const isHarmful = (c: number): boolean => c === T.PIT || c === T.SPIKES;
/** What a line (the burr) flies over: everything that is not solid scenery. */
export const lineSees = (c: number): boolean =>
  !(
    c === T.VOID ||
    c === T.WALL ||
    c === T.TREE ||
    c === T.HEDGE ||
    c === T.CRACKED ||
    c === T.BOULDER ||
    c === T.DOOR ||
    c === T.LOCK ||
    c === T.BIGLOCK ||
    c === T.SHUTTER
  );
export const isWater = (c: number): boolean => c === T.DEEP || c === T.SHALLOW || c === T.TIDE_HIGH;
export const isPegUp = (c: number): boolean => c === T.PEG_A_UP || c === T.PEG_B_UP;
