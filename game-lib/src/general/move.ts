/**
 * Paths and steering (session 14b): A* on a board, following a path or a list of waypoints
 * (a tower defence's lane), and simple steering for things that chase, flee and wander.
 */
import { findPath } from "../core/grid.ts";
import { type Board, cell } from "./board.ts";

/** The cheapest path of cells from one cell to another through cells `walkable` allows, or null. */
export function path(
  b: Board,
  from: readonly [number, number],
  to: readonly [number, number],
  walkable: readonly number[] = [0],
): [number, number][] | null {
  return findPath(
    { width: b.w, height: b.h, cost: (x, y) => (walkable.includes(cell(b, x, y)) ? 1 : Infinity) },
    [Math.floor(from[0]), Math.floor(from[1])],
    [Math.floor(to[0]), Math.floor(to[1])],
  );
}

/** Something moving along waypoints: where it is, which point it heads for, and how far it has gone. */
export interface Walker {
  x: number;
  y: number;
  /** The index of the waypoint it is heading for. */
  next: number;
  /** Distance travelled along the route. */
  travelled: number;
  done: boolean;
}

export function walker(points: readonly (readonly [number, number])[]): Walker {
  const p = points[0] ?? [0, 0];
  return { x: p[0], y: p[1], next: 1, travelled: 0, done: points.length < 2 };
}

/** Moves a walker `distance` along its waypoints (centres of cells add 0.5 themselves if you want). */
export function walk(
  w: Walker,
  points: readonly (readonly [number, number])[],
  distance: number,
): void {
  let left = distance;
  while (left > 0 && !w.done) {
    const target = points[w.next];
    if (!target) {
      w.done = true;
      break;
    }
    const dx = target[0] - w.x;
    const dy = target[1] - w.y;
    const d = Math.hypot(dx, dy);
    if (d <= left) {
      w.x = target[0];
      w.y = target[1];
      w.travelled += d;
      left -= d;
      w.next++;
      if (w.next >= points.length) w.done = true;
    } else {
      w.x += (dx / d) * left;
      w.y += (dy / d) * left;
      w.travelled += left;
      left = 0;
    }
  }
}

/** The total length of a route of waypoints. */
export function routeLength(points: readonly (readonly [number, number])[]): number {
  let n = 0;
  for (let i = 1; i < points.length; i++)
    n += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return n;
}

/** A velocity that heads for a point at `speed`, slowing inside `slowRadius` (arrive). */
export function seek(
  x: number,
  y: number,
  tx: number,
  ty: number,
  speed: number,
  slowRadius = 0,
): [number, number] {
  const dx = tx - x;
  const dy = ty - y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return [0, 0];
  const s = slowRadius > 0 && d < slowRadius ? (speed * d) / slowRadius : speed;
  return [(dx / d) * s, (dy / d) * s];
}

/** A velocity away from a point. */
export function flee(
  x: number,
  y: number,
  fx: number,
  fy: number,
  speed: number,
): [number, number] {
  const [vx, vy] = seek(x, y, fx, fy, speed);
  return [-vx, -vy];
}

/** Turns an angle (radians) toward a target angle by at most `step`. */
export function turnToward(angle: number, target: number, step: number): number {
  let d = target - angle;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return angle + Math.max(-step, Math.min(step, d));
}

/** The angle from one point to another (radians, 0 is +x, y grows downwards in 2D). */
export const angleTo = (x: number, y: number, tx: number, ty: number): number =>
  Math.atan2(ty - y, tx - x);

/** A unit step for a pad direction: [-1, 0, 1] each way. */
export function dirOf(pad: {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}): [number, number] {
  return [(pad.right ? 1 : 0) - (pad.left ? 1 : 0), (pad.down ? 1 : 0) - (pad.up ? 1 : 0)];
}

/** The leading item of a list by how far it has gone (a tower's target: first along the lane). */
export function furthest<T extends { travelled: number }>(items: readonly T[]): T | undefined {
  let best: T | undefined;
  for (const it of items) if (!best || it.travelled > best.travelled) best = it;
  return best;
}
