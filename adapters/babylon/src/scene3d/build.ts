/** Mesh data into Babylon meshes, and the few materials the whole renderer shares. */
import {
  Color3,
  ImageProcessingConfiguration,
  Mesh,
  MultiMaterial,
  StandardMaterial,
  SubMesh,
  type Scene,
  VertexData,
} from "./babylon3d.ts";
import type { SurfaceKind } from "./lib.ts";
import type { MeshData } from "./mesh-data.ts";
import type { SurfaceTextures } from "./textures.ts";
import { KIND_SPECS, kindOfId } from "./texture-paint.ts";

export interface Materials {
  /** Vertex-coloured, lit by the sun and the sky. */
  readonly lit: StandardMaterial;
  /** Vertex-coloured, not shaded. */
  readonly glow: StandardMaterial;
  /** Lit marks laid on the road. */
  readonly decal: StandardMaterial;
  /** Glowing marks laid on the road. */
  readonly decalGlow: StandardMaterial;
  /** The shared textured material of a surface kind (vertex tints colour it). */
  kind(kind: SurfaceKind): StandardMaterial;
  /** Turns the normal maps of every surface on or off (a tier change). */
  setBump(on: boolean): void;
  /** Every material of the set, to be disposed. */
  dispose(): void;
}

const untonedBy = new WeakMap<Scene, ImageProcessingConfiguration>();

/**
 * Takes a material out of the scene's tone mapping, contrast and vignette: the sky, glowing parts,
 * effects and marks on the road keep the colours the data gave them (only lit surfaces are mapped).
 */
export function untoned<T extends StandardMaterial>(scene: Scene, m: T): T {
  let cfg = untonedBy.get(scene);
  if (!cfg) {
    cfg = new ImageProcessingConfiguration();
    cfg.toneMappingEnabled = false;
    cfg.vignetteEnabled = false;
    cfg.exposure = 1;
    cfg.contrast = 1;
    untonedBy.set(scene, cfg);
  }
  m.imageProcessingConfiguration = cfg;
  return m;
}

function base(scene: Scene, name: string): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.White();
  m.specularColor = Color3.Black();
  m.emissiveColor = Color3.Black();
  m.maxSimultaneousLights = 6;
  return m;
}

export function createMaterials(scene: Scene, textures: SurfaceTextures | null = null): Materials {
  const lit = base(scene, "lit");
  const glow = base(scene, "glow");
  glow.disableLighting = true;
  glow.emissiveColor = Color3.White();
  untoned(scene, glow);
  const decal = base(scene, "decal");
  decal.zOffset = -2;
  decal.zOffsetUnits = -2;
  const decalGlow = base(scene, "decal-glow");
  decalGlow.disableLighting = true;
  decalGlow.emissiveColor = Color3.White();
  untoned(scene, decalGlow);
  decalGlow.zOffset = -3;
  decalGlow.zOffsetUnits = -3;
  const byKind = new Map<SurfaceKind, StandardMaterial>();
  let bump = textures !== null;
  return {
    lit,
    glow,
    decal,
    decalGlow,
    kind(kind) {
      if (!textures) return lit;
      let m = byKind.get(kind);
      if (!m) {
        m = base(scene, `surface-${kind}`);
        const set = textures.get(kind);
        m.diffuseTexture = set.diffuse;
        if (bump && set.normal) m.bumpTexture = set.normal;
        byKind.set(kind, m);
      }
      return m;
    },
    setBump(on) {
      bump = on && textures !== null;
      for (const [kind, m] of byKind) {
        const set = textures!.get(kind);
        m.bumpTexture = bump && set.normal ? set.normal : null;
      }
    },
    dispose() {
      for (const m of byKind.values()) m.dispose();
      byKind.clear();
      for (const m of [lit, glow, decal, decalGlow]) m.dispose();
    },
  };
}

/** True when any vertex of the mesh has a surface kind. */
export function hasKinds(data: MeshData): boolean {
  for (const k of data.kinds) if (k !== 0) return true;
  return false;
}

/**
 * UVs from where a vertex is: the plane the face leans to most (the ground and roads read off
 * x and z, walls off one of the sides), in tiles of the kind's size. Every facet has its own
 * vertices, so no seam ever shows, and the grain lines up from one road piece to the next.
 */
export function projectUvs(data: MeshData, space: "world" | "model"): Float32Array {
  const n = data.positions.length / 3;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const kind = kindOfId(data.kinds[i] ?? 0);
    const spec = kind ? KIND_SPECS[kind] : null;
    const tile = spec ? (space === "world" ? spec.tile : spec.modelTile) : 1;
    const x = data.positions[i * 3]! / tile;
    const y = data.positions[i * 3 + 1]! / tile;
    const z = data.positions[i * 3 + 2]! / tile;
    const ax = Math.abs(data.normals[i * 3]!);
    const ay = Math.abs(data.normals[i * 3 + 1]!);
    const az = Math.abs(data.normals[i * 3 + 2]!);
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x;
      uv[i * 2 + 1] = z;
    } else if (ax >= az) {
      uv[i * 2] = z;
      uv[i * 2 + 1] = y;
    } else {
      uv[i * 2] = x;
      uv[i * 2 + 1] = y;
    }
  }
  return uv;
}

/**
 * A lit mesh whose facets may have surface kinds: textured with the shared surface materials
 * (one sub-mesh per kind, under a multi-material when there are several), plain lit where a
 * facet has none. A mesh with no kinds is the plain lit mesh it always was.
 */
export function makeLitMesh(
  scene: Scene,
  name: string,
  data: MeshData,
  materials: Materials,
  space: "world" | "model" = "world",
): Mesh {
  if (!hasKinds(data)) return makeMesh(scene, name, data, materials.lit);
  const vertices = data.positions.length / 3;
  // triangles sorted by kind, so each kind is one run of indices (one sub-mesh)
  const tris = data.indices.length / 3;
  const order: number[] = [];
  for (let t = 0; t < tris; t++) order.push(t);
  const kindOfTri = (t: number): number => data.kinds[data.indices[t * 3]!] ?? 0;
  order.sort((a, b) => kindOfTri(a) - kindOfTri(b) || a - b);
  const indices: number[] = [];
  const runs: { kind: number; start: number; count: number }[] = [];
  for (const t of order) {
    const k = kindOfTri(t);
    let run = runs[runs.length - 1];
    if (!run || run.kind !== k) runs.push((run = { kind: k, start: indices.length, count: 0 }));
    indices.push(data.indices[t * 3]!, data.indices[t * 3 + 1]!, data.indices[t * 3 + 2]!);
    run.count += 3;
  }
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = new Float32Array(data.positions);
  vd.normals = new Float32Array(data.normals);
  vd.colors = new Float32Array(data.colors);
  vd.uvs = projectUvs(data, space);
  vd.indices = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  vd.applyToMesh(mesh, false);
  const matFor = (id: number): StandardMaterial => {
    const kind = kindOfId(id);
    return kind ? materials.kind(kind) : materials.lit;
  };
  if (runs.length === 1) {
    mesh.material = matFor(runs[0]!.kind);
  } else {
    const multi = new MultiMaterial(`${name}-multi`, scene);
    mesh.subMeshes = [];
    runs.forEach((run, i) => {
      multi.subMaterials.push(matFor(run.kind));
      new SubMesh(i, 0, vertices, run.start, run.count, mesh);
    });
    mesh.material = multi;
  }
  mesh.isPickable = false;
  return mesh;
}

/** A mesh from plain data (positions, normals, colours, indices). */
export function makeMesh(
  scene: Scene,
  name: string,
  data: MeshData,
  material: StandardMaterial | null,
): Mesh {
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = new Float32Array(data.positions);
  vd.normals = new Float32Array(data.normals);
  vd.colors = new Float32Array(data.colors);
  vd.indices =
    data.positions.length / 3 > 65535
      ? new Uint32Array(data.indices)
      : new Uint16Array(data.indices);
  vd.applyToMesh(mesh, false);
  if (material) mesh.material = material;
  mesh.isPickable = false;
  mesh.metadata = { color: meanColor(data) };
  return mesh;
}

/** The mean vertex colour of a mesh: what a glowing mesh blooms in. */
function meanColor(data: MeshData): [number, number, number] {
  const n = data.colors.length / 4;
  if (n === 0) return [1, 1, 1];
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    r += data.colors[i * 4]!;
    g += data.colors[i * 4 + 1]!;
    b += data.colors[i * 4 + 2]!;
  }
  return [r / n, g / n, b / n];
}

/** Makes a mesh that never moves cheap: frozen matrix and normals, bounds fixed. */
export function freezeStatic(mesh: Mesh): void {
  mesh.freezeWorldMatrix();
  mesh.freezeNormals();
  mesh.doNotSyncBoundingInfo = true;
}

/** An alpha-blended unlit material of one colour. */
export function alphaMaterial(
  scene: Scene,
  name: string,
  color: Color3,
  alpha: number,
): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.emissiveColor = color;
  m.disableLighting = true;
  m.alpha = alpha;
  m.backFaceCulling = false;
  return untoned(scene, m);
}
