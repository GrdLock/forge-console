/**
 * The ground under the craft: the stage's grid, the scroll that carries the view up it, the
 * walls that block the craft, and moving terrain (movers) that drifts on its own path and may
 * carry enemies. The view's top row (`top`) falls from the bottom of the stage to 0; the
 * playfield is 24 tiles wide, centred on the stage, and the camera swings a little with the craft.
 */
import { FIELD, type MoverSpec } from "./data.ts";
import type { Stage } from "./parse.ts";
import { isWall } from "./tiles.ts";

/** A box in playfield tiles. */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface MoverState {
  readonly spec: MoverSpec;
  /** Where its centre is now, world tiles. */
  x: number;
  y: number;
  /** Seconds since it set off (it waits for its row). */
  t: number;
  active: boolean;
}

/** Where a path is at share `u` of its length (0 to 1), world tiles. */
function along(
  path: readonly (readonly [number, number])[],
  u: number,
  loop: boolean,
): [number, number] {
  if (path.length === 1) return [path[0]![0], path[0]![1]];
  const pts = loop ? [...path, path[0]!] : path;
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    lens.push(l);
    total += l;
  }
  let d = u * total;
  let i = 0;
  while (i < lens.length - 1 && d > lens[i]!) d -= lens[i++]!;
  const k = lens[i]! > 0 ? Math.min(1, d / lens[i]!) : 0;
  const a = pts[i]!;
  const b = pts[i + 1]!;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

/** A mover's centre `t` seconds after it set off. */
export function moverAt(spec: MoverSpec, t: number): [number, number] {
  const cyc = (((t / spec.period) % 1) + 1) % 1;
  const u = spec.loop ? cyc : cyc < 0.5 ? cyc * 2 : 2 - cyc * 2;
  // eased at the ends of a there-and-back path, so a floe slows before it turns
  const e = spec.loop ? u : u * u * (3 - 2 * u);
  return along(spec.path, e, spec.loop);
}

export class Terrain {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  /** World column of the playfield's left edge when centred. */
  readonly offX: number;
  /** The view's top row (world), falling towards 0 as the stage scrolls. */
  top: number;
  /** How far the camera has swung (tiles, about -2 to 2). */
  swing = 0;
  readonly movers: MoverState[];
  /** Edits to tiles this step (a wall knocked out), for the page. */
  readonly edits: { x: number; y: number; code: number }[] = [];
  private readonly speeds: readonly { row: number; tps: number }[];
  private readonly baseSpeed: number;

  constructor(stage: Stage, baseSpeed: number, startTop?: number) {
    this.width = stage.width;
    this.height = stage.height;
    this.tiles = stage.tiles.slice();
    this.offX = (stage.width - FIELD.width) / 2;
    this.top = startTop ?? stage.height - FIELD.height;
    this.speeds = stage.spec.speed;
    this.baseSpeed = baseSpeed;
    this.movers = stage.spec.movers.map((spec) => {
      const [x, y] = moverAt(spec, 0);
      return { spec, x, y, t: 0, active: spec.row === undefined };
    });
  }

  code(wx: number, wy: number): number {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.tiles[y * this.width + x]!;
  }

  /** A wall at a world point (outside the stage's sides is a wall too). */
  wallAt(wx: number, wy: number): boolean {
    if (wx < 0 || wx >= this.width) return true;
    return isWall(this.code(wx, wy));
  }

  /** The scroll speed where the view is now, tiles a second: the last speed key the view rose past. */
  speed(): number {
    let best = Infinity;
    let v = this.baseSpeed;
    for (const s of this.speeds)
      if (s.row >= this.top && s.row < best) {
        best = s.row;
        v = s.tps;
      }
    return v;
  }

  /** Playfield x of the visible edges (the camera may swing). */
  get left(): number {
    return this.swing;
  }
  get right(): number {
    return this.swing + FIELD.width;
  }
  /** How far the camera can swing each way. */
  get room(): number {
    return Math.max(0, this.offX);
  }

  /** World x and y of a playfield point. */
  wx(fx: number): number {
    return fx + this.offX;
  }
  wy(fy: number): number {
    return fy + this.top;
  }
  /** Playfield x and y of a world point. */
  fx(wx: number): number {
    return wx - this.offX;
  }
  fy(wy: number): number {
    return wy - this.top;
  }

  /** A wall or a solid mover at a playfield point, within radius r. */
  blocked(fx: number, fy: number, r: number, extra: readonly Rect[] = []): boolean {
    const wx = this.wx(fx);
    const wy = this.wy(fy);
    for (const [dx, dy] of [
      [-r, -r],
      [r, -r],
      [-r, r],
      [r, r],
      [0, 0],
    ] as const)
      if (this.wallAt(wx + dx, wy + dy)) return true;
    for (const m of this.movers) {
      if (!m.spec.solid || !m.active) continue;
      const hw = m.spec.rect[0] / 2 + r;
      const hh = m.spec.rect[1] / 2 + r;
      if (Math.abs(wx - m.x) < hw && Math.abs(wy - m.y) < hh) return true;
    }
    for (const b of extra)
      if (fx + r > b.x0 && fx - r < b.x1 && fy + r > b.y0 && fy - r < b.y1) return true;
    return false;
  }

  /** Moves the movers; ones waiting for their row start when the view reaches it. */
  stepMovers(dt: number): void {
    for (const m of this.movers) {
      if (!m.active) {
        if (m.spec.row !== undefined && this.top <= m.spec.row) m.active = true;
        else continue;
      }
      m.t += dt;
      const [x, y] = moverAt(m.spec, m.t);
      m.x = x;
      m.y = y;
    }
  }

  setTile(wx: number, wy: number, code: number): void {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    if (this.tiles[y * this.width + x] === code) return;
    this.tiles[y * this.width + x] = code;
    this.edits.push({ x, y, code });
  }

  /** Rows of wall in the stage (for the depth report). */
  wallRows(): number {
    let n = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++)
        if (isWall(this.tiles[y * this.width + x]!)) {
          n++;
          break;
        }
    }
    return n;
  }
}
