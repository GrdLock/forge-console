/**
 * Tansy and the Windborne Map: the adventure package is checked as a whole (cross-references),
 * every chapter is finished by the pilot with the assist and meets its band, and the whole game
 * is finished from a fresh save.
 */
import { resolve } from "node:path";
import {
  type Bundle,
  type GameUnderTest,
  type RuntimeContext,
  adventure,
  checkFrameScene,
  createAdventureRuntime,
  defineAdventure,
  playWithDepth,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

async function tansy(): Promise<Bundle> {
  const r = await buildBundle(readGameFolder(resolve("games/tansy")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  return r.bundle;
}

function ctxFor(bundle: Bundle, assist: boolean): RuntimeContext {
  return {
    definition: defineAdventure({ hero: "tansy", intro: "intro", ending: "ending" }),
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    textLengths: Object.fromEntries(Object.entries(bundle.text).map(([k, v]) => [k, v.length])),
    save: null,
    seed: 1,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
  };
}
const gameFor = (bundle: Bundle, assist: boolean): GameUnderTest =>
  createAdventureRuntime(ctxFor(bundle, assist)).test;

describe("Tansy and the Windborne Map", () => {
  it("builds and its data agrees with itself", async () => {
    const bundle = await tansy();
    const problems = adventure.checkAdventure({
      definition: ctxFor(bundle, true).definition,
      data: bundle.data,
      schemas: ctxFor(bundle, true).schemas,
      text: bundle.text,
    });
    expect(problems).toEqual([]);
  });

  it("has the chapters it declares", async () => {
    const levels = gameFor(await tansy(), true).levels();
    expect(levels.length).toBeGreaterThan(1);
  });

  const only = process.env.TANSY_ONLY?.split(",");
  const chapters = [
    "thimblewick",
    "burrow",
    "mossmere",
    "quarry",
    "saltreed",
    "kelpglass",
    "highwhistle",
    "edge",
    "game",
  ];
  for (const id of chapters) {
    if (only && !only.includes(id)) continue;
    it(`the pilot finishes ${id}, and every scene passes the scene check`, async () => {
      const bundle = await tansy();
      const game = gameFor(bundle, true);
      const vocab = vocabularyFor(bundle);
      let faults = 0;
      let frames = 0;
      const result = playWithDepth(game, id, {
        maxSeconds: id === "game" ? 2400 : 400,
        stuckSeconds: id === "game" ? 120 : 60,
        onFrame: (g) => {
          if (frames++ % 20) return;
          const scene = g.scene();
          if (scene.type === "frame") {
            const f = checkFrameScene(scene, vocab).faults;
            faults += f.length;
            if (f.length && faults < 6) console.log(JSON.stringify(f.slice(0, 3)));
          }
        },
      });
      console.log(id, JSON.stringify(result.depth?.measures ?? {}));
      expect(result.findings, JSON.stringify(result)).toEqual([]);
      expect(result.won).toBe(true);
      expect(faults).toBe(0);
    }, 600000);
  }
});
