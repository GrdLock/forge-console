/**
 * 2D bodies and collision as plain data (session 14b). A body is a box (or a circle for the
 * overlap tests) in world tiles, with its centre at x, y. `move` runs it against a tile board
 * (solid and one-way codes) in small sub-steps so a fast body can't pass through a wall.
 */
import { type Board, cell } from "./board.ts";

export interface Body {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  /** Set by `move`: what the body touched this step. */
  ground: boolean;
  ceiling: boolean;
  wallLeft: boolean;
  wallRight: boolean;
}

export function body(x: number, y: number, w: number, h: number): Body {
  return {
    x,
    y,
    w,
    h,
    vx: 0,
    vy: 0,
    ground: false,
    ceiling: false,
    wallLeft: false,
    wallRight: false,
  };
}

export interface MoveOptions {
  /** Tile codes that block from every side. Default: every non-zero code. */
  readonly solid?: readonly number[];
  /** Tile codes you can stand on and jump up through. */
  readonly oneWay?: readonly number[];
  /** Tiles per second squared, added to vy (y grows downwards). */
  readonly gravity?: number;
  /** The fastest the body may fall. */
  readonly maxFall?: number;
  /** 0 (stop dead) to 1 (full bounce) off walls and floors. */
  readonly bounce?: number;
  /** Fall through one-way tiles this step (drop down). */
  readonly dropThrough?: boolean;
  /** Cells off the board count as solid (default true). */
  readonly solidEdges?: boolean;
}

const EPS = 1e-4;

function isSolid(map: Board, x: number, y: number, o: MoveOptions): boolean {
  const c = cell(map, x, y, o.solidEdges === false ? 0 : -1);
  if (c === -1) return true;
  if (c === 0) return false;
  if (o.oneWay?.includes(c)) return false;
  return o.solid ? o.solid.includes(c) : true;
}

function isOneWay(map: Board, x: number, y: number, o: MoveOptions): boolean {
  const c = cell(map, x, y, 0);
  return c !== 0 && (o.oneWay?.includes(c) ?? false);
}

/** Moves a body by its velocity for `dt` seconds against the map, setting its touch flags. */
export function move(b: Body, map: Board | null, dt: number, o: MoveOptions = {}): void {
  if (o.gravity) b.vy = Math.min(b.vy + o.gravity * dt, o.maxFall ?? 40);
  b.ground = b.ceiling = b.wallLeft = b.wallRight = false;
  const dx = b.vx * dt;
  const dy = b.vy * dt;
  if (!map) {
    b.x += dx;
    b.y += dy;
    return;
  }
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.4));
  const hw = b.w / 2;
  const hh = b.h / 2;
  for (let s = 0; s < steps; s++) {
    // x
    const sx = dx / steps;
    if (sx !== 0) {
      const nx = b.x + sx;
      const edge = sx > 0 ? nx + hw : nx - hw;
      const col = Math.floor(sx > 0 ? edge - EPS : edge + EPS);
      let hit = false;
      for (let ty = Math.floor(b.y - hh + EPS); ty <= Math.floor(b.y + hh - EPS); ty++)
        if (isSolid(map, col, ty, o)) hit = true;
      if (hit) {
        b.x = sx > 0 ? col - hw : col + 1 + hw;
        if (sx > 0) b.wallRight = true;
        else b.wallLeft = true;
        b.vx = o.bounce ? -b.vx * o.bounce : 0;
      } else b.x = nx;
    }
    // y
    const sy = dy / steps;
    if (sy !== 0) {
      const ny = b.y + sy;
      const edge = sy > 0 ? ny + hh : ny - hh;
      const row = Math.floor(sy > 0 ? edge - EPS : edge + EPS);
      let hit = false;
      for (let tx = Math.floor(b.x - hw + EPS); tx <= Math.floor(b.x + hw - EPS); tx++) {
        if (isSolid(map, tx, row, o)) hit = true;
        // a one-way tile stops a body falling onto it from above only
        else if (
          sy > 0 &&
          !o.dropThrough &&
          isOneWay(map, tx, row, o) &&
          b.y + hh <= row + EPS * 10
        )
          hit = true;
      }
      if (hit) {
        b.y = sy > 0 ? row - hh : row + 1 + hh;
        if (sy > 0) b.ground = true;
        else b.ceiling = true;
        b.vy = o.bounce && Math.abs(b.vy) > 2 ? -b.vy * o.bounce : 0;
      } else b.y = ny;
    }
  }
  // standing still on a floor still counts as on the ground
  if (!b.ground && b.vy >= 0) {
    const below = b.y + hh + 0.02;
    for (let tx = Math.floor(b.x - hw + EPS); tx <= Math.floor(b.x + hw - EPS); tx++)
      if (
        isSolid(map, tx, Math.floor(below), o) ||
        (!o.dropThrough &&
          isOneWay(map, tx, Math.floor(below), o) &&
          b.y + hh <= Math.floor(below) + 0.03)
      )
        b.ground = true;
  }
}

/** Boxes overlap (centres and sizes). */
export function overlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
}

/** Circles overlap (centres and radii). */
export function touching(
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number,
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy < (ar + br) * (ar + br);
}

export function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

/** Pushes two overlapping boxes apart along the shorter axis, half each (or all of it onto `b` if `a` is fixed). */
export function separate(a: Body, b: Body, aFixed = false): void {
  const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
  const oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
  if (ox <= 0 || oy <= 0) return;
  const share = aFixed ? 0 : 0.5;
  if (ox < oy) {
    const s = a.x < b.x ? -1 : 1;
    a.x += s * ox * share;
    b.x -= s * ox * (1 - share);
  } else {
    const s = a.y < b.y ? -1 : 1;
    a.y += s * oy * share;
    b.y -= s * oy * (1 - share);
  }
}

/** Bounces a moving circle (a ball) off another circle, swapping velocity along the line between them. */
export function bounceCircles(
  a: { x: number; y: number; vx: number; vy: number },
  ar: number,
  b: { x: number; y: number; vx: number; vy: number },
  br: number,
  restitution = 0.9,
  bFixed = false,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d >= ar + br || d === 0) return false;
  const nx = dx / d;
  const ny = dy / d;
  const push = ar + br - d;
  if (bFixed) {
    a.x -= nx * push;
    a.y -= ny * push;
  } else {
    a.x -= (nx * push) / 2;
    a.y -= (ny * push) / 2;
    b.x += (nx * push) / 2;
    b.y += (ny * push) / 2;
  }
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel > 0) return true;
  const j = -(1 + restitution) * rel * (bFixed ? 1 : 0.5);
  a.vx -= j * nx;
  a.vy -= j * ny;
  if (!bFixed) {
    b.vx += j * nx;
    b.vy += j * ny;
  }
  return true;
}

/** Keeps a point inside a box, bouncing its velocity back (a pitch, an arena). Returns the sides hit. */
export function keepInside(
  p: { x: number; y: number; vx: number; vy: number },
  r: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
  bounce = 0.8,
): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
  let hx: -1 | 0 | 1 = 0;
  let hy: -1 | 0 | 1 = 0;
  if (p.x - r < left) {
    p.x = left + r;
    p.vx = Math.abs(p.vx) * bounce;
    hx = -1;
  } else if (p.x + r > right) {
    p.x = right - r;
    p.vx = -Math.abs(p.vx) * bounce;
    hx = 1;
  }
  if (p.y - r < top) {
    p.y = top + r;
    p.vy = Math.abs(p.vy) * bounce;
    hy = -1;
  } else if (p.y + r > bottom) {
    p.y = bottom - r;
    p.vy = -Math.abs(p.vy) * bounce;
    hy = 1;
  }
  return { x: hx, y: hy };
}

/** Slows a velocity by friction (tiles per second squared), never past zero. */
export function friction(v: number, amount: number, dt: number): number {
  if (v > 0) return Math.max(0, v - amount * dt);
  if (v < 0) return Math.min(0, v + amount * dt);
  return 0;
}

/** Things whose box overlaps a rectangle (centre and size). */
export function query<T extends { x: number; y: number; w?: number; h?: number }>(
  items: readonly T[],
  x: number,
  y: number,
  w: number,
  h: number,
): T[] {
  return items.filter((it) =>
    overlap({ x, y, w, h }, { x: it.x, y: it.y, w: it.w ?? 0, h: it.h ?? 0 }),
  );
}

/** The nearest item to a point, or undefined. */
export function nearest<T extends { x: number; y: number }>(
  items: readonly T[],
  x: number,
  y: number,
): T | undefined {
  let best: T | undefined;
  let bd = Infinity;
  for (const it of items) {
    const d = (it.x - x) ** 2 + (it.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = it;
    }
  }
  return best;
}
