import { describe, expect, it } from "vitest";
import { NullEngine, Scene, VertexData } from "../babylon.ts";
import { buildShape } from "./shapes.ts";

describe("shapes", () => {
  const scene = new Scene(new NullEngine());

  it.each(["box", "cylinder", "sphere", "ramp", "plane"] as const)(
    "%s is built at its size, with no scaling left on the mesh",
    (shape) => {
      const mesh = buildShape(shape, shape, [2, 1, 4], scene);
      const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
      expect(maximum.x - minimum.x).toBeCloseTo(2);
      expect(maximum.z - minimum.z).toBeCloseTo(4);
      expect(maximum.y - minimum.y).toBeCloseTo(shape === "plane" ? 0.02 : 1);
      expect(mesh.scaling.asArray()).toEqual([1, 1, 1]);
    },
  );

  it("a ramp rises toward +Z and its faces point outwards", () => {
    const mesh = buildShape("ramp", "ramp", [2, 1, 4], scene);
    const positions = mesh.getVerticesData("position")!;
    const indices = mesh.getIndices()!;
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    // Every face's normal points away from the wedge's centre.
    for (let i = 0; i < indices.length; i += 3) {
      const v = indices[i]!;
      const centre = [0, -1 / 6, 4 / 6]; // centroid of the wedge
      const p = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!];
      const n = [normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!];
      const out =
        (p[0]! - centre[0]!) * n[0]! + (p[1]! - centre[1]!) * n[1]! + (p[2]! - centre[2]!) * n[2]!;
      expect(out).toBeGreaterThan(0);
    }
    // The top edge is at the back (+Z).
    let topZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3)
      if (positions[i + 1]! > 0.4) topZ = Math.max(topZ, positions[i + 2]!);
    expect(topZ).toBeCloseTo(2);
  });
});
