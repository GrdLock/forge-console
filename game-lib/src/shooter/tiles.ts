/**
 * The shooter's aerial tiles: land seen from high in the sky. Stages are written as ASCII rows,
 * one character a tile; the page draws each code with the aerial painter. Walls (`#`, `^`, `H`)
 * block the craft; open sky (` `) shows the backdrop far below.
 */
export const AERIAL = {
  SKY: 0,
  DEEP: 1,
  SHALLOW: 2,
  SAND: 3,
  GRASS: 4,
  FIELD: 5,
  FOREST: 6,
  ROAD: 7,
  DIRT: 8,
  RIVER: 9,
  DOCK: 10,
  CLIFF: 11,
  MESA: 12,
  CRAG: 13,
  SNOW: 14,
  ICE: 15,
  MARSH: 16,
  POND: 17,
  DECK: 18,
  ROOF: 19,
  GIRDER: 20,
  CLOUD: 21,
} as const;

/** Character to code. */
export const AERIAL_CHARS: Readonly<Record<string, number>> = {
  " ": AERIAL.SKY,
  "~": AERIAL.DEEP,
  "-": AERIAL.SHALLOW,
  ":": AERIAL.SAND,
  ".": AERIAL.GRASS,
  '"': AERIAL.FIELD,
  T: AERIAL.FOREST,
  "=": AERIAL.ROAD,
  ",": AERIAL.DIRT,
  r: AERIAL.RIVER,
  w: AERIAL.DOCK,
  "#": AERIAL.CLIFF,
  M: AERIAL.MESA,
  "^": AERIAL.CRAG,
  "*": AERIAL.SNOW,
  i: AERIAL.ICE,
  "%": AERIAL.MARSH,
  o: AERIAL.POND,
  _: AERIAL.DECK,
  "+": AERIAL.ROOF,
  H: AERIAL.GIRDER,
  c: AERIAL.CLOUD,
};

const SOLID: ReadonlySet<number> = new Set([AERIAL.CLIFF, AERIAL.CRAG, AERIAL.GIRDER]);
const WATER: ReadonlySet<number> = new Set([
  AERIAL.DEEP,
  AERIAL.SHALLOW,
  AERIAL.RIVER,
  AERIAL.POND,
]);

/** A wall: the craft can't fly through it. */
export const isWall = (code: number): boolean => SOLID.has(code);
export const isWaterCode = (code: number): boolean => WATER.has(code);
