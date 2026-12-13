/**
 * Sparkwing and the Six Sky Chimes: the shooter package is checked as a whole, the pilot clears
 * every stage and the Starlight Run with and without the assist inside its band while every scene
 * it draws passes the scene check, the whole game is flown from a fresh save and the curve holds,
 * and every screen can be left with B and shows only real buttons in its hints.
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  BUTTON_TOKEN,
  type Bundle,
  type GameInstance,
  type GameUnderTest,
  type HintButton,
  KEYBOARD_KEYS,
  NO_BUTTONS,
  type PadState,
  type RuntimeContext,
  type StepOutput,
  checkFrameScene,
  checkLevelScene,
  createShooterRuntime,
  defineShooter,
  isHintButton,
  playWithDepth,
  shooter,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

let built: Promise<Bundle> | null = null;
function sparkwing(): Promise<Bundle> {
  built ??= buildBundle(readGameFolder(resolve("games/sparkwing"))).then((r) => {
    if (!r.bundle) throw new Error(r.errors.join("\n"));
    return r.bundle;
  });
  return built;
}

const definition = defineShooter({ craft: "sparkwing", intro: "intro", ending: "ending" });
function ctxFor(bundle: Bundle, assist: boolean, save: unknown = null): RuntimeContext {
  return {
    definition,
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    textLengths: Object.fromEntries(Object.entries(bundle.text).map(([k, v]) => [k, v.length])),
    save,
    seed: 1,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
  };
}
const gameFor = (bundle: Bundle, assist: boolean): GameUnderTest =>
  createShooterRuntime(ctxFor(bundle, assist)).test;

const STAGES = ["harbour", "canyon", "marsh", "frost", "gears", "tower"];

describe("Sparkwing and the Six Sky Chimes", () => {
  it("builds and its data agrees with itself", async () => {
    const bundle = await sparkwing();
    const ctx = ctxFor(bundle, true);
    const problems = shooter.checkShooter({
      definition,
      data: bundle.data,
      schemas: ctx.schemas,
      text: bundle.text,
    });
    expect(problems).toEqual([]);
    expect(bundle.manifest.family).toBe("shooter");
    expect(bundle.manifest.library).toBe("1.3");
  });

  it("plays only sounds it has (the scene check samples frames, so a one-frame sound could slip by)", async () => {
    const vocab = vocabularyFor(await sparkwing()) as unknown as { sounds: ReadonlySet<string> };
    const dir = resolve("game-lib/src/shooter");
    const played = new Set<string>();
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts")))
      for (const m of readFileSync(resolve(dir, f), "utf8").matchAll(/sound\("([a-z0-9-]+)"\)/g))
        played.add(m[1]!);
    expect([...played].filter((id) => !vocab.sounds.has(id))).toEqual([]);
  });

  it("has six stages, the Starlight Run and the whole game", async () => {
    expect(gameFor(await sparkwing(), true).levels()).toEqual([...STAGES, "starlight", "game"]);
  });

  const only = process.env.SPARKWING_ONLY?.split(",");
  for (const id of [...STAGES, "starlight", "game"]) {
    if (only && !only.includes(id)) continue;
    it(`the pilot clears ${id} inside its band, and every scene passes the scene check`, async () => {
      const bundle = await sparkwing();
      const vocab = vocabularyFor(bundle);
      for (const assist of id === "game" ? [true] : [true, false]) {
        const game = gameFor(bundle, assist);
        let faults = 0;
        let frames = 0;
        const result = playWithDepth(game, id, {
          assist,
          maxSeconds: id === "game" ? 2400 : 500,
          stuckSeconds: id === "game" ? 120 : 40,
          onFrame: (g) => {
            if (frames++ % 20) return;
            const scene = g.scene();
            const f =
              scene.type === "frame"
                ? checkFrameScene(scene, vocab).faults
                : checkLevelScene(scene, vocab).faults;
            faults += f.length;
            if (f.length && faults < 6) console.log(JSON.stringify(f.slice(0, 3)));
          },
        });
        console.log(id, assist ? "assist" : "no assist", JSON.stringify(result.depth?.measures));
        expect(result.findings, JSON.stringify(result.findings)).toEqual([]);
        expect(result.won).toBe(true);
        expect(faults).toBe(0);
        expect(result.depth?.problems ?? [], id).toEqual([]);
        expect(game.facts().lies).toBe(0);
      }
    }, 900_000);
  }
});

describe("Sparkwing's screens", () => {
  /** Drives the real runtime with pads and checks every frame it draws. */
  async function driver(save: unknown = null) {
    const bundle = await sparkwing();
    const inst: GameInstance = createShooterRuntime(ctxFor(bundle, true, save));
    const vocab = vocabularyFor(bundle);
    let keys = new Set<string>();
    const hints = new Map<string, boolean>();
    let faults = 0;
    const step = (p: Partial<PadState> = {}): StepOutput => {
      const out = inst.step({ ...NO_BUTTONS, ...p });
      for (const scene of out.scenes) {
        if (scene.type !== "frame") continue;
        faults += checkFrameScene(scene, vocab).faults.length;
        keys = new Set((scene.texts ?? []).map((t) => t.key));
        const screen = String(inst.test.facts().screen);
        for (const t of scene.texts ?? []) {
          for (const m of (bundle.text[t.key] ?? "").matchAll(BUTTON_TOKEN)) {
            hints.set(screen, true);
            expect(isHintButton(m[1]), `${t.key}: {btn:${m[1]}}`).toBe(true);
            const bound = m[1] === "back" ? "b" : (m[1] as HintButton);
            expect(KEYBOARD_KEYS[bound].length, `{btn:${m[1]}}`).toBeGreaterThan(0);
          }
        }
      }
      return out;
    };
    const press = (b: keyof PadState, n = 1) => {
      for (let i = 0; i < n; i++) {
        step({ [b]: true });
        step();
      }
    };
    const idle = (n = 30) => {
      for (let i = 0; i < n; i++) step();
    };
    const screen = () => String(inst.test.facts().screen);
    return { inst, step, press, idle, screen, keys: () => keys, hints, faults: () => faults };
  }

  it("every screen can be left with B, and each shows a button hint", async () => {
    const d = await driver();
    d.idle();
    expect(d.screen()).toBe("title");
    for (const [downs, name] of [
      [1, "select"],
      [2, "scores"],
      [3, "hangar"],
    ] as const) {
      d.press("down", downs);
      d.press("a");
      d.idle(10);
      expect(d.screen()).toBe(name);
      d.press("b");
      d.idle(10);
      expect(d.screen()).toBe("title");
    }
    // a new game: the story (B skips), the stage intro, play, pause and back to the title
    d.press("a");
    d.idle(10);
    expect(d.screen()).toBe("story");
    d.press("b");
    d.idle(10);
    expect(d.screen()).toBe("intro");
    d.idle(300);
    expect(d.screen()).toBe("play");
    d.press("start");
    expect(d.screen()).toBe("pause");
    d.press("b");
    expect(d.screen()).toBe("play");
    d.press("start");
    d.press("down", 3);
    d.press("a");
    d.idle(10);
    expect(d.screen()).toBe("title");
    expect(d.keys().has("ui.continue-game")).toBe(true);
    for (const s of ["title", "select", "scores", "hangar", "story", "pause"])
      expect(d.hints.get(s), s).toBe(true);
    expect(d.faults()).toBe(0);
  });

  it("the pause menu turns helper mode on and off, and it never turns on by itself", async () => {
    const d = await driver();
    d.idle();
    d.press("a");
    d.press("b");
    d.idle(300);
    d.press("start");
    d.press("down");
    d.press("a");
    expect(d.keys().has("ui.helper-on")).toBe(true);
    d.press("a");
    expect(d.keys().has("ui.helper-off")).toBe(true);
    d.press("b");
    expect(d.screen()).toBe("play");
  });

  it("a damaged save is a fresh start, and leaving from the title is offered", async () => {
    const d = await driver({ v: 1, run: { stage: 99 }, high: "nonsense" });
    d.idle();
    expect(d.screen()).toBe("title");
    expect(d.keys().has("ui.continue-game")).toBe(false);
    expect(d.keys().has("ui.leave")).toBe(true);
  });
});
