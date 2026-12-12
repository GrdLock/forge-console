import { describe, expect, it } from "vitest";
import type { ModelPart } from "./lib.ts";
import { boundsOf, triangleCount, type MeshData } from "./mesh-data.ts";
import { buildModel, flattenModel, partGeometry, partInPlace, partRadius } from "./primitives.ts";
import { cross3, dot3, type V3 } from "./vec.ts";

const W: [number, number, number] = [1, 1, 1];
const part = (s: ModelPart["s"], size: number[], extra: Partial<ModelPart> = {}): ModelPart => ({
  s,
  p: [0, 0, 0],
  size,
  c: "#ff8040",
  ...extra,
});

function centroid(m: MeshData): V3 {
  const n = m.positions.length / 3;
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < n; i++) {
    x += m.positions[i * 3]!;
    y += m.positions[i * 3 + 1]!;
    z += m.positions[i * 3 + 2]!;
  }
  return [x / n, y / n, z / n];
}

/** True when every triangle of a convex mesh is drawn from outside (its normal points away from the middle). */
function facesOutward(m: MeshData): boolean {
  const c = centroid(m);
  for (let t = 0; t < m.indices.length / 3; t++) {
    const P = (k: number): V3 => {
      const i = m.indices[t * 3 + k]!;
      return [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
    };
    const [a, b, d] = [P(0), P(1), P(2)];
    const n = cross3(
      [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      [d[0] - b[0], d[1] - b[1], d[2] - b[2]],
    );
    const mid: V3 = [
      (a[0] + b[0] + d[0]) / 3 - c[0],
      (a[1] + b[1] + d[1]) / 3 - c[1],
      (a[2] + b[2] + d[2]) / 3 - c[2],
    ];
    if (dot3(n, mid) <= 0) return false;
  }
  return true;
}

describe("every primitive builds a clean mesh", () => {
  const parts: ModelPart[] = [
    part("box", [2, 1, 3]),
    part("rbox", [2, 1, 3]),
    part("sphere", [2, 1, 1.5]),
    part("cylinder", [1, 2, 0.5]),
    part("cone", [2, 3]),
    part("capsule", [1, 3]),
    part("torus", [2, 0.4]),
    part("wedge", [2, 1, 3]),
    part("lathe", [1], { pts: [0.5, 0, 0.8, 0.5, 0.3, 1] }),
  ];
  for (const p of parts) {
    it(`${p.s}: finite, indexed in range, unit normals, colours set`, () => {
      const m = partGeometry(p, W, W);
      expect(triangleCount(m)).toBeGreaterThan(0);
      expect(m.positions.every(Number.isFinite)).toBe(true);
      const n = m.positions.length / 3;
      expect(m.normals.length).toBe(m.positions.length);
      expect(m.colors.length).toBe(n * 4);
      expect(Math.max(...m.indices)).toBeLessThan(n);
      for (let i = 0; i < n; i++) {
        expect(
          Math.hypot(m.normals[i * 3]!, m.normals[i * 3 + 1]!, m.normals[i * 3 + 2]!),
        ).toBeCloseTo(1, 3);
      }
    });
  }

  for (const p of parts.filter((q) =>
    ["box", "sphere", "cylinder", "cone", "capsule"].includes(q.s),
  )) {
    it(`${p.s}: every face is drawn from outside`, () => {
      expect(facesOutward(partGeometry(p, W, W))).toBe(true);
    });
  }

  it("a box has the size it was given and sits where it was put", () => {
    const m = partInPlace(part("box", [2, 1, 3], { p: [10, 5, -4] }), W, W);
    const b = boundsOf(m);
    expect(b[3] - b[0]).toBeCloseTo(2);
    expect(b[4] - b[1]).toBeCloseTo(1);
    expect(b[5] - b[2]).toBeCloseTo(3);
    expect((b[0] + b[3]) / 2).toBeCloseTo(10);
    expect(partRadius(part("box", [2, 1, 3]))).toBeGreaterThanOrEqual(1.5);
  });
});

describe("model building", () => {
  const model = {
    size: [1, 1, 1] as [number, number, number],
    parts: [
      part("box", [1, 1, 1], { c: "$tint" }),
      part("sphere", [1, 1, 1], { glow: true, c: "#ffffff" }),
      part("cylinder", [1, 1, 1], { role: "wheel", c: "#222222" }),
      part("box", [1, 1, 1], { role: "spin", rate: 2, c: "$tint2" }),
    ],
  };

  it("merges still parts, keeps glowing parts apart and leaves the moving ones separate", () => {
    const b = buildModel(model, "#ff0000", "#00ff00");
    expect(triangleCount(b.lit)).toBeGreaterThan(0);
    expect(triangleCount(b.glow)).toBeGreaterThan(0);
    expect(b.moving.map((m) => m.role)).toEqual(["wheel", "spin"]);
    // the tint reaches the vertex colours
    expect(b.lit.colors[0]).toBeCloseTo(1);
    expect(b.lit.colors[1]).toBeCloseTo(0);
    expect(b.moving[1]!.mesh.colors[1]).toBeCloseTo(1);
  });

  it("flattenModel is the whole model as one still piece", () => {
    const f = flattenModel(model, undefined, undefined);
    const b = buildModel(model, undefined, undefined);
    const moving = b.moving.reduce((a, m) => a + triangleCount(m.mesh), 0);
    expect(triangleCount(f.lit) + triangleCount(f.glow)).toBe(
      triangleCount(b.lit) + triangleCount(b.glow) + moving,
    );
  });
});
