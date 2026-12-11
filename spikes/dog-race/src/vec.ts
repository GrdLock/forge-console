/** Small 2D vector helpers. The ground plane: +x right, +y down the screen, metres. */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export const vec = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => vec(a.x + b.x, a.y + b.y);
export const sub = (a: Vec2, b: Vec2): Vec2 => vec(a.x - b.x, a.y - b.y);
export const scale = (a: Vec2, k: number): Vec2 => vec(a.x * k, a.y * k);
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const length = (a: Vec2): number => Math.hypot(a.x, a.y);
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const normalize = (a: Vec2): Vec2 => {
  const l = length(a);
  return l > 1e-9 ? scale(a, 1 / l) : vec(1, 0);
};
/** The unit vector a heading points along (radians, 0 = +x, turning towards +y). */
export const fromAngle = (a: number): Vec2 => vec(Math.cos(a), Math.sin(a));
/** Left of the direction of travel, on screen. */
export const leftOf = (dir: Vec2): Vec2 => vec(dir.y, -dir.x);
/** An angle folded into -PI..PI. */
export const wrapAngle = (a: number): number => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
};
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
