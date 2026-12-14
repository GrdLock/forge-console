import { describe, expect, it } from "vitest";
import { INTERIOR_FURNITURE } from "@forge/game-lib";
import { FURNITURE, buildFurniture } from "./furniture.ts";
import { boundsOf, isEmpty } from "./mesh-data.ts";

describe("interior furniture", () => {
  it("has a builder for every kind the protocol names, and no others", () => {
    expect(Object.keys(FURNITURE).sort()).toEqual([...INTERIOR_FURNITURE].sort());
  });

  it("builds every kind on the floor, within a room's reach, the same each time", () => {
    for (const kind of INTERIOR_FURNITURE) {
      const piece = { kind, floor: 0, x: 10, z: 6, yaw: 90 };
      const a = buildFurniture([piece], 0, 0);
      expect(isEmpty(a.lit), kind).toBe(false);
      const [x0, y0, z0, x1, y1, z1] = boundsOf(a.lit);
      expect(y0, kind).toBeGreaterThanOrEqual(-0.05);
      expect(y1, kind).toBeLessThan(3.4);
      expect(Math.max(10 - x0, x1 - 10, 6 - z0, z1 - 6), kind).toBeLessThan(1.6);
      expect(buildFurniture([piece], 0, 0).lit.positions).toEqual(a.lit.positions);
    }
  });

  it("puts a floor's pieces at its level and leaves the other floors' out", () => {
    const pieces = [
      { kind: "crate", floor: 0, x: 2, z: 2, yaw: 0 },
      { kind: "crate", floor: 1, x: 2, z: 2, yaw: 0 },
    ] as const;
    const up = buildFurniture(pieces, 1, 5);
    expect(boundsOf(up.lit)[1]).toBeCloseTo(5, 3);
    expect(up.lit.positions.length).toBe(buildFurniture(pieces, 0, 0).lit.positions.length);
  });
});
