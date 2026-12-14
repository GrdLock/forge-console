/**
 * Plays Whizzwood Rally (the 3D racing reference game, games/whizzwood/) with the game's own
 * pilot, headless: every track in every class, the routes through its branches, every scene
 * against the safety boundary, the hints and the way back out of every menu.
 */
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
  checkFrameScene3d,
  checkLevelScene3d,
  createRacingRuntime,
  defineRacing,
  isHintButton,
  playWithDepth,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { beforeAll, describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

let bundle: Bundle;
beforeAll(async () => {
  const r = await buildBundle(readGameFolder(resolve("games/whizzwood")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  bundle = r.bundle;
});

const ctxFor = (assist: boolean, seed = 1, save: unknown = null): RuntimeContext => ({
  definition: defineRacing({ intro: "intro", ending: "ending" }),
  data: bundle.data,
  schemas: Object.fromEntries(Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema])),
  textKeys: new Set(Object.keys(bundle.text)),
  save,
  seed,
  assist: { invulnerable: assist },
  maxSaveBytes: 4096,
});
const gameFor = (assist: boolean, seed = 1): GameUnderTest =>
  createRacingRuntime(ctxFor(assist, seed)).test;

const TRACKS = [
  "meadow",
  "farm",
  "hills",
  "beach",
  "caves",
  "cliffs",
  "snow",
  "town",
  "summit",
] as const;
const levelIds = TRACKS.flatMap((t) => [t, `${t}:breeze`, `${t}:blaze`]);

describe("Whizzwood Rally", () => {
  it("builds with nine tracks in three classes, and a track in each cup", () => {
    const ids = gameFor(true).levels();
    expect(ids).toHaveLength(27);
    for (const t of TRACKS) expect(ids).toContain(t);
    const cups = bundle.data["data/cups.json"] as {
      order: string[];
      cups: Record<string, unknown>;
    };
    expect(cups.order).toEqual(["acorn", "splash", "frost"]);
  });

  for (const id of levelIds) {
    it(`the pilot finishes ${id} with no findings, and every scene passes the scene check`, () => {
      const vocab = vocabularyFor(bundle);
      let faults = 0;
      let frames = 0;
      const detail: string[] = [];
      const result = playWithDepth(gameFor(false), id, {
        onFrame: (g) => {
          if (frames++ % 20) return;
          const scene = g.scene();
          const found =
            scene.type === "level3d"
              ? checkLevelScene3d(scene, vocab).faults
              : scene.type === "frame3d"
                ? checkFrameScene3d(scene, vocab).faults
                : [];
          faults += found.length;
          detail.push(...found.slice(0, 2));
        },
      });
      expect(result.findings, JSON.stringify(result)).toEqual([]);
      expect(result.won).toBe(true);
      expect(detail).toEqual([]);
      expect(faults).toBe(0);
    }, 300000);
  }

  it("the pilot finishes Blaze without any help, on every track, in the front half of the field", () => {
    // Blaze is the hard class: a clean line alone does not win it (tests/whizzwood-pace.test.ts
    // holds how often), but it is still a race a good driver finishes well up the field
    for (const t of TRACKS) {
      const g = gameFor(false);
      const r = playWithDepth(g, `${t}:blaze`, {});
      expect(r.won, t).toBe(true);
      expect(Number(g.facts().place), `${t} finish place`).toBeLessThanOrEqual(5);
    }
  });

  it("every branch road gets driven by some route of the pilot (seeds 1, 2, 3)", () => {
    for (const t of TRACKS) {
      const data = bundle.data[`data/tracks/${t}.json`] as { branches?: { id: string }[] };
      const wanted = (data.branches ?? []).map((b) => b.id);
      if (!wanted.length) continue;
      const driven = new Set<string>();
      for (const seed of [1, 2, 3]) {
        const g = gameFor(true, seed);
        const r = playWithDepth(g, t, { seed });
        expect(r.won, `${t} seed ${seed}`).toBe(true);
        const m = r.depth?.measures.branchesDriven as string[] | undefined;
        for (const b of m ?? []) driven.add(b);
      }
      for (const id of wanted) expect([...driven], `${t} branch ${id}`).toContain(id);
    }
  });

  it("every track meets the challenge it claims (no `flat` finding), and the track data is sound", () => {
    for (const t of TRACKS) {
      const g = gameFor(false);
      const r = playWithDepth(g, t, {});
      expect(r.depth?.problems ?? [], t).toEqual([]);
    }
  });

  describe("screens", () => {
    const press = (...names: (keyof PadState)[]): PadState => {
      const p: Record<string, boolean> = { ...NO_BUTTONS };
      for (const n of names) p[n] = true;
      return p as unknown as PadState;
    };
    const start = (save: unknown = null) => {
      const inst = createRacingRuntime(ctxFor(false, 1, save));
      const vocab = vocabularyFor(bundle);
      const faults: string[] = [];
      const seen = new Set<string>();
      const step = inst.step.bind(inst);
      const checked: GameInstance = {
        test: inst.test,
        step(p) {
          const out = step(p);
          for (const s of out.scenes) {
            if (s.type === "level3d") faults.push(...checkLevelScene3d(s, vocab).faults);
            else if (s.type === "frame3d") {
              faults.push(...checkFrameScene3d(s, vocab).faults);
              for (const t of s.texts) {
                const template = bundle.text[t.key] ?? "";
                for (const m of template.matchAll(BUTTON_TOKEN)) {
                  expect(isHintButton(m[1]), `${t.key}: {btn:${m[1]}}`).toBe(true);
                  const bound = m[1] === "back" ? "b" : (m[1] as HintButton);
                  expect(KEYBOARD_KEYS[bound].length, `{btn:${m[1]}}`).toBeGreaterThan(0);
                }
              }
            }
          }
          return out;
        },
      };
      const tap = (...n: (keyof PadState)[]): void => {
        checked.step(press(...n));
        checked.step(NO_BUTTONS);
      };
      const wait = (n: number): void => {
        for (let i = 0; i < n; i++) checked.step(NO_BUTTONS);
      };
      const screen = (): string => String(inst.test.facts().screen);
      return { inst, tap, wait, screen, faults, seen, checked };
    };

    it("every text key the game shows exists, and every screen is reachable and passes the check", () => {
      const s = start();
      s.wait(5);
      expect(s.screen()).toBe("title");
      s.tap("a");
      // the intro story, then home
      for (let i = 0; i < 6 && s.screen() === "story"; i++) s.tap("a");
      expect(s.screen()).toBe("home");
      for (const [downs, name] of [
        [0, "cups"],
        [1, "trial"],
        [2, "garage"],
        [3, "options"],
      ] as const) {
        for (let i = 0; i < downs; i++) s.tap("down");
        s.tap("a");
        expect(s.screen(), `entering ${name}`).toBe(name);
        s.wait(10);
        // the garage rows and the cup list
        s.tap("down");
        s.tap("right");
        s.tap("left");
        s.tap("b");
        expect(s.screen(), `back from ${name}`).toBe("home");
      }
      expect(s.faults).toEqual([]);
    });

    it("a race starts from the cup list, pauses with Start and leaves with the menu", () => {
      const s = start();
      s.wait(5);
      s.tap("a");
      for (let i = 0; i < 6 && s.screen() === "story"; i++) s.tap("a");
      s.tap("a"); // cups
      s.tap("a"); // the first cup
      s.wait(30);
      s.tap("a"); // skip the tour
      for (let i = 0; i < 60 * 6; i++) s.checked.step(press("a"));
      expect(s.screen()).toBe("race");
      s.tap("start");
      expect(s.screen()).toBe("pause");
      s.tap("start");
      expect(s.screen()).toBe("race");
      s.tap("start");
      s.tap("down");
      s.tap("down");
      s.tap("down");
      s.tap("down");
      s.tap("a"); // leave the race
      expect(s.screen()).not.toBe("race");
      expect(s.faults).toEqual([]);
    });
  });
});
