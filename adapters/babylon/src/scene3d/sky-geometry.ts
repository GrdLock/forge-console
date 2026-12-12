/** The sky as mesh data: the gradient dome, the sun's disc, stars and clouds. Pure. */
import {
  type MeshData,
  addFacet,
  addIndexedTriangle,
  appendMesh,
  emptyMesh,
  transformMesh,
} from "./mesh-data.ts";
import { partGeometry } from "./primitives.ts";
import { type RGB, type V3, cross3, mixRgb, norm3, rng, smoothstep } from "./vec.ts";

/**
 * A unit dome that is seen from inside: the fog's colour at and below the horizon (so far
 * ground and sky meet without a seam), then the horizon colour, then `top` overhead.
 */
export function domeData(top: RGB, horizon: RGB, fog: RGB, lon = 32, lat = 24): MeshData {
  const m = emptyMesh();
  // rings from straight down to straight up
  for (let j = 0; j <= lat; j++) {
    const phi = -Math.PI / 2 + (Math.PI * j) / lat;
    const e = Math.sin(phi);
    const c: RGB =
      e <= 0
        ? fog
        : e < 0.22
          ? mixRgb(fog, horizon, smoothstep(0, 0.22, e))
          : mixRgb(horizon, top, Math.pow(smoothstep(0.22, 0.9, e), 0.9));
    for (let i = 0; i <= lon; i++) {
      const a = (i / lon) * Math.PI * 2;
      m.positions.push(Math.cos(phi) * Math.cos(a), e, Math.cos(phi) * Math.sin(a));
      m.normals.push(-Math.cos(phi) * Math.cos(a), -e, -Math.cos(phi) * Math.sin(a));
      m.colors.push(c[0], c[1], c[2], 1);
    }
  }
  const idx = (i: number, j: number): number => j * (lon + 1) + i;
  for (let j = 0; j < lat; j++) {
    for (let i = 0; i < lon; i++) {
      const a = idx(i, j);
      const b = idx(i + 1, j);
      const c = idx(i, j + 1);
      const d = idx(i + 1, j + 1);
      const centre: V3 = [
        m.positions[a * 3]! + m.positions[d * 3]!,
        m.positions[a * 3 + 1]! + m.positions[d * 3 + 1]!,
        m.positions[a * 3 + 2]! + m.positions[d * 3 + 2]!,
      ];
      const inward: V3 = [-centre[0], -centre[1], -centre[2]];
      addIndexedTriangle(m, a, c, d, inward);
      addIndexedTriangle(m, a, d, b, inward);
    }
  }
  return m;
}

/** A disc on the unit sphere around direction `dir`, fading from `alphaCentre` to `alphaEdge`. */
export function discOnSky(
  dir: V3,
  radius: number,
  color: RGB,
  alphaCentre: number,
  alphaEdge: number,
  segments = 20,
): MeshData {
  const n = norm3(dir);
  const ref: V3 = Math.abs(n[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const u = norm3(cross3(ref, n));
  const v = norm3(cross3(n, u));
  const m = emptyMesh();
  m.positions.push(n[0], n[1], n[2]);
  m.normals.push(-n[0], -n[1], -n[2]);
  m.colors.push(color[0], color[1], color[2], alphaCentre);
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const p: V3 = [
      n[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * radius,
      n[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * radius,
      n[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * radius,
    ];
    m.positions.push(p[0], p[1], p[2]);
    m.normals.push(-n[0], -n[1], -n[2]);
    m.colors.push(color[0], color[1], color[2], alphaEdge);
  }
  for (let i = 0; i < segments; i++) {
    addIndexedTriangle(m, 0, 1 + i, 1 + ((i + 1) % segments), [-n[0], -n[1], -n[2]]);
  }
  return m;
}

/** Little four-pointed stars in the upper sky (positions on the unit sphere). */
export function starData(seed: number, count: number): MeshData {
  const r = rng(seed);
  const m = emptyMesh();
  for (let k = 0; k < count; k++) {
    const e = 0.08 + r() * 0.92;
    const a = r() * Math.PI * 2;
    const c = Math.sqrt(1 - e * e);
    const dir: V3 = [c * Math.cos(a), e, c * Math.sin(a)];
    const size = 0.0035 + r() * 0.004;
    const u = norm3(cross3([0, 1, 0], dir));
    const v = norm3(cross3(dir, u));
    const p = (a1: number, b1: number): V3 => [
      dir[0] + (u[0] * a1 + v[0] * b1) * size,
      dir[1] + (u[1] * a1 + v[1] * b1) * size,
      dir[2] + (u[2] * a1 + v[2] * b1) * size,
    ];
    const tone: RGB = r() < 0.2 ? [1, 0.93, 0.7] : [0.92, 0.95, 1];
    addFacet(m, [p(1, 0), p(0, 1), p(-1, 0), p(0, -1)], tone, [-dir[0], -dir[1], -dir[2]]);
  }
  return m;
}

/** A cluster of flat-bottomed puffs about 1 unit across, shaded for an unlit material. */
export function cloudData(seed: number): MeshData {
  const r = rng(seed);
  const m = emptyMesh();
  const puffs = 4 + Math.floor(r() * 3);
  for (let i = 0; i < puffs; i++) {
    const w = 0.28 + r() * 0.22;
    const part = partGeometry(
      { s: "sphere", p: [0, 0, 0], size: [w, w * 0.6, w * 0.9], c: "#ffffff" },
      [1, 1, 1],
      [1, 1, 1],
    );
    transformMesh(part, null, [
      (i / (puffs - 1) - 0.5) * 0.9 + (r() - 0.5) * 0.1,
      (r() - 0.2) * 0.1,
      (r() - 0.5) * 0.18,
    ]);
    appendMesh(m, part);
  }
  // light from above: the tops are white, the undersides a soft grey-blue
  for (let i = 0; i < m.colors.length; i += 4) {
    const ny = m.normals[(i / 4) * 3 + 1]!;
    const k = 0.74 + 0.26 * (ny * 0.5 + 0.5);
    m.colors[i] = Math.min(1, k + 0.02);
    m.colors[i + 1] = Math.min(1, k + 0.03);
    m.colors[i + 2] = Math.min(1, k + 0.06);
  }
  return m;
}
