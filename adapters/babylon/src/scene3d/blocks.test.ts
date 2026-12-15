import { describe, expect, it } from "vitest";
import { buildBlocks, buildGround, isRoofed } from "./blocks.ts";
import { boundsOf, triangleCount } from "./mesh-data.ts";
import { partGeometry } from "./primitives.ts";

describe("a general game's blocks and ground", () => {
  it("makes a box its own size, in chunks, with glowing ones apart", () => {
    const chunks = buildBlocks([
      { x: 0, y: 1, z: 0, w: 4, h: 2, d: 6, surface: "wood" },
      { x: 5, y: 1, z: 5, w: 1, h: 1, d: 1, glow: true, tint: "#ff0000" },
      { x: 200, y: 1, z: 0, w: 1, h: 1, d: 1 },
    ]);
    expect(chunks).toHaveLength(2);
    expect(boundsOf(chunks[0]!.lit)).toEqual([-2, 0, -3, 2, 2, 3]);
    expect(triangleCount(chunks[0]!.glow)).toBeGreaterThan(0);
    expect(new Set(chunks[0]!.lit.kinds).size).toBe(1);
  });

  it("knows a world under a roof from an open one", () => {
    const ground = { w: 20, d: 20 };
    const wall = { x: 0, y: 1.5, z: 0, w: 20, h: 3, d: 2 };
    expect(isRoofed(undefined, ground)).toBe(false);
    expect(isRoofed([wall], ground)).toBe(false);
    expect(isRoofed([wall, { x: 0, y: 3.2, z: 0, w: 20, h: 0.4, d: 20 }], ground)).toBe(true);
    // a maze of walls is as dark as a cellar, but only at night
    const maze = [wall, { ...wall, z: 5 }, { ...wall, z: -5 }];
    expect(isRoofed(maze, ground)).toBe(false);
    expect(isRoofed(maze, ground, true)).toBe(true);
    expect(isRoofed([wall], ground, true)).toBe(false);
    expect(isRoofed([wall, { x: 0, y: 3.2, z: 0, w: 5, h: 0.4, d: 5 }], ground)).toBe(false);
  });

  it("slopes a ramp up to the side it names, with every face looking outward", () => {
    for (const ramp of ["east", "west", "north", "south"] as const) {
      const m = buildBlocks([{ x: 0, y: 1, z: 0, w: 4, h: 2, d: 4, ramp }])[0]!.lit;
      let high = 0;
      for (let i = 0; i < m.positions.length; i += 3) {
        const [x, y, z] = [m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!];
        if (y < 1.99) continue;
        high++;
        expect({ east: x, west: -x, north: z, south: -z }[ramp]).toBeCloseTo(2);
      }
      expect(high).toBeGreaterThan(0);
      expect(Math.max(...m.normals.filter((_, i) => i % 3 === 1))).toBeCloseTo(0.894, 2);
    }
  });

  it("lays a ground grid from the far edge, leaving holes", () => {
    const g = buildGround({
      w: 4,
      d: 4,
      cols: 2,
      palette: [{ surface: "grass" }, { tint: "#aa5500" }],
      cells: [0, 1, -1, 0],
    });
    const tops = new Set<string>();
    for (let i = 0; i < g.positions.length; i += 12)
      if (g.normals[i + 1]! > 0.9) tops.add(`${g.positions[i]! < 0 ? "w" : "e"}`);
    expect(tops.size).toBeGreaterThan(0);
    // three cells and four sides
    expect(triangleCount(g)).toBe(3 * 2 + 4 * 2);
  });

  it("a smooth ball's normals point straight out, and a flat one's do not", () => {
    const white: [number, number, number] = [1, 1, 1];
    const off = (smooth: boolean): number => {
      const m = partGeometry(
        { s: "sphere", p: [0, 0, 0], size: [1, 1, 1], c: "#ffffff", smooth },
        white,
        white,
      );
      let worst = 0;
      for (let i = 0; i < m.positions.length; i += 3) {
        const l = Math.hypot(m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!);
        const dot = [0, 1, 2].reduce(
          (a, k) => a + (m.positions[i + k]! / l) * m.normals[i + k]!,
          0,
        );
        worst = Math.max(worst, 1 - dot);
      }
      return worst;
    };
    expect(off(true)).toBeLessThan(0.01);
    expect(off(false)).toBeGreaterThan(0.02);
  });
});
