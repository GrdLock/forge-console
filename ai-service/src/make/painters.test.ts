import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { LooksFile } from "@forge/game-lib";
import { paintOne } from "../art/core.ts";
import type { PainterPool } from "../art/runner.ts";
import { pictureStore } from "../art/store.ts";
import { sheetOf } from "../art/style.ts";
import { testDesign } from "../testing/design.ts";
import { LEVEL_ROWS, foundationDraft, levelFile } from "../testing/platformer-draft.ts";
import { drawSubject, drawWithViews, drawable, painterPrompt, subjectsOf } from "./painters.ts";
import { familyOf } from "./pipeline.ts";
import { lookMark, studioFor } from "./studio.ts";

/** Runs a drawing here instead of in its own process: only the tests' own code. */
const here: PainterPool = {
  paint: (jobs) =>
    Promise.resolve(
      jobs.map((j) =>
        paintOne(
          j,
          (source) => new Function("art", `${source}; paint(art);`) as never,
          (b) => new Uint8Array(deflateSync(b)),
        ),
      ),
    ),
};
const design = testDesign();
const draft = foundationDraft();
const [path, file] = Object.entries(draft.files).find(([, f]) => f.schema === "looks")!;
const looks = file.value as LooksFile;
const [subject] = subjectsOf(design, looks, 1);
const look = looks[subject!.id]!;
const sheet = sheetOf(design);
const studio = (kid = false, judge?: (n: number) => boolean) => {
  let asked = 0;
  return studioFor(
    { painter: here, store: pictureStore() },
    {
      design,
      family: familyOf(design),
      mode: kid ? "kid" : "adult",
      profile: "quick",
      ...(kid
        ? {
            onChecked: async () => undefined,
            look: async (q) => {
              const bad = judge!(asked++);
              const pictures = [{ n: 1, sees: "a thing", faults: bad ? ["weapon"] : [] }];
              await q.tools[0]!.run({ pictures } as never);
            },
          }
        : {}),
    },
  );
};
/** A plain drawing with every part the prompt asks for. */
const good = (r = 9) => {
  const parts = [...painterPrompt(subject!, look, sheet, design).matchAll(/^- (p\d+):/gm)];
  return `function paint(art) { ${parts
    .map(
      ([, p]) =>
        `art.part("${p}", { pivot: [10, 10], z: 1 }, () => { art.shape(art.ellipse(art.width / 2, art.height / 2, ${r}, ${r}), { color: "#aa6633" }); });`,
    )
    .join(" ")} }`;
};
type Run = Parameters<typeof drawSubject>[2]["run"];
const draw = (run: Run, o = studio(), kid = false) =>
  drawSubject(subject!, look, { studio: o, design, redraws: 1, ground: "#cccccc", kid, run });
const tools = (r: Parameters<Run>[0]) => {
  const call = (name: string, a: object = {}) =>
    r.tools.find((t) => t.name === name)!.run(a as never);
  return { paint: (code: string) => call("paint", { code }), finish: () => call("finish") };
};

describe("an artist's own drawings", () => {
  it("starts with the hero, and never takes a look with the player's colour", () => {
    expect(design.cast.find((c) => c.id === subject!.id)!.role).toMatch(/hero|player/i);
    expect(drawable(look)).toBe(true);
    const tinted = structuredClone(look);
    Object.assign(tinted.parts[0]!.shapes[0]!, { fill: "$tint" });
    expect(drawable(tinted)).toBe(false);
  });

  it("draws the other views after the first, from its code, and only those missing", async () => {
    const views = {
      [subject!.id]: look,
      [`${subject!.id}-up`]: look,
      [`${subject!.id}-side`]: look,
    };
    const [s, ...rest] = subjectsOf(design, views, 9);
    expect(rest).toEqual([]);
    const asked: string[] = [];
    await drawWithViews(
      s!,
      (id) => (id.endsWith("-up") ? "old" : undefined),
      async (v, like) => (asked.push(`${v.id}<${like ?? ""}`), "code"),
    );
    expect(asked).toEqual([`${s!.id}<`, `${s!.id}-side<code`]);
  });

  it("shows the picture, asks for a second go, and keeps the last one", async () => {
    const source = await draw(async (r) => {
      const t = tools(r);
      const first = await t.paint(good());
      expect(first.images).toHaveLength(1);
      expect((await t.finish()).isError).toBe(true);
      await t.paint(good(8));
      expect((await t.finish()).done).toBe(true);
    });
    expect(source).toBe(good(8));
  });

  it("refuses code that reaches outside, and a drawing without the asked parts", async () => {
    await draw(async (r) => {
      const t = tools(r);
      expect((await t.paint("function paint(art) { globalThis.x = 1; }")).isError).toBe(true);
      const loose = await t.paint(
        `function paint(art) { art.shape(art.ellipse(10, 10, 5, 5), { color: "#aa6633" }); }`,
      );
      expect(loose.content).toMatch(/parts asked for/);
    });
  });

  it("broken off: an adult keeps the last drawing, a kid's game the plain look", async () => {
    const half: Run = async (r) => {
      await tools(r).paint(good());
      throw new Error("out of time");
    };
    expect(await draw(half)).toBe(good());
    expect(
      await draw(
        half,
        studio(true, () => false),
        true,
      ),
    ).toBeUndefined();
  });

  it("kid: a stopped drawing is painted once more with the reason, then given up", async () => {
    const twice = (bad: (n: number) => boolean, say: (s: string) => void = () => undefined) =>
      draw(
        async (r) => {
          const t = tools(r);
          await t.paint(good());
          await t.paint(good(8));
          say((await t.finish()).content);
          await t.paint(good(7));
          await t.finish();
        },
        studio(true, bad),
        true,
      );
    let said = "";
    expect(
      await twice(
        (n) => n === 0,
        (s) => (said = s),
      ),
    ).toBe(good(7));
    expect(said).toMatch(/the check stopped your drawing/);
    expect(await twice(() => true)).toBeUndefined();
  });

  it("joins the game with the same size and parts, until its look changes", async () => {
    const d = structuredClone(draft);
    const family = familyOf(design);
    const id = design.levels[0]!.id;
    d.files[family.levelPath(0, id)] = {
      schema: family.levelSchema,
      value: levelFile(`level.${id}.title`, LEVEL_ROWS),
    };
    d.text[`level.${id}.title`] = "Floor one";
    const drawings = { [subject!.id]: { source: good(), of: lookMark(look) } };
    const on = await studioFor(
      { painter: here, store: pictureStore() },
      {
        design,
        family: familyOf(design),
        mode: "adult",
        profile: "quick",
        drawings: () => drawings,
      },
    ).dress(d, 60_000);
    const dressed = (on!.bundle.data as Record<string, LooksFile>)[path]![subject!.id]!;
    expect(JSON.stringify(dressed.parts)).toContain('"image"');
    expect(dressed.size).toEqual(look.size);
    expect(dressed.parts.map((p) => [p.pivot, p.anim])).toEqual(
      look.parts.map((p) => [p.pivot, p.anim]),
    );
    // how it moves makes no difference to a drawing; where its parts are does
    expect(lookMark({ ...look, float: 0.5 })).toBe(drawings[subject!.id]!.of);
    const moved = look.parts.map((p, i) => (i ? p : { ...p, pivot: [3, 3] as [number, number] }));
    expect(lookMark({ ...look, parts: moved })).not.toBe(drawings[subject!.id]!.of);
  }, 60_000);
});
