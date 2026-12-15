/* eslint-disable no-restricted-imports -- spawns Node to run the SES probe in its own process */
/**
 * What a general game (session 14b) can't do, in kid mode or any other: the plan's safety points
 * 1, 2, 4 and 5. Points 3, 6 and 7 are the AI service's and the shell's, tested there.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { instanceForTest, tinyBundle, tinyFolder } from "../testing-bundle.ts";
import { buildBundle } from "../build/bundle.ts";
import { vocabularyFor } from "../host/page.ts";
import { checkFrameScene, checkLevelScene } from "../scene/check.ts";
import { NO_BUTTONS } from "../core/input.ts";
import { playtestGeneral } from "./bot.ts";

const base = tinyFolder();
const folder = (draw: string, level: unknown = {}, start = "({ n: 0 })") =>
  tinyFolder({
    manifest: {
      ...(base.manifest as Record<string, unknown>),
      data: {
        "data/looks.json": { schema: "looks" },
        "data/levels/one.json": { schema: "custom.level" },
      },
    },
    text: { ...base.text, "ctl.a": "Count" },
    data: { ...base.data, "data/levels/one.json": level },
    sources: {
      "src/main.ts": `import { defineGame } from "forge:lib";
export default defineGame<{ n: number }>({
  dimension: "2d", controls: { a: "ctl.a" }, levels: ["one"],
  start: () => ${start},
  update: (s, g) => { if (g.pad.held("a")) s.n++; },
  draw: (s, d, g) => { ${draw} },
  status: (s) => ({ outcome: s.n > 30 ? "won" : "playing", progress: s.n / 31 }),
  pilot: () => ({ a: true }),
});
`,
    },
  });

describe("1. what a general game draws", () => {
  const cases: [string, string, RegExp][] = [
    ["words that are not a text key", `d.text("you-win-the-prize", 5, 5);`, /text/i],
    ["an unlisted look", `d.sprite("not-a-look", 5, 5);`, /look/i],
    ["an unlisted sound", `d.sound("not-a-sound");`, /sound/i],
    ["an unknown song", `g.music("not-a-song");`, /music/i],
  ];
  it.each(cases)("drops %s, counts it and blocks the game", async (_name, draw, fault) => {
    const f = folder(draw);
    const bundle = await tinyBundle({ ...f });
    const vocab = vocabularyFor(bundle);
    const instance = instanceForTest(bundle)(false);
    const t = instance.test;
    t.start("one", { seed: 1 });
    const checked = checkFrameScene(instance.step({ ...t.pilot() }).scenes.at(-1), vocab);
    expect(checked.faults.join(" ")).toMatch(fault);
    expect(JSON.stringify(checked.scene)).not.toContain("not-a-");
    expect(JSON.stringify(checked.scene)).not.toContain("you-win-the-prize");
    const report = playtestGeneral(instance, {
      faultsOf: (s, level) => (level ? checkLevelScene : checkFrameScene)(s, vocab).faults,
      maxSeconds: 5,
    });
    expect(report.reports[0]!.findings.some((x) => x.kind === "scene" && x.blocks)).toBe(true);
  });

  it("can't even write a sentence in its code", async () => {
    const r = await buildBundle(folder(`d.text("You win!", 5, 5);`));
    expect(r.bundle).toBeFalsy();
    expect(r.errors.join(" ")).toMatch(/not a text key/);
  });
});

describe("2. what a general game's data may hold", () => {
  it.each([
    ["a sentence", { hint: "come and find me" }],
    ["a sentence deep inside", { waves: [{ what: { note: "ring this number!" } }] }],
    ["a sentence as a name", { "say hello to me": 1 }],
    ["a bad goal", { goal: "cheat" }],
  ])("refuses %s at build", async (_name, level) => {
    const r = await buildBundle(folder("", level));
    expect(r.bundle).toBeFalsy();
    expect(r.errors.length).toBeGreaterThan(0);
  });
  it("accepts ids, keys, colours and numbers", async () => {
    const r = await buildBundle(
      folder("", { goal: "win", waves: [{ at: 1, what: "ember", c: "#ffaa00" }] }),
    );
    expect(r.errors).toEqual([]);
  });
});

describe("4. inside the real SES compartment", () => {
  type R = {
    stopped: string;
    frames: number;
    status: Record<string, unknown>;
    pilot: Record<string, unknown>;
    facts: Record<string, unknown>;
  };
  const probe = fileURLToPath(new URL("../testing/general-probe.ts", import.meta.url));
  const out = execFileSync(process.execPath, [probe], { encoding: "utf8", timeout: 120_000 });
  const results = JSON.parse(out.trim().split("\n").at(-1)!) as Record<string, R>;

  it("runs the samples, and their pilots play", () => {
    for (const id of ["frost-slide", "ember-ring", "moss-and-stone"]) {
      expect(results[id]!.stopped, id).toBe("");
      expect(results[id]!.frames, id).toBeGreaterThan(5);
      expect(results[id]!.status.outcome, id).toBe("won");
    }
  });
  it("can't change the library, what it is given, its data or the built-ins", () => {
    const tried = { ...results.mutate!.facts };
    delete tried.levels;
    expect(Object.keys(tried)).toHaveLength(7);
    for (const [what, outcome] of Object.entries(tried)) expect(outcome, what).toBe("threw");
  });
  it("has what status, pilot and facts return cleaned", () => {
    const r = results.returns!;
    expect(r.status).toMatchObject({ outcome: "playing", progress: 0, hurt: 0 });
    expect(Object.values(r.pilot).every((v) => v === false)).toBe(true);
    expect(r.pilot).not.toHaveProperty("evil");
    expect(r.facts).toEqual({ good: 3, levels: 1 });
  });
  it("is stopped, not run, when its state holds a function", () => {
    expect(results.closure!.stopped).not.toBe("");
    expect(results.closure!.frames).toBe(0);
  });
});

describe("5. state that isn't plain data", () => {
  it.each([
    ["a function", "({ n: 0, f: () => 1 })"],
    [
      "a cycle",
      "(() => { const a: { n: number; me?: unknown } = { n: 0 }; a.me = a; return a; })()",
    ],
    ["a long string", `({ n: 0, s: ["a", "b"].join("${"x".repeat(40)}") + "${"y".repeat(40)}" })`],
  ])("refuses %s before anything is played or saved", async (_name, start) => {
    const bundle = await tinyBundle(folder("", {}, start));
    expect(() => instanceForTest(bundle)(false)).toThrow(/plain data/);
  });
  it("is a crash finding when it goes bad later, and never reaches a save", async () => {
    const f = folder("");
    f.sources["src/main.ts"] = f.sources["src/main.ts"]!.replace(
      "s.n++;",
      "s.n++; if (s.n > 5) (s as unknown as Record<string, unknown>).f = () => 1;",
    );
    const bundle = await tinyBundle(f);
    const report = playtestGeneral(instanceForTest(bundle)(false), {
      faultsOf: () => [],
      maxSeconds: 5,
    });
    expect(
      report.reports[0]!.findings.some(
        (x) => x.kind === "crash" && x.blocks && /plain|function/.test(x.detail),
      ),
    ).toBe(true);
    const inst = instanceForTest(bundle)(false);
    inst.test.start("one", { seed: 1 });
    for (let i = 0; i < 60; i++) {
      const save = inst.step({ ...NO_BUTTONS, a: true }).save;
      if (save) expect(Object.keys(save as object).sort()).toEqual(["best", "done", "stars"]);
    }
  });
});
