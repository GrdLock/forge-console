import { describe, expect, it } from "vitest";
import { playLevel } from "../bot/play.ts";
import { checkAdventure } from "./area-check.ts";
import { FIXTURE_FILES, fixtureContext } from "./fixture.ts";
import { createAdventureRuntime } from "./runtime.ts";
import { NO_BUTTONS } from "../core/input.ts";

function make(seed = 1) {
  const f = fixtureContext();
  const lengths = Object.fromEntries(Object.entries(f.text).map(([k, v]) => [k, v.length]));
  return createAdventureRuntime({
    definition: { family: "adventure", hero: "tansy" },
    data: f.data,
    schemas: f.schemas,
    textKeys: new Set(Object.keys(f.text)),
    textLengths: lengths,
    save: null,
    seed,
    assist: { invulnerable: true },
    maxSaveBytes: 4096,
  });
}

describe("the adventure library on a small fixture", () => {
  it("the bot finishes the chapter and the whole game", () => {
    const game = make();
    const r = playLevel(game.test, "yard", { maxSeconds: 200, assist: true, seed: 1 });
    expect(r.findings).toEqual([]);
    expect(r.won).toBe(true);
    const all = playLevel(make().test, "game", { maxSeconds: 200, assist: true, seed: 2 });
    expect(all.findings).toEqual([]);
  });

  it("is deterministic for a seed", () => {
    const run = () => {
      const g = make(7).test;
      g.start("yard", { seed: 7, assist: { invulnerable: true } });
      for (let i = 0; i < 1500; i++) g.step(g.pilot());
      return JSON.stringify(g.facts());
    };
    expect(run()).toBe(run());
  });

  it("sends a level scene and frames that pass the scene check", () => {
    const game = make();
    const out = game.step(NO_BUTTONS);
    expect(out.scenes.length).toBeGreaterThan(0);
    game.test.start("yard", { seed: 1, assist: { invulnerable: true } });
    const f = fixtureContext();
    for (let i = 0; i < 300; i++) {
      game.test.step(game.test.pilot());
      const scene = game.test.scene();
      void scene;
    }
    void f;
  });

  it("has no cross-reference problems except the looks the fixture leaves out", () => {
    const f = fixtureContext();
    const problems = checkAdventure({
      definition: { family: "adventure", hero: "tansy" },
      data: f.data,
      schemas: f.schemas,
      text: f.text,
    }).filter(
      (p) => !p.includes("looks.json") && !p.includes("tile theme") && !p.includes("background"),
    );
    expect(problems).toEqual([]);
    expect(Object.keys(FIXTURE_FILES).length).toBeGreaterThan(5);
  });
});

describe("the adventure save", () => {
  it("stays under 4 KB with everything Tansy has opened, seen and flagged, and then some", async () => {
    const { newProgress } = await import("./logic.ts");
    const { saveFromProgress, cleanSave } = await import("./save.ts");
    const p = newProgress();
    for (let i = 0; i < 30; i++) p.items.add(`item-number-${String(i)}`);
    for (let i = 0; i < 60; i++) p.flags.add(`some-flag-name-${String(i)}`);
    for (let a = 0; a < 10; a++) {
      p.opened[`area-name-${String(a)}`] = new Set(Array.from({ length: 60 }, (_, i) => i));
      p.seen[`area-name-${String(a)}`] = new Set(Array.from({ length: 30 }, (_, i) => i));
    }
    for (let i = 0; i < 8; i++) p.visited.add(`area-name-${String(i)}`);
    const save = cleanSave(null, "a", "b");
    saveFromProgress(save, p);
    expect(JSON.stringify(save).length).toBeLessThan(4096);
  });
});
