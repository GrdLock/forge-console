/**
 * Wexley's mesh kit: plain arrays of positions, normals, UVs and vertex colours, built from a few
 * shapes (boxes, lathes, tubes, extrusions, ellipsoids) and bent with transforms and displacement.
 * No engine: the result is written to glTF by glb.ts. Y up, metres, +Z is the front of a model.
 */

export interface Mesh {
  /** x, y, z per vertex. */
  p: number[];
  n: number[];
  /** u, v per vertex. */
  uv: number[];
  /** r, g, b, a per vertex (multiplies the material's colour). */
  c: number[];
  i: number[];
}

export type V3 = [number, number, number];
export type Mat = number[]; // 4x4, column-major

export const empty = (): Mesh => ({ p: [], n: [], uv: [], c: [], i: [] });
export const vcount = (m: Mesh): number => m.p.length / 3;
export const tris = (m: Mesh): number => m.i.length / 3;

// ---------- seeded random and noise ----------

/** A small seeded random (mulberry32): the same seed always gives the same model. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash3 = (x: number, y: number, z: number, s: number): number => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Value noise in 3D, about -1 to 1. */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z);
  const xf = smooth(x - xi),
    yf = smooth(y - yi),
    zf = smooth(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const v = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, seed);
  const x00 = l(v(0, 0, 0), v(1, 0, 0), xf),
    x10 = l(v(0, 1, 0), v(1, 1, 0), xf),
    x01 = l(v(0, 0, 1), v(1, 0, 1), xf),
    x11 = l(v(0, 1, 1), v(1, 1, 1), xf);
  return l(l(x00, x10, yf), l(x01, x11, yf), zf) * 2 - 1;
}

export function fbm(x: number, y: number, z: number, octaves = 3, seed = 0): number {
  let a = 0,
    amp = 0.5,
    f = 1;
  for (let o = 0; o < octaves; o++) {
    a += amp * noise3(x * f, y * f, z * f, seed + o * 17);
    amp *= 0.5;
    f *= 2.03;
  }
  return a;
}

// ---------- matrices ----------

export const ident = (): Mat => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  return o;
}
export const T = (x: number, y: number, z: number): Mat => [
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  x,
  y,
  z,
  1,
];
export const S = (x: number, y = x, z = x): Mat => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
export function RX(deg: number): Mat {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
}
export function RY(deg: number): Mat {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
}
export function RZ(deg: number): Mat {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
/** Matrices applied right to left, as written: `chain(T(..), RY(..))` turns, then moves. */
export const chain = (...ms: Mat[]): Mat => ms.reduce((a, b) => mul(a, b), ident());

/** A quaternion (x, y, z, w) for a rotation in degrees about X, then Y, then Z. */
export function quat(rx: number, ry = 0, rz = 0): [number, number, number, number] {
  const h = Math.PI / 360;
  const [cx, sx] = [Math.cos(rx * h), Math.sin(rx * h)];
  const [cy, sy] = [Math.cos(ry * h), Math.sin(ry * h)];
  const [cz, sz] = [Math.cos(rz * h), Math.sin(rz * h)];
  // q = qz * qy * qx
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

// ---------- building blocks ----------

/** Appends `b` to `a` (in place) and returns `a`. */
export function add(a: Mesh, ...bs: Mesh[]): Mesh {
  for (const b of bs) {
    const base = vcount(a);
    a.p.push(...b.p);
    a.n.push(...b.n);
    a.uv.push(...b.uv);
    a.c.push(...b.c);
    for (const i of b.i) a.i.push(i + base);
  }
  return a;
}
export const merge = (...ms: Mesh[]): Mesh => add(empty(), ...ms);

export function transform(m: Mesh, t: Mat): Mesh {
  const o = clone(m);
  for (let k = 0; k < o.p.length; k += 3) {
    const [x, y, z] = [m.p[k]!, m.p[k + 1]!, m.p[k + 2]!];
    o.p[k] = t[0]! * x + t[4]! * y + t[8]! * z + t[12]!;
    o.p[k + 1] = t[1]! * x + t[5]! * y + t[9]! * z + t[13]!;
    o.p[k + 2] = t[2]! * x + t[6]! * y + t[10]! * z + t[14]!;
    const [nx, ny, nz] = [m.n[k]!, m.n[k + 1]!, m.n[k + 2]!];
    // normals by the same rotation and the inverse of the scale (fine for the kit's matrices)
    const sx = Math.hypot(t[0]!, t[1]!, t[2]!) || 1,
      sy = Math.hypot(t[4]!, t[5]!, t[6]!) || 1,
      sz = Math.hypot(t[8]!, t[9]!, t[10]!) || 1;
    const ax = nx / (sx * sx),
      ay = ny / (sy * sy),
      az = nz / (sz * sz);
    const ox = t[0]! * ax + t[4]! * ay + t[8]! * az;
    const oy = t[1]! * ax + t[5]! * ay + t[9]! * az;
    const oz = t[2]! * ax + t[6]! * ay + t[10]! * az;
    const l = Math.hypot(ox, oy, oz) || 1;
    o.n[k] = ox / l;
    o.n[k + 1] = oy / l;
    o.n[k + 2] = oz / l;
  }
  // a mirroring matrix turns the faces inside out: flip the winding back
  const det =
    t[0]! * (t[5]! * t[10]! - t[6]! * t[9]!) -
    t[4]! * (t[1]! * t[10]! - t[2]! * t[9]!) +
    t[8]! * (t[1]! * t[6]! - t[2]! * t[5]!);
  if (det < 0)
    for (let k = 0; k < o.i.length; k += 3) [o.i[k + 1], o.i[k + 2]] = [o.i[k + 2]!, o.i[k + 1]!];
  return o;
}

export const clone = (m: Mesh): Mesh => ({
  p: [...m.p],
  n: [...m.n],
  uv: [...m.uv],
  c: [...m.c],
  i: [...m.i],
});

/** Multiplies every vertex colour by `fn(x, y, z, nx, ny, nz)` (a shade from 0 to about 1.2). */
export function shade(m: Mesh, fn: (p: V3, n: V3) => number): Mesh {
  for (let k = 0, j = 0; k < m.p.length; k += 3, j += 4) {
    const s = fn([m.p[k]!, m.p[k + 1]!, m.p[k + 2]!], [m.n[k]!, m.n[k + 1]!, m.n[k + 2]!]);
    m.c[j] = m.c[j]! * s;
    m.c[j + 1] = m.c[j + 1]! * s;
    m.c[j + 2] = m.c[j + 2]! * s;
  }
  return m;
}

/** Sets every vertex colour. */
export function tint(m: Mesh, r: number, g: number, b: number, a = 1): Mesh {
  for (let j = 0; j < m.c.length; j += 4) {
    m.c[j] = r;
    m.c[j + 1] = g;
    m.c[j + 2] = b;
    m.c[j + 3] = a;
  }
  return m;
}

/** Moves each vertex along its normal by `fn(p, n)` metres, then recomputes smooth normals. */
export function displace(m: Mesh, fn: (p: V3, n: V3) => number): Mesh {
  const o = clone(m);
  for (let k = 0; k < o.p.length; k += 3) {
    const p: V3 = [m.p[k]!, m.p[k + 1]!, m.p[k + 2]!];
    const n: V3 = [m.n[k]!, m.n[k + 1]!, m.n[k + 2]!];
    const d = fn(p, n);
    o.p[k] = p[0] + n[0] * d;
    o.p[k + 1] = p[1] + n[1] * d;
    o.p[k + 2] = p[2] + n[2] * d;
  }
  return smoothNormals(o);
}

/** Recomputes normals, averaging over vertices at the same place (so lathe seams stay smooth). */
export function smoothNormals(m: Mesh): Mesh {
  const acc = new Map<string, V3>();
  const key = (k: number) =>
    `${m.p[k]!.toFixed(4)},${m.p[k + 1]!.toFixed(4)},${m.p[k + 2]!.toFixed(4)}`;
  const face: V3[] = [];
  for (let t = 0; t < m.i.length; t += 3) {
    const [a, b, c] = [m.i[t]! * 3, m.i[t + 1]! * 3, m.i[t + 2]! * 3];
    const ux = m.p[b]! - m.p[a]!,
      uy = m.p[b + 1]! - m.p[a + 1]!,
      uz = m.p[b + 2]! - m.p[a + 2]!;
    const vx = m.p[c]! - m.p[a]!,
      vy = m.p[c + 1]! - m.p[a + 1]!,
      vz = m.p[c + 2]! - m.p[a + 2]!;
    const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    face.push(n);
    for (const v of [a, b, c]) {
      const k = key(v);
      const s = acc.get(k) ?? [0, 0, 0];
      acc.set(k, [s[0] + n[0], s[1] + n[1], s[2] + n[2]]);
    }
  }
  for (let k = 0; k < m.p.length; k += 3) {
    const s = acc.get(key(k));
    if (!s) continue;
    const l = Math.hypot(...s) || 1;
    m.n[k] = s[0] / l;
    m.n[k + 1] = s[1] / l;
    m.n[k + 2] = s[2] / l;
  }
  return m;
}

function push(m: Mesh, p: V3, n: V3, u: number, v: number): number {
  m.p.push(...p);
  m.n.push(...n);
  m.uv.push(u, v);
  m.c.push(1, 1, 1, 1);
  return vcount(m) - 1;
}

/**
 * A box centred on the origin, `bevel` metres rounded at the edges (cut corners, which catch the
 * light as real edges do). UVs are in metres times `uvs`, so textures keep their scale.
 */
export function box(w: number, h: number, d: number, bevel = 0, uvs = 1): Mesh {
  if (bevel > 0) return bevelBox(w, h, d, Math.min(bevel, w / 2.2, h / 2.2, d / 2.2), uvs);
  const m = empty();
  const hx = w / 2,
    hy = h / 2,
    hz = d / 2;
  const faces: [V3, V3, V3, number, number][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0], d, h],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0], d, h],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1], w, d],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1], w, d],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0], w, h],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0], w, h],
  ];
  for (const [n, u, v, fw, fh] of faces) {
    const c: V3 = [n[0] * hx, n[1] * hy, n[2] * hz];
    const ux = u[0] * hx + u[1] * hy + u[2] * hz;
    const vy = v[0] * hx + v[1] * hy + v[2] * hz;
    const base = vcount(m);
    for (const [su, sv] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const pos: V3 = [
        c[0] + u[0] * Math.abs(ux) * su + v[0] * Math.abs(vy) * sv,
        c[1] + u[1] * Math.abs(ux) * su + v[1] * Math.abs(vy) * sv,
        c[2] + u[2] * Math.abs(ux) * su + v[2] * Math.abs(vy) * sv,
      ];
      push(m, pos, n, ((su + 1) / 2) * fw * uvs, ((sv + 1) / 2) * fh * uvs);
    }
    m.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return m;
}

function bevelBox(w: number, h: number, d: number, b: number, uvs: number): Mesh {
  // an inner box of half-size (ix, iy, iz); each face is pushed out by b, the edges become flat
  // chamfer strips and the corners small triangles, so the edges catch the light
  const m = empty();
  const inner: V3 = [w / 2 - b, h / 2 - b, d / 2 - b];
  const at = (s: V3, dir: V3): V3 => {
    const n = norm(dir);
    return [s[0] * inner[0] + n[0] * b, s[1] * inner[1] + n[1] * b, s[2] * inner[2] + n[2] * b];
  };
  const poly = (pts: V3[], n: V3) => {
    const base = vcount(m);
    const ax = Math.abs(n[0]),
      ay = Math.abs(n[1]),
      az = Math.abs(n[2]);
    for (const q of pts) {
      const [u, v] = ax >= ay && ax >= az ? [q[2], q[1]] : ay >= az ? [q[0], q[2]] : [q[0], q[1]];
      push(m, q, n, u * uvs, v * uvs);
    }
    for (let k = 1; k < pts.length - 1; k++) m.i.push(base, base + k, base + k + 1);
  };
  const faces: [V3, V3, V3][] = [
    [
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [1, 0, 0],
      [0, 1, 0],
    ],
  ];
  for (const [n, u, v] of faces) {
    const pts = (
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const
    ).map(([s, t]) =>
      at([n[0] + u[0] * s + v[0] * t, n[1] + u[1] * s + v[1] * t, n[2] + u[2] * s + v[2] * t], n),
    );
    poly(pts, n);
  }
  for (let a = 0; a < 3; a++)
    for (let c = a + 1; c < 3; c++) {
      const e = 3 - a - c;
      for (const sa of [-1, 1])
        for (const sc of [-1, 1]) {
          const na: V3 = [0, 0, 0],
            nc: V3 = [0, 0, 0],
            s0: V3 = [0, 0, 0],
            s1: V3 = [0, 0, 0];
          na[a] = sa;
          nc[c] = sc;
          s0[a] = s1[a] = sa;
          s0[c] = s1[c] = sc;
          s0[e] = -1;
          s1[e] = 1;
          poly(
            [at(s0, na), at(s1, na), at(s1, nc), at(s0, nc)],
            norm([na[0] + nc[0], na[1] + nc[1], na[2] + nc[2]]),
          );
        }
    }
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const s: V3 = [sx, sy, sz];
        poly([at(s, [sx, 0, 0]), at(s, [0, sy, 0]), at(s, [0, 0, sz])], norm(s));
      }
  return fixWinding(m);
}

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * Turns a profile of `[radius, y]` points round the Y axis. `seg` sides; `arc` degrees (360 for a
 * whole turn). Caps close the ends where the first or last radius isn't 0. V runs along the profile
 * by its length (metres times `uvs`), U round the turn (0 to `uRepeat`).
 */
export function lathe(
  profile: [number, number][],
  seg = 16,
  opts: { arc?: number; caps?: boolean; uvs?: number; uRepeat?: number; start?: number } = {},
): Mesh {
  const arc = opts.arc ?? 360,
    uvs = opts.uvs ?? 1,
    uRep = opts.uRepeat ?? 1,
    // a full turn starts at the back (-Z), so the texture's seam is out of sight
    start = opts.start ?? (arc >= 360 ? 180 : 0);
  const m = empty();
  const full = arc >= 360;
  // profile normals in the (r, y) plane
  const len: number[] = [0];
  for (let k = 1; k < profile.length; k++)
    len.push(
      len[k - 1]! +
        Math.hypot(profile[k]![0] - profile[k - 1]![0], profile[k]![1] - profile[k - 1]![1]),
    );
  const pn = profile.map((_, k) => {
    const a = profile[Math.max(0, k - 1)]!,
      b = profile[Math.min(profile.length - 1, k + 1)]!;
    const dr = b[0] - a[0],
      dy = b[1] - a[1];
    const l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l] as [number, number];
  });
  for (let s = 0; s <= seg; s++) {
    const t = s / seg;
    const ang = ((start + arc * t) * Math.PI) / 180;
    const ca = Math.sin(ang),
      sa = Math.cos(ang); // angle 0 faces +Z
    for (let k = 0; k < profile.length; k++) {
      const [r, y] = profile[k]!;
      const [nr, ny] = pn[k]!;
      push(m, [r * ca, y, r * sa], [nr * ca, ny, nr * sa], t * uRep, len[k]! * uvs);
    }
  }
  const rows = profile.length;
  for (let s = 0; s < seg; s++)
    for (let k = 0; k < rows - 1; k++) {
      const a = s * rows + k,
        b = (s + 1) * rows + k;
      m.i.push(a, b, b + 1, a, b + 1, a + 1);
    }
  if ((opts.caps ?? true) && full) {
    for (const end of [0, rows - 1]) {
      const [r, y] = profile[end]!;
      if (r < 1e-5) continue;
      const up = end === rows - 1 ? 1 : -1;
      // make the cap face away from the shape: top caps up if the profile climbs, bottom down
      const climb = profile[rows - 1]![1] >= profile[0]![1];
      const ny = climb ? up : -up;
      const base = vcount(m);
      push(m, [0, y, 0], [0, ny, 0], 0.5, 0.5);
      for (let s = 0; s <= seg; s++) {
        const ang = ((start + (arc * s) / seg) * Math.PI) / 180;
        push(
          m,
          [r * Math.sin(ang), y, r * Math.cos(ang)],
          [0, ny, 0],
          0.5 + Math.sin(ang) * 0.5,
          0.5 + Math.cos(ang) * 0.5,
        );
      }
      for (let s = 0; s < seg; s++)
        if (ny > 0) m.i.push(base, base + 1 + s, base + 2 + s);
        else m.i.push(base, base + 2 + s, base + 1 + s);
    }
  }
  fixWinding(m);
  return m;
}

/** Makes every triangle wind so its face normal agrees with its vertex normals (outward). */
export function fixWinding(m: Mesh): Mesh {
  for (let t = 0; t < m.i.length; t += 3) {
    const [a, b, c] = [m.i[t]!, m.i[t + 1]!, m.i[t + 2]!];
    const pa: V3 = [m.p[a * 3]!, m.p[a * 3 + 1]!, m.p[a * 3 + 2]!];
    const pb: V3 = [m.p[b * 3]!, m.p[b * 3 + 1]!, m.p[b * 3 + 2]!];
    const pc: V3 = [m.p[c * 3]!, m.p[c * 3 + 1]!, m.p[c * 3 + 2]!];
    const fn = cross(sub(pb, pa), sub(pc, pa));
    if (Math.hypot(...fn) < 1e-12) continue;
    const vn: V3 = [
      m.n[a * 3]! + m.n[b * 3]! + m.n[c * 3]!,
      m.n[a * 3 + 1]! + m.n[b * 3 + 1]! + m.n[c * 3 + 1]!,
      m.n[a * 3 + 2]! + m.n[b * 3 + 2]! + m.n[c * 3 + 2]!,
    ];
    if (dot(fn, vn) < 0) {
      m.i[t + 1] = c;
      m.i[t + 2] = b;
    }
  }
  return m;
}

/** A cylinder (or a cone) standing on y = 0. */
export const cylinder = (rBottom: number, rTop: number, h: number, seg = 16, uvs = 1): Mesh =>
  lathe(
    [
      [rBottom, 0],
      [rTop, h],
    ],
    seg,
    { uvs, uRepeat: Math.max(1, Math.round(Math.PI * (rBottom + rTop) * uvs)) },
  );

/** An ellipsoid centred on the origin, its poles on the Y axis. */
export function ellipsoid(rx: number, ry: number, rz: number, seg = 16, rings = 10): Mesh {
  const prof: [number, number][] = [];
  for (let k = 0; k <= rings; k++) {
    const a = Math.PI * (k / rings - 0.5);
    prof.push([Math.cos(a), Math.sin(a)]);
  }
  prof[0] = [0, -1];
  prof[rings] = [0, 1];
  return smoothNormals(transform(lathe(prof, seg, { caps: false }), S(rx, ry, rz)));
}

/** A capsule from (0,0,0) to (0,len,0) with radius r. */
export function capsule(r: number, len: number, seg = 12, rings = 4): Mesh {
  const prof: [number, number][] = [];
  for (let k = 0; k <= rings; k++) {
    const a = -Math.PI / 2 + (k / rings) * (Math.PI / 2);
    prof.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let k = 0; k <= rings; k++) {
    const a = (k / rings) * (Math.PI / 2);
    prof.push([Math.cos(a) * r, len + Math.sin(a) * r]);
  }
  prof[0] = [0, -r];
  prof[prof.length - 1] = [0, len + r];
  return lathe(prof, seg, { caps: false });
}

/**
 * A tube along a path of points with a radius at each point (or one radius). The cross-section has
 * `seg` sides and is carried along without twisting. Open ends are capped when `caps`.
 */
export function tube(path: V3[], radius: number | number[], seg = 10, caps = true): Mesh {
  const m = empty();
  const rs = typeof radius === "number" ? path.map(() => radius) : radius;
  const tang = path.map((_, k) =>
    norm(sub(path[Math.min(path.length - 1, k + 1)]!, path[Math.max(0, k - 1)]!)),
  );
  // a starting normal not parallel to the first tangent
  let nrm: V3 = Math.abs(tang[0]![1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  nrm = norm(cross(cross(tang[0]!, nrm), tang[0]!));
  let len = 0;
  for (let k = 0; k < path.length; k++) {
    if (k > 0) {
      len += Math.hypot(...sub(path[k]!, path[k - 1]!));
      // parallel transport: remove the tangent's part from the last normal
      const t = tang[k]!;
      nrm = norm(sub(nrm, [t[0] * dot(nrm, t), t[1] * dot(nrm, t), t[2] * dot(nrm, t)]));
    }
    const bin = cross(tang[k]!, nrm);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2;
      const d: V3 = [
        nrm[0] * Math.cos(a) + bin[0] * Math.sin(a),
        nrm[1] * Math.cos(a) + bin[1] * Math.sin(a),
        nrm[2] * Math.cos(a) + bin[2] * Math.sin(a),
      ];
      const r = rs[k]!;
      push(
        m,
        [path[k]![0] + d[0] * r, path[k]![1] + d[1] * r, path[k]![2] + d[2] * r],
        d,
        s / seg,
        len,
      );
    }
  }
  const cols = seg + 1;
  for (let k = 0; k < path.length - 1; k++)
    for (let s = 0; s < seg; s++) {
      const a = k * cols + s,
        b = (k + 1) * cols + s;
      m.i.push(a, b, b + 1, a, b + 1, a + 1);
    }
  if (caps)
    for (const end of [0, path.length - 1]) {
      const t = tang[end]!;
      const n: V3 = end === 0 ? [-t[0], -t[1], -t[2]] : t;
      const base = vcount(m);
      push(m, path[end]!, n, 0.5, 0.5);
      for (let s = 0; s <= seg; s++) {
        const v = end * cols + s;
        push(m, [m.p[v * 3]!, m.p[v * 3 + 1]!, m.p[v * 3 + 2]!], n, 0.5, 0.5);
      }
      for (let s = 0; s < seg; s++) m.i.push(base, base + 1 + s, base + 2 + s);
    }
  return fixWinding(m);
}

/** A smooth path through points (Catmull-Rom), `steps` points per span. */
export function curve(pts: V3[], steps = 6): V3[] {
  const out: V3[] = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const p0 = pts[Math.max(0, k - 1)]!,
      p1 = pts[k]!,
      p2 = pts[k + 1]!,
      p3 = pts[Math.min(pts.length - 1, k + 2)]!;
    for (let s = 0; s < steps; s++) {
      const t = s / steps,
        t2 = t * t,
        t3 = t2 * t;
      out.push(
        [0, 1, 2].map(
          (i) =>
            0.5 *
            (2 * p1[i]! +
              (-p0[i]! + p2[i]!) * t +
              (2 * p0[i]! - 5 * p1[i]! + 4 * p2[i]! - p3[i]!) * t2 +
              (-p0[i]! + 3 * p1[i]! - 3 * p2[i]! + p3[i]!) * t3),
        ) as V3,
      );
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

/** Ear-clipping triangulation of a simple polygon (counter-clockwise or not). */
export function triangulate(poly: [number, number][]): number[] {
  const n = poly.length;
  let area = 0;
  for (let k = 0; k < n; k++) {
    const [x1, y1] = poly[k]!,
      [x2, y2] = poly[(k + 1) % n]!;
    area += x1 * y2 - x2 * y1;
  }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const out: number[] = [];
  const inside = (
    p: [number, number],
    a: [number, number],
    b: [number, number],
    c: [number, number],
  ) => {
    const s = (q: [number, number], r: [number, number], t: [number, number]) =>
      (q[0] - t[0]) * (r[1] - t[1]) - (r[0] - t[0]) * (q[1] - t[1]);
    const d1 = s(p, a, b),
      d2 = s(p, b, c),
      d3 = s(p, c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length]!,
        ib = idx[k]!,
        ic = idx[(k + 1) % idx.length]!;
      const a = poly[ia]!,
        b = poly[ib]!,
        c = poly[ic]!;
      const cr = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cr <= 0) continue;
      if (idx.some((j) => j !== ia && j !== ib && j !== ic && inside(poly[j]!, a, b, c))) continue;
      out.push(ia, ib, ic);
      idx.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) out.push(idx[0]!, idx[1]!, idx[2]!);
  return out;
}

/**
 * Extrudes a 2D outline (x, y) along Z from -depth/2 to +depth/2, with flat caps. UVs: caps by
 * x and y in metres, sides along the outline.
 */
export function extrude(poly: [number, number][], depth: number, uvs = 1): Mesh {
  const m = empty();
  const tri = triangulate(poly);
  for (const z of [depth / 2, -depth / 2]) {
    const n: V3 = [0, 0, z > 0 ? 1 : -1];
    const base = vcount(m);
    for (const [x, y] of poly) push(m, [x, y, z], n, x * uvs, y * uvs);
    for (let t = 0; t < tri.length; t += 3)
      if (z > 0) m.i.push(base + tri[t]!, base + tri[t + 1]!, base + tri[t + 2]!);
      else m.i.push(base + tri[t]!, base + tri[t + 2]!, base + tri[t + 1]!);
  }
  let len = 0;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k]!,
      b = poly[(k + 1) % poly.length]!;
    const ex = b[0] - a[0],
      ey = b[1] - a[1];
    const l = Math.hypot(ex, ey) || 1;
    const n: V3 = [ey / l, -ex / l, 0];
    const base = vcount(m);
    push(m, [a[0], a[1], -depth / 2], n, len * uvs, 0);
    push(m, [b[0], b[1], -depth / 2], n, (len + l) * uvs, 0);
    push(m, [b[0], b[1], depth / 2], n, (len + l) * uvs, depth * uvs);
    push(m, [a[0], a[1], depth / 2], n, len * uvs, depth * uvs);
    m.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    len += l;
  }
  return fixWinding(m);
}

/** A flat rectangle in the XY plane facing +Z (both sides when `double`). UV 0..1. */
export function plane(w: number, h: number, double = false): Mesh {
  const m = empty();
  const add1 = (z: number, n: V3) => {
    const base = vcount(m);
    push(m, [-w / 2, -h / 2, z], n, 0, 0);
    push(m, [w / 2, -h / 2, z], n, 1, 0);
    push(m, [w / 2, h / 2, z], n, 1, 1);
    push(m, [-w / 2, h / 2, z], n, 0, 1);
    if (n[2] > 0) m.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else m.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  add1(0, [0, 0, 1]);
  if (double) add1(-0.001, [0, 0, -1]);
  return m;
}

/** A flat outline (x, y) as a one-sided or two-sided shape in the XY plane, UVs from the bounds. */
export function flat(poly: [number, number][], double = true): Mesh {
  const m = empty();
  const xs = poly.map((p) => p[0]),
    ys = poly.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const tri = triangulate(poly);
  for (const side of double ? [1, -1] : [1]) {
    const base = vcount(m);
    for (const [x, y] of poly)
      push(
        m,
        [x, y, side > 0 ? 0 : -0.002],
        [0, 0, side],
        (x - x0) / (x1 - x0),
        (y - y0) / (y1 - y0),
      );
    for (let t = 0; t < tri.length; t += 3)
      if (side > 0) m.i.push(base + tri[t]!, base + tri[t + 1]!, base + tri[t + 2]!);
      else m.i.push(base + tri[t]!, base + tri[t + 2]!, base + tri[t + 1]!);
  }
  return m;
}

/** A gear outline: `teeth` teeth between radius r0 (root) and r1 (tip). */
export function gearOutline(teeth: number, r0: number, r1: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < teeth; k++) {
    const a = (k / teeth) * Math.PI * 2,
      w = (Math.PI * 2) / teeth;
    for (const [f, r] of [
      [0, r0],
      [0.18, r1],
      [0.5, r1],
      [0.68, r0],
    ] as const)
      out.push([Math.cos(a + f * w) * r, Math.sin(a + f * w) * r]);
  }
  return out;
}

/** Darkens creases: colour falls toward `low` where a point sits below its neighbours (by height). */
export function aoByHeight(m: Mesh, y0: number, y1: number, low = 0.55): Mesh {
  return shade(m, (p) => low + (1 - low) * Math.min(1, Math.max(0, (p[1] - y0) / (y1 - y0))));
}
