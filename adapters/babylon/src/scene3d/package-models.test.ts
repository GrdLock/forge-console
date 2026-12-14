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
import { ModelCache } from "./models.ts";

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

describe("a package's own glTF models", () => {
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
