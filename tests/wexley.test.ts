/**
 * Plays The Keeper of Wexley Hall (the horror reference game, games/wexley/) with the game's own
 * pilot, headless: each night to dawn with the assist, every scene against the safety boundary.
 */
import { resolve } from "node:path";
import {
  type Bundle,
  type GameUnderTest,
  NO_BUTTONS,
  type RuntimeContext,
  checkFrameScene3d,
  checkLevelScene3d,
  createHorrorRuntime,
  defineHorror,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { beforeAll, describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

let bundle: Bundle;
beforeAll(async () => {
  const r = await buildBundle(readGameFolder(resolve("games/wexley")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  bundle = r.bundle;
});

const ctxFor = (assist: boolean, seed = 1, extra: Record<string, unknown> = {}): RuntimeContext =>
  ({
    definition: defineHorror({ intro: "intro", ending: "ending" }),
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    save: null,
    seed,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
    ...extra,
  }) as RuntimeContext;

describe("The Keeper of Wexley Hall", () => {
  it("the pilot keeps night 1 to dawn with the assist, and every scene passes the check", () => {
    const vocab = vocabularyFor(bundle);
    const game: GameUnderTest = createHorrorRuntime(ctxFor(true)).test;
    const first = game.levels()[0]!;
    game.start(first, { seed: 3, assist: { invulnerable: true } });
    const faults = new Set<string>();
    let steps = 0;
    let lastTask = "";
    const log: string[] = [];
    while (game.status().outcome === "playing" && steps < 60 * 60 * 12) {
      game.step(game.pilot());
      steps++;
      const f = game.facts();
      if (f.task !== lastTask || steps % 1800 === 0) {
        lastTask = String(f.task);
        log.push(
          `${(steps / 60).toFixed(0)}s ${f.phase} task=${f.task} at ${f.x},${f.z} hour ${f.hour}`,
        );
      }
      if (steps % 30 === 0) {
        const r = checkFrameScene3d(game.scene(), vocab);
        for (const x of r.faults) faults.add(x);
      }
    }
    const st = game.status();
    if (st.outcome !== "won") console.log(log.join("\n"));
    expect(st.outcome).toBe("won");
    expect([...faults]).toEqual([]);
    const depth = game.depth?.();
    console.log(log.join("\n"), JSON.stringify(depth?.measures));
  });

  it("sends an interior level the page accepts", () => {
    const game = createHorrorRuntime(ctxFor(false));
    const out = game.step(NO_BUTTONS);
    const level = out.scenes.find((s) => s.type === "level3d");
    const r = checkLevelScene3d(level, vocabularyFor(bundle));
    expect(r.faults).toEqual([]);
    expect(r.scene?.interior?.floors[0]?.w).toBe(34);
  });
});
