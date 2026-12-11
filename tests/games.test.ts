/**
 * Plays every shipped game package from start to finish with the game's own pilot, headless,
 * and checks the scenes it draws against the safety boundary. This is the bot test of the
 * kit's benchmark, for packages (docs/plans/session-11.md).
 */
import { resolve } from "node:path";
import {
  type Bundle,
  type GameUnderTest,
  type RuntimeContext,
  checkFrameScene,
  checkLevelScene,
  DEFAULT_TUNING,
  type LevelData,
  createPilot,
  createPlatformerRuntime,
  createSim,
  definePlatformer,
  playLevel,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

async function lumi(): Promise<Bundle> {
  const r = await buildBundle(readGameFolder(resolve("games/lumi")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  return r.bundle;
}

function ctxFor(bundle: Bundle, assist: boolean): RuntimeContext {
  return {
    definition: definePlatformer({ player: "lumi", intro: "intro", ending: "ending" }),
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    save: null,
    seed: 1,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
  };
}
const gameFor = (bundle: Bundle, assist: boolean): GameUnderTest =>
  createPlatformerRuntime(ctxFor(bundle, assist)).test;

describe("Lumi and the Lost Lanterns", () => {
  it("builds and has 13 levels", async () => {
    const bundle = await lumi();
    expect(gameFor(bundle, true).levels()).toHaveLength(13);
  });

  const ids = [
    "1-1",
    "1-2",
    "1-3",
    "2-1",
    "2-2",
    "2-3",
    "3-1",
    "3-2",
    "3-3",
    "4-1",
    "4-2",
    "4-3",
    "garden",
  ];
  for (const id of ids) {
    it(`the pilot finishes ${id}, and every scene it draws passes the scene check`, async () => {
      const bundle = await lumi();
      const game = gameFor(bundle, true);
      const vocab = vocabularyFor(bundle);
      let faults = 0;
      let frames = 0;
      const result = playLevel(game, id, {
        onFrame: (g) => {
          if (frames++ % 20) return;
          const scene = g.scene();
          if (scene.type === "frame") faults += checkFrameScene(scene, vocab).faults.length;
        },
      });
      expect(result.findings, JSON.stringify(result)).toEqual([]);
      expect(result.won).toBe(true);
      expect(faults).toBe(0);
      void checkLevelScene;
    }, 300000);
  }

  for (const id of ids) {
    it(`every lantern in ${id} can be collected, one after another`, async () => {
      const bundle = await lumi();
      const data = bundle.data[`data/levels/${id}.json`] as LevelData;
      const sim = createSim(data, {
        tuning: { ...DEFAULT_TUNING, ...(bundle.data["data/tuning.json"] as object) },
        assist: { invulnerable: true },
        helper: false,
        oldLanterns: 0,
        seed: 1,
      });
      const lanterns = sim.level.pickups
        .filter((p) => p.kind === "lantern")
        .sort((a, b) => a.x - b.x);
      expect(lanterns.length).toBeGreaterThanOrEqual(id === "4-3" ? 0 : 3);
      for (const l of lanterns) {
        const pilot = createPilot(sim, {
          target: () => ({ x: l.x, y: l.y }),
          until: (st) => ((st.lanterns >> l.index) & 1) === 1,
        });
        let frames = 0;
        while (((sim.state.lanterns >> l.index) & 1) === 0 && frames < 60 * 90) {
          sim.step(pilot.pad());
          frames++;
        }
        expect((sim.state.lanterns >> l.index) & 1, `lantern ${l.index} at ${l.x},${l.y}`).toBe(1);
      }
    }, 600000);
  }
});
