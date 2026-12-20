import { deflateSync } from "node:zlib";
import type { Model, PackageModelsFile } from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import { checkPainter } from "../art/check.ts";
import { type Painted, paintOne } from "../art/core.ts";
import { dressModels, modelBox } from "../art/sculpt.ts";
import { SCULPTOR_EXAMPLE } from "../prompts/sculptor.ts";
import type { PainterState } from "./painters.ts";
import { modelsToSculpt, sculptable, sculptorTools } from "./sculptors.ts";
import type { Design } from "./design.ts";

const box = (o: Partial<Model> = {}): Model => ({
  size: [0.5, 1, 0.5],
  parts: [{ s: "box", p: [0, 0.5, 0], size: [1, 1, 1], c: "#888888" }],
  ...o,
});
const example = SCULPTOR_EXAMPLE.slice(SCULPTOR_EXAMPLE.indexOf("function sculpt"));
const run = (source: string) =>
  new Function(`${source}\nreturn sculpt;`)() as (art: unknown) => unknown;
const make = (source: string, model: Model, medium: "realistic" | "lowpoly" = "lowpoly") => {
  const { lo, hi } = modelBox(model);
  return paintOne(
    {
      kind: "sculpt",
      id: "0123",
      source,
      size: [(hi[0]! - lo[0]!) / 2, hi[1]! - lo[1]!, (hi[2]! - lo[2]!) / 2],
      foot: lo[1]!,
      style: { medium, ink: "#101010", seed: 1 },
      seed: 1,
      side: 512,
      ground: "#808080",
      tint: "#ff0000",
      most: 20_000,
    },
    run,
    (d) => new Uint8Array(deflateSync(d)),
  );
};

describe("the AI's own models", { timeout: 60_000 }, () => {
  it("has an example that is allowed and can be made", () => {
    expect(checkPainter(example, "sculpt")).toEqual([]);
    const p = make(example, box(), "realistic");
    expect(p.error).toBeUndefined();
    expect(p.model!.clips).toContain("walk");
  });

  it("measures a plain model by its parts, turned ones too", () => {
    const b = modelBox(
      box({
        parts: [{ s: "box", p: [0, 1, 0], size: [2, 0.2, 0.2], r: [0, 0, 90], c: "#888888" }],
      }),
    );
    expect(b.lo[1]).toBeCloseTo(0);
    expect(b.hi[1]).toBeCloseTo(2);
    expect(b.hi[0]).toBeCloseTo(0.1);
  });

  it("picks the cast, then rides, and leaves wheels, flags and a race's scenery", () => {
    const models: PackageModelsFile = {
      "dog-rex": box({ mount: "seat" }),
      kart: box({ mounts: { seat: [0, 0.5, 0] } }),
      wheel: box({ mount: "wheel" }),
      pennant: box({ mount: "flag" }),
      tree: box(),
      tower: box({ parts: [{ s: "box", p: [0, 10, 0], size: [4, 20, 4], c: "#888888" }] }),
    };
    const design = (family: string) =>
      ({
        family,
        cast: [{ id: "rex", name: "Rex", look: "a dog", role: "hero" }],
        sheet: { models: Object.keys(models).map((id) => ({ id, what: id })) },
      }) as unknown as Design;
    // the racer is found by its name inside the model's
    const race = modelsToSculpt(design("racing"), models, 9);
    expect(race.map((s) => s.id)).toEqual(["dog-rex", "kart"]);
    expect(race[0]!.what).toMatch(/a dog/);
    expect(modelsToSculpt(design("horror"), models, 9).map((s) => s.id)).toEqual([
      "dog-rex",
      "kart",
      "tree",
    ]);
  });

  it("puts a model over the plain one and keeps what the game says about it", () => {
    const old = box({ mounts: { seat: [0, 0.4, 0] }, tint: "#112233", shadow: 0.7 });
    const folder = {
      manifest: { data: { "data/models.json": { schema: "models" } } },
      data: { "data/models.json": { kart: old, tree: box() } },
      text: {},
      sources: {},
      assets: {},
    } as unknown as Parameters<typeof dressModels>[0];
    const made = new Map([["kart", make(example, old)]]);
    const on = dressModels(folder, made, { bytes: 1e7, triangles: 1e5 });
    expect(on.used).toBe(1);
    const next = on.folder.data["data/models.json"] as Record<string, object>;
    expect(next.kart).toMatchObject({
      gltf: "art-0123",
      size: old.size,
      mounts: old.mounts,
      tint: "#112233",
      shadow: 0.7,
      placed: true,
      animations: { idle: "idle", move: "run" },
    });
    expect(next.tree).toEqual(box());
    // over the limit it stays plain, and says so
    expect(dressModels(folder, made, { bytes: 10, triangles: 1e5 })).toMatchObject({
      used: 0,
      left: ["kart"],
    });
  });

  it("makes the artist look again, and throws a kid's stopped model away", async () => {
    const state: PainterState = { tries: 0 };
    const good: Painted = make(example, box());
    const faults: (string | undefined)[] = ["a logo", undefined];
    const [sculpt, finish] = sculptorTools(state, {
      redraws: 1,
      model: box(),
      make: () => Promise.resolve(good),
      fault: () => Promise.resolve(faults.shift()),
    });
    expect((await finish!.run({})).isError).toBe(true);
    const shown = await sculpt!.run({ code: example });
    expect(shown.images).toHaveLength(1);
    expect((await finish!.run({})).content).toMatch(/better one/);
    await sculpt!.run({ code: example });
    expect((await finish!.run({})).content).toMatch(/a logo/);
    expect(state.source).toBeUndefined();
    await sculpt!.run({ code: example });
    expect((await finish!.run({})).done).toBe(true);
    expect((await sculpt!.run({ code: "function sculpt(art) { fetch('x') }" })).isError).toBe(true);
  });
});

describe("a model with no parts", () => {
  it("is left alone, not a crash", () => {
    expect(sculptable({ size: [1, 1, 1] } as unknown as Model)).toBe(false);
    expect(sculptable(box({ size: [1, 1, 1] }))).toBe(true);
  });
});
