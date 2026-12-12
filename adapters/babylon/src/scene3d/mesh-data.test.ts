import { describe, expect, it } from "vitest";
import {
  addFacet,
  addIndexedTriangle,
  appendMesh,
  boundsOf,
  emptyMesh,
  eulerMatrix,
  applyMat3,
  transformMesh,
  triangleCount,
  type MeshData,
} from "./mesh-data.ts";
import { cross3, dot3, type V3 } from "./vec.ts";

/** cross(p0 - p1, p2 - p1) for triangle `t` of a mesh: the face normal Babylon draws toward the viewer. */
function faceNormal(m: MeshData, t: number): V3 {
  const p = (k: number): V3 => {
    const i = m.indices[t * 3 + k]!;
    return [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
  };
  const [a, b, c] = [p(0), p(1), p(2)];
  return cross3([a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - b[0], c[1] - b[1], c[2] - b[2]]);
}

describe("addFacet", () => {
  const square: V3[] = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 0, 1],
    [0, 0, 1],
  ];

  it("winds a facet so its drawn face looks along the hint, whichever way the points run", () => {
    for (const hint of [
      [0, 1, 0],
      [0, -1, 0],
    ] as V3[]) {
      const m = emptyMesh();
      expect(addFacet(m, square, [1, 1, 1], hint)).toBe(true);
      expect(triangleCount(m)).toBe(2);
      for (let t = 0; t < 2; t++) expect(dot3(faceNormal(m, t), hint)).toBeGreaterThan(0);
      // the stored normal agrees
      expect(dot3([m.normals[0]!, m.normals[1]!, m.normals[2]!], hint)).toBeCloseTo(1);
    }
  });

  it("drops a facet with no area and keeps flat colours and normals per vertex", () => {
    const m = emptyMesh();
    expect(
      addFacet(
        m,
        [
          [0, 0, 0],
          [1, 0, 0],
          [2, 0, 0],
        ],
        [1, 0, 0],
        [0, 1, 0],
      ),
    ).toBe(false);
    expect(m.indices).toHaveLength(0);
    addFacet(m, square, [0.2, 0.4, 0.6], [0, 1, 0], 0.5);
    expect(m.colors.slice(0, 4)).toEqual([0.2, 0.4, 0.6, 0.5]);
    expect(m.positions.length / 3).toBe(4);
  });
});

describe("addIndexedTriangle", () => {
  it("orders the indices to face the hint", () => {
    for (const hint of [
      [0, 1, 0],
      [0, -1, 0],
    ] as V3[]) {
      const m = emptyMesh();
      m.positions.push(0, 0, 0, 1, 0, 0, 0, 0, 1);
      addIndexedTriangle(m, 0, 1, 2, hint);
      expect(dot3(faceNormal(m, 0), hint)).toBeGreaterThan(0);
    }
  });
});

describe("transforms", () => {
  it("eulerMatrix turns about y by the given degrees (left-handed: +z toward +x)", () => {
    const v = applyMat3(eulerMatrix(0, 90, 0), [0, 0, 1]);
    expect(v[0]).toBeCloseTo(1);
    expect(v[2]).toBeCloseTo(0);
  });

  it("transformMesh moves and turns positions and normals, appendMesh offsets them", () => {
    const m = emptyMesh();
    addFacet(
      m,
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [1, 1, 1],
      [0, 1, 0],
    );
    const turned = transformMesh(structuredClone(m), eulerMatrix(0, 0, 90), [5, 0, 0]);
    expect(turned.normals[0]).toBeCloseTo(-1);
    expect(turned.positions[0]).toBeCloseTo(5);
    const both = emptyMesh();
    appendMesh(both, m);
    appendMesh(both, m, [10, 0, 0]);
    expect(triangleCount(both)).toBe(2 * triangleCount(m));
    expect(boundsOf(both)[3]).toBeCloseTo(11);
  });
});
