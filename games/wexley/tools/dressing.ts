/**
 * Wexley Hall's furniture, room by room: what a museum of wax figures has on its walls and
 * floors after closing. The page draws each kind (see `INTERIOR_FURNITURE`); the pieces that
 * stand on the floor away from a wall also block a cell (`o`), so the keeper walks round them.
 * Places are in cells (2 m), so `north(x, y)` hangs a piece on the north wall of cell (x, y).
 */
import type { InteriorFurnitureKind } from "../../../game-lib/src/scene/protocol3d.ts";

export interface Piece {
  readonly kind: InteriorFurnitureKind;
  readonly at: [number, number] | [number, number, number];
  readonly yaw: number;
  readonly tint?: string;
}

const pieces: Piece[] = [];
/** Cells a piece blocks: [x, y, storey]. */
export const BLOCKED: [number, number, number][] = [];
/** The storey the pieces below go on (set before each wing). */
let storey = 0;

/** Metres to the cell coordinate whose centre is there. */
const cellOf = (m: number): number => m / 2 - 0.5;
const put = (kind: InteriorFurnitureKind, mx: number, mz: number, yaw: number, tint?: string) =>
  pieces.push({
    kind,
    at: storey ? [cellOf(mx), cellOf(mz), storey] : [cellOf(mx), cellOf(mz)],
    yaw,
    ...(tint ? { tint } : {}),
  });

/** On (or, with `out` metres, standing in front of) the north wall of cell (x, y), facing south. */
const north = (x: number, y: number, kind: InteriorFurnitureKind, out = 0, tint?: string) =>
  put(kind, (x + 0.5) * 2, y * 2 + out, 0, tint);
const south = (x: number, y: number, kind: InteriorFurnitureKind, out = 0, tint?: string) =>
  put(kind, (x + 0.5) * 2, (y + 1) * 2 - out, 180, tint);
const west = (x: number, y: number, kind: InteriorFurnitureKind, out = 0, tint?: string) =>
  put(kind, x * 2 + out, (y + 0.5) * 2, 90, tint);
const east = (x: number, y: number, kind: InteriorFurnitureKind, out = 0, tint?: string) =>
  put(kind, (x + 1) * 2 - out, (y + 0.5) * 2, -90, tint);
/** In the middle of cell (x, y) (fractions allowed), turned by yaw; `block` keeps the keeper out. */
const floor = (
  x: number,
  y: number,
  kind: InteriorFurnitureKind,
  yaw = 0,
  block = true,
  tint?: string,
) => {
  put(kind, (x + 0.5) * 2, (y + 0.5) * 2, yaw, tint);
  if (block) BLOCKED.push([Math.round(x), Math.round(y), storey]);
};
/** Against a wall and blocking its cell. */
const against = (
  side: "n" | "s" | "w" | "e",
  x: number,
  y: number,
  kind: InteriorFurnitureKind,
  depth: number,
  tint?: string,
) => {
  const f = { n: north, s: south, w: west, e: east }[side];
  f(x, y, kind, depth / 2 + 0.03, tint);
  BLOCKED.push([x, y, storey]);
};

// ---- the west gallery: portraits of the Hall's founders, landscapes, benches to sit and look
for (const x of [2, 7, 9]) north(x, 1, "portrait", 0, ["#2a1c14", "#1a2228", "#241818"][x % 3]);
north(5, 1, "portrait", 0, "#3a2418"); // Ada Wexley's portrait (the night's clue)
north(5, 1, "plaque", 0);
for (const x of [2, 5, 8]) south(x, 11, "landscape", 0, ["#26301e", "#2c2a22", "#1e2a2c"][x % 3]);
for (const y of [3, 5, 9]) west(1, y, "portrait", 0, ["#221a16", "#1c1c22", "#2a201a"][y % 3]);
for (const y of [2, 10]) west(1, y, "radiator");
east(9, 3, "landscape", 0, "#2a2a1c");
east(9, 9, "mirror");
floor(3, 1.2, "barrier", 0);
floor(7, 1.2, "barrier", 0);
floor(5, 4, "bench", 0);
floor(5, 8, "bench", 180);
floor(5, 6, "rug", 90, false, "#4a1418");
floor(3, 6, "bust");
floor(7, 6, "bust", 0, true, "#d8d0c0");
floor(9, 1, "palm", 0);
floor(1, 11, "palm", 0);
floor(9, 11, "candelabra", 0);
floor(1, 1, "grandfather-clock", 135);

// ---- the wax hall: tableaux behind ropes along the walls, the four great cases in the middle
north(17, 1, "plaque");
floor(17, 1, "sign-stand", 0, true, "#3a2414"); // the catalogue card's stand
north(14, 1, "curtains", 0, "#4a0e14");
north(20, 1, "curtains", 0, "#4a0e14");
for (const [x, y] of [
  [11, 3],
  [11, 9],
  [22, 3],
  [22, 9],
] as const) {
  floor(
    x,
    y,
    "wax-figure",
    x < 16 ? 90 : -90,
    true,
    ["#1e1a24", "#2a1a12", "#14201a", "#24141a"][(x + y) % 4],
  );
  if (x < 16) west(x, y + 1, "plaque");
  else east(x, y + 1, "plaque");
}
for (const x of [12, 14, 20, 22]) south(x, 11, "portrait", 0, "#241a14");
floor(16, 6, "bench", 90);
floor(18, 6, "bench", 90);
floor(17, 9.5, "statue", 180);
floor(21, 11, "dust-sheet", 20);
floor(12, 11, "mannequin", 45);

// ---- the entrance hall: the ticket counter, benches, the founder's statue under the chandelier
against("e", 22, 22, "counter", 0.7);
against("e", 22, 23, "counter", 0.7);
east(22, 20, "grandfather-clock", 0.25); // the clock the keeper winds
floor(17, 18, "statue", 180);
floor(17, 20.5, "rug", 0, false, "#3a1a14");
against("w", 12, 15, "bench", 0.45);
against("w", 12, 20, "bench", 0.45);
west(12, 17, "notice-board");
west(12, 19, "landscape", 0, "#22281c");
east(22, 16, "landscape", 0, "#2a241c");
for (const x of [14, 20]) north(x, 13, "portrait", 0, "#201814");
floor(13, 13.4, "palm", 0);
floor(21, 24, "palm", 0);
floor(13, 24, "coat-stand", 0);
floor(15.4, 24.3, "sign-stand", 180, true, "#2a1a10");
floor(18.6, 24.3, "sign-stand", 180, true, "#2a1a10");

// ---- the lodge: the porter's desk with its monitors, the log, the phone, a clock to watch
south(8.5, 20, "lodge-desk", 0.45);
north(8, 17, "notice-board");
north(10, 17, "wall-clock");
east(10, 17, "filing-cabinet", 0.32, "#2e3430");
west(7, 17, "coat-stand", 0.3);
floor(9.6, 18.4, "rug", 90, false, "#2a1a14");

// ---- the west corridor: staff only; radiators, a ladder, old exhibits waiting for a room
for (const y of [15, 21]) west(1, y, "radiator");
for (const y of [14, 16, 20]) east(3, y, "portrait", 0, "#1c1814");
east(3, 22, "ladder", 0.35);
floor(1, 23, "crates", 90);
floor(1, 13, "sheeted-figure", 30);

// ---- the east corridor: narrow, the pipes run along it
for (const y of [8, 12, 21]) west(24, y, "landscape", 0, "#1e221c");
for (const y of [7, 16]) east(25, y, "radiator");
east(25, 11, "notice-board");
west(24, 15, "pipes");
floor(24, 3, "sheeted-figure", 160);
floor(25, 24, "trolley", 0);

// ---- the fuse room: the box, the breakers, the chart, a bench of tools
north(27, 13, "notice-board"); // the fuse chart
east(31, 14, "fuse-box");
east(31, 15, "breaker-panel");
north(29, 13, "pipes");
against("s", 29, 16, "workbench", 0.75);
BLOCKED.push([30, 16, 0]);
against("s", 31, 16, "shelves", 0.5);
floor(27, 16, "bucket", 0, false);

// ---- the store: shelves to the ceiling, crates, the keeper's locker
east(31, 22, "locker", 0.27);
against("n", 28, 19, "shelves", 0.5);
against("n", 30, 19, "shelves", 0.5);
against("w", 27, 19, "archive-boxes", 0.45);
floor(27, 23, "crates", 0);
floor(29, 23, "dust-sheet", -15);
floor(31, 19, "easel", -120, true, "#2a2218");

// ---- the stairs: the grand stair up from the Entrance Hall, the service stair down
floor(19, 13, "stairs-up", 0, false, "#4a3220");
floor(2, 24, "stairs-down", 180, false);

// ---- the Maritime Wing: ship models in glass, a figurehead, sea pictures, the ship's bell
north(29, 1, "landscape", 0, "#1e2a34");
north(35, 1, "landscape", 0, "#22303a");
for (const [x, y] of [
  [29, 3],
  [35, 3],
  [29, 7],
  [35, 7],
] as const)
  floor(x, y, "vitrine", 90, true, "#1a2430");
floor(32, 5, "statue", 0, true, "#6a5030"); // the figurehead
floor(32, 9, "bell"); // the ship's bell: ring it and the whole wing hears
south(30, 10, "portrait", 0, "#1c2228");
south(34, 10, "landscape", 0, "#1e2a2c");
east(38, 1, "pipes");
east(38, 6, "breaker-panel"); // the tide gates' panel
east(38, 9, "notice-board");
west(27, 3, "radiator");
floor(37.4, 9.2, "crates", 15);
// the chart room: a quiet place, the harbour chart, the ship's-bell keypad
north(42, 1, "landscape", 0, "#2a3a44"); // the harbour chart
against("w", 40, 2, "bookcase", 0.36);
floor(42, 3, "table", 0);
floor(42, 4, "chair", 180, false);
east(44, 3, "keypad");
east(44, 1, "wall-clock");
floor(43.4, 4.6, "palm", 0, false);
// the lower gallery: flooded to the knee; crates on the dry steps, the pump on the far side
south(40, 23, "breaker-panel"); // the pump
south(38, 23, "pipes");
floor(34, 23, "crates", 10);
floor(44, 23, "crates", -20);
north(39, 13, "notice-board");
for (const x of [35, 43]) north(x, 13, "landscape", 0, "#1c2622");

// ---- upper floor
storey = 1;
floor(19, 13, "stairs-down", 180, false);
for (const x of [15, 22]) north(x, 11, "portrait", 0, "#22181a");
south(17, 15, "landscape", 0, "#262a1e");
south(21, 15, "landscape", 0, "#2a2620");
floor(14, 15, "palm", 0);
floor(22.5, 11.6, "bench", 0, false);
floor(14, 11, "grandfather-clock", 135);
// natural history: cases of specimens, the moth's jar on its plinth, cabinets, a skeleton's stand
for (const [x, y] of [
  [3, 3],
  [3, 7],
  [7, 3],
  [7, 7],
  [11, 3],
  [11, 7],
] as const)
  floor(x, y, "glass-cabinet", x < 9 ? 90 : -90, true);
floor(14, 5, "plinth", 0);
floor(9, 5, "rug", 90, false, "#2a2a1c");
for (const x of [2, 6, 10]) north(x, 1, "landscape", 0, "#262a1c");
for (const x of [4, 12]) south(x, 9, "bookcase", 0.2);
BLOCKED.push([4, 9, 1], [12, 9, 1]);
west(1, 8, "breaker-panel"); // the case lights
east(16, 2, "plaque");
floor(16, 8, "statue", -90, true, "#5a4a36");
// the specimen store: drawers, shelves, boxes
for (const x of [2, 4]) against("n", x, 11, "filing-cabinet", 0.62, "#3a3a30");
against("w", 1, 14, "shelves", 0.5);
floor(5, 15, "archive-boxes", 0);
east(6, 12, "keypad"); // the drawer lock
// the corridor
for (const x of [28, 32, 38, 42]) north(x, 12, "portrait", 0, "#1c1814");
for (const x of [30, 40]) south(x, 13, "radiator");
// the theatre: the stage across the north end, curtains, rows of seats, the lighting board
for (const x of [27, 30, 33, 36]) north(x, 1, "curtains", 0, "#4a0e14");
for (let x = 27; x <= 36; x += 3) floor(x, 2.6, "counter", 180, true, "#2a1a10");
for (const y of [6, 8]) for (const x of [28, 32, 35]) floor(x, y, "bench", 180);
west(26, 5, "breaker-panel"); // the lighting board
floor(26.6, 9.4, "trolley", 30, false);
floor(37, 9, "easel", -120, true, "#3a2414");
// the study: Cornelius's desk, his chair by the fire, his books
south(42.5, 10, "fireplace", 0.25);
floor(42.5, 8, "rug", 0, false, "#3a1a14");
floor(41, 8, "armchair", 135);
against("e", 45, 5, "bookcase", 0.36);
against("e", 45, 7, "bookcase", 0.36);
floor(42.5, 5, "desk", 180);
north(42.5, 3, "portrait", 0, "#2a1c14"); // Cornelius
floor(40, 3, "grandfather-clock", 135);
// the archive: rows of shelves, the safe in the corner
for (const x of [34, 37]) for (const y of [17, 19]) floor(x, y, "shelves", 90);
against("e", 40, 16, "locker", 0.52, "#2a2a28"); // the safe
for (const y of [21, 22]) against("w", 33, y, "filing-cabinet", 0.62);
north(38, 15, "notice-board");
// the lantern room: the slide lantern on its table, a screen on the wall
floor(28.5, 17.5, "table", 90);
against("e", 31, 17, "easel", 0.6, "#c8c0a8"); // the screen
west(26, 19, "landscape", 0, "#1a1420");
against("s", 27, 20, "archive-boxes", 0.45);
north(29, 15, "curtains", 0, "#2a1420");
floor(27.4, 17.4, "chair", 90, false);

// ---- below stairs
storey = 2;
floor(2, 19, "stairs-up", 0, false, "#2a2420");
// the boiler room
floor(6, 21.5, "boiler", 90);
BLOCKED.push([6, 21, 2], [6, 22, 2]);
for (const y of [19, 23]) west(1, y, "pipes");
north(5, 18, "breaker-panel"); // the boiler's valves
floor(2.6, 23.6, "bucket", 0, false);
// the generator room
floor(13, 21, "generator", 0);
north(11, 18, "notice-board"); // the starting order, on a sticker
east(16, 20, "fuse-box");
floor(15.6, 23.4, "crates", 20);
for (const y of [19, 23]) west(10, y, "pipes");
floor(10.6, 23.4, "bucket", 0, false);
// the store cages: numbered, one of them the seventh
for (const [x, y] of [
  [2, 9],
  [5, 9],
  [8, 9],
  [2, 13],
  [8, 13],
] as const)
  floor(x, y, "cage", 0, true);
floor(11, 13.6, "crates", 0);
east(12, 10, "keypad"); // cage 7's lock
south(7, 15, "notice-board"); // the crate tally
// the passage
for (const y of [10, 13]) west(14, y, "pipes");
// the workshop: benches, half-built figures, the Warden's frame
for (const x of [20, 24]) against("n", x, 8, "workbench", 0.75);
floor(22, 12, "mannequin", 180);
floor(25, 12, "sheeted-figure", 200);
floor(19.4, 15.4, "crates", 0);
against("e", 27, 10, "shelves", 0.5);
east(27, 13, "breaker-panel"); // the winding gear
floor(23, 15.4, "bench", 0, false);

export const FURNITURE: readonly Piece[] = pieces;
