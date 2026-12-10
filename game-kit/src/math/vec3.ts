/**
 * Tiny 3D vector helpers. World conventions (docs/recipe-format.md): Y up, +X right,
 * +Z forward, metres. Yaw is in degrees, clockwise seen from above: 0 faces +Z, 90 faces +X.
 */
export type Vec3 = readonly [number, number, number];

export const ZERO: Vec3 = [0, 0, 0];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const lengthXZ = (a: Vec3): number => Math.hypot(a[0], a[2]);
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));
export const distanceXZ = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));

export function normalize(a: Vec3): Vec3 {
  const len = length(a);
  return len > 1e-9 ? scale(a, 1 / len) : ZERO;
}

export const DEG = Math.PI / 180;

/** Unit vector on the ground plane that a yaw (degrees) faces. */
export const forwardFromYaw = (yawDeg: number): Vec3 => [
  Math.sin(yawDeg * DEG),
  0,
  Math.cos(yawDeg * DEG),
];

/** Unit vector to the right of a yaw (degrees) on the ground plane. */
export const rightFromYaw = (yawDeg: number): Vec3 => [
  Math.cos(yawDeg * DEG),
  0,
  -Math.sin(yawDeg * DEG),
];

/** Yaw (degrees) of a direction on the ground plane. */
export const yawOf = (dir: Vec3): number => Math.atan2(dir[0], dir[2]) / DEG;

/** Move `current` toward `target` by at most `maxDelta`. */
export function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

/** Move a vector toward another by at most `maxDelta` (straight-line distance). */
export function moveTowardVec(current: Vec3, target: Vec3, maxDelta: number): Vec3 {
  const delta = sub(target, current);
  const dist = length(delta);
  if (dist <= maxDelta || dist < 1e-9) return target;
  return add(current, scale(delta, maxDelta / dist));
}

export const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

/** Fraction to move per frame for frame-rate independent smoothing. */
export const smoothingFactor = (speed: number, dt: number): number => 1 - Math.exp(-speed * dt);

/**
 * Whether a point is inside a box turned by `yawDeg` around its centre, grown by `margin`
 * on each side. Only yaw is used, which is what zones and triggers need.
 */
export function pointInBox(
  point: Vec3,
  center: Vec3,
  size: Vec3,
  yawDeg: number,
  margin: Vec3 = ZERO,
): boolean {
  const d = sub(point, center);
  const c = Math.cos(yawDeg * DEG);
  const s = Math.sin(yawDeg * DEG);
  // Rotate the offset into the box's own frame (inverse of the box's yaw).
  const localX = d[0] * c - d[2] * s;
  const localZ = d[0] * s + d[2] * c;
  return (
    Math.abs(localX) <= size[0] / 2 + margin[0] &&
    Math.abs(d[1]) <= size[1] / 2 + margin[1] &&
    Math.abs(localZ) <= size[2] / 2 + margin[2]
  );
}
