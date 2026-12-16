/**
 * A package's own glTF models in the 3D adapter (session 13d, B1): loaded from the bundle's
 * bytes (never a URL), instanced like library models, and a broken file shows as a box and is
 * reported.
 */
import { makeTestGlb } from "@forge/game-lib/testing";
import { describe, expect, it } from "vitest";
import { NullEngine, Scene } from "../babylon.ts";
import { createMaterials } from "./build.ts";
import type { PackageModelsFile } from "./lib.ts";
import type { PBRMaterial } from "./babylon3d.ts";
import { ModelCache, instantiate } from "./models.ts";

const MODELS: PackageModelsFile = {
  crate: { gltf: "box", size: [0.5, 1, 0.5], scale: 2, animations: { idle: "Spin" } },
  rock: {
    size: [0.5, 0.5, 0.5],
    parts: [{ s: "box", p: [0, 0, 0], size: [1, 1, 1], c: "#777777" }],
  },
};

function cacheWith(assets: Record<string, string>) {
  const scene = new Scene(new NullEngine());
  return new ModelCache(
    scene,
    createMaterials(scene),
    MODELS,
    null,
    () => {},
    () => {},
    assets,
  );
}

/** The test file with its material called `tint`. */
function tintedGlb(): string {
  const raw = Buffer.from(makeTestGlb());
  const size = raw.readUInt32LE(12);
  const json = JSON.parse(raw.subarray(20, 20 + size).toString()) as {
    materials?: object[];
    meshes: { primitives: { material?: number }[] }[];
  };
  json.materials = [{ name: "tint", pbrMetallicRoughness: {} }];
  for (const m of json.meshes) for (const p of m.primitives) p.material = 0;
  let text = JSON.stringify(json);
  text += " ".repeat((4 - (text.length % 4)) % 4);
  const head = Buffer.from(raw.subarray(0, 20));
  head.writeUInt32LE(text.length, 12);
  const out = Buffer.concat([head, Buffer.from(text), raw.subarray(20 + size)]);
  out.writeUInt32LE(out.length, 8);
  return out.toString("base64");
}

describe("a package's own glTF models", () => {
  it("made in place: not moved, coloured for each player, with its mounts", async () => {
    const scene = new Scene(new NullEngine());
    const models: PackageModelsFile = {
      kart: {
        gltf: "box",
        size: [0.5, 1, 0.5],
        placed: true,
        tint: "#00ff00",
        mounts: { seat: [0, 0.5, 0] },
        mount: "seat",
      },
    };
    const cache = new ModelCache(
      scene,
      createMaterials(scene),
      models,
      null,
      () => {},
      () => {},
      { box: tintedGlb() },
    );
    await cache.preload("kart");
    expect(cache.failures).toEqual([]);
    const [red, blue, own] = [
      cache.get("kart", "#ff0000"),
      cache.get("kart", "#0000ff"),
      cache.get("kart"),
    ];
    expect(red).not.toBe(blue);
    expect(cache.get("kart", "#ff0000")).toBe(red);
    expect(red.lib!.shift).toEqual([0, 0, 0]);
    expect(red.mountKind).toBe("seat");
    const colour = (asm: typeof red) => {
      const inst = instantiate(scene, asm, null);
      expect(inst.mounts.has("seat")).toBe(true);
      const mat = inst.root.getChildMeshes().find((m) => m.material)!.material as PBRMaterial;
      return mat.albedoColor.asArray();
    };
    expect(colour(red)).toEqual([1, 0, 0]);
    expect(colour(blue)).toEqual([0, 0, 1]);
    expect(colour(own)).toEqual([0, 1, 0]);
    cache.dispose();
  });

  it("loads from the bundle's bytes and instances like a library model", async () => {
    const cache = cacheWith({ box: Buffer.from(makeTestGlb()).toString("base64") });
    expect(cache.isLibrary("crate")).toBe(true);
    expect(cache.isLibrary("rock")).toBe(false);
    expect(cache.ready("crate")).toBe(false);
    await cache.preload("crate");
    expect(cache.ready("crate")).toBe(true);
    const asm = cache.get("crate");
    expect(asm.lib?.scale).toBe(2);
    expect(asm.lib?.clips).toEqual({ idle: "Spin" });
    expect(asm.lib?.container.animationGroups.map((g) => g.name)).toEqual(["Spin"]);
    expect(asm.size).toEqual([0.5, 1, 0.5]);
    expect(cache.failures).toEqual([]);
  });

  it("shows a broken file as a box and reports it", async () => {
    const cache = cacheWith({ box: Buffer.from("not a model at all").toString("base64") });
    await cache.preload("crate");
    expect(cache.get("crate").lib).toBeNull();
    expect(cache.failures[0]).toMatch(/model crate could not be loaded/);
  });
});
