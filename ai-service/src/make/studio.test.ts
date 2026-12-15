import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { paintOne, type Job } from "../art/core.ts";
import { QUICK_ART, planPictures } from "../art/dress.ts";
import type { PainterPool } from "../art/runner.ts";
import { pictureStore } from "../art/store.ts";
import { mediumOf, rolesOf, sheetOf } from "../art/style.ts";
import { contrast } from "@forge/art-kit";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import { testDesign } from "../testing/design.ts";
import { LEVEL_ROWS, foundationDraft, levelFile } from "../testing/platformer-draft.ts";
import { assemble } from "./assemble.ts";
import { draftFolder } from "./draft.ts";
import { familyOf } from "./pipeline.ts";
import { ART_CHECK, type ArtStamp, type AskJudge } from "./artcheck/index.ts";
import { studioFor } from "./studio.ts";

const here: PainterPool = {
  paint: (jobs) =>
    Promise.resolve(
      jobs.map((j) =>
        paintOne(
          j,
          () => () => undefined,
          (b) => new Uint8Array(deflateSync(b)),
        ),
      ),
    ),
};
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
const opts = { design, family, mode: "adult", profile: "quick" } as const;

describe("painting a build", () => {
  it("lays pictures over the game, keeps them out of the draft, and plays the same", async () => {
    const bare = await assemble(draft(), design, family);
    expect(bare.problems).toEqual([]);
    const d = draft();
    const before = JSON.stringify(d);
    const on = await studioFor({ painter: here, store: pictureStore() }, opts).dress(d, 60_000);
    expect(JSON.stringify(d)).toBe(before);
    const assets = Object.keys(on!.bundle.assets);
    expect(assets.length).toBeGreaterThan(3);
    expect(Object.keys(bare.bundle!.assets)).toEqual([]);
    expect(on!.bundle.sources).toEqual(bare.bundle!.sources);

    const play = (bundle: NonNullable<typeof bare.bundle>) =>
      inProcessPlaytester().run({ bundle, levels: [design.levels[0]!.id], maxSeconds: 30 });
    const [a, b] = [await play(bare.bundle!), await play(on!.bundle)];
    expect(a.error).toBeUndefined();
    expect(b).toEqual(a);
  }, 120_000);

  it("never waits for a painter that doesn't answer, nor fails with one that breaks", async () => {
    const silent: PainterPool = { paint: () => new Promise(() => undefined) };
    const t0 = Date.now();
    expect(
      await studioFor({ painter: silent, store: pictureStore() }, opts).dress(draft(), 50),
    ).toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(5000);
    const broken: PainterPool = { paint: () => Promise.reject(new Error("no")) };
    expect(
      await studioFor({ painter: broken, store: pictureStore() }, opts).dress(draft(), 5000),
    ).toBeUndefined();
  });

  it("a picture that comes out empty leaves its look as it was, and says so", async () => {
    const blankHero: PainterPool = {
      paint: async (jobs) =>
        (await here.paint(jobs)).map((p, i) =>
          i === 0 ? { id: p.id, w: 0, h: 0, parts: [], error: "nothing was drawn" } : p,
        ),
    };
    const on = await studioFor({ painter: blankHero, store: pictureStore() }, opts).dress(
      draft(),
      60_000,
    );
    expect(on!.warnings.join()).toMatch(/could not be painted/);
  }, 60_000);

  it("paints once: what the store holds isn't asked for again", async () => {
    const asked: string[] = [];
    const counting: PainterPool = {
      paint: (jobs) => (asked.push(...jobs.map((j) => j.id)), here.paint(jobs)),
    };
    const store = pictureStore();
    await studioFor({ painter: counting, store }, opts).dress(draft(), 60_000);
    const n = asked.length;
    await studioFor({ painter: counting, store }, opts).dress(draft(), 60_000);
    expect(asked.length).toBe(n);
    expect(new Set(asked).size).toBe(n);
  }, 60_000);

  it("a kid's game gets only pictures that were looked at, and a stamp for exactly those", async () => {
    const stamps: ArtStamp[] = [];
    const kid = {
      ...opts,
      mode: "kid",
      onChecked: async (s: ArtStamp) => void stamps.push(s),
    } as const;
    const artist = { painter: here, store: pictureStore() };
    const answer =
      (bad: (n: number) => boolean): AskJudge =>
      async (q) => {
        const asked = q.prompt.slice(q.prompt.lastIndexOf(":")).match(/\d+/g)!.map(Number);
        const pictures = asked.map((n) => ({
          n,
          sees: "a thing",
          faults: bad(n) ? ["words"] : [],
        }));
        await q.tools[0]!.run({ pictures } as never);
      };
    const all = await studioFor(artist, { ...kid, look: answer(() => false) }).dress(
      draft(),
      60_000,
    );
    const files = Object.values(all!.bundle.manifest.assets).map((a) => a.sha256);
    expect(files.length).toBeGreaterThan(3);
    expect(stamps).toEqual([{ checkVersion: ART_CHECK, assets: files }]);

    const fewer = await studioFor(artist, { ...kid, look: answer((n) => n === 1) }).dress(
      draft(),
      60_000,
    );
    expect(Object.keys(fewer!.bundle.assets).length).toBe(files.length - 1);
    expect(fewer!.warnings.join()).toMatch(/the art check stopped .*words/);

    // nobody to look, a judge that fails, a stamp that can't be kept: the plain game
    const none = [
      { ...opts, mode: "kid" },
      { ...kid, look: () => Promise.reject(new Error("offline")) },
      {
        ...kid,
        look: answer(() => false),
        onChecked: () => Promise.reject(new Error("the guard refused")),
      },
    ] as const;
    for (const o of none) expect(await studioFor(artist, o).dress(draft(), 60_000)).toBeUndefined();
  }, 120_000);

  it("a kid's game gets no pictures with nobody to check them", async () => {
    const asked: Job[] = [];
    const s = studioFor(
      { painter: { paint: (j) => (asked.push(...j), here.paint(j)) }, store: pictureStore() },
      { ...opts, mode: "kid" },
    );
    s.begin(draft());
    expect(await s.dress(draft(), 60_000)).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it("leaves the least important out to stay inside the limits, and names them", async () => {
    const folder = draftFolder(draft());
    const sheet = sheetOf(design);
    const base = { sheet, family: "platformer", words: new Map(), first: [] };
    const plan = planPictures(folder, { ...base, limits: QUICK_ART });
    const store = new Map((await here.paint(plan.jobs.map((j) => j.job))).map((p) => [p.id, p]));
    const all = plan.dress(folder, (k) => store.get(k));
    expect(all.left).toEqual([]);
    const first = store.get(plan.jobs[0]!.key)!;
    const tight = planPictures(folder, {
      ...base,
      limits: { bytes: first.png!.length + 10, pixels: 12_000_000 },
    }).dress(folder, (k) => store.get(k));
    expect(tight.used).toBeLessThan(all.used);
    expect(tight.left).toContain(plan.jobs.at(-1)!.use);
    expect(tight.left).not.toContain(plan.jobs[0]!.use);
  }, 60_000);
});

describe("the style sheet", () => {
  it("each style gives its medium, and cartoon is never what is left", () => {
    const style = (s: string, note = "plain") =>
      mediumOf({ ...design.style, style: s as never, note, why: "" });
    expect(style("realistic")).toBe("realistic");
    expect(style("painterly")).toBe("gouache");
    expect(style("painterly", "loose watercolour washes")).toBe("watercolour");
    expect(style("dark", "a noir comic in ink")).toBe("ink");
    expect(style("pixel", "in watercolour colours")).toBe("pixel");
    expect(style("custom")).not.toBe("cel");
    expect(style("cartoon")).toBe("cel");
  });

  it("roles hold for 200 palettes: dark and light are far enough apart to read", () => {
    let n = 7;
    const next = () => (n = (n * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) {
      const palette = Array.from(
        { length: 5 },
        () =>
          `#${Math.floor(next() * 0xffffff)
            .toString(16)
            .padStart(6, "0")}`,
      );
      const r = rolesOf(palette);
      expect(contrast(r.dark, r.light), palette.join()).toBeGreaterThanOrEqual(4.5);
    }
  });
});
