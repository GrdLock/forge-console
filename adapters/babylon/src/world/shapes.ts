/**
 * The recipe's plain shapes as meshes, and the matching Havok shapes. Sizes are baked into
 * the geometry (no scaling left on the mesh), so the physics shape always fits what's drawn.
 */
import type { Vec3 } from "@forge/game-kit";
import { Mesh, MeshBuilder, PhysicsShapeType, type Scene, VertexData } from "../babylon.ts";

export type ShapeName = "box" | "cylinder" | "sphere" | "ramp" | "plane";

/** Thickness used to draw and collide a `plane`, metres. */
export const PLANE_THICKNESS = 0.02;

/** A mesh of this shape and size, centred on its origin. */
export function buildShape(name: string, shape: ShapeName, size: Vec3, scene: Scene): Mesh {
  const [x, y, z] = size;
  switch (shape) {
    case "box":
      return MeshBuilder.CreateBox(name, { width: x, height: y, depth: z }, scene);
    case "plane":
      return MeshBuilder.CreateBox(name, { width: x, height: PLANE_THICKNESS, depth: z }, scene);
    case "cylinder":
      return baked(
        MeshBuilder.CreateCylinder(name, { height: 1, diameter: 1, tessellation: 20 }, scene),
        size,
      );
    case "sphere":
      return baked(MeshBuilder.CreateSphere(name, { diameter: 1, segments: 12 }, scene), size);
    case "ramp":
      return buildRamp(name, size, scene);
  }
}

/** The Havok shape type that fits a mesh built by buildShape. */
export const physicsShapeFor = (shape: ShapeName): PhysicsShapeType =>
  shape === "box" || shape === "plane" ? PhysicsShapeType.BOX : PhysicsShapeType.CONVEX_HULL;

function baked(mesh: Mesh, size: Vec3): Mesh {
  mesh.scaling.set(size[0], size[1], size[2]);
  mesh.bakeCurrentTransformIntoVertices();
  return mesh;
}

/** A wedge: flat bottom, low edge at -Z, rising to full height at +Z. */
function buildRamp(name: string, size: Vec3, scene: Scene): Mesh {
  const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
  // Corners: bottom front (b0 b1), bottom back (b2 b3), top back (t2 t3).
  const b0 = [-hx, -hy, -hz],
    b1 = [hx, -hy, -hz];
  const b2 = [-hx, -hy, hz],
    b3 = [hx, -hy, hz];
  const t2 = [-hx, hy, hz],
    t3 = [hx, hy, hz];
  // Each face gets its own vertices so normals stay flat (low-poly look).
  const faces: number[][][] = [
    [b0, b2, b3, b1], // bottom
    [b0, b1, t3, t2], // slope
    [b2, t2, t3, b3], // back
    [b0, t2, b2], // left side
    [b1, b3, t3], // right side
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  for (const face of faces) {
    const start = positions.length / 3;
    for (const p of face) positions.push(...(p as [number, number, number]));
    for (let i = 1; i < face.length - 1; i++) indices.push(start, start + i, start + i + 1);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  return mesh;
}
