/**
 * Soft blob shadows: one dark disc under every object that has a shadow radius, laid on the road
 * (in the road's own plane, so a banked bend or a loop gets a tilted shadow) or on the ground.
 * All the discs are thin instances of one mesh, so they are a single draw call.
 */
import { Color3, type Mesh, type Scene, StandardMaterial } from "./babylon3d.ts";
import { makeMesh, untoned } from "./build.ts";
import { type MeshData, addIndexedTriangle, emptyMesh } from "./mesh-data.ts";
import type { RoadIndex } from "./road-index.ts";
import { cross3, norm3 } from "./vec.ts";
import type { ShadowSpot } from "./objects.ts";

export interface ShadowPlace {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** The radius to draw: shrinks as the object rises off the ground. */
  readonly radius: number;
}

const LIFT = 0.06;

/** Where a spot's shadow lies, or null when the object is too high to cast one. */
export function placeShadow(
  spot: ShadowSpot,
  roads: RoadIndex | null,
  ground: (x: number, z: number) => number,
  roadUp: (road: number, sample: number) => readonly [number, number, number],
): ShadowPlace | null {
  const hit = roads?.nearest(spot.x, spot.y, spot.z, 20) ?? null;
  if (hit && Math.abs(hit.lat) < hit.half + 1.5 && hit.height > -1.2 && hit.height < 30) {
    const up = roadUp(hit.road, hit.sample);
    const h = Math.max(0, hit.height);
    return {
      x: spot.x - up[0] * (hit.height - LIFT),
      y: spot.y - up[1] * (hit.height - LIFT),
      z: spot.z - up[2] * (hit.height - LIFT),
      nx: up[0],
      ny: up[1],
      nz: up[2],
      radius: spot.radius / (1 + h * 0.14),
    };
  }
  const gy = ground(spot.x, spot.z);
  const h = spot.y - gy;
  if (h > 30 || h < -1) return null;
  return {
    x: spot.x,
    y: gy + LIFT,
    z: spot.z,
    nx: 0,
    ny: 1,
    nz: 0,
    radius: spot.radius / (1 + Math.max(0, h) * 0.14),
  };
}

/** A fan of three rings, black, from half opaque at the middle to clear at the rim. */
export function shadowDisc(segments = 18): MeshData {
  const m = emptyMesh();
  const rings = [
    [0, 0.66],
    [0.55, 0.5],
    [1, 0],
  ] as const;
  m.positions.push(0, 0, 0);
  m.normals.push(0, 1, 0);
  m.colors.push(0, 0, 0, rings[0][1]);
  for (let r = 1; r < rings.length; r++) {
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      m.positions.push(Math.cos(a) * rings[r]![0], 0, Math.sin(a) * rings[r]![0]);
      m.normals.push(0, 1, 0);
      m.colors.push(0, 0, 0, rings[r]![1]);
    }
  }
  const ring = (r: number, i: number): number => 1 + (r - 1) * segments + (i % segments);
  for (let i = 0; i < segments; i++) {
    addIndexedTriangle(m, 0, ring(1, i), ring(1, i + 1), [0, 1, 0]);
    addIndexedTriangle(m, ring(1, i), ring(2, i), ring(2, i + 1), [0, 1, 0]);
    addIndexedTriangle(m, ring(1, i), ring(2, i + 1), ring(1, i + 1), [0, 1, 0]);
  }
  return m;
}

export class BlobShadows {
  private readonly mesh: Mesh;
  private readonly buffer: Float32Array;

  constructor(
    scene: Scene,
    readonly cap = 400,
  ) {
    const mat = new StandardMaterial("blob-shadow", scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.disableLighting = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.zOffset = -4;
    mat.zOffsetUnits = -4;
    this.mesh = makeMesh(scene, "blob-shadows", shadowDisc(), untoned(scene, mat));
    this.mesh.hasVertexAlpha = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.buffer = new Float32Array(cap * 16);
    this.mesh.thinInstanceSetBuffer("matrix", this.buffer, 16, false);
    this.mesh.thinInstanceCount = 0;
  }

  update(places: readonly ShadowPlace[]): void {
    const n = Math.min(places.length, this.cap);
    const b = this.buffer;
    for (let i = 0; i < n; i++) {
      const p = places[i]!;
      const up: [number, number, number] = [p.nx, p.ny, p.nz];
      const r = norm3(cross3(up, [0, 0, 1]), [1, 0, 0]);
      const f = norm3(cross3(r, up), [0, 0, 1]);
      const o = i * 16;
      b[o] = r[0] * p.radius;
      b[o + 1] = r[1] * p.radius;
      b[o + 2] = r[2] * p.radius;
      b[o + 3] = 0;
      b[o + 4] = up[0];
      b[o + 5] = up[1];
      b[o + 6] = up[2];
      b[o + 7] = 0;
      b[o + 8] = f[0] * p.radius;
      b[o + 9] = f[1] * p.radius;
      b[o + 10] = f[2] * p.radius;
      b[o + 11] = 0;
      b[o + 12] = p.x;
      b[o + 13] = p.y;
      b[o + 14] = p.z;
      b[o + 15] = 1;
    }
    this.mesh.thinInstanceCount = n;
    this.mesh.thinInstanceBufferUpdated("matrix");
  }

  dispose(): void {
    this.mesh.material?.dispose();
    this.mesh.dispose();
  }
}
