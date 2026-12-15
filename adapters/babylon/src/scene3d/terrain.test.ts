import { describe, expect, it } from "vitest";
import { ROAD_FLAGS } from "./lib.ts";
import { RoadIndex } from "./road-index.ts";
import { buildTerrain } from "./terrain.ts";
import { makeRoad, TEST_ENV } from "./testing/world.ts";

describe("terrain", () => {
  const roads = [makeRoad({ n: 160, radius: 60, rise: 6 })];
  const t = buildTerrain(roads, TEST_ENV);

  it("covers the roads and the fog distance round them", () => {
    expect(t.minX).toBeLessThan(-60 - 250);
    expect(t.maxZ).toBeGreaterThan(60 + 250);
    expect(t.mesh.indices.length / 3).toBeGreaterThan(1000);
    expect(t.mesh.positions.every(Number.isFinite)).toBe(true);
  });

  it("keeps the water below the lowest road, whatever height the data gives it", () => {
    const water = { color: "#2f9fc8", alpha: 0.8 };
    const level = (y: number) =>
      buildTerrain(roads, { ...TEST_ENV, water: { ...water, y } }).waterY!;
    expect(level(1.2)).toBeCloseTo(level(-0.3));
    expect(level(-2)).toBeCloseTo(level(1.2) - 1.7);
  });

  it("heightAt is the mesh: at every grid point it is the vertex height", () => {
    const nx = Math.round((t.maxX - t.minX) / t.cell) + 1;
    for (const [i, j] of [
      [3, 4],
      [20, 31],
      [50, 50],
      [nx - 2, 7],
    ] as const) {
      const k = (j * nx + i) * 3;
      expect(t.heightAt(t.mesh.positions[k]!, t.mesh.positions[k + 2]!)).toBeCloseTo(
        t.mesh.positions[k + 1]!,
        3,
      );
    }
  });

  it("keeps the ground under the road, so the road is never buried", () => {
    const road = roads[0]!;
    for (let i = 0; i < road.n; i += 7) {
      for (const lat of [-6.5, 0, 6.5]) {
        const x = road.pos[i * 3]! + road.side[i * 3]! * lat;
        const z = road.pos[i * 3 + 2]! + road.side[i * 3 + 2]! * lat;
        expect(t.heightAt(x, z)).toBeLessThan(road.pos[i * 3 + 1]! - 0.2);
      }
    }
  });

  it("has a lowest road point and water relative to it", () => {
    expect(t.lowestRoad).toBeCloseTo(-6, 0);
    expect(t.waterY).toBeNull();
    const wet = buildTerrain(roads, {
      ...TEST_ENV,
      water: { y: -3, color: "#3a8fd8", alpha: 0.8 },
    });
    expect(wet.waterY).toBeCloseTo(wet.lowestRoad - 3);
  });

  it("copes with no road at all, a gap and a cliff edge", () => {
    expect(buildTerrain([], TEST_ENV).mesh.indices.length).toBeGreaterThan(0);
    const gappy = makeRoad({
      shape: "line",
      n: 80,
      flags: (i) => (i > 30 && i < 36 ? ROAD_FLAGS.gap : 0),
    });
    expect(() => buildTerrain([gappy], TEST_ENV)).not.toThrow();
    const cliff = makeRoad({ n: 100, edge: 6 });
    const ct = buildTerrain([cliff], TEST_ENV);
    expect(ct.mesh.positions.every(Number.isFinite)).toBe(true);
  });

  it("grows the grid cell for a huge world instead of making millions of triangles", () => {
    const long = makeRoad({ shape: "line", n: 2500 });
    const big = buildTerrain([long], TEST_ENV);
    expect(big.mesh.indices.length / 3).toBeLessThan(200_000);
  });
});

describe("RoadIndex", () => {
  const roads = [makeRoad({ shape: "line", n: 100, width: 14 })];
  const index = new RoadIndex(roads);

  it("finds the nearest sample with the offset across and above the road", () => {
    const hit = index.nearest(3, 1.5, 50)!;
    expect(hit.road).toBe(0);
    expect(hit.sample).toBe(25);
    expect(hit.half).toBe(7);
    // side = up x forward = (1, 0, 0) for a road running along +z
    expect(hit.lat).toBeCloseTo(3);
    expect(hit.height).toBeCloseTo(1.5);
  });

  it("returns null far from any road and skips gap samples", () => {
    expect(index.nearest(500, 0, 50, 40)).toBeNull();
    const gapped = new RoadIndex([
      makeRoad({ shape: "line", n: 100, flags: (i) => (i >= 20 && i < 30 ? ROAD_FLAGS.gap : 0) }),
    ]);
    expect(gapped.size).toBe(90);
    const hit = gapped.nearest(0, 0, 50, 20)!;
    expect(hit.sample < 20 || hit.sample >= 30).toBe(true);
  });
});
