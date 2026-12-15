/**
 * 3D bodies and collision as plain data (session 14b). The world is a list of boxes (centre and
 * size, the same list the level draws), some of them ramps, plus an optional flat ground. A
 * walker is an upright box with its feet at y that slides along walls and climbs low steps; a
 * ball rolls, falls and bounces. Fast bodies move in small sub-steps, so they never pass through
 * a wall. Y is up, x to the right (east), z away (north), metres.
 */

/** A solid box: its centre and size. The blocks a level draws can be used as they are. */
export interface Solid {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
  readonly d: number;
  /** A ramp: its top slopes from the bottom of the box up to its full height on this side. */
  readonly ramp?: "east" | "west" | "north" | "south";
  /** A moving platform's speed: whatever stands on it is carried along. */
  readonly vx?: number;
  readonly vy?: number;
  readonly vz?: number;
}

export interface Body3D {
  x: number;
  /** The feet of a walker; the centre of a ball. */
  y: number;
  z: number;
  /** Half the width of a walker; the radius of a ball. */
  r: number;
  /** A walker's height (0 for a ball). */
  h: number;
  vx: number;
  vy: number;
  vz: number;
  /** Set by the move: standing on something, against a wall, and which solid is underfoot (-1 none or the ground). */
  ground: boolean;
  wall: boolean;
  on: number;
  /** A ball's facing and up directions, turned as it rolls (hand them to `d.object`). */
  f: [number, number, number];
  u: [number, number, number];
}

const make = (x: number, y: number, z: number, r: number, h: number): Body3D => ({
  x,
  y,
  z,
  r,
  h,
  vx: 0,
  vy: 0,
  vz: 0,
  ground: false,
  wall: false,
  on: -1,
  f: [0, 0, 1],
  u: [0, 1, 0],
});

/** Someone on foot: `r` half as wide as they are, `h` tall, feet at y. */
export const walker = (x: number, y: number, z: number, r = 0.4, h = 1.7): Body3D =>
  make(x, y, z, r, h);
/** A ball with its centre at y. */
export const ball = (x: number, y: number, z: number, r = 0.5): Body3D => make(x, y, z, r, 0);

export interface Move3DOptions {
  /** Metres per second squared, downwards (default 20). */
  readonly gravity?: number;
  /** The height of an endless flat floor, or null for none (default null). */
  readonly floor?: number | null;
  /** The highest step a walker climbs without jumping (default 0.35). */
  readonly step?: number;
  /** 0 (stops dead) to 1 (full bounce) for a ball (default 0.3). */
  readonly bounce?: number;
  /** How much speed a rolling ball loses a second, 0 to 1 (default 0.3). */
  readonly drag?: number;
  /** The fastest anything falls (default 40). */
  readonly maxFall?: number;
}

/** The height of a solid's top at x, z (a ramp's slope, else its flat top). */
export function topAt(s: Solid, x: number, z: number): number {
  const top = s.y + s.h / 2;
  if (!s.ramp) return top;
  const along =
    s.ramp === "east"
      ? (x - s.x) / s.w + 0.5
      : s.ramp === "west"
        ? 0.5 - (x - s.x) / s.w
        : s.ramp === "north"
          ? (z - s.z) / s.d + 0.5
          : 0.5 - (z - s.z) / s.d;
  return s.y - s.h / 2 + s.h * Math.max(0, Math.min(1, along));
}

/** The highest surface at or below `y` at x, z: its height, or null over nothing. */
export function surfaceBelow(
  solids: readonly Solid[],
  x: number,
  y: number,
  z: number,
  floor: number | null = null,
): number | null {
  let best = floor !== null && floor <= y ? floor : null;
  for (const s of solids) {
    if (Math.abs(x - s.x) * 2 > s.w || Math.abs(z - s.z) * 2 > s.d) continue;
    const top = topAt(s, x, z);
    if (top <= y + 1e-6 && (best === null || top > best)) best = top;
  }
  return best;
}

function carry(b: Body3D, solids: readonly Solid[], dt: number): void {
  const s = b.ground && b.on >= 0 ? solids[b.on] : undefined;
  if (!s) return;
  b.x += (s.vx ?? 0) * dt;
  b.y += (s.vy ?? 0) * dt;
  b.z += (s.vz ?? 0) * dt;
}

const hits = (b: Body3D, s: Solid): boolean =>
  Math.abs(b.x - s.x) < b.r + s.w / 2 - 1e-6 &&
  Math.abs(b.z - s.z) < b.r + s.d / 2 - 1e-6 &&
  b.y < s.y + s.h / 2 - 1e-6 &&
  b.y + b.h > s.y - s.h / 2 + 1e-6;

/** What a walker stands on over a solid: the highest the solid's top is under its feet. */
const footing = (b: Body3D, s: Solid): number =>
  s.ramp
    ? topAt(
        s,
        Math.max(s.x - s.w / 2, Math.min(s.x + s.w / 2, b.x)),
        Math.max(s.z - s.d / 2, Math.min(s.z + s.d / 2, b.z)),
      )
    : s.y + s.h / 2;

/** Moves a walker by its velocity for `dt` seconds: it slides along walls, climbs low steps and ramps, and lands. */
export function moveWalker(
  b: Body3D,
  solids: readonly Solid[],
  dt: number,
  o: Move3DOptions = {},
): void {
  const stepUp = o.step ?? 0.35;
  const floor = o.floor ?? null;
  carry(b, solids, dt);
  const stood = b.ground;
  b.vy = Math.max(b.vy - (o.gravity ?? 20) * dt, -(o.maxFall ?? 40));
  b.ground = b.wall = false;
  b.on = -1;
  const longest = Math.max(Math.abs(b.vx), Math.abs(b.vy), Math.abs(b.vz)) * dt;
  const n = Math.max(1, Math.min(32, Math.ceil(longest / Math.max(0.1, b.r * 0.7))));
  const st = dt / n;
  const near = solids
    .map((s, i) => ({ s, i }))
    .filter(
      ({ s }) =>
        Math.abs(b.x - s.x) < s.w / 2 + b.r + longest + 0.1 &&
        Math.abs(b.z - s.z) < s.d / 2 + b.r + longest + 0.1,
    );
  const side = (axis: "x" | "z", v: number): void => {
    if (v === 0) return;
    b[axis] += v * st;
    for (const { s } of near) {
      if (!hits(b, s)) continue;
      const top = footing(b, s);
      if (b.y >= top - 1e-6) continue; // over the low part of a ramp
      if (b.vy <= 0 && top - b.y <= stepUp && clear(top)) {
        b.y = top;
        continue;
      }
      const half = (axis === "x" ? s.w : s.d) / 2 + b.r;
      b[axis] = v > 0 ? s[axis] - half : s[axis] + half;
      if (axis === "x") b.vx = 0;
      else b.vz = 0;
      b.wall = true;
    }
  };
  const clear = (y: number): boolean => {
    const was = b.y;
    b.y = y;
    const free = near.every(({ s }) => !hits(b, s) || b.y >= footing(b, s) - 1e-6);
    b.y = was;
    return free;
  };
  for (let k = 0; k < n; k++) {
    side("x", b.vx);
    side("z", b.vz);
    const before = b.y;
    b.y += b.vy * st;
    for (const { s, i } of near) {
      if (!hits(b, s)) continue;
      const top = footing(b, s);
      if (b.vy <= 0) {
        if (b.y <= top && before >= top - stepUp - 0.02) {
          b.y = top;
          b.vy = 0;
          b.ground = true;
          b.on = i;
        }
      } else if (before + b.h <= s.y - s.h / 2 + 0.02) {
        b.y = s.y - s.h / 2 - b.h;
        b.vy = 0;
      }
    }
    if (floor !== null && b.y <= floor) {
      b.y = floor;
      b.vy = Math.max(0, b.vy);
      b.ground = true;
      b.on = -1;
    }
  }
  // walking down a ramp or a low step keeps the feet on it rather than hopping
  if (stood && !b.ground && b.vy <= 0) {
    let under = b.y - stepUp - 1e-6;
    for (const { s, i } of near) {
      if (Math.abs(b.x - s.x) * 2 >= s.w + b.r * 2 || Math.abs(b.z - s.z) * 2 >= s.d + b.r * 2)
        continue;
      const top = footing(b, s);
      if (top > b.y || top <= under) continue;
      under = top;
      b.ground = true;
      b.on = i;
    }
    if (b.ground) {
      b.y = under;
      b.vy = 0;
    }
  }
}

/** The closest point of a solid to a ball's centre, and which way out is. */
function contact(
  b: Body3D,
  s: Solid,
): { nx: number; ny: number; nz: number; depth: number } | null {
  const hw = s.w / 2;
  const hh = s.h / 2;
  const hd = s.d / 2;
  const lx = b.x - s.x;
  const ly = b.y - s.y;
  const lz = b.z - s.z;
  if (Math.abs(lx) >= hw + b.r || Math.abs(ly) >= hh + b.r || Math.abs(lz) >= hd + b.r) return null;
  if (s.ramp) {
    const alongX = s.ramp === "east" || s.ramp === "west";
    const len = Math.hypot(s.h, alongX ? s.w : s.d);
    const up = (alongX ? s.w : s.d) / len;
    const back = -s.h / len;
    const dir = s.ramp === "east" || s.ramp === "north" ? 1 : -1;
    const nx = alongX ? back * dir : 0;
    const nz = alongX ? 0 : back * dir;
    const dist = lx * nx + ly * up + lz * nz; // the slope passes through the box's centre
    if (dist >= b.r) return null;
    const inside = Math.abs(lx) <= hw && Math.abs(lz) <= hd;
    if (inside && dist > -Math.max(0.6, b.r * 1.5)) return { nx, ny: up, nz, depth: b.r - dist };
    if (inside) return null;
    // beside the ramp: its wall is only as high as the slope is there
    const cx = Math.max(-hw, Math.min(hw, lx));
    const cz = Math.max(-hd, Math.min(hd, lz));
    const top = topAt(s, s.x + cx, s.z + cz) - s.y;
    const cy = Math.max(-hh, Math.min(top, ly));
    return away(lx - cx, ly - cy, lz - cz, b.r);
  }
  const cx = Math.max(-hw, Math.min(hw, lx));
  const cy = Math.max(-hh, Math.min(hh, ly));
  const cz = Math.max(-hd, Math.min(hd, lz));
  const out = away(lx - cx, ly - cy, lz - cz, b.r);
  if (out || lx !== cx || ly !== cy || lz !== cz) return out;
  // the centre is inside the box: out by the nearest face
  const px = hw - Math.abs(lx);
  const py = hh - Math.abs(ly);
  const pz = hd - Math.abs(lz);
  if (py <= px && py <= pz) return { nx: 0, ny: ly < 0 ? -1 : 1, nz: 0, depth: py + b.r };
  if (px <= pz) return { nx: lx < 0 ? -1 : 1, ny: 0, nz: 0, depth: px + b.r };
  return { nx: 0, ny: 0, nz: lz < 0 ? -1 : 1, depth: pz + b.r };
}

function away(
  x: number,
  y: number,
  z: number,
  r: number,
): { nx: number; ny: number; nz: number; depth: number } | null {
  const d = Math.hypot(x, y, z);
  if (d >= r || d === 0) return null;
  return { nx: x / d, ny: y / d, nz: z / d, depth: r - d };
}

/** Moves a ball for `dt` seconds: it rolls down ramps, bounces off walls and turns as it goes. Push it by changing its velocity. */
export function moveBall(
  b: Body3D,
  solids: readonly Solid[],
  dt: number,
  o: Move3DOptions = {},
): void {
  const floor = o.floor ?? null;
  const bounce = o.bounce ?? 0.3;
  carry(b, solids, dt);
  const keep = Math.max(0, 1 - (o.drag ?? 0.3) * dt);
  if (b.ground) {
    b.vx *= keep;
    b.vz *= keep;
  }
  b.vy = Math.max(b.vy - (o.gravity ?? 20) * dt, -(o.maxFall ?? 40));
  b.ground = b.wall = false;
  b.on = -1;
  const fromX = b.x;
  const fromZ = b.z;
  const longest = Math.hypot(b.vx, b.vy, b.vz) * dt;
  const n = Math.max(1, Math.min(32, Math.ceil(longest / (b.r * 0.5))));
  const st = dt / n;
  for (let k = 0; k < n; k++) {
    b.x += b.vx * st;
    b.y += b.vy * st;
    b.z += b.vz * st;
    for (let i = 0; i < solids.length; i++) {
      const c = contact(b, solids[i]!);
      if (!c) continue;
      // rolling across the join of two flat blocks must not catch on the hidden edge between them
      if (c.ny > 0 && c.ny < 0.999 && !solids[i]!.ramp && b.ground && c.depth < 0.06) {
        b.y += c.depth * c.ny;
        continue;
      }
      push(b, c, bounce);
      if (c.ny > 0.5) {
        b.ground = true;
        b.on = i;
      } else if (Math.abs(c.ny) < 0.5) b.wall = true;
    }
    if (floor !== null && b.y - b.r < floor) {
      push(b, { nx: 0, ny: 1, nz: 0, depth: floor - (b.y - b.r) }, bounce);
      b.ground = true;
    }
  }
  turn(b, b.x - fromX, b.z - fromZ);
}

function push(
  b: Body3D,
  c: { nx: number; ny: number; nz: number; depth: number },
  bounce: number,
): void {
  b.x += c.nx * c.depth;
  b.y += c.ny * c.depth;
  b.z += c.nz * c.depth;
  const into = b.vx * c.nx + b.vy * c.ny + b.vz * c.nz;
  if (into >= 0) return;
  // a soft touch settles; a hard one bounces
  const j = -into * (1 + (into < -1.5 ? bounce : 0));
  b.vx += c.nx * j;
  b.vy += c.ny * j;
  b.vz += c.nz * j;
}

/** Turns a ball's facing and up as if it rolled dx, dz over the ground. */
function turn(b: Body3D, dx: number, dz: number): void {
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return;
  const a = d / b.r;
  // the axle is level and across the way it goes
  const ax = dz / d;
  const az = -dx / d;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const spin = (v: [number, number, number]): [number, number, number] => {
    const along = (ax * v[0] + az * v[2]) * (1 - c);
    return [
      v[0] * c - az * v[1] * s + ax * along,
      v[1] * c + (az * v[0] - ax * v[2]) * s,
      v[2] * c + ax * v[1] * s + az * along,
    ];
  };
  const f = spin(b.f);
  const u = spin(b.u);
  // kept at right angles and of length one, however long it rolls
  const fl = Math.hypot(...f) || 1;
  const nf: [number, number, number] = [f[0] / fl, f[1] / fl, f[2] / fl];
  const dot = nf[0] * u[0] + nf[1] * u[1] + nf[2] * u[2];
  const w: [number, number, number] = [u[0] - nf[0] * dot, u[1] - nf[1] * dot, u[2] - nf[2] * dot];
  const ul = Math.hypot(...w) || 1;
  b.f = nf;
  b.u = [w[0] / ul, w[1] / ul, w[2] / ul];
}

export interface RayHit {
  /** Metres along the ray. */
  t: number;
  x: number;
  y: number;
  z: number;
  /** Which solid was hit. */
  index: number;
}

/** The first solid along a ray within `max` metres (a ramp counts as its whole box), or null. */
export function raycast(
  solids: readonly Solid[],
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  max = 100,
): RayHit | null {
  const len = Math.hypot(dx, dy, dz);
  if (len === 0) return null;
  const o = [x, y, z];
  const v = [dx / len, dy / len, dz / len];
  let best = max;
  let index = -1;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i]!;
    const c = [s.x, s.y, s.z];
    const half = [s.w / 2, s.h / 2, s.d / 2];
    let near = 0;
    let far = best;
    for (let a = 0; a < 3 && near <= far; a++) {
      const lo = c[a]! - half[a]! - o[a]!;
      const hi = c[a]! + half[a]! - o[a]!;
      if (Math.abs(v[a]!) < 1e-9) {
        if (lo > 0 || hi < 0) near = Infinity;
        continue;
      }
      const t1 = lo / v[a]!;
      const t2 = hi / v[a]!;
      near = Math.max(near, Math.min(t1, t2));
      far = Math.min(far, Math.max(t1, t2));
    }
    if (near <= far && near < best) {
      best = near;
      index = i;
    }
  }
  if (index < 0) return null;
  return { t: best, x: x + v[0]! * best, y: y + v[1]! * best, z: z + v[2]! * best, index };
}

/** True when nothing solid stands between two points. */
export function canSee(
  solids: readonly Solid[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): boolean {
  const d = Math.hypot(bx - ax, by - ay, bz - az);
  return d === 0 || raycast(solids, ax, ay, az, bx - ax, by - ay, bz - az, d - 1e-3) === null;
}

/** Two bodies (walkers or balls) touch, seen from above and with their heights overlapping. */
export function touching3d(a: Body3D, b: Body3D): boolean {
  const [a0, a1] = a.h ? [a.y, a.y + a.h] : [a.y - a.r, a.y + a.r];
  const [b0, b1] = b.h ? [b.y, b.y + b.h] : [b.y - b.r, b.y + b.r];
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < (a.r + b.r) ** 2 && a0 < b1 && b0 < a1;
}

export interface WallOptions {
  /** Metres along one cell (default 2). */
  readonly cell?: number;
  /** How high the walls are (default 2.5) and what they stand on (default 0). */
  readonly height?: number;
  readonly base?: number;
  readonly surface?: string;
  readonly tint?: string;
}

type WallBlock = Solid & { readonly surface?: string; readonly tint?: string };

/**
 * Walls from the rows of a map (a maze): every cell with `letter` becomes part of a box, joined
 * along its row so a long wall is one block. Row 0 is the far (north) edge and the map is
 * centred on the origin; `cellCentre` says where a cell is.
 */
export function wallsFromRows(
  rows: readonly string[],
  letter: string,
  o: WallOptions = {},
): WallBlock[] {
  const cell = o.cell ?? 2;
  const height = o.height ?? 2.5;
  const out: WallBlock[] = [];
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] !== letter) continue;
      let n = 1;
      while (row[i + n] === letter) n++;
      const a = cellCentre(rows, i, j, cell);
      out.push({
        x: a.x + ((n - 1) * cell) / 2,
        y: (o.base ?? 0) + height / 2,
        z: a.z,
        w: n * cell,
        h: height,
        d: cell,
        ...(o.surface ? { surface: o.surface } : {}),
        ...(o.tint ? { tint: o.tint } : {}),
      });
      i += n - 1;
    }
  });
  return out;
}

/** The middle of a map cell in the world (column i, row j; row 0 is the far edge). */
export function cellCentre(
  rows: readonly string[],
  i: number,
  j: number,
  cell = 2,
): { x: number; z: number } {
  const w = rows[0]?.length ?? 0;
  return { x: (i - (w - 1) / 2) * cell, z: ((rows.length - 1) / 2 - j) * cell };
}

/** Which map cell a place in the world is in. */
export function cellAt(
  rows: readonly string[],
  x: number,
  z: number,
  cell = 2,
): { i: number; j: number } {
  const w = rows[0]?.length ?? 0;
  return { i: Math.round(x / cell + (w - 1) / 2), j: Math.round((rows.length - 1) / 2 - z / cell) };
}
