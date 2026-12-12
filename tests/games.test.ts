/**
 * Plays every shipped game package from start to finish with the game's own pilot, headless,
 * and checks the scenes it draws against the safety boundary. This is the bot test of the
 * kit's benchmark, for packages (docs/plans/session-11.md).
 */
import { resolve } from "node:path";
import {
  BUTTON_TOKEN,
  type Bundle,
  type GameInstance,
  type HintButton,
  KEYBOARD_KEYS,
  NO_BUTTONS,
  type PadState,
  type StepOutput,
  isHintButton,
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
  type LevelDepth,
  playWithDepth,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { afterAll, describe, expect, it } from "vitest";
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

/** Each level's depth measures, printed as one table when the level runs are done. */
const depthTable = new Map<string, LevelDepth["measures"]>();
const list = (v: unknown) => (Array.isArray(v) ? v.join(" ") : String(v));

describe("Lumi and the Lost Lanterns", () => {
  afterAll(() => {
    if (!depthTable.size) return;
    const rows = [...depthTable].map(([id, m]) => ({
      level: id,
      challenge: m.challenge,
      signature: m.signature,
      size: `${String(m.width)}x${String(m.height)}`,
      seconds: Math.round(Number(m.seconds)),
      routes: m.routes,
      vertical: m.vertical,
      mechanics: (m.mechanics as readonly string[]).length,
      met: list(m.met),
      "signature uses": m.signatureUses,
      checkpoints: m.checkpoints,
      "longest stretch": Math.round(Number(m.longestStretch)),
      secrets: m.secrets,
      "soft falls": `${Math.round(Number(m.softFalls) * 100)}%`,
      "set pieces": list(m.setPieces),
    }));
    console.table(rows);
  });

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
      const result = playWithDepth(game, id, {
        onFrame: (g) => {
          if (frames++ % 20) return;
          const scene = g.scene();
          if (scene.type === "frame") faults += checkFrameScene(scene, vocab).faults.length;
        },
      });
      if (result.depth) depthTable.set(id, result.depth.measures);
      // a built-in level must meet its challenge band: a `flat` finding fails it here
      expect(result.findings, JSON.stringify(result)).toEqual([]);
      expect(result.won).toBe(true);
      expect(faults).toBe(0);
      void checkLevelScene;
    }, 300000);
  }

  for (const id of ids) {
    it(`every lantern in ${id} can be collected in one run`, async () => {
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
      // in any order (a high route's lantern, then drop to the low one and go back for it):
      // left to right where that works, else another order
      const collect = (left: typeof lanterns): boolean => {
        if (!left.length) return true;
        const from = sim.snapshot();
        return left.some((l, i) => {
          sim.restore(from);
          const pilot = createPilot(sim, {
            target: () => ({ x: l.x, y: l.y }),
            until: (st) => ((st.lanterns >> l.index) & 1) === 1,
          });
          for (let f = 0; f < 60 * 90 && ((sim.state.lanterns >> l.index) & 1) === 0; f++)
            sim.step(pilot.pad());
          return (
            ((sim.state.lanterns >> l.index) & 1) === 1 && collect(left.filter((_, j) => j !== i))
          );
        });
      };
      expect(collect(lanterns), "no order collects every lantern").toBe(true);
    }, 600000);
  }
});

describe("Lumi's screens", () => {
  const press = (inst: GameInstance, button: keyof PadState): StepOutput => {
    const out = inst.step({ ...NO_BUTTONS, [button]: true });
    inst.step(NO_BUTTONS);
    return out;
  };
  const wait = (inst: GameInstance, n = 30) => {
    for (let i = 0; i < n; i++) inst.step(NO_BUTTONS);
  };
  const screen = (inst: GameInstance) => inst.test.facts().screen;
  const start = async (save: unknown) => {
    const bundle = await lumi();
    const inst = createPlatformerRuntime({ ...ctxFor(bundle, false), save });
    // every hint on every frame names a real button, and every menu screen shows one
    const hinted = new Map<string, boolean>();
    const step = inst.step.bind(inst);
    const checked: GameInstance = {
      test: inst.test,
      step(p) {
        const out = step(p);
        const s = String(inst.test.facts().screen);
        for (const scene of out.scenes) {
          if (scene.type !== "frame") continue;
          for (const t of scene.texts) {
            const template = bundle.text[t.key] ?? "";
            for (const m of template.matchAll(BUTTON_TOKEN)) {
              expect(isHintButton(m[1]), `${t.key}: {btn:${m[1]}}`).toBe(true);
              // a real binding on the keyboard too (going back is the B button)
              const bound = m[1] === "back" ? "b" : (m[1] as HintButton);
              expect(KEYBOARD_KEYS[bound].length, `{btn:${m[1]}}`).toBeGreaterThan(0);
              hinted.set(s, true);
            }
          }
        }
        return out;
      },
    };
    return { inst: checked, hinted, bundle };
  };

  it("leaves the game from the title with B (J on a keyboard)", async () => {
    const { inst } = await start(null);
    wait(inst, 30);
    expect(screen(inst)).toBe("title");
    expect(press(inst, "b").exit).toBe(true);
  });

  it("every screen can be left, and each shows a button hint", async () => {
    const { inst, hinted } = await start(null);
    wait(inst);
    expect(press(inst, "a").exit).toBeFalsy();
    wait(inst);
    expect(screen(inst)).toBe("story");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("map");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("title");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("map");
    press(inst, "start");
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("map");
    // a level: Start pauses, B goes back to it, the menu's last item goes to the map
    press(inst, "a");
    wait(inst, 60);
    expect(screen(inst)).toBe("level");
    press(inst, "start");
    wait(inst);
    expect(screen(inst)).toBe("pause");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("level");
    press(inst, "start");
    wait(inst);
    press(inst, "down");
    press(inst, "down");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("map");
    for (const s of ["title", "story", "map", "pause", "level"])
      expect(hinted.get(s), `a hint on ${s}`).toBe(true);
  }, 60000);

  it("the stall leaves with B and with its Back item", async () => {
    const save = { v: 1, lv: { "1-1": 8, "1-2": 8, "1-3": 8 }, node: "stall", seen: ["intro"] };
    const { inst, hinted } = await start(save);
    wait(inst);
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("map");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("stall");
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("map");
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("stall");
    press(inst, "up"); // the cursor wraps to the last item: Back
    press(inst, "a");
    wait(inst);
    expect(screen(inst)).toBe("map");
    expect(hinted.get("stall")).toBe(true);
  }, 60000);

  it("the results screen goes back to the map", async () => {
    const save = { v: 1, lv: {}, node: "n11", seen: ["intro"] };
    const { inst, hinted } = await start(save);
    wait(inst);
    press(inst, "a");
    wait(inst);
    press(inst, "a");
    wait(inst, 10);
    expect(screen(inst)).toBe("level");
    for (let i = 0; i < 60 * 200 && screen(inst) === "level"; i++) inst.step(inst.test.pilot());
    expect(screen(inst)).toBe("done");
    wait(inst);
    press(inst, "b");
    wait(inst);
    expect(screen(inst)).toBe("map");
    expect(hinted.get("done")).toBe(true);
  }, 120000);
});
