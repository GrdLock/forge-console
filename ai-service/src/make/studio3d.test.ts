/** A 3D build's own models (session 15, M6): what a child's game may carry, and what it may not. */
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { resolve } from "node:path";
import type { PackageModelsFile } from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import { type Job, paintOne } from "../art/core.ts";
import type { PainterPool } from "../art/runner.ts";
import { pictureStore } from "../art/store.ts";
import { testDesign } from "../testing/design.ts";
import { ART_CHECK, type ArtStamp, type AskJudge } from "./artcheck/index.ts";
import { type Draft, newDraft } from "./draft.ts";
import { familyOf } from "./pipeline.ts";
import { lookMark, studioFor } from "./studio.ts";

const root = resolve(import.meta.dirname, "../../../game-lib/samples/glass-run");
const json = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8")) as never;
const manifest = json("forge-game.json") as {
  library: string;
  data: Record<string, { schema: string }>;
  modules: { path: string }[];
};
const draft = (): Draft => ({
  ...newDraft({
    id: "sample",
    family: "custom",
    dimension: "3d",
    library: manifest.library,
    mode: "kid",
    content: {
      scary: 0,
      violence: 0,
      jumpScares: 0,
      cartoonViolence: 0,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    },
  }),
  text: json("text.json"),
  files: Object.fromEntries(
    Object.entries(manifest.data).map(([p, d]) => [p, { schema: d.schema, value: json(p) }]),
  ),
  sources: Object.fromEntries(
    manifest.modules.map(({ path }) => [path, readFileSync(resolve(root, path), "utf8")]),
  ),
});
const models = Object.values(draft().files).find((f) => f.schema === "models")!
  .value as PackageModelsFile;
const [id, plain] = Object.entries(models).find(([, m]) => !("gltf" in m))! as [string, never];
const source = `function sculpt(art) { art.body("thing"); art.ball(0.5, { color: "#3366aa", at: [0, 0.5, 0] }); }`;

const jobs: Job[] = [];
const here: PainterPool = {
  paint: (list) => {
    jobs.push(...list);
    return Promise.resolve(
      list.map((j) =>
        paintOne(
          j,
          (code) => new Function(`${code}\nreturn sculpt;`)() as (art: unknown) => unknown,
          (b) => new Uint8Array(deflateSync(b)),
        ),
      ),
    );
  },
};
const answer =
  (faults: string[]): AskJudge =>
  async (q) => {
    const asked = q.prompt.slice(q.prompt.lastIndexOf(":")).match(/\d+/g)!.map(Number);
    await q.tools[0]!.run({ pictures: asked.map((n) => ({ n, sees: "a ball", faults })) } as never);
  };
const design = testDesign({ family: "custom", custom: { dimension: "3d" } } as never);
const studio = (look: AskJudge | undefined, stamps: ArtStamp[]) =>
  studioFor(
    { painter: here, store: pictureStore() },
    {
      design,
      family: familyOf(design),
      mode: "kid",
      profile: "quick",
      drawings: () => ({ [id]: { source, of: lookMark(plain) } }),
      ...(look ? { look } : {}),
      onChecked: async (s) => void stamps.push(s),
    },
  );

describe("a child's 3D game", { timeout: 60_000 }, () => {
  it("has its models looked at from every side, and a stamp for exactly its files", async () => {
    const stamps: ArtStamp[] = [];
    const on = await studio(answer([]), stamps).dress(draft(), 50_000);
    const files = Object.values(on!.bundle.manifest.assets);
    expect(files.map((f) => f.kind)).toEqual(["model"]);
    expect(stamps).toEqual([{ checkVersion: ART_CHECK, assets: files.map((f) => f.sha256) }]);
    expect(jobs.every((j) => j.kind === "sculpt" && j.round)).toBe(true);
  });

  it("keeps the plain model when the check stops one, when nobody answers, or nobody is there", async () => {
    const stamps: ArtStamp[] = [];
    for (const look of [answer(["words"]), (() => Promise.resolve()) as AskJudge, undefined]) {
      const on = await studio(look, stamps).dress(draft(), 50_000);
      expect(Object.keys(on?.bundle.assets ?? {})).toEqual([]);
    }
    expect(stamps).toEqual([]);
  });
});
