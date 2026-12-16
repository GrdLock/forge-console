/**
 * Soft bodies: masses (chains of balls of any radius) that melt into each other where they meet,
 * turned into one skin by naive surface nets. The same field says what colour a place is, which
 * bones move it and how deep in a fold it lies.
 */
import type { Material } from "../paint/materials.ts";
import { type Mesh, outward } from "./mesh.ts";
import { type V3, len, sub, unit } from "./vec.ts";

export interface Mass {
  /** `[x, y, z, radius]` along the mass. */
  readonly pts: readonly (readonly [number, number, number, number])[];
  readonly squash: V3;
  readonly bone: number;
  readonly color: string;
  readonly material: Material;
  /** How softly it melts into the others, metres. */
  readonly blend: number;
}

/** Distance to one mass (about: exact for a ball), negative inside. */
export function massDistance(m: Mass, x: number, y: number, z: number): number {
  const c = m.pts[0]!;
  const [sx, sy, sz] = m.squash;
  // squash about the mass's first point
  const px = (x - c[0]) / sx + c[0];
  const py = (y - c[1]) / sy + c[1];
  const pz = (z - c[2]) / sz + c[2];
  let best = Infinity;
  if (m.pts.length === 1)
    best = Math.sqrt((px - c[0]) ** 2 + (py - c[1]) ** 2 + (pz - c[2]) ** 2) - c[3];
  for (let k = 0; k + 1 < m.pts.length; k++) {
    const [a, b] = [m.pts[k]!, m.pts[k + 1]!];
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = dx * dx + dy * dy + dz * dz || 1e-9;
    let t = ((px - a[0]) * dx + (py - a[1]) * dy + (pz - a[2]) * dz) / l;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const [qx, qy, qz] = [px - a[0] - dx * t, py - a[1] - dy * t, pz - a[2] - dz * t];
    const d = Math.sqrt(qx * qx + qy * qy + qz * qz) - (a[3] + (b[3] - a[3]) * t);
    if (d < best) best = d;
  }
  return best * Math.min(sx, sy, sz);
}

export function field(masses: readonly Mass[], x: number, y: number, z: number): number {
  let d = Infinity;
  for (const m of masses) {
    const e = massDistance(m, x, y, z);
    const k = m.blend;
    if (d === Infinity || e > d + k) d = Math.min(d, e);
    else if (e < d - k) d = e;
    else {
      const h = 0.5 + (0.5 * (d - e)) / k;
      d = d + (e - d) * h - k * h * (1 - h);
    }
  }
  return d;
}
export function slope(masses: readonly Mass[], p: V3, e: number): V3 {
  const f = (x: number, y: number, z: number) => field(masses, p[0] + x, p[1] + y, p[2] + z);
  return unit([f(e, 0, 0) - f(-e, 0, 0), f(0, e, 0) - f(0, -e, 0), f(0, 0, e) - f(0, 0, -e)]);
}

/** The masses' box with room round it. */
export function boxOf(masses: readonly Mass[]): [V3, V3] {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const m of masses)
    for (const p of m.pts)
      for (let i = 0; i < 3; i++) {
        const c = m.pts[0]![i]! + (p[i]! - m.pts[0]![i]!) * m.squash[i]!;
        const r = p[3] * m.squash[i]! + m.blend * 0.3;
        lo[i] = Math.min(lo[i]!, c - r);
        hi[i] = Math.max(hi[i]!, c + r);
      }
  return [lo as unknown as V3, hi as unknown as V3];
}

/** The skin of the masses at `cell` metres a step. */
export function skin(masses: readonly Mass[], cell: number): Mesh {
  const [lo, hi] = boxOf(masses);
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i]! - lo[i]!) / cell) + 4) as [
    number,
    number,
    number,
  ];
  const at = (i: number, k: number) => lo[k]! + (i - 1.5) * cell;
  const [nx, ny, nz] = n;
  const v = new Float32Array(nx * ny * nz).fill(1);
  const id = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  // blocks far from the surface are skipped whole
  const B = 4;
  const far = cell * B * 0.9;
  for (let bz = 0; bz < nz; bz += B)
    for (let by = 0; by < ny; by += B)
      for (let bx = 0; bx < nx; bx += B) {
        const c = field(masses, at(bx + 1.5, 0), at(by + 1.5, 1), at(bz + 1.5, 2));
        const near = Math.abs(c) < far * 1.6;
        for (let z = bz; z < Math.min(nz, bz + B); z++)
          for (let y = by; y < Math.min(ny, by + B); y++)
            for (let x = bx; x < Math.min(nx, bx + B); x++)
              v[id(x, y, z)] = near ? field(masses, at(x, 0), at(y, 1), at(z, 2)) : c;
      }
  const m: Mesh = { p: [], n: [], q: [] };
  const vert = new Int32Array(v.length).fill(-1);
  const edges = [
    [0, 1],
    [0, 2],
    [0, 4],
    [1, 3],
    [1, 5],
    [2, 3],
    [2, 6],
    [3, 7],
    [4, 5],
    [4, 6],
    [5, 7],
    [6, 7],
  ] as const;
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const c = [0, 1, 2, 3, 4, 5, 6, 7].map(
          (k) => v[id(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))]!,
        );
        const inside = c.filter((d) => d < 0).length;
        if (inside === 0 || inside === 8) continue;
        let [sx, sy, sz, hits] = [0, 0, 0, 0];
        for (const [a, b] of edges) {
          const [da, db] = [c[a]!, c[b]!];
          if (da < 0 === db < 0) continue;
          const t = da / (da - db);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          hits++;
        }
        let p: V3 = [at(x + sx / hits, 0), at(y + sy / hits, 1), at(z + sz / hits, 2)];
        // pull it onto the true surface, never further than a step
        for (let i = 0; i < 2; i++) {
          const d = field(masses, ...p);
          const g = slope(masses, p, cell * 0.25);
          const k = Math.max(-cell * 0.5, Math.min(cell * 0.5, d));
          p = [p[0] - g[0] * k, p[1] - g[1] * k, p[2] - g[2] * k];
        }
        vert[id(x, y, z)] = m.p.length;
        m.p.push(p);
        m.n.push(slope(masses, p, cell * 0.35));
      }
  const quad = (a: number, b: number, c: number, d: number) => {
    const k = [vert[a]!, vert[b]!, vert[c]!, vert[d]!] as const;
    if (k.every((i) => i >= 0)) m.q.push(k);
  };
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const here = v[id(x, y, z)]! < 0;
        if (here !== v[id(x + 1, y, z)]! < 0)
          quad(id(x, y - 1, z - 1), id(x, y, z - 1), id(x, y, z), id(x, y - 1, z));
        if (here !== v[id(x, y + 1, z)]! < 0)
          quad(id(x - 1, y, z - 1), id(x, y, z - 1), id(x, y, z), id(x - 1, y, z));
        if (here !== v[id(x, y, z + 1)]! < 0)
          quad(id(x - 1, y - 1, z), id(x, y - 1, z), id(x, y, z), id(x - 1, y, z));
      }
  return outward(m);
}

/** The bones that move a place: the nearest masses' bones, at most four, adding up to one. */
export function weights(masses: readonly Mass[], p: V3): [number[], number[]] {
  const near = new Map<number, number>();
  for (const m of masses) {
    const d = massDistance(m, ...p);
    const soft = Math.max(0.004, 0.22 * Math.max(...m.pts.map((q) => q[3])));
    const w = Math.exp(-Math.max(0, d) / soft);
    near.set(m.bone, Math.max(near.get(m.bone) ?? 0, w));
  }
  const top = [...near].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  if (!(sum > 1e-9))
    return [
      [masses[0]?.bone ?? 0, 0, 0, 0],
      [1, 0, 0, 0],
    ];
  const pad = [0, 0, 0, 0];
  return [pad.map((_, i) => top[i]?.[0] ?? 0), pad.map((_, i) => (top[i]?.[1] ?? 0) / sum)];
}
/** The mass whose colour a place has. */
export function nearest(masses: readonly Mass[], p: V3): Mass {
  let best = masses[0]!;
  let d = Infinity;
  for (const m of masses) {
    const e = massDistance(m, ...p);
    if (e < d - 1e-6) [best, d] = [m, e];
  }
  return best;
}
export const apart = (a: V3, b: V3): number => len(sub(a, b));
