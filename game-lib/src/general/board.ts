/**
 * Boards and grids as plain data (session 14b): a `w × h` list of numbers, row by row. For
 * falling blocks, match-three, board and tile puzzles, farms and mazes. 0 is empty by
 * convention; the meaning of other numbers is the game's.
 */

export interface Board {
  w: number;
  h: number;
  cells: number[];
}

export const MAX_BOARD_CELLS = 40_000;

export function makeBoard(w: number, h: number, fill = 0): Board {
  const W = Math.max(1, Math.floor(w));
  const H = Math.max(1, Math.floor(h));
  if (W * H > MAX_BOARD_CELLS) throw new Error("board too big");
  return { w: W, h: H, cells: new Array<number>(W * H).fill(fill) };
}

/** A board from rows of characters, with each character's number from `codes` (others 0). */
export function boardFromRows(
  rows: readonly string[],
  codes: Readonly<Record<string, number>>,
): Board {
  const h = rows.length;
  const w = Math.max(1, ...rows.map((r) => r.length));
  const b = makeBoard(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) b.cells[y * w + x] = codes[rows[y]![x] ?? ""] ?? 0;
  return b;
}

export const inside = (b: Board, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < b.w && y < b.h && Number.isInteger(x) && Number.isInteger(y);

/** The cell at x, y, or `outside` for a place off the board. */
export const cell = (b: Board, x: number, y: number, outside = -1): number =>
  inside(b, x, y) ? b.cells[y * b.w + x]! : outside;

export function setCell(b: Board, x: number, y: number, v: number): void {
  if (inside(b, x, y)) b.cells[y * b.w + x] = v;
}

export function fillBoard(b: Board, v: number): void {
  b.cells.fill(v);
}

export function copyBoard(b: Board): Board {
  return { w: b.w, h: b.h, cells: b.cells.slice() };
}

export function swapCells(b: Board, ax: number, ay: number, bx: number, by: number): void {
  if (!inside(b, ax, ay) || !inside(b, bx, by)) return;
  const i = ay * b.w + ax;
  const j = by * b.w + bx;
  const t = b.cells[i]!;
  b.cells[i] = b.cells[j]!;
  b.cells[j] = t;
}

export const DIRS4: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
export const DIRS8: readonly (readonly [number, number])[] = [
  ...DIRS4,
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

/** The neighbours of a cell that are on the board, as `[x, y]`. */
export function neighbours(b: Board, x: number, y: number, diagonal = false): [number, number][] {
  const out: [number, number][] = [];
  for (const [dx, dy] of diagonal ? DIRS8 : DIRS4)
    if (inside(b, x + dx, y + dy)) out.push([x + dx, y + dy]);
  return out;
}

/** Cells that are part of a straight run of at least `n` equal, non-zero values (match-three). */
export function findRuns(b: Board, n = 3, empty = 0): [number, number][] {
  const hit = new Set<number>();
  for (let y = 0; y < b.h; y++) {
    let start = 0;
    for (let x = 1; x <= b.w; x++) {
      const same = x < b.w && b.cells[y * b.w + x] === b.cells[y * b.w + start];
      if (same) continue;
      const v = b.cells[y * b.w + start]!;
      if (v !== empty && x - start >= n) for (let k = start; k < x; k++) hit.add(y * b.w + k);
      start = x;
    }
  }
  for (let x = 0; x < b.w; x++) {
    let start = 0;
    for (let y = 1; y <= b.h; y++) {
      const same = y < b.h && b.cells[y * b.w + x] === b.cells[start * b.w + x];
      if (same) continue;
      const v = b.cells[start * b.w + x]!;
      if (v !== empty && y - start >= n) for (let k = start; k < y; k++) hit.add(k * b.w + x);
      start = y;
    }
  }
  return [...hit].sort((a, c) => a - c).map((i) => [i % b.w, Math.floor(i / b.w)]);
}

/** Groups of runs: each list is one match (cells that touch and share a value). */
export function findMatches(b: Board, n = 3, empty = 0): [number, number][][] {
  const runs = new Set(findRuns(b, n, empty).map(([x, y]) => y * b.w + x));
  const groups: [number, number][][] = [];
  const seen = new Set<number>();
  for (const start of runs) {
    if (seen.has(start)) continue;
    const v = b.cells[start];
    const group: [number, number][] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const i = stack.pop()!;
      group.push([i % b.w, Math.floor(i / b.w)]);
      for (const [dx, dy] of DIRS4) {
        const x = (i % b.w) + dx;
        const y = Math.floor(i / b.w) + dy;
        const j = y * b.w + x;
        if (inside(b, x, y) && runs.has(j) && !seen.has(j) && b.cells[j] === v) {
          seen.add(j);
          stack.push(j);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

/** A move made by dropping a cell: where it came from and where it landed. */
export interface Fall {
  x: number;
  from: number;
  to: number;
  v: number;
}

/**
 * Lets every non-empty cell fall down its column into empty ones (match-three after a clear).
 * Cells whose value is in `fixed` don't move and hold up what is above them. Returns the falls.
 */
export function collapse(b: Board, empty = 0, fixed: readonly number[] = []): Fall[] {
  const falls: Fall[] = [];
  for (let x = 0; x < b.w; x++) {
    let write = b.h - 1;
    for (let y = b.h - 1; y >= 0; y--) {
      const v = b.cells[y * b.w + x]!;
      if (fixed.includes(v)) {
        write = y - 1;
        continue;
      }
      if (v === empty) continue;
      if (write !== y) {
        b.cells[write * b.w + x] = v;
        b.cells[y * b.w + x] = empty;
        falls.push({ x, from: y, to: write, v });
      }
      write--;
    }
  }
  return falls;
}

/** Fills empty cells with values from `next()` (new gems from the top). Returns the cells filled. */
export function refill(
  b: Board,
  next: (x: number, y: number) => number,
  empty = 0,
): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++)
      if (b.cells[y * b.w + x] === empty) {
        b.cells[y * b.w + x] = next(x, y);
        out.push([x, y]);
      }
  return out;
}

/** Rows that are full (no empty cell). */
export function fullRows(b: Board, empty = 0): number[] {
  const out: number[] = [];
  for (let y = 0; y < b.h; y++) {
    let full = true;
    for (let x = 0; x < b.w; x++) if (b.cells[y * b.w + x] === empty) full = false;
    if (full) out.push(y);
  }
  return out;
}

/** Removes the given rows and moves everything above them down (falling blocks). */
export function clearRows(b: Board, rows: readonly number[], empty = 0): void {
  const gone = new Set(rows);
  const kept: number[][] = [];
  for (let y = 0; y < b.h; y++) if (!gone.has(y)) kept.push(b.cells.slice(y * b.w, (y + 1) * b.w));
  const blank = b.h - kept.length;
  const out: number[] = new Array<number>(blank * b.w).fill(empty);
  for (const row of kept) out.push(...row);
  b.cells = out;
}

/** A piece: cells as `[x, y]` offsets around its turning point. */
export type PieceShape = readonly (readonly [number, number])[];

/** A shape turned a quarter clockwise `turns` times (y grows downwards). */
export function rotateShape(shape: PieceShape, turns: number): [number, number][] {
  const t = ((turns % 4) + 4) % 4;
  return shape.map(([x, y]) => {
    let px = x;
    let py = y;
    for (let i = 0; i < t; i++) {
      const nx = -py;
      py = px;
      px = nx;
    }
    return [px, py];
  });
}

/** True when the shape at x, y fits: every cell on the board (or above it, if `openTop`) and empty. */
export function fits(
  b: Board,
  shape: PieceShape,
  x: number,
  y: number,
  empty = 0,
  openTop = true,
): boolean {
  for (const [dx, dy] of shape) {
    const cx = x + dx;
    const cy = y + dy;
    if (cx < 0 || cx >= b.w || cy >= b.h) return false;
    if (cy < 0) {
      if (!openTop) return false;
      continue;
    }
    if (b.cells[cy * b.w + cx] !== empty) return false;
  }
  return true;
}

/**
 * Tries to turn a piece, nudging it sideways or up if the turn hits something (a wall kick).
 * Returns the new position and turns, or null when no nudge works.
 */
export function turnWithKicks(
  b: Board,
  shape: PieceShape,
  x: number,
  y: number,
  turns: number,
  dir: 1 | -1,
  empty = 0,
): { x: number; y: number; turns: number } | null {
  const next = turns + dir;
  const turned = rotateShape(shape, next);
  for (const [kx, ky] of [
    [0, 0],
    [-1, 0],
    [1, 0],
    [0, -1],
    [-2, 0],
    [2, 0],
    [-1, -1],
    [1, -1],
  ] as const)
    if (fits(b, turned, x + kx, y + ky, empty)) return { x: x + kx, y: y + ky, turns: next };
  return null;
}

/** Writes a shape's cells into the board with value `v`. */
export function stamp(b: Board, shape: PieceShape, x: number, y: number, v: number): void {
  for (const [dx, dy] of shape) setCell(b, x + dx, y + dy, v);
}

/** How far a shape can drop straight down from x, y before it would stop. */
export function dropDistance(b: Board, shape: PieceShape, x: number, y: number, empty = 0): number {
  let d = 0;
  while (fits(b, shape, x, y + d + 1, empty) && d < b.h + 4) d++;
  return d;
}

/** Every cell joined to x, y (4-connected) with the same value. */
export function region(b: Board, x: number, y: number): [number, number][] {
  if (!inside(b, x, y)) return [];
  const v = cell(b, x, y);
  const out: [number, number][] = [];
  const seen = new Set<number>([y * b.w + x]);
  const stack: [number, number][] = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    out.push([cx, cy]);
    for (const [dx, dy] of DIRS4) {
      const nx = cx + dx;
      const ny = cy + dy;
      const k = ny * b.w + nx;
      if (inside(b, nx, ny) && !seen.has(k) && b.cells[k] === v) {
        seen.add(k);
        stack.push([nx, ny]);
      }
    }
  }
  return out;
}

/** How many cells hold `v`. */
export function countCells(b: Board, v: number): number {
  let n = 0;
  for (const c of b.cells) if (c === v) n++;
  return n;
}

/** The height of the highest non-empty cell in each column, counted from the bottom. */
export function columnHeights(b: Board, empty = 0): number[] {
  const out: number[] = [];
  for (let x = 0; x < b.w; x++) {
    let h = 0;
    for (let y = 0; y < b.h; y++)
      if (b.cells[y * b.w + x] !== empty) {
        h = b.h - y;
        break;
      }
    out.push(h);
  }
  return out;
}

/** Empty cells with something above them in the same column (holes, for a falling-block AI). */
export function holes(b: Board, empty = 0): number {
  let n = 0;
  for (let x = 0; x < b.w; x++) {
    let roof = false;
    for (let y = 0; y < b.h; y++) {
      const filled = b.cells[y * b.w + x] !== empty;
      if (filled) roof = true;
      else if (roof) n++;
    }
  }
  return n;
}
