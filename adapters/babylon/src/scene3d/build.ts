/** Mesh data into Babylon meshes, and the few materials the whole renderer shares. */
import { Color3, Mesh, StandardMaterial, type Scene, VertexData } from "./babylon3d.ts";
import type { MeshData } from "./mesh-data.ts";

export interface Materials {
  /** Vertex-coloured, lit by the sun and the sky. */
  readonly lit: StandardMaterial;
  /** Vertex-coloured, not shaded. */
  readonly glow: StandardMaterial;
  /** Lit marks laid on the road. */
  readonly decal: StandardMaterial;
  /** Glowing marks laid on the road. */
  readonly decalGlow: StandardMaterial;
}

function base(scene: Scene, name: string): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.White();
  m.specularColor = Color3.Black();
  m.emissiveColor = Color3.Black();
  return m;
}

export function createMaterials(scene: Scene): Materials {
  const lit = base(scene, "lit");
  const glow = base(scene, "glow");
  glow.disableLighting = true;
  glow.emissiveColor = Color3.White();
  const decal = base(scene, "decal");
  decal.zOffset = -2;
  decal.zOffsetUnits = -2;
  const decalGlow = base(scene, "decal-glow");
  decalGlow.disableLighting = true;
  decalGlow.emissiveColor = Color3.White();
  decalGlow.zOffset = -3;
  decalGlow.zOffsetUnits = -3;
  return { lit, glow, decal, decalGlow };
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
  return mesh;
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
  return m;
}
