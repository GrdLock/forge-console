/**
 * Tansy and the Windborne Map: the adventure package is checked as a whole (cross-references),
 * every chapter is finished by the pilot with the assist and meets its band, and the whole game
 * is finished from a fresh save, the game-wide curve holds, and a "collect everything" run per area
 * picks up every chest, petal, corner, key and item in it.
 */
import { readFileSync, readdirSync } from "node:fs";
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

  it("plays only sounds it has (the scene check samples frames, so a one-frame sound could slip by)", async () => {
    const vocab = vocabularyFor(await tansy()) as unknown as { sounds: ReadonlySet<string> };
    const dir = resolve("game-lib/src/adventure");
    const played = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts")))
      for (const m of readFileSync(resolve(dir, f), "utf8").matchAll(/sound\("([a-z0-9-]+)"\)/g))
        played.add(m[1]!);
    expect([...played].filter((id) => !vocab.sounds.has(id))).toEqual([]);
  });

  it("has the chapters it declares", async () => {
    const levels = gameFor(await tansy(), true).levels();
    expect(levels.length).toBeGreaterThan(1);
  });

  const only = process.env.TANSY_ONLY?.split(",");
  const measured = new Map<string, Record<string, unknown>>();
  const chapters = [
    "thimblewick",
    "burrow",
    "mossmere",
    "quarry",
    "saltreed",
    "kelpglass",
    "highwhistle",
    "edge",
    "margin",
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
      if (result.depth) measured.set(id, { ...result.depth.measures, seconds: result.seconds });
      expect(result.findings, JSON.stringify(result)).toEqual([]);
      expect(result.won).toBe(true);
      expect(faults).toBe(0);
    }, 600000);
  }

  it("the curve holds: never easier, something new each chapter, four tools at the end", () => {
    const order = chapters.filter((c) => c !== "game" && c !== "margin");
    if (!order.every((c) => measured.has(c)) || !measured.has("game")) return;
    const curve = order.map((id) => {
      const m = measured.get(id)!;
      return {
        id,
        challenge: m.challenge as number,
        kinds: m.kinds as string[],
        tools: m.tools as string[],
      };
    });
    const problems = adventure.adventureCurve(curve, measured.get("game")!.seconds as number);
    console.log(
      "curve",
      curve.map((c) => `${c.id} ${c.challenge}`).join(" > "),
      "game",
      Math.round(measured.get("game")!.seconds as number),
      "s",
    );
    expect(problems).toEqual([]);
  });

  const areas = [
    "thimblewick",
    "hall",
    "burrow",
    "mossmere",
    "mill-in",
    "quarry",
    "saltreed",
    "kelpglass",
    "highwhistle",
    "edge",
    "margin",
  ];
  const collectOnly = process.env.TANSY_COLLECT?.split(",");
  for (const id of areas) {
    if (only && !collectOnly) continue;
    if (collectOnly && !collectOnly.includes(id)) continue;
    it(`every chest, petal and corner in ${id} can be collected`, async () => {
      const game = gameFor(await tansy(), true);
      const result = playWithDepth(game, `collect:${id}`, { maxSeconds: 900, stuckSeconds: 90 });
      const left = (result.depth?.measures as { left?: string[] } | undefined)?.left ?? [];
      console.log(`collect ${id}`, Math.round(result.seconds), "s, left:", JSON.stringify(left));
      expect(left).toEqual([]);
      expect(result.won).toBe(true);
    }, 600000);
  }
});
