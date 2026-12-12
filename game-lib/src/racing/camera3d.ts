/**
 * The racing camera, computed in the simulation (so it is the same in the bot and every
 * adapter): a damped chase behind the kart, wider and a little further back as it goes faster,
 * a push in the field of view on a boost, a roll that follows the road so a loop turns the view
 * with it, a look back, a fly-over before the race and a slow orbit for menus.
 */
import { clamp } from "../core/math.ts";
import type { FrameScene3D } from "../scene/protocol3d.ts";
import type { Track } from "./track.ts";
import { frameAt, worldAt } from "./track.ts";
import { type V3, add, cross, dot, len, lerp3, mul, norm, sub } from "./vec3.ts";

export type Camera = FrameScene3D["camera"];

export interface ChaseState {
  pos: V3;
  dir: V3;
  up: V3;
  fov: number;
  shake: number;
  ready: boolean;
}

export const newChase = (): ChaseState => ({
  pos: [0, 5, 0],
  dir: [0, 0, 1],
  up: [0, 1, 0],
  fov: 68,
  shake: 0,
  ready: false,
});

export interface ChaseInput {
  readonly pos: V3;
  readonly fwd: V3;
  readonly roadFwd: V3;
  readonly up: V3;
  readonly speed: number;
  readonly top: number;
  readonly boosting: boolean;
  readonly airborne: boolean;
  readonly lookBack: boolean;
  readonly back: number;
  readonly height: number;
  readonly fov: number;
  readonly bump: number;
}

const approach3 = (a: V3, b: V3, k: number): V3 => lerp3(a, b, clamp(k, 0, 1));

/** The roll that turns a camera with world up into one whose up is `up`, about the view direction. */
function rollTo(view: V3, up: V3): number {
  const world: V3 = [0, 1, 0];
  const right = norm(cross(world, view));
  const camUp = norm(cross(view, right));
  const x = dot(up, right);
  const y = dot(up, camUp);
  return Math.atan2(x, y);
}

export function stepChase(s: ChaseState, i: ChaseInput, dt: number): Camera {
  const fast = clamp(i.speed / Math.max(1, i.top), 0, 1.3);
  const wantDir = norm(add(mul(i.fwd, 0.45), mul(i.roadFwd, 0.55)));
  if (!s.ready) {
    s.dir = wantDir;
    s.up = i.up;
    s.ready = true;
  }
  const dirRate = i.airborne ? 2.5 : 5;
  s.dir = norm(approach3(s.dir, wantDir, dirRate * dt));
  s.up = norm(approach3(s.up, i.up, 3.2 * dt));
  const sign = i.lookBack ? -1 : 1;
  const back = i.back * (0.92 + 0.22 * fast) + (i.boosting ? 0.9 : 0);
  const height = i.height * (0.95 + 0.1 * fast);
  const upDir = norm(add(mul(s.up, 0.82), mul([0, 1, 0], 0.18)));
  const desired = add(sub(i.pos, mul(s.dir, back * sign)), mul(upDir, height));
  const rate = i.lookBack ? 14 : 7.5;
  s.pos = approach3(s.pos, desired, rate * dt);
  // keep it from drifting too far when the kart jumps ahead (a boost, a rescue)
  const off = sub(s.pos, desired);
  const d = len(off);
  if (d > 7) s.pos = add(desired, mul(off, 7 / d));
  const target = add(add(i.pos, mul(s.dir, 7 * sign)), mul(s.up, 1.1));
  const wantFov = i.fov + 14 * Math.min(1, fast) + (i.boosting ? 7 : 0);
  s.fov += (wantFov - s.fov) * clamp(3 * dt, 0, 1);
  s.shake = Math.max(i.bump, s.shake - dt * 3);
  const view = norm(sub(target, s.pos));
  return {
    x: s.pos[0],
    y: s.pos[1],
    z: s.pos[2],
    tx: target[0],
    ty: target[1],
    tz: target[2],
    fov: s.fov,
    roll: rollTo(view, s.up),
    shake: clamp(s.shake + (i.boosting ? 0.05 : 0), 0, 1),
  };
}

/** A fly-over of the road before the countdown: seconds `t` of `tourLength(track)`. */
export const TOUR_SECONDS = 7;

export function tourCamera(track: Track, t: number): Camera {
  const L = track.length;
  const k = clamp(t / TOUR_SECONDS, 0, 1);
  // sweep from the middle of the lap round to the start line, fast and a little above the road
  const s = (L * 0.3 + L * 0.7 * k) % L;
  const f = frameAt(track.main, s);
  const ahead = worldAt(track.main, s + 50, 0, 0);
  const high = 20 - 12 * Math.sin(k * Math.PI) * 0 - 6 * k;
  const p: V3 = add(add(f.pos, mul(f.fwd, -18)), [0, high, 0]);
  return {
    x: p[0],
    y: p[1],
    z: p[2],
    tx: ahead[0],
    ty: ahead[1],
    tz: ahead[2],
    fov: 62,
    roll: 0,
    shake: 0,
  };
}

/** A slow orbit around a point, for the garage and menus. */
export function orbitCamera(centre: V3, t: number, radius = 7, height = 2.6, speed = 0.25): Camera {
  const a = t * speed;
  return {
    x: centre[0] + Math.sin(a) * radius,
    y: centre[1] + height,
    z: centre[2] + Math.cos(a) * radius,
    tx: centre[0],
    ty: centre[1] + 0.9,
    tz: centre[2],
    fov: 45,
    roll: 0,
    shake: 0,
  };
}
