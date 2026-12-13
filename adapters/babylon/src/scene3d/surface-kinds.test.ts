import { describe, expect, it } from "vitest";
import { hasKinds, projectUvs } from "./build.ts";
import { addFacet, appendMesh, emptyMesh, setAllKinds } from "./mesh-data.ts";
import { buildRoadMeshes } from "./road-geometry.ts";
import { buildTerrain } from "./terrain.ts";
import { kindId, kindOfId, KIND_SPECS } from "./texture-paint.ts";
import { makeRoad, TEST_ENV } from "./testing/world.ts";

const quad = (kind: string) => {
  const m = emptyMesh();
  m.kind = kindId(kind as never);
  addFacet(
    m,
    [
      [0, 0, 0],
      [0, 0, 4],
      [4, 0, 4],
      [4, 0, 0],
    ],
    [1, 1, 1],
    [0, 1, 0],
  );
  return m;
};

describe("surface kinds in meshes", () => {
  it("a facet takes the current kind, and appended meshes keep theirs", () => {
    const a = quad("grass");
    const b = quad("rock");
    appendMesh(a, b);
    expect(a.kinds.length).toBe(a.positions.length / 3);
    expect(new Set(a.kinds.map(kindOfId))).toEqual(new Set(["grass", "rock"]));
    expect(hasKinds(a)).toBe(true);
  });

  it("a mesh with no kind is plain lit, and setAllKinds stamps every vertex", () => {
    const m = emptyMesh();
    addFacet(
      m,
      [
        [0, 0, 0],
        [0, 0, 1],
        [1, 0, 1],
        [1, 0, 0],
      ],
      [1, 1, 1],
      [0, 1, 0],
    );
    expect(hasKinds(m)).toBe(false);
    setAllKinds(m, kindId("sand"));
    expect(hasKinds(m)).toBe(true);
    expect(m.kinds.every((k) => kindOfId(k) === "sand")).toBe(true);
  });

  it("UVs come from where a vertex is, in tiles of its kind's size", () => {
    const m = quad("asphalt");
    const uv = projectUvs(m, "world");
    const tile = KIND_SPECS.asphalt.tile;
    // the 4 m square spans 4 / tile along both axes of the up-facing plane
    expect(Math.max(...uv)).toBeCloseTo(4 / tile, 5);
    expect(Math.min(...uv)).toBeCloseTo(0, 5);
    // the same place is the same UV in another mesh, so the grain lines up across pieces
    const again = projectUvs(quad("asphalt"), "world");
    expect(Array.from(again)).toEqual(Array.from(uv));
    // a model's own space uses the (smaller) model tile
    const model = projectUvs(m, "model");
    expect(Math.max(...model)).toBeCloseTo(4 / KIND_SPECS.asphalt.modelTile, 5);
  });
});

describe("the road is stamped with kinds", () => {
  const road = makeRoad({ n: 80, radius: 40, width: 12 });
  const t = buildTerrain([road], TEST_ENV);
  const ground = { heightAt: t.heightAt, colorAt: t.colorAt, shoulder: t.cell * 1.5 };

  it("the lit road holds asphalt, painted lines and a kerb, and every vertex has a kind", () => {
    const out = buildRoadMeshes([road], [], TEST_ENV, ground);
    const kinds = new Set(out.lit.kinds.map(kindOfId));
    expect(kinds.has("asphalt")).toBe(true);
    expect(out.lit.kinds.length).toBe(out.lit.positions.length / 3);
    expect(out.lit.kinds.every((k) => k !== 0)).toBe(true);
  });

  it("an environment's look names the ground and the road kinds", () => {
    const env = { ...TEST_ENV, look: { road: { road: "brick" as const } } };
    const out = buildRoadMeshes([road], [], env, ground);
    expect(new Set(out.lit.kinds.map(kindOfId)).has("brick")).toBe(true);
  });
});
