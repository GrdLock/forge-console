export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const approach = (v: number, target: number, step: number): number =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);
export const sign = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);
export const isFiniteNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** Fixed simulation step: every game runs at 60 steps a second. */
export const STEP = 1 / 60;
export const STEP_MS = 1000 / 60;
