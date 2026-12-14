/**
 * A package's own 3D models (session 13d, B1; kid-mode test 3): the GLB check refuses anything
 * the page would have to fetch or decode with extra code, and the package check ties every glTF
 * model to a checked asset.
 */
import { buildBundle, type GameFolder } from "@forge/game-lib/build";
import { makeTestGlb, tinyFolder } from "@forge/game-lib/testing";
import { checkGlb, GLB_LIMITS } from "../game-lib/src/package/glb.ts";
import { describe, expect, it } from "vitest";

describe("the GLB check", () => {
  it("passes the test model and reads its clips and triangles", () => {
    expect(checkGlb(makeTestGlb())).toEqual({ triangles: 12, nodes: 1, animations: ["Spin"] });
  });
  it("refuses an outside buffer or picture", () => {
    expect(checkGlb(makeTestGlb({ over: { buffers: [{ uri: "x.bin", byteLength: 4 }] } }))).toMatch(
      /buffer outside/,
    );
    expect(checkGlb(makeTestGlb({ over: { images: [{ uri: "https://x/y.png" }] } }))).toMatch(
      /picture outside/,
    );
  });
  it("refuses Draco and meshopt, which need a decoder", () => {
    for (const e of ["KHR_draco_mesh_compression", "EXT_meshopt_compression"])
      expect(checkGlb(makeTestGlb({ over: { extensionsUsed: [e] } }))).toMatch(/decoder/);
    expect(
      checkGlb(makeTestGlb({ over: { extensionsUsed: ["KHR_materials_emissive_strength"] } })),
    ).not.toBeTypeOf("string");
  });
  it("refuses too many triangles, a broken container and a non-GLB", () => {
    const many = makeTestGlb({
      over: {
        accessors: [
          { bufferView: 0, componentType: 5126, count: 8, type: "VEC3" },
          { bufferView: 1, componentType: 5126, count: 8, type: "VEC2" },
          {
            bufferView: 2,
            componentType: 5123,
            count: (GLB_LIMITS.triangles + 1) * 3,
            type: "SCALAR",
          },
        ],
      },
    });
    expect(checkGlb(many)).toMatch(/triangles/);
    expect(checkGlb(makeTestGlb().subarray(0, 40))).toMatch(/broken/);
    expect(checkGlb(new Uint8Array(64))).toMatch(/not a GLB/);
  });
});

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
function withModel(
  model: unknown,
  assets: Record<string, Uint8Array> = { box: makeTestGlb() },
): GameFolder {
  const base = tinyFolder();
  return {
    ...base,
    manifest: {
      ...base.manifest,
      data: {
        ...(base.manifest.data as Record<string, unknown>),
        "data/models.json": { schema: "models" },
      },
      assets: Object.fromEntries(Object.keys(assets).map((id) => [id, { kind: "model" }])),
    },
    data: { ...base.data, "data/models.json": { crate: model } },
    assets: Object.fromEntries(Object.entries(assets).map(([k, v]) => [k, b64(v)])),
  };
}
const errorsOf = async (f: GameFolder) => (await buildBundle(f)).errors.join("\n");

describe("the package check on glTF models", () => {
  it("passes a model naming its file and a clip it has", async () => {
    expect(
      await errorsOf(withModel({ gltf: "box", size: [0.5, 1, 0.5], animations: { idle: "Spin" } })),
    ).toBe("");
  });
  it("refuses a missing clip, a missing file, an unused file and a bad file", async () => {
    expect(
      await errorsOf(
        withModel({ gltf: "box", size: [0.5, 1, 0.5], animations: { idle: "Dance" } }),
      ),
    ).toMatch(/no clip Dance/);
    expect(await errorsOf(withModel({ gltf: "gone", size: [0.5, 1, 0.5] }))).toMatch(
      /missing asset gone/,
    );
    expect(
      await errorsOf(
        withModel(
          { gltf: "box", size: [0.5, 1, 0.5] },
          { box: makeTestGlb(), spare: makeTestGlb() },
        ),
      ),
    ).toMatch(/spare is not used/);
    expect(
      await errorsOf(
        withModel(
          { gltf: "box", size: [0.5, 1, 0.5] },
          { box: makeTestGlb({ over: { extensionsRequired: ["KHR_draco_mesh_compression"] } }) },
        ),
      ),
    ).toMatch(/needs a decoder/);
  });
});
