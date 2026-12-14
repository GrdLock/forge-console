import { describe, expect, it } from "vitest";
import { INTERIOR_FURNITURE, horror } from "@forge/game-lib";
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

  it("stands where the library's footprints say, turned the same way", () => {
    for (const kind of INTERIOR_FURNITURE) {
      const r = horror.FURNITURE_FOOTPRINT[kind];
      if (!r) continue;
      for (const yaw of [0, 90]) {
        const m = buildFurniture([{ kind, floor: 0, x: 0, z: 0, yaw }], 0, 0);
        const p = [...m.lit.positions, ...m.glass.positions];
        let x0 = 9;
        let x1 = -9;
        let z0 = 9;
        let z1 = -9;
        for (let i = 0; i < p.length; i += 3) {
          if (p[i + 1]! > 1.9) continue;
          x0 = Math.min(x0, p[i]!);
          x1 = Math.max(x1, p[i]!);
          z0 = Math.min(z0, p[i + 2]!);
          z1 = Math.max(z1, p[i + 2]!);
        }
        const s = horror.solidOf(0, 0, 0, yaw, r);
        const ex = Math.abs(s.cos) * s.hx + Math.abs(s.sin) * s.hz;
        const ez = Math.abs(s.sin) * s.hx + Math.abs(s.cos) * s.hz;
        const got = [s.x - ex, s.x + ex, s.z - ez, s.z + ez];
        got.forEach((v, i) => expect(v, `${kind} ${yaw}`).toBeCloseTo([x0, x1, z0, z1][i]!, 1));
      }
    }
  });
});
