/**
 * A map of where the player can get to, for the auto-test bot. It is engine-neutral and
 * built only from the recipe: the top faces of solid level objects are cut into standing
 * cells on a grid, cells joined by walking form areas, and areas are linked where the player
 * can jump or drop from one to another (from its part's speed and jump height). Moving
 * platforms are one area along their whole path.
 *
 * The margins are generous on purpose: the map only says a thing can't be reached when it
 * clearly can't, so a game is never failed for a jump that is merely hard.
 */
import type { Movement } from "../kit/define.ts";
import { DEG, type Vec3 } from "../math/vec3.ts";
import { PLAYER_HEIGHT, PLAYER_RADIUS } from "../parts/body.ts";
import type { ExpandedLevelObject } from "../recipe/expand.ts";

/** Highest step the player walks up without jumping, metres. */
export const STEP_HEIGHT = 0.45;
/** Most standing cells in a map; bigger levels get a coarser grid. */
const MAX_CELLS = 15000;
const MIN_CELL = 0.5;
const MAX_CELL = 4;
/** Extra horizontal reach and jump height allowed, so only clear failures count. */
const REACH_MARGIN = 1.25;
const HEIGHT_MARGIN = 1.15;
/** Furthest jump or drop the map looks for, metres. */
const MAX_LINK = 25;
const BUCKET = 8;
const BOUNDARY_BUCKET = 2;

interface Footprint {
  readonly id: string;
  /** The moving platform this is a sample of, if any. */
  readonly group: string | null;
  readonly cx: number;
  readonly cz: number;
  readonly hx: number;
  readonly hz: number;
  readonly cos: number;
  readonly sin: number;
  readonly bottom: number;
  readonly top: number;
  readonly ramp: boolean;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** A thing the bot may want to get to: a box it must touch. */
export interface ReachTarget {
  /** Centre of the box, metres. */
  readonly center: Vec3;
  readonly size: Vec3;
  /** Degrees around Y. */
  readonly yaw?: number;
}

export interface ReachMap {
  /** Grid spacing in metres. */
  readonly cellSize: number;
  readonly cells: number;
  readonly areas: number;
  /** The area the player stands in at these feet, or null when there is nothing under them. */
  areaAt(feet: Vec3): number | null;
  /** Every area the player can get to from `area`, including it. */
  reachableFrom(area: number): ReadonlySet<number>;
  /** Whether a player in one of `areas` can touch the target. */
  canTouch(target: ReachTarget, areas: ReadonlySet<number>): boolean;
  /** How far (straight line, metres) the nearest cell in `areas` is from the target. */
  distanceTo(target: ReachTarget, areas: ReadonlySet<number>): number;
  /** Whether the player can fall off the edge of an area into nothing (and so lose a life). */
  hasOpenEdge(area: number): boolean;
  /** A point in the middle of an area, for messages. */
  pointIn(area: number): Vec3;
}

function footprint(obj: ExpandedLevelObject, at: Vec3, group: string | null): Footprint {
  const [sx, sy, sz] = obj.size;
  const yaw = obj.rotation[1] * DEG;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const hx = sx / 2;
  const hz = sz / 2;
  const height = obj.shape === "plane" ? 0.02 : sy;
  // Axis-aligned bounds of the turned rectangle.
  const ex = Math.abs(hx * cos) + Math.abs(hz * sin);
  const ez = Math.abs(hx * sin) + Math.abs(hz * cos);
  return {
    id: obj.id,
    group,
    cx: at[0],
    cz: at[2],
    hx,
    hz,
    cos,
    sin,
    bottom: at[1] - height / 2,
    top: at[1] + height / 2,
    ramp: obj.shape === "ramp",
    minX: at[0] - ex,
    maxX: at[0] + ex,
    minZ: at[2] - ez,
    maxZ: at[2] + ez,
  };
}

/** Local coordinates in the footprint's own frame (same turn as pointInBox). */
function local(f: Footprint, x: number, z: number): [number, number] {
  const dx = x - f.cx;
  const dz = z - f.cz;
  return [dx * f.cos - dz * f.sin, dx * f.sin + dz * f.cos];
}

function contains(f: Footprint, x: number, z: number, grow = 0): boolean {
  const [lx, lz] = local(f, x, z);
  return Math.abs(lx) <= f.hx + grow && Math.abs(lz) <= f.hz + grow;
}

/** Height of the top face at a point; a ramp rises toward its own +Z. */
function topAt(f: Footprint, x: number, z: number): number {
  if (!f.ramp) return f.top;
  const lz = local(f, x, z)[1];
  const t = Math.min(1, Math.max(0, lz / (2 * f.hz) + 0.5));
  return f.bottom + (f.top - f.bottom) * t;
}

/** Whether the segment between two points crosses the footprint (Liang–Barsky in its frame). */
function crosses(f: Footprint, ax: number, az: number, bx: number, bz: number): boolean {
  const [x0, z0] = local(f, ax, az);
  const [x1, z1] = local(f, bx, bz);
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dz = z1 - z0;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, x0 + f.hx) && clip(dx, f.hx - x0) && clip(-dz, z0 + f.hz) && clip(dz, f.hz - z0);
}

/** Points along a path, at most `spacing` apart and at most `max` of them. */
function samplePath(path: readonly Vec3[], spacing: number, max: number): Vec3[] {
  const out: Vec3[] = [path[0]!];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / spacing));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  if (out.length <= max) return out;
  return Array.from(
    { length: max },
    (_, i) => out[Math.round((i * (out.length - 1)) / (max - 1))]!,
  );
}

class Buckets<T> {
  private readonly map = new Map<number, T[]>();
  private readonly size: number;
  constructor(size: number) {
    this.size = size;
  }
  private key(i: number, j: number): number {
    return (i + 50000) * 100000 + (j + 50000);
  }
  add(minX: number, maxX: number, minZ: number, maxZ: number, item: T): void {
    for (let i = Math.floor(minX / this.size); i <= Math.floor(maxX / this.size); i++)
      for (let j = Math.floor(minZ / this.size); j <= Math.floor(maxZ / this.size); j++) {
        const k = this.key(i, j);
        const list = this.map.get(k);
        if (list) list.push(item);
        else this.map.set(k, [item]);
      }
  }
  query(minX: number, maxX: number, minZ: number, maxZ: number, visit: (item: T) => void): void {
    for (let i = Math.floor(minX / this.size); i <= Math.floor(maxX / this.size); i++)
      for (let j = Math.floor(minZ / this.size); j <= Math.floor(maxZ / this.size); j++)
        this.map.get(this.key(i, j))?.forEach(visit);
  }
}

/** Horizontal distance a jump (or drop) covers when it ends `dy` metres higher. */
export function jumpReach(dy: number, movement: Movement, gravity: number): number {
  const v0 = Math.sqrt(2 * gravity * movement.jumpHeight);
  const t = (v0 + Math.sqrt(Math.max(v0 * v0 - 2 * gravity * dy, 0))) / gravity;
  return movement.speed * t;
}

/**
 * Build the map from the solid level objects that are there (moving ones are sampled along
 * their path).
 */
export function buildReachMap(
  solids: readonly ExpandedLevelObject[],
  movement: Movement,
  gravity: number,
  /** Ids that can be stood on but may go away, so they never count as walls or ceilings. */
  passable: ReadonlySet<string> = new Set(),
): ReachMap {
  const footprints: Footprint[] = [];
  for (const obj of solids) {
    if (obj.motion) {
      for (const p of samplePath(obj.motion.path, 1, 24))
        footprints.push(footprint(obj, p, obj.id));
    } else {
      footprints.push(footprint(obj, obj.position, null));
    }
  }
  const area = footprints.reduce((n, f) => n + 4 * f.hx * f.hz, 0);
  const s = Math.min(MAX_CELL, Math.max(MIN_CELL, Math.sqrt(area / MAX_CELLS)));
  const jump = movement.jumpHeight;

  // Static footprints, bucketed, for head room and walls. Moving ones never block.
  const fixed = new Buckets<Footprint>(BUCKET);
  for (const f of footprints)
    if (!f.group && !passable.has(f.id)) fixed.add(f.minX, f.maxX, f.minZ, f.maxZ, f);

  // Cells: x, z, top, footprint index, and a grid key for neighbour lookups.
  const cx: number[] = [];
  const cz: number[] = [];
  const ctop: number[] = [];
  const cfp: number[] = [];
  const gi: number[] = [];
  const gj: number[] = [];
  const grid = new Map<number, number[]>();
  const gkey = (i: number, j: number) => (i + 50000) * 100000 + (j + 50000);

  const headroom = (f: Footprint, x: number, z: number, top: number): boolean => {
    let clear = true;
    fixed.query(x, x, z, z, (o) => {
      if (!clear || o === f || !contains(o, x, z)) return;
      if (o.bottom < top + PLAYER_HEIGHT * 0.9 && topAt(o, x, z) > top + 0.05) clear = false;
    });
    return clear;
  };
  const addCell = (fi: number, x: number, z: number) => {
    const f = footprints[fi]!;
    const top = topAt(f, x, z);
    if (!headroom(f, x, z, top)) return;
    const i = Math.round(x / s);
    const j = Math.round(z / s);
    const index = cx.length;
    cx.push(x);
    cz.push(z);
    ctop.push(top);
    cfp.push(fi);
    gi.push(i);
    gj.push(j);
    const k = gkey(i, j);
    const list = grid.get(k);
    if (list) list.push(index);
    else grid.set(k, [index]);
  };
  footprints.forEach((f, fi) => {
    const before = cx.length;
    for (let i = Math.ceil(f.minX / s); i <= Math.floor(f.maxX / s); i++)
      for (let j = Math.ceil(f.minZ / s); j <= Math.floor(f.maxZ / s); j++)
        if (contains(f, i * s, j * s)) addCell(fi, i * s, j * s);
    // Small platforms that fall between grid points still get one cell.
    if (cx.length === before) addCell(fi, f.cx, f.cz);
  });

  const near = (x: number, z: number, radius: number, visit: (c: number) => void) => {
    const n = Math.ceil(radius / s);
    const i0 = Math.round(x / s);
    const j0 = Math.round(z / s);
    for (let i = i0 - n; i <= i0 + n; i++)
      for (let j = j0 - n; j <= j0 + n; j++) grid.get(gkey(i, j))?.forEach(visit);
  };

  // Walls: static footprints between two points that the player can't get over.
  const blocked = (a: number, b: number, clearance: number): boolean => {
    const ax = cx[a]!;
    const az = cz[a]!;
    const bx = cx[b]!;
    const bz = cz[b]!;
    const low = Math.max(ctop[a]!, ctop[b]!);
    const fa = footprints[cfp[a]!];
    const fb = footprints[cfp[b]!];
    let hit = false;
    fixed.query(Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), (o) => {
      if (hit || o === fa || o === fb) return;
      if (o.top <= low + clearance || o.bottom >= low + PLAYER_HEIGHT) return;
      if (crosses(o, ax, az, bx, bz)) hit = true;
    });
    return hit;
  };

  // Areas: cells joined by walking (union-find), and moving platforms as one area each.
  const parent = cx.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  const walkRadius = s * 1.5 + 0.01;
  for (let c = 0; c < cx.length; c++) {
    near(cx[c]!, cz[c]!, walkRadius, (o) => {
      if (o <= c) return;
      if (Math.hypot(cx[o]! - cx[c]!, cz[o]! - cz[c]!) > walkRadius) return;
      if (Math.abs(ctop[o]! - ctop[c]!) > STEP_HEIGHT) return;
      if (!blocked(c, o, STEP_HEIGHT)) union(c, o);
    });
  }
  const groupFirst = new Map<string, number>();
  for (let c = 0; c < cx.length; c++) {
    const g = footprints[cfp[c]!]!.group;
    if (!g) continue;
    const first = groupFirst.get(g);
    if (first === undefined) groupFirst.set(g, c);
    else union(first, c);
  }
  const areaOf: number[] = [];
  const roots = new Map<number, number>();
  for (let c = 0; c < cx.length; c++) {
    const r = find(c);
    let a = roots.get(r);
    if (a === undefined) {
      a = roots.size;
      roots.set(r, a);
    }
    areaOf.push(a);
  }
  const areaCount = roots.size;

  // Boundary cells (some grid neighbour isn't in the same area), and open edges into nothing.
  const DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const;
  const openEdge = new Array<boolean>(areaCount).fill(false);
  const boundary: number[] = [];
  const boundaryBuckets = new Buckets<number>(BOUNDARY_BUCKET);
  for (let c = 0; c < cx.length; c++) {
    let edge = false;
    for (const [di, dj] of DIRS) {
      const list = grid.get(gkey(gi[c]! + di, gj[c]! + dj));
      const same = list?.some(
        (o) => areaOf[o] === areaOf[c] && Math.abs(ctop[o]! - ctop[c]!) <= STEP_HEIGHT,
      );
      if (same) continue;
      edge = true;
      if (!openEdge[areaOf[c]!]) {
        const x = cx[c]! + di * s;
        const z = cz[c]! + dj * s;
        // Something there (a floor below, or a wall) means the player doesn't fall out.
        let something = false;
        fixed.query(x, x, z, z, (o) => {
          if (!something && contains(o, x, z) && o.bottom < ctop[c]! + PLAYER_HEIGHT)
            something = true;
        });
        if (!something) openEdge[areaOf[c]!] = true;
      }
    }
    if (edge) {
      boundary.push(c);
      boundaryBuckets.add(cx[c]!, cx[c]!, cz[c]!, cz[c]!, c);
    }
  }

  // Links between areas: jumps and drops between boundary cells, and short hops between any
  // cells next to a boundary (stacked platforms, dropping onto a floor below).
  const links = Array.from({ length: areaCount }, () => new Set<number>());
  const minTop = Math.min(...ctop);
  const canGo = (a: number, b: number): boolean => {
    const dy = ctop[b]! - ctop[a]!;
    if (dy > jump * HEIGHT_MARGIN + STEP_HEIGHT) return false;
    const d = Math.hypot(cx[b]! - cx[a]!, cz[b]! - cz[a]!);
    const reach =
      jumpReach(Math.min(dy, jump), movement, gravity) * REACH_MARGIN +
      2 * PLAYER_RADIUS +
      s * 0.75;
    if (d > reach) return false;
    return !blocked(a, b, Math.max(jump * 0.9, STEP_HEIGHT));
  };
  const tryLink = (a: number, b: number) => {
    const A = areaOf[a]!;
    const B = areaOf[b]!;
    if (A === B || links[A]!.has(B)) return;
    if (canGo(a, b)) links[A]!.add(B);
  };
  for (const a of boundary) {
    const r = Math.min(
      MAX_LINK,
      jumpReach(Math.max(minTop - ctop[a]!, -60), movement, gravity) * REACH_MARGIN + 2 * s,
    );
    boundaryBuckets.query(cx[a]! - r, cx[a]! + r, cz[a]! - r, cz[a]! + r, (b) => tryLink(a, b));
    near(cx[a]!, cz[a]!, s * 2, (o) => {
      tryLink(a, o);
      tryLink(o, a);
    });
  }

  const reachCache = new Map<number, Set<number>>();
  const reachableFrom = (start: number): ReadonlySet<number> => {
    const cached = reachCache.get(start);
    if (cached) return cached;
    const seen = new Set<number>([start]);
    const queue = [start];
    while (queue.length > 0)
      for (const n of links[queue.shift()!]!) {
        if (seen.has(n)) continue;
        seen.add(n);
        queue.push(n);
      }
    reachCache.set(start, seen);
    return seen;
  };

  /** Cells (in `areas`) within the target's reach, horizontally and vertically. */
  const touching = (t: ReachTarget, areas: ReadonlySet<number>, visit: (c: number) => boolean) => {
    const zone: Footprint = footprint(
      {
        id: "target",
        size: t.size,
        rotation: [0, t.yaw ?? 0, 0],
        shape: "box",
      } as unknown as ExpandedLevelObject,
      t.center,
      null,
    );
    const reach = PLAYER_RADIUS + s * 0.75 + 0.3;
    const lowY = zone.bottom - 0.3;
    const highY = zone.top + 0.3;
    const radius = Math.max(zone.maxX - zone.cx, zone.maxZ - zone.cz) + reach;
    let done = false;
    near(t.center[0], t.center[2], radius, (c) => {
      if (done || !areas.has(areaOf[c]!)) return;
      if (!contains(zone, cx[c]!, cz[c]!, reach)) return;
      const bodyLow = ctop[c]!;
      const bodyHigh = ctop[c]! + PLAYER_HEIGHT + jump * HEIGHT_MARGIN;
      if (bodyHigh < lowY || bodyLow > highY) return;
      done = visit(c);
    });
  };

  return {
    cellSize: s,
    cells: cx.length,
    areas: areaCount,
    areaAt(feet) {
      let best: number | null = null;
      near(feet[0], feet[2], s * 1.5, (c) => {
        if (Math.hypot(cx[c]! - feet[0], cz[c]! - feet[2]) > s * 1.5 + PLAYER_RADIUS) return;
        if (ctop[c]! > feet[1] + STEP_HEIGHT) return;
        if (best === null || ctop[c]! > ctop[best]!) best = c;
      });
      return best === null ? null : areaOf[best]!;
    },
    reachableFrom,
    canTouch(target, areas) {
      let found = false;
      touching(target, areas, () => (found = true));
      return found;
    },
    distanceTo(target, areas) {
      let best = Infinity;
      for (let c = 0; c < cx.length; c++) {
        if (!areas.has(areaOf[c]!)) continue;
        const d = Math.hypot(
          cx[c]! - target.center[0],
          ctop[c]! - target.center[1],
          cz[c]! - target.center[2],
        );
        if (d < best) best = d;
      }
      return best;
    },
    hasOpenEdge: (a) => openEdge[a] ?? false,
    pointIn(a) {
      let sx = 0;
      let sz = 0;
      let top = -Infinity;
      let n = 0;
      for (let c = 0; c < cx.length; c++)
        if (areaOf[c] === a) {
          sx += cx[c]!;
          sz += cz[c]!;
          top = Math.max(top, ctop[c]!);
          n++;
        }
      return n ? [sx / n, top, sz / n] : [0, 0, 0];
    },
  };
}
