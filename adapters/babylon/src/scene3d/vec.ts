/** Small vector, colour and noise helpers for the 3D scene renderer. Pure; no engine. */

export type V3 = readonly [number, number, number];
export type RGB = readonly [number, number, number];

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
};

export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm3 = (a: V3, fallback: V3 = [0, 1, 0]): V3 => {
  const l = len3(a);
  return l < 1e-9 ? fallback : [a[0] / l, a[1] / l, a[2] / l];
};

/** `#rrggbb` to 0..1 channels (anything else: white). */
export function hexRgb(hex: string): RGB {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbHex(c: RGB): string {
  const h = (v: number) =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

/** Scales the channels (below 1 darkens, above 1 brightens, clamped). */
export const shade = (c: RGB, k: number): RGB => [
  clamp(c[0] * k, 0, 1),
  clamp(c[1] * k, 0, 1),
  clamp(c[2] * k, 0, 1),
];
export const mixRgb = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
export const luminance = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** A small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, 0..1, one lattice cell per unit. */
export function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Two octaves of value noise, 0..1. */
export const fbm = (x: number, z: number, seed: number): number =>
  valueNoise(x, z, seed) * 0.68 + valueNoise(x * 2.3 + 17, z * 2.3 - 9, seed + 7) * 0.32;

/**
 * The turn that takes the local axes (x right, y up, z forward) to `side`, `up`, `fwd` as a
 * quaternion (x, y, z, w). With `out` there is no allocation. The three vectors need not be
 * exactly orthogonal: `fwd` and `up` rule, `side` is rebuilt as up x fwd.
 */
export function basisQuat(
  fwd: V3,
  up: V3,
  out: [number, number, number, number] = [0, 0, 0, 1],
): [number, number, number, number] {
  let f = norm3(fwd, [0, 0, 1]);
  let u = up;
  // up not across forward: take the part of up that is, or any perpendicular when they coincide
  let r = cross3(u, f);
  if (len3(r) < 1e-6) {
    u = Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    r = cross3(u, f);
  }
  r = norm3(r, [1, 0, 0]);
  u = cross3(f, r);
  f = norm3(f);
  // columns of the rotation matrix are the images of x, y, z
  const m00 = r[0];
  const m10 = r[1];
  const m20 = r[2];
  const m01 = u[0];
  const m11 = u[1];
  const m21 = u[2];
  const m02 = f[0];
  const m12 = f[1];
  const m22 = f[2];
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    out[3] = 0.25 * s;
    out[0] = (m21 - m12) / s;
    out[1] = (m02 - m20) / s;
    out[2] = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    out[3] = (m21 - m12) / s;
    out[0] = 0.25 * s;
    out[1] = (m01 + m10) / s;
    out[2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    out[3] = (m02 - m20) / s;
    out[0] = (m01 + m10) / s;
    out[1] = 0.25 * s;
    out[2] = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    out[3] = (m10 - m01) / s;
    out[0] = (m02 + m20) / s;
    out[1] = (m12 + m21) / s;
    out[2] = 0.25 * s;
  }
  return out;
}

/** Rotates a vector by a quaternion (x, y, z, w). */
export function rotateByQuat(q: readonly [number, number, number, number], v: V3): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
}
