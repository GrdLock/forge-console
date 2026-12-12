import { describe, expect, it } from "vitest";
import { ROAD_FLAGS, type ScenePart } from "./lib.ts";
import { boundsOf, triangleCount, type MeshData } from "./mesh-data.ts";
import { buildRoadMeshes, frameAtS, ribbonColumns, roadPalette } from "./road-geometry.ts";
import { buildTerrain } from "./terrain.ts";
import { fixtureScenes, makeRoad, TEST_ENV } from "./testing/world.ts";

function ground(roads: ReturnType<typeof makeRoad>[]) {
  const t = buildTerrain(roads, TEST_ENV);
  return { heightAt: t.heightAt, colorAt: t.colorAt, shoulder: t.cell * 1.5 };
}

const finite = (m: MeshData): boolean =>
  m.positions.every(Number.isFinite) && m.normals.every(Number.isFinite);
const inRange = (m: MeshData): boolean =>
  m.indices.length === 0 || Math.max(...m.indices) < m.positions.length / 3;

describe("road meshes", () => {
  it("a plain closed road is a ribbon of triangles that stays on the road", () => {
    const road = makeRoad({ n: 120, radius: 40, width: 14 });
    const out = buildRoadMeshes([road], [], TEST_ENV, ground([road]));
    expect(triangleCount(out.lit)).toBeGreaterThan(120 * 6);
    for (const m of [out.lit, out.glow, out.decal, out.decalGlow]) {
      expect(finite(m)).toBe(true);
      expect(inRange(m)).toBe(true);
    }
    const b = boundsOf(out.lit);
    // the ribbon spans the ring (radius 40, 14 m wide) plus its shoulders; nothing strays far
    expect(b[3]).toBeGreaterThan(40);
    expect(b[3]).toBeLessThan(40 + 7 + 14);
    expect(b[1]).toBeGreaterThan(-3);
  });

  it("every up-facing ribbon quad faces up (the road is seen from above)", () => {
    const road = makeRoad({ shape: "line", n: 30 });
    const out = buildRoadMeshes([road], [], TEST_ENV, ground([road]));
    let up = 0;
    for (let i = 0; i < out.lit.normals.length; i += 3) if (out.lit.normals[i + 1]! > 0.99) up++;
    expect(up).toBeGreaterThan(30 * 4);
  });

  it("the sticky surface goes to the glowing mesh, and gaps and tunnels draw", () => {
    const glow = makeRoad({ shape: "line", n: 30, surf: 8 });
    const g = buildRoadMeshes([glow], [], TEST_ENV, ground([glow]));
    expect(triangleCount(g.glow)).toBeGreaterThan(30);
    const gappy = makeRoad({
      shape: "line",
      n: 60,
      flags: (i) => (i >= 20 && i < 24 ? ROAD_FLAGS.gap : 0),
    });
    const withGap = buildRoadMeshes([gappy], [], TEST_ENV, ground([gappy]));
    const without = buildRoadMeshes(
      [makeRoad({ shape: "line", n: 60 })],
      [],
      TEST_ENV,
      ground([gappy]),
    );
    expect(triangleCount(withGap.lit)).toBeLessThan(triangleCount(without.lit) + 100);
    const tunnel = makeRoad({
      shape: "line",
      n: 60,
      flags: (i) => (i >= 10 && i < 40 ? ROAD_FLAGS.tunnel : 0),
    });
    const tun = buildRoadMeshes([tunnel], [], TEST_ENV, ground([tunnel]));
    expect(boundsOf(tun.lit)[4]).toBeGreaterThan(4);
  });

  it("every edge kind builds, with no non-finite number", () => {
    for (let edge = 0; edge <= 6; edge++) {
      const road = makeRoad({ n: 80, edge, rise: 3 });
      const out = buildRoadMeshes([road], [], TEST_ENV, ground([road]));
      expect(finite(out.lit), `edge ${edge}`).toBe(true);
      expect(inRange(out.lit), `edge ${edge}`).toBe(true);
    }
  });

  it("track parts add geometry: start line, boost pad, ramp, gate, sign and stand", () => {
    const road = makeRoad({ shape: "line", n: 100 });
    const kinds = ["start", "boost", "ramp", "gate", "sign", "stand"] as const;
    const base = buildRoadMeshes([road], [], TEST_ENV, ground([road]));
    for (const kind of kinds) {
      const part: ScenePart = { kind, road: 0, s: 40, lat: 0, w: 6, len: 6 };
      const out = buildRoadMeshes([road], [part], TEST_ENV, ground([road]));
      const total = (m: ReturnType<typeof buildRoadMeshes>) =>
        triangleCount(m.lit) +
        triangleCount(m.glow) +
        triangleCount(m.decal) +
        triangleCount(m.decalGlow);
      expect(total(out), kind).toBeGreaterThan(total(base));
      expect(finite(out.lit), kind).toBe(true);
    }
  });

  it("builds the library fixture's levels (hills, a branch, sand, a ramp and a gap)", () => {
    for (const track of ["a", "b", "c"] as const) {
      const { level } = fixtureScenes(track, 3);
      const t = buildTerrain(level.roads, TEST_ENV);
      const out = buildRoadMeshes(level.roads, level.parts, TEST_ENV, {
        heightAt: t.heightAt,
        colorAt: t.colorAt,
        shoulder: t.cell * 1.5,
      });
      expect(triangleCount(out.lit), track).toBeGreaterThan(500);
      expect(finite(out.lit), track).toBe(true);
    }
  });
});

describe("road helpers", () => {
  it("frameAtS interpolates between samples, in samples, and wraps on a closed road", () => {
    const road = makeRoad({ shape: "line", n: 20 });
    const f = frameAtS(road, 4.5);
    expect(f.pos[2]).toBeCloseTo(9);
    expect(f.fwd[2]).toBeCloseTo(1);
    const ring = makeRoad({ n: 40 });
    const w = frameAtS(ring, 40.5);
    const s = frameAtS(ring, 0.5);
    expect(w.pos[0]).toBeCloseTo(s.pos[0]);
  });

  it("ribbonColumns runs from edge to edge in order", () => {
    for (const hw of [1, 3, 7]) {
      const c = ribbonColumns(hw);
      expect(c[0]).toBeCloseTo(-hw);
      expect(c[c.length - 1]).toBeCloseTo(hw);
      for (let i = 1; i < c.length; i++) expect(c[i]!).toBeGreaterThanOrEqual(c[i - 1]!);
    }
  });

  it("the palette has a colour for every surface and a kerb pair", () => {
    const p = roadPalette(TEST_ENV);
    expect(p.surface.length).toBeGreaterThanOrEqual(9);
    expect(p.kerb).toHaveLength(2);
  });
});
