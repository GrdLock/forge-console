import { describe, expect, it } from "vitest";
import { RoadIndex } from "./road-index.ts";
import { placeShadow, shadowDisc } from "./shadows.ts";
import { makeRoad } from "./testing/world.ts";
import { triangleCount } from "./mesh-data.ts";

describe("blob shadows", () => {
  const road = makeRoad({ shape: "line", n: 100, rise: 0 });
  const index = new RoadIndex([road]);
  const roadUp = () => [0, 1, 0] as const;
  const ground = () => -2;

  it("lies on the road under a racer, smaller the higher it flies", () => {
    const low = placeShadow(
      { x: 1, y: 0.4, z: 50, radius: 1.5, ux: 0, uy: 1, uz: 0 },
      index,
      ground,
      roadUp,
    )!;
    expect(low.y).toBeCloseTo(0.06, 1);
    expect(low.ny).toBe(1);
    const high = placeShadow(
      { x: 1, y: 6, z: 50, radius: 1.5, ux: 0, uy: 1, uz: 0 },
      index,
      ground,
      roadUp,
    )!;
    expect(high.radius).toBeLessThan(low.radius);
    expect(high.y).toBeCloseTo(0.06, 1);
  });

  it("falls back to the terrain off the road and gives up when the object is far above", () => {
    const off = placeShadow(
      { x: 60, y: -1.5, z: 50, radius: 1, ux: 0, uy: 1, uz: 0 },
      index,
      ground,
      roadUp,
    )!;
    expect(off.y).toBeCloseTo(-2 + 0.06, 2);
    expect(
      placeShadow({ x: 60, y: 80, z: 50, radius: 1, ux: 0, uy: 1, uz: 0 }, index, ground, roadUp),
    ).toBeNull();
    // with no road index at all it still stands on the terrain
    expect(
      placeShadow({ x: 0, y: -1.5, z: 0, radius: 1, ux: 0, uy: 1, uz: 0 }, null, ground, roadUp)!.y,
    ).toBeCloseTo(-1.94, 1);
  });

  it("the disc is a soft fan, opaque at the middle and clear at the rim", () => {
    const d = shadowDisc(12);
    expect(triangleCount(d)).toBe(12 * 3);
    expect(d.colors[3]).toBeGreaterThan(0.3);
    expect(d.colors[d.colors.length - 1]).toBe(0);
  });
});
