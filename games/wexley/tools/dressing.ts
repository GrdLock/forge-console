/**
 * Wexley Hall's furniture, room by room: what a museum of wax figures has on its walls and
 * floors after closing. The page draws each kind (see `INTERIOR_FURNITURE`); the pieces that
 * stand on the floor away from a wall also block a cell (`o`), so the keeper walks round them.
 * Places are in cells (2 m), so `north(x, y)` hangs a piece on the north wall of cell (x, y).
 */
import type { InteriorFurnitureKind } from "../../../game-lib/src/scene/protocol3d.ts";

export interface Piece {
  readonly kind: InteriorFurnitureKind;
  readonly at: [number, number];
  readonly yaw: number;
  readonly tint?: string;
}

const pieces: Piece[] = [];
/** Cells a piece blocks: [x, y]. */
export const BLOCKED: [number, number][] = [];

/** Metres to the cell coordinate whose centre is there. */
const cellOf = (m: number): number => m / 2 - 0.5;
const put = (kind: InteriorFurnitureKind, mx: number, mz: number, yaw: number, tint?: string) =>
  pieces.push({ kind, at: [cellOf(mx), cellOf(mz)], yaw, ...(tint ? { tint } : {}) });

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
  if (block) BLOCKED.push([Math.round(x), Math.round(y)]);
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
  BLOCKED.push([x, y]);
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
BLOCKED.push([30, 16]);
against("s", 31, 16, "shelves", 0.5);
floor(27, 16, "bucket", 0, false);

// ---- the store: shelves to the ceiling, crates, the keeper's locker
east(31, 21, "locker", 0.27);
against("n", 28, 19, "shelves", 0.5);
against("n", 30, 19, "shelves", 0.5);
against("w", 27, 19, "archive-boxes", 0.45);
floor(27, 23, "crates", 0);
floor(29, 23, "dust-sheet", -15);
floor(31, 19, "easel", -120, true, "#2a2218");

export const FURNITURE: readonly Piece[] = pieces;
