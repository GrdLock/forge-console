/** A player's own drawing as the hero (session 15, M8, plan test 13). */
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { resolve } from "node:path";
import {
  type LooksFile,
  type PackageModelsFile,
  checkGlb,
  checkPackage,
  putHero,
} from "@forge/game-lib";
import { type GameFolder, buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { type Job, paintOne } from "../art/core.ts";
import { cleanDrawing, drawnHero, paperFigure, readJoints } from "../art/drawn.ts";
import { readPicture } from "../art/png.ts";
import type { PainterPool } from "../art/runner.ts";
import { pictureStore } from "../art/store.ts";
import { remoteMaker } from "../remote/client.ts";
import { fixedResolver, serveAi } from "../remote/server.ts";
import { testDesign } from "../testing/design.ts";
import { DRAGON_JOINTS, dragonDrawing, ghostDrawing } from "../testing/drawings.ts";
import { LEVEL_ROWS, foundationDraft, levelFile } from "../testing/platformer-draft.ts";
import type { ArtStamp, AskJudge } from "./artcheck/index.ts";
import {
  type Hero,
  drawingAsHero,
  drawnFiles,
  drawnPatch,
  heroLookIds,
  heroModelId,
  kindWords,
  readHero,
} from "./hero.ts";
import type { Maker } from "./maker.ts";
import { NO_COST } from "../types.ts";
import { familyOf } from "./pipeline.ts";
import { studioFor } from "./studio.ts";

const joints = readJoints(DRAGON_JOINTS)!;
const answer =
  (faults: string[], asked: string[][] = []): AskJudge =>
  async (q) => {
    asked.push([...q.images]);
    const ns = q.prompt.slice(q.prompt.lastIndexOf(":")).match(/\d+/g)!.map(Number);
    await q.tools[0]!.run({ pictures: ns.map((n) => ({ n, sees: "a thing", faults })) } as never);
  };

describe("a drawing cleaned up", () => {
  it("loses its specks and its page, and keeps what its lines hold", () => {
    const p = cleanDrawing(dragonDrawing());
    expect(Math.max(p.w, p.h)).toBe(384);
    const at = (x: number, y: number) =>
      p.rgba[(Math.round(y * p.h) * p.w + Math.round(x * p.w)) * 4 + 3];
    expect(at(0.5, 0.55)).toBe(255); // inside the body is paper
    expect(at(0.02, 0.02)).toBe(0); // the speck is gone, or the picture would reach here
    expect(at(0.5, 0.97)).toBe(0); // between the legs
  });

  it("is cut into a puppet at its joints, and stays whole when they are no good", () => {
    expect(
      drawnHero(dragonDrawing(), joints)
        .pieces.map((p) => p.limb)
        .sort(),
    ).toEqual(["armL", "armR", "body", "head", "legL", "legR"].sort());
    const whole = [
      drawnHero(dragonDrawing()),
      drawnHero(ghostDrawing(), joints),
      drawnHero(
        dragonDrawing(),
        readJoints({ limbs: { head: [0, 0, 100, 100], legL: [1, 1, 4, 4] } }),
      ),
      drawnHero(dragonDrawing(), readJoints({ limbs: { head: ["a", 0, 5, 5] } })),
    ];
    expect(
      whole
        .slice(0, 1)
        .concat(whole.slice(2))
        .map((h) => h.pieces.length),
    ).toEqual([1, 1, 1]);
    expect(whole.every((h) => h.pieces[0]!.limb === "body")).toBe(true);
  });

  it("is the same file every time, with nothing in it but pixels", async () => {
    const [a, b] = [await drawnFiles(dragonDrawing()), await drawnFiles(dragonDrawing())];
    expect(a).toEqual(b);
    const png = Buffer.from(a.picture, "base64");
    const kinds: string[] = [];
    for (let i = 8; i < png.length; i += png.readUInt32BE(i) + 12)
      kinds.push(png.toString("latin1", i + 4, i + 8));
    expect(new Set(kinds)).toEqual(
      new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"].filter((k) => kinds.includes(k))),
    );
    expect(readPicture(png).w).toBeGreaterThan(100);
  });
});

const design = testDesign();
const family = familyOf(design);
const draft = () => {
  const d = foundationDraft();
  const id = design.levels[0]!.id;
  d.files[family.levelPath(0, id)] = {
    schema: family.levelSchema,
    value: levelFile(`level.${id}.title`, LEVEL_ROWS),
  };
  d.text[`level.${id}.title`] = "Floor one";
  return d;
};
const here: PainterPool = {
  paint: (list: readonly Job[]) =>
    Promise.resolve(
      list.map((j) =>
        paintOne(
          j,
          () => () => undefined,
          (b) => new Uint8Array(deflateSync(b)),
        ),
      ),
    ),
};
async function build(hero: Hero, mode: "kid" | "adult", faults: string[] = []) {
  const stamps: ArtStamp[] = [];
  const asked: string[][] = [];
  const judge = answer(faults, asked);
  const on = await studioFor(
    { painter: here, store: pictureStore() },
    {
      design,
      family,
      mode,
      profile: "quick",
      look: judge,
      onChecked: async (s) => void stamps.push(s),
      hero: drawingAsHero(hero, design, mode === "kid", judge),
    },
  ).dress(draft(), 60_000);
  return { on: on!, stamps, asked };
}
const hashOf = (b: { manifest: { assets: Record<string, { sha256: string }> } }) =>
  b.manifest.assets["drawn-hero"]?.sha256;

describe("a drawing as the hero of a 2D game", { timeout: 60_000 }, () => {
  it("stands in for the hero, as tall and on the same ground", async () => {
    const { on } = await build(
      { drawing: dragonDrawing(), how: "drawn", joints, secret: false },
      "adult",
    );
    expect(on.warnings).toEqual([]);
    expect(on.shown).toBeUndefined();
    const looks = Object.entries(on.bundle.manifest.data).find(([, d]) => d.schema === "looks")![0];
    const all = on.bundle.data[looks] as LooksFile;
    const id = heroLookIds(design, all)[0]!;
    expect(all[id]!.parts.length).toBe(6);
    expect((await checkPackage(on.bundle)).ok).toBe(true);
  });

  it("is checked for a child and then stamped with the rest", async () => {
    const { on, stamps } = await build(
      { drawing: dragonDrawing(), how: "drawn", joints, secret: false },
      "kid",
    );
    expect(stamps.at(-1)!.assets).toContain(hashOf(on.bundle));
    const bad = await build({ drawing: dragonDrawing(), how: "drawn", secret: false }, "kid", [
      "words",
    ]);
    expect(bad.on ? hashOf(bad.on.bundle) : undefined).toBeUndefined();
  });

  it("that may not be sent is shown to no judge and not stamped", async () => {
    const { on, stamps, asked } = await build(
      { drawing: dragonDrawing(), how: "drawn", secret: true },
      "kid",
    );
    const own = hashOf(on.bundle)!;
    const { picture, hashes } = await drawnFiles(dragonDrawing());
    // the very file an adult allows by hand
    expect(own).toBe(hashes[0]);
    expect(stamps.flatMap((s) => s.assets)).not.toContain(own);
    expect(hashOf(on.shown!)).toBeUndefined();
    expect(JSON.stringify(on.shown)).not.toContain(picture);
    // every sheet the judge saw is one it would have seen without the drawing
    const without = await build({ drawing: ghostDrawing(), how: "drawn", secret: true }, "kid");
    expect(asked.flat().sort()).toEqual(without.asked.flat().sort());
  });
});

describe("a drawing in a 3D game", { timeout: 60_000 }, () => {
  it("is a paper figure, cut from the drawing and as tall as the hero was", async () => {
    const root = resolve(import.meta.dirname, "../../../game-lib/samples/glass-run");
    const json = (p: string) => JSON.parse(readFileSync(resolve(root, p), "utf8")) as never;
    const manifest = json("forge-game.json") as {
      data: Record<string, { schema: string }>;
      modules: { path: string }[];
    };
    const folder: GameFolder = {
      manifest: manifest as never,
      text: json("text.json"),
      data: Object.fromEntries(Object.keys(manifest.data).map((p) => [p, json(p)])),
      sources: Object.fromEntries(
        manifest.modules.map(({ path }) => [path, readFileSync(resolve(root, path), "utf8")]),
      ),
      assets: {},
    };
    const bundle = (await buildBundle(folder)).bundle!;
    const models = Object.entries(manifest.data).find(([, d]) => d.schema === "models")![0];
    const file = bundle.data[models] as PackageModelsFile;
    const id = Object.entries(file).find(([, m]) => !("gltf" in m))![0];
    const d3 = testDesign({
      family: "custom",
      custom: { dimension: "3d" },
      cast: [{ id, name: "Hero", role: "hero", look: "a ball" }],
    } as never);
    const patch = await drawnPatch(
      { drawing: dragonDrawing(), how: "drawn", secret: true },
      d3,
      { models: file },
      true,
    );
    const put = await putHero(bundle, patch as never);
    expect(put.ok ? [] : put.errors).toEqual([]);

    // and again in the finished game, whose hero is a file by then: the same one, as tall
    const later = { ...file, [id]: (patch as { models: PackageModelsFile }).models[id]! };
    expect(heroModelId(d3, later)).toBe(id);
    expect(
      await drawnPatch(
        { drawing: dragonDrawing(), how: "drawn", secret: true },
        d3,
        { models: later },
        true,
      ),
    ).toEqual(patch);
    const glb = paperFigure(dragonDrawing()).model!;
    expect(glb.triangles).toBeLessThan(4000);
    expect(checkGlb(glb.glb)).toMatchObject({ triangles: glb.triangles });
  });
});

describe("who may be shown a drawing", () => {
  const drawing = dragonDrawing();
  const ACCESS = { main: "ollama", keys: {} };
  const service = (mode: "kid" | "adult", access: unknown) => {
    const got: { drawing: unknown[]; hero: (Hero | undefined)[] } = { drawing: [], hero: [] };
    const maker = {
      drawing: async (d: unknown) => (got.drawing.push(d), { what: "a dragon", cost: NO_COST }),
      build: async (_d: unknown, _m: unknown, o: { hero?: Hero }) => {
        got.hero.push(o.hero);
        throw new Error("enough");
      },
    } as unknown as Maker;
    const server = serveAi(
      fixedResolver(
        mode,
        async () => access,
        () => ({}) as never,
        () => maker,
      ),
    );
    return { got, ai: remoteMaker((m) => server(JSON.parse(JSON.stringify(m)))) };
  };

  it("nobody, for a child's, until an adult turned it on, whatever the message says", async () => {
    for (const access of [ACCESS, { ...ACCESS, kidDrawings: "yes" }]) {
      const { got, ai } = service("kid", access);
      await expect(ai.drawing("adult", drawing)).rejects.toThrow(/grown-up/);
      expect(got.drawing).toEqual([]);
      await ai.start("adult", {
        design: testDesign(),
        hero: { drawing, how: "match", joints: DRAGON_JOINTS, what: "a dragon" },
      });
      // used as it is, cut by nobody, and marked so that no judge is shown it
      expect(got.hero).toEqual([{ drawing, how: "drawn", secret: true }]);
    }
    const on = service("kid", { ...ACCESS, kidDrawings: true });
    expect(await on.ai.drawing("kid", drawing)).toMatchObject({ ok: true, what: "a dragon" });
    // only pixels went: nothing else fits in a drawing
    expect(on.got.drawing).toEqual([drawing]);
  });

  it("takes nothing but a drawing, and drops anything else in it", async () => {
    const { got, ai } = service("adult", ACCESS);
    await ai.drawing("adult", { ...drawing, name: "Sam, 7, Oak Street" } as never);
    expect(got.drawing).toEqual([drawing]);
    for (const bad of [{}, { v: 1, colours: ["red"], runs: "A4" }, { ...drawing, runs: "Azzz" }])
      await expect(ai.drawing("adult", bad as never)).rejects.toThrow();
    expect(readHero({ drawing, how: "drawn", byHand: true }, "kid", true)!.secret).toBe(true);
  });

  it("tells a child what to do, and never what it was taken for", () => {
    expect(kindWords("words: it says no")).toBe("Let's rub out the writing and try again.");
    for (const f of ["character: looks like someone", "bare: nothing on", "weapon, blood: a gun"])
      expect(kindWords(f)).not.toMatch(/character|known|nud|bare|weapon|gun|blood|bad|rude/i);
  });
});
