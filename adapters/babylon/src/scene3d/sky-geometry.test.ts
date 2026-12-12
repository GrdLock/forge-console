import { describe, expect, it } from "vitest";
import { boundsOf, triangleCount, type MeshData } from "./mesh-data.ts";
import { cloudData, discOnSky, domeData, starData } from "./sky-geometry.ts";
import { cross3, dot3, type V3 } from "./vec.ts";

/** The share of triangles whose drawn face looks toward the origin (a viewer inside the dome). */
function inwardShare(m: MeshData): number {
  let inward = 0;
  const count = m.indices.length / 3;
  for (let t = 0; t < count; t++) {
    const P = (k: number): V3 => {
      const i = m.indices[t * 3 + k]!;
      return [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
    };
    const [a, b, c] = [P(0), P(1), P(2)];
    const n = cross3(
      [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      [c[0] - b[0], c[1] - b[1], c[2] - b[2]],
    );
    const mid: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    if (dot3(n, mid) < 0) inward++;
  }
  return inward / count;
}

describe("sky geometry", () => {
  it("the dome is a unit sphere seen from inside, fog-coloured at the horizon and below", () => {
    const m = domeData([0, 0, 1], [1, 1, 1], [0.5, 0.5, 0.5]);
    expect(inwardShare(m)).toBeGreaterThan(0.99);
    const b = boundsOf(m);
    expect(b[4]).toBeCloseTo(1, 2);
    expect(b[1]).toBeCloseTo(-1, 2);
    // the lowest ring is the fog colour, the top ring the sky's top
    expect(m.colors.slice(0, 3)).toEqual([0.5, 0.5, 0.5]);
    const top = m.colors.length - 4;
    expect(m.colors.slice(top, top + 3)).toEqual([0, 0, 1]);
  });

  it("a sun disc fades from its centre and looks toward the viewer", () => {
    const m = discOnSky([0.3, 0.6, 0.7], 0.1, [1, 1, 0.8], 1, 0);
    expect(m.colors[3]).toBe(1);
    expect(m.colors[7]).toBe(0);
    expect(inwardShare(m)).toBeGreaterThan(0.99);
  });

  it("stars and clouds are plain, finite geometry, the same for the same seed", () => {
    const s = starData(7, 120);
    expect(triangleCount(s)).toBe(240);
    expect(starData(7, 120).positions).toEqual(s.positions);
    const c = cloudData(3);
    expect(triangleCount(c)).toBeGreaterThan(50);
    expect(c.positions.every(Number.isFinite)).toBe(true);
    expect(Math.max(...c.colors.filter((_, i) => i % 4 < 3))).toBeLessThanOrEqual(1);
  });
});
