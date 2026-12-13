/**
 * Plain mesh data (flat arrays) and the helpers that build it: every facet is its own set of
 * vertices with its own normal (flat shading) and a colour, and is wound so that its normal
 * points the way a caller's hint says. Babylon turns the arrays into meshes elsewhere, so all of
 * this runs and is tested in Node.
 */
import { type RGB, type V3, cross3, dot3, norm3 } from "./vec.ts";

export interface MeshData {
  /** x, y, z per vertex. */
  positions: number[];
  /** x, y, z per vertex. */
  normals: number[];
  /** r, g, b, a per vertex. */
  colors: number[];
  indices: number[];
  /**
   * The surface kind of each vertex (0 none, else `kindId`), filled in as facets are added; it
   * may be shorter than the vertices, and a missing entry means none.
   */
  kinds: number[];
  /** The kind the next facets get. */
  kind: number;
}

export const emptyMesh = (): MeshData => ({
  positions: [],
  normals: [],
  colors: [],
  indices: [],
  kinds: [],
  kind: 0,
});

/** Brings `kinds` up to the vertex count (the vertices pushed without a kind are of none). */
function padKinds(m: MeshData): void {
  const n = m.positions.length / 3;
  while (m.kinds.length < n) m.kinds.push(0);
}

/** Gives every vertex of a mesh one surface kind (a mesh of one kind, such as the ground). */
export function setAllKinds(m: MeshData, kind: number): void {
  m.kinds = new Array<number>(m.positions.length / 3).fill(kind);
  m.kind = kind;
}

export const vertexCount = (m: MeshData): number => m.positions.length / 3;
export const triangleCount = (m: MeshData): number => m.indices.length / 3;
export const isEmpty = (m: MeshData): boolean => m.indices.length === 0;

/** Adds `src` to `dst` (optionally moved by `offset`). */
export function appendMesh(dst: MeshData, src: MeshData, offset: V3 = [0, 0, 0]): void {
  const base = dst.positions.length / 3;
  padKinds(dst);
  for (let i = 0; i < src.positions.length / 3; i++) dst.kinds.push(src.kinds[i] ?? 0);
  for (let i = 0; i < src.positions.length; i += 3) {
    dst.positions.push(
      src.positions[i]! + offset[0],
      src.positions[i + 1]! + offset[1],
      src.positions[i + 2]! + offset[2],
    );
  }
  for (const v of src.normals) dst.normals.push(v);
  for (const v of src.colors) dst.colors.push(v);
  for (const i of src.indices) dst.indices.push(base + i);
}

/** A rotation as 3 x 3 row-major, applied to column vectors. */
export type Mat3 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export const IDENTITY3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

const mulMat3 = (a: Mat3, b: Mat3): Mat3 => {
  const o: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      o.push(a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!);
    }
  }
  return o as unknown as Mat3;
};

/**
 * Rotation about x, y and z in degrees, the way Babylon's `rotation` turns a node: about z
 * first, then x, then y (so a model written for any engine's Euler angles reads the same).
 */
export function eulerMatrix(xDeg: number, yDeg: number, zDeg: number): Mat3 {
  const rad = Math.PI / 180;
  const [cx, sx] = [Math.cos(xDeg * rad), Math.sin(xDeg * rad)];
  const [cy, sy] = [Math.cos(yDeg * rad), Math.sin(yDeg * rad)];
  const [cz, sz] = [Math.cos(zDeg * rad), Math.sin(zDeg * rad)];
  const rx: Mat3 = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const ry: Mat3 = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const rz: Mat3 = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  return mulMat3(ry, mulMat3(rx, rz));
}

export const applyMat3 = (m: Mat3, v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

/** Turns the mesh by `rot` and then moves it by `offset`, in place. */
export function transformMesh(m: MeshData, rot: Mat3 | null, offset: V3 = [0, 0, 0]): MeshData {
  for (let i = 0; i < m.positions.length; i += 3) {
    let p: V3 = [m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!];
    if (rot) p = applyMat3(rot, p);
    m.positions[i] = p[0] + offset[0];
    m.positions[i + 1] = p[1] + offset[1];
    m.positions[i + 2] = p[2] + offset[2];
    if (rot) {
      const n = applyMat3(rot, [m.normals[i]!, m.normals[i + 1]!, m.normals[i + 2]!]);
      m.normals[i] = n[0];
      m.normals[i + 1] = n[1];
      m.normals[i + 2] = n[2];
    }
  }
  return m;
}

/** Scales positions about the origin (normals are unchanged: scales here are uniform). */
export function scaleMesh(m: MeshData, k: number): MeshData {
  for (let i = 0; i < m.positions.length; i++) m.positions[i] = m.positions[i]! * k;
  return m;
}

/** Multiplies every colour by `k` (rgb only). */
export function tintMesh(m: MeshData, k: number): MeshData {
  for (let i = 0; i < m.colors.length; i += 4) {
    m.colors[i] = Math.min(1, m.colors[i]! * k);
    m.colors[i + 1] = Math.min(1, m.colors[i + 1]! * k);
    m.colors[i + 2] = Math.min(1, m.colors[i + 2]! * k);
  }
  return m;
}

/**
 * One flat facet of 3 or more coplanar points, in a fan. It is wound (and given its normal) so
 * the normal points toward `hint`; a facet with no area is dropped. Returns whether it was added.
 */
export function addFacet(
  m: MeshData,
  pts: readonly V3[],
  color: RGB,
  hint: V3,
  alpha = 1,
): boolean {
  if (pts.length < 3) return false;
  const a = pts[0]!;
  const b = pts[1]!;
  let best: V3 = [0, 0, 0];
  let bestLen = 0;
  // pick the corner pair with the largest area (a fan from a sliver would be worthless)
  for (let k = 2; k < pts.length; k++) {
    const c = pts[k]!;
    const n = cross3(
      [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      [c[0] - b[0], c[1] - b[1], c[2] - b[2]],
    );
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l > bestLen) {
      bestLen = l;
      best = n;
    }
  }
  if (bestLen < 1e-9) return false;
  // Babylon takes a triangle's normal as cross(p0 - p1, p2 - p1) (its own normal computation
  // does) and draws the face whose normal points at the viewer, so a front-facing triangle has
  // that product along the outward hint.
  const flip = dot3(best, hint) < 0;
  const outward: V3 = flip ? [-best[0], -best[1], -best[2]] : best;
  const normal = norm3(outward);
  const base = m.positions.length / 3;
  const order = flip ? [...pts].reverse() : pts;
  padKinds(m);
  for (const p of order) {
    m.kinds.push(m.kind);
    m.positions.push(p[0], p[1], p[2]);
    m.normals.push(normal[0], normal[1], normal[2]);
    m.colors.push(color[0], color[1], color[2], alpha);
  }
  for (let k = 1; k + 1 < order.length; k++) m.indices.push(base, base + k, base + k + 1);
  return true;
}

/** Axis-aligned bounds of a mesh as [minx, miny, minz, maxx, maxy, maxz] (zeros when empty). */
export function boundsOf(m: MeshData): [number, number, number, number, number, number] {
  if (m.positions.length === 0) return [0, 0, 0, 0, 0, 0];
  const b: [number, number, number, number, number, number] = [
    Infinity,
    Infinity,
    Infinity,
    -Infinity,
    -Infinity,
    -Infinity,
  ];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = m.positions[i + a]!;
      if (v < b[a]!) b[a] = v;
      if (v > b[a + 3]!) b[a + 3] = v;
    }
  }
  return b;
}

/**
 * One triangle into an indexed mesh whose vertices are already in `m`, wound so that its front
 * (cross(p0 - p1, p2 - p1) along the hint, as in addFacet) looks toward `hint`. Normals are the caller's.
 */
export function addIndexedTriangle(m: MeshData, a: number, b: number, c: number, hint: V3): void {
  const p = (i: number): V3 => [
    m.positions[i * 3]!,
    m.positions[i * 3 + 1]!,
    m.positions[i * 3 + 2]!,
  ];
  const [pa, pb, pc] = [p(a), p(b), p(c)];
  const n = cross3(
    [pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]],
    [pc[0] - pb[0], pc[1] - pb[1], pc[2] - pb[2]],
  );
  if (dot3(n, hint) < 0) m.indices.push(a, c, b);
  else m.indices.push(a, b, c);
}
