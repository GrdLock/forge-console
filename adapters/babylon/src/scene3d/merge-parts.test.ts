import { describe, expect, it } from "vitest";
import { NullEngine, Scene } from "../babylon.ts";
import {
  type AssetContainer,
  Mesh,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from "./babylon3d.ts";
import { mergeRigidParts } from "./models.ts";

function triangle(scene: Scene, name: string, at: [number, number, number]): Mesh {
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
  vd.indices = [0, 1, 2];
  vd.normals = [0, 0, -1, 0, 0, -1, 0, 0, -1];
  vd.applyToMesh(m);
  m.position.set(...at);
  return m;
}

function worldPoints(meshes: Mesh[]): number[][] {
  const out: number[][] = [];
  for (const m of meshes) {
    const w = m.computeWorldMatrix(true);
    const p = m.getVerticesData("position")!;
    for (let i = 0; i < p.length; i += 3) {
      const v = Vector3.TransformCoordinates(new Vector3(p[i]!, p[i + 1]!, p[i + 2]!), w);
      out.push([v.x, v.y, v.z].map((n) => Math.round(n * 1000) / 1000));
    }
  }
  return out.sort((a, b) => a.join().localeCompare(b.join()));
}

describe("merging a model's rigid parts", () => {
  it("joins parts on one node with one material, and keeps them where they were", () => {
    const scene = new Scene(new NullEngine());
    const joint = new TransformNode("joint", scene);
    joint.position.set(0, 2, 0);
    const coat = new StandardMaterial("coat", scene);
    const brass = new StandardMaterial("brass", scene);
    const a = triangle(scene, "a", [0, 0, 0]);
    const b = triangle(scene, "b", [1, 0, 0]);
    const c = triangle(scene, "c", [0, 0, 3]);
    c.rotation.y = Math.PI / 2;
    const d = triangle(scene, "d", [5, 0, 0]);
    for (const m of [a, b, c]) m.material = coat;
    d.material = brass;
    for (const m of [a, b, c, d]) m.parent = joint;
    const before = worldPoints([a, b, c, d]);
    const container = { meshes: [a, b, c, d], animationGroups: [] } as unknown as AssetContainer;
    expect(mergeRigidParts(container)).toBe(2);
    expect(container.meshes).toHaveLength(2);
    expect(worldPoints(container.meshes as Mesh[])).toEqual(before);
  });

  it("leaves a part an animation moves alone", () => {
    const scene = new Scene(new NullEngine());
    const joint = new TransformNode("joint", scene);
    const coat = new StandardMaterial("coat", scene);
    const a = triangle(scene, "a", [0, 0, 0]);
    const b = triangle(scene, "b", [1, 0, 0]);
    for (const m of [a, b]) {
      m.material = coat;
      m.parent = joint;
    }
    const container = {
      meshes: [a, b],
      animationGroups: [{ targetedAnimations: [{ target: b }] }],
    } as unknown as AssetContainer;
    expect(mergeRigidParts(container)).toBe(0);
    expect(container.meshes).toHaveLength(2);
  });
});
