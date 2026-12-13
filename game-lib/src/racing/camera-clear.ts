/**
 * Keeps a chase camera out of things: models, the land, the water and other karts. Engine-neutral
 * geometry (the adapter hands it the ground height and the water level it built); the camera in
 * `camera3d.ts` stays the simulation's, and this only pulls it in towards what it looks at, or
 * lifts it, when it would sit inside something. The bot test samples a whole lap with the same
 * rules (`cameraProblems`), so a track whose camera is ever inside something fails.
 */
import type { ModelsFile } from "../models/schema.ts";
import type { SceneryBatch } from "../scene/protocol3d.ts";

/** A standing obstacle: a vertical cylinder. */
export interface Obstacle {
  readonly x: number;
  readonly z: number;
  readonly r: number;
  readonly y0: number;
  readonly y1: number;
}

export interface ClearWorld {
  readonly obstacles: readonly Obstacle[];
  /** Height of the land at (x, z). */
  readonly groundAt: (x: number, z: number) => number;
  /** Height of the water plane, null for none. */
  readonly waterY: number | null;
  /**
   * How far above the nearest road surface (along the road's up) the point is, when it is over
   * that road (within its width); null elsewhere. A banked slide or a loop is not "the land".
   */
  readonly roadGap?: (x: number, y: number, z: number) => number | null;
}

export interface CameraPose {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
}

/** A sphere that moves (a kart): where it is and its radius. */
export interface Ball {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
}

/** The clear space the camera wants all round it (its near plane plus a margin). */
export const CAMERA_MARGIN = 0.9;
/** Metres above the land and the water the camera stays. */
export const CAMERA_LIFT = 0.9;
const LIB_SIZE: readonly [number, number, number] = [1.2, 7, 1.2];
const CELL = 16;
/** Models smaller than this stand too low to get in a chase camera's way. */
const MIN_HEIGHT = 1.4;

/** How far a model reaches sideways from its origin and how tall it is, from its parts and its size. */
export function footprint(model: ModelsFile[string] | undefined): { r: number; h: number } {
  if (!model) return { r: Math.max(LIB_SIZE[0], LIB_SIZE[2]), h: LIB_SIZE[1] };
  let r = Math.max(model.size[0], model.size[2]);
  let h = model.size[1];
  for (const part of model.parts) {
    const px = part.p[0];
    const py = part.p[1];
    const pz = part.p[2];
    const a = part.size[0] ?? 1;
    const b = part.size[1] ?? a;
    const c = part.size[2] ?? a;
    let reach: number;
    let top: number;
    if (part.s === "lathe") {
      reach = 0;
      for (let i = 0; i < (part.pts?.length ?? 0); i += 2) reach = Math.max(reach, part.pts![i]!);
      top = reach;
    } else if (part.s === "cone" || part.s === "capsule" || part.s === "torus") {
      reach = a / 2;
      top = part.s === "torus" ? a / 2 : b / 2;
    } else if (part.s === "cylinder") {
      reach = Math.max(a, c) / 2;
      top = b / 2;
    } else {
      reach = Math.hypot(a, c) / 2;
      top = Math.max(b, a) / 2;
    }
    r = Math.max(r, Math.hypot(px, pz) + reach);
    h = Math.max(h, py + top);
  }
  return { r, h };
}

/** The standing obstacles of a level's scenery: the models' footprints at their places. */
export function obstaclesFor(
  scenery: readonly SceneryBatch[],
  models: ModelsFile,
): readonly Obstacle[] {
  const out: Obstacle[] = [];
  for (const batch of scenery) {
    const fp = footprint(models[batch.model]);
    for (let i = 0; i + 4 < batch.t.length; i += 5) {
      const scale = batch.t[i + 4]!;
      const h = fp.h * scale;
      if (h < MIN_HEIGHT) continue;
      const y = batch.t[i + 1]!;
      out.push({
        x: batch.t[i]!,
        z: batch.t[i + 2]!,
        r: fp.r * scale,
        y0: y,
        y1: y + h,
      });
    }
  }
  return out;
}

/** A grid over the obstacles, so a lookup touches only the ones near a point. */
function grid(obstacles: readonly Obstacle[]): Map<string, Obstacle[]> {
  const map = new Map<string, Obstacle[]>();
  for (const o of obstacles) {
    const a = Math.floor((o.x - o.r) / CELL);
    const b = Math.floor((o.x + o.r) / CELL);
    const c = Math.floor((o.z - o.r) / CELL);
    const d = Math.floor((o.z + o.r) / CELL);
    for (let i = a; i <= b; i++)
      for (let j = c; j <= d; j++) {
        const key = `${i},${j}`;
        const list = map.get(key);
        if (list) list.push(o);
        else map.set(key, [o]);
      }
  }
  return map;
}

export class CameraGuard {
  private readonly cells: Map<string, Obstacle[]>;
  private balls: readonly Ball[] = [];
  /** How far the camera is pulled in now, 0 (not at all) to 1 (at the target). */
  private pull = 0;

  private readonly world: ClearWorld;

  constructor(world: ClearWorld) {
    this.world = world;
    this.cells = grid(world.obstacles);
  }

  /** The karts (or anything else that moves) to keep clear of this frame. */
  setBalls(balls: readonly Ball[]): void {
    this.balls = balls;
  }

  /** Why the camera at (x, y, z) is not clear, or null when it is. */
  problem(x: number, y: number, z: number, margin = CAMERA_MARGIN): string | null {
    const ground = this.world.groundAt(x, z);
    if (y < ground + margin * 0.6) return "inside the land";
    if (this.world.waterY !== null && y < this.world.waterY + margin * 0.6) return "in the water";
    const gap = this.world.roadGap?.(x, y, z) ?? null;
    if (gap !== null && gap < margin * 0.8) return "inside the road";
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
    if (list)
      for (const o of list)
        if (y > o.y0 - margin && y < o.y1 + margin && Math.hypot(x - o.x, z - o.z) < o.r + margin)
          return "inside a model";
    for (const b of this.balls)
      if (Math.hypot(x - b.x, y - b.y, z - b.z) < b.r + margin) return "inside a kart";
    return null;
  }

  /**
   * Moves `cam` out of whatever it is in: lifted above the land and the water first, then pulled
   * in towards its target until clear. The pull comes at once and lets go gently, so the view
   * does not jump. Returns whether it moved.
   */
  guard(cam: CameraPose, dt: number): boolean {
    const x0 = cam.x;
    const y0 = cam.y;
    const z0 = cam.z;
    // the lowest the camera may be at (x, z): above the land and the water
    const floor = (x: number, z: number): number => {
      const ground = this.world.groundAt(x, z);
      const water = this.world.waterY ?? -Infinity;
      return Math.max(ground, water) + CAMERA_LIFT;
    };
    let need = 0;
    const at = (t: number): [number, number, number] => {
      const x = x0 + (cam.tx - x0) * t;
      const z = z0 + (cam.tz - z0) * t;
      return [x, Math.max(y0 + (cam.ty - y0) * t, floor(x, z)), z];
    };
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      const [x, y, z] = at(t);
      if (this.problem(x, y, z) === null) {
        need = t;
        break;
      }
      need = t + 0.1;
    }
    need = Math.min(need, 0.92);
    this.pull = need >= this.pull ? need : Math.max(need, this.pull - 1.5 * dt);
    // letting go gently must not land the camera in something else on the way: step in until clear
    for (let t = this.pull; t < 0.92; t += 0.04) {
      const [px, py, pz] = at(t);
      this.pull = t;
      if (this.problem(px, py, pz) === null) break;
    }
    const [x, y, z] = at(this.pull);
    cam.x = x;
    cam.y = y;
    cam.z = z;
    return Math.abs(x - x0) + Math.abs(y - y0) + Math.abs(z - z0) > 1e-6;
  }
}

/**
 * The problems a camera path has against a world: for each sampled pose, why it is not clear.
 * With `guarded` the guard acts first (as the renderer does), so what remains is what it cannot fix.
 */
export function cameraProblems(
  world: ClearWorld,
  poses: readonly { pose: CameraPose; balls: readonly Ball[] }[],
  guarded: boolean,
): string[] {
  const g = new CameraGuard(world);
  const out: string[] = [];
  for (const { pose, balls } of poses) {
    g.setBalls(balls);
    const cam = { ...pose };
    if (guarded) g.guard(cam, 1 / 6);
    const why = g.problem(cam.x, cam.y, cam.z, CAMERA_MARGIN * 0.7);
    if (why) out.push(why);
  }
  return out;
}
