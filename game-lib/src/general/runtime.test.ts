/** The general runtime and its playtest (session 14b), on small games written here. */
import { describe, expect, it } from "vitest";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import type { RuntimeContext } from "../core/runtime.ts";
import { type SceneVocabulary, checkFrameScene, checkLevelScene } from "../scene/check.ts";
import type { FrameScene } from "../scene/protocol.ts";
import { playtestGeneral } from "./bot.ts";
import {
  type GameSpec,
  type GeneralUnderTest,
  createCustomRuntime,
  defineGame,
} from "./runtime.ts";
import { SCREEN_TEXT } from "./screens.ts";

interface Walk {
  x: number;
  coins: number;
  hits: number;
}

const walkSpec = (over: Partial<GameSpec<Walk>> = {}): GameSpec<Walk> => ({
  dimension: "2d",
  controls: { left: "ctl.left", right: "ctl.right", a: "ctl.dash" },
  levels: ["one", "two"],
  start: () => ({ x: 2, coins: 0, hits: 0 }),
  update: (s, g) => {
    s.x += g.pad.x * 0.1 + (g.pad.held("a") ? g.pad.x * 0.05 : 0);
    if (g.every !== undefined && g.tick % 60 === 59) s.coins++;
    if (s.x < 0) s.x = 0;
  },
  draw: (s, d) => {
    d.camera(16, 9);
    d.sprite("dot", s.x, 9, { id: "me" });
    d.text("hud.coins", 20, 20, { args: [s.coins], anchor: "l" });
  },
  status: (s, g) => ({
    outcome: s.x >= Number(g.data.goal ?? 20) ? "won" : "playing",
    progress: s.x / Number(g.data.goal ?? 20),
    score: s.coins,
    hurt: s.hits,
  }),
  pilot: { search: { value: (s) => s.x } },
  facts: (s) => ({ x: Math.round(s.x), coins: s.coins }),
  ...over,
});

const TEXT = {
  ...SCREEN_TEXT,
  "game.title": "Walk",
  "ctl.left": "Left",
  "ctl.right": "Right",
  "ctl.dash": "Dash",
  "hud.coins": "Coins {0}",
};

const vocab: SceneVocabulary = {
  text: TEXT,
  looks: new Set(["dot"]),
  sounds: new Set(["blip"]),
  music: new Set(),
  themes: new Set(),
  backgrounds: new Set(),
};

function ctxFor(spec: GameSpec<Walk>, over: Partial<RuntimeContext> = {}): RuntimeContext {
  return {
    definition: defineGame(spec),
    data: { "data/levels/one.json": { goal: 10 }, "data/levels/two.json": { goal: 14 } },
    schemas: { "data/levels/one.json": "custom.level", "data/levels/two.json": "custom.level" },
    textKeys: new Set(Object.keys(TEXT)),
    save: null,
    seed: 3,
    assist: { invulnerable: false },
    maxSaveBytes: 4096,
    ...over,
  };
}

const press = (b: keyof PadState): PadState => ({ ...NO_BUTTONS, [b]: true });

describe("starting a level", () => {
  it("keeps the timers `start` sets", () => {
    const game = createCustomRuntime(
      ctxFor(
        walkSpec({
          start: (g) => {
            g.every("coin", 0.5);
            return { x: 2, coins: 0, hits: 0 };
          },
          update: (s, g) => {
            if (g.due("coin")) s.coins++;
          },
        }),
      ),
    );
    const test = game.test as GeneralUnderTest;
    test.start("one", { seed: 1 });
    for (let i = 0; i < 125; i++) test.step({ ...NO_BUTTONS });
    expect(test.facts().coins).toBe(4);
  });
});

describe("the general runtime", () => {
  it("plays a level through the bot interface, deterministically", () => {
    const g = createCustomRuntime(ctxFor(walkSpec())).test as GeneralUnderTest;
    expect(g.levels()).toEqual(["one", "two"]);
    g.start("one", { seed: 1 });
    for (let i = 0; i < 200 && g.status().outcome === "playing"; i++) g.step(press("right"));
    expect(g.status().outcome).toBe("won");
    const snap = (() => {
      g.start("two", { seed: 1 });
      for (let i = 0; i < 30; i++) g.step(press("right"));
      return g.snapshot();
    })();
    const h = g.hash();
    for (let i = 0; i < 30; i++) g.step(press("left"));
    g.restore(snap);
    expect(g.hash()).toBe(h);
    expect(g.ownFacts()).toEqual({ x: 5, coins: 0 });
  });

  it("runs the title, the level, the result and the save through the page's step", () => {
    const inst = createCustomRuntime(ctxFor(walkSpec()));
    const first = inst.step(NO_BUTTONS);
    expect(first.scenes[0]!.type).toBe("level");
    const title = first.scenes[1] as FrameScene;
    expect(title.texts.some((t) => t.key === "ui.play")).toBe(true);
    expect(checkLevelScene(first.scenes[0], vocab).faults).toEqual([]);
    inst.step(press("a")); // Play
    let saved: unknown;
    for (let i = 0; i < 400 && !saved; i++) saved = inst.step(press("right")).save;
    expect(saved).toMatchObject({ done: { one: 1 }, stars: { one: 1 } });
    for (let i = 0; i < 100; i++) inst.step(NO_BUTTONS);
    const result = inst.step(NO_BUTTONS).scenes.at(-1) as FrameScene;
    expect(result.texts.some((t) => t.key === "ui.next")).toBe(true);
    expect(checkFrameScene(result, vocab).faults).toEqual([]);
  });

  it("pauses on Start and keeps the game still", () => {
    const g = createCustomRuntime(ctxFor(walkSpec()));
    g.step(NO_BUTTONS);
    g.step(press("a"));
    g.step(NO_BUTTONS);
    for (let i = 0; i < 10; i++) g.step(press("right"));
    g.step(press("start"));
    const t = g.test as GeneralUnderTest;
    const h = t.hash();
    for (let i = 0; i < 20; i++) g.step(press("right"));
    expect(t.hash()).toBe(h);
    const paused = g.step(NO_BUTTONS).scenes.at(-1) as FrameScene;
    expect(paused.texts.some((tx) => tx.key === "ui.paused")).toBe(true);
  });

  it("refuses state that is not plain data, and a game with no levels", () => {
    const bad = walkSpec({
      start: () => ({ x: 0, coins: 0, hits: 0, f: () => 1 }) as unknown as Walk,
    });
    expect(() => createCustomRuntime(ctxFor(bad))).toThrow(/plain data/);
    expect(() => createCustomRuntime(ctxFor(walkSpec({ levels: [] })))).toThrow(/level/);
  });

  it("drops drawing over the caps and says so", () => {
    const spam = walkSpec({
      draw: (_s, d) => {
        for (let i = 0; i < 1200; i++) d.sprite("dot", i % 30, 5);
      },
    });
    const g = createCustomRuntime(ctxFor(spam)).test as GeneralUnderTest;
    g.start("one", { seed: 1 });
    g.step(NO_BUTTONS);
    const f = g.scene() as FrameScene;
    expect(f.sprites.length).toBe(1000);
    expect(g.drawProblems()).toContain("too many sprites");
  });
});

const faultsOf = (scene: unknown, level: boolean) =>
  (level ? checkLevelScene : checkFrameScene)(scene, vocab).faults;

describe("the general playtest", () => {
  it("passes a fair game", () => {
    const r = playtestGeneral(createCustomRuntime(ctxFor(walkSpec())), {
      faultsOf,
      now: () => performance.now(),
      slowMax: 500,
      slowP95: 50,
      expectFacts: ["coins"],
    });
    const blocking = r.reports.flatMap((l) => l.findings.filter((f) => f.blocks));
    expect(blocking).toEqual([]);
    expect(r.reports.every((l) => l.won)).toBe(true);
  });

  it("blames a game for its own slow step, never for a pause of the machine", () => {
    const slowFindings = (hitch: (clock: { ms: number }) => () => void, pauseAt = -1) => {
      const clock = { ms: 0 };
      let calls = 0;
      const onStep = hitch(clock);
      const base = walkSpec();
      const r = playtestGeneral(
        createCustomRuntime(
          ctxFor(
            walkSpec({
              update: (s, g) => {
                if (s.x >= 8 && s.x < 8.12) onStep();
                base.update(s, g);
              },
            }),
          ),
        ),
        {
          faultsOf,
          levels: ["one"],
          now: () => (clock.ms += ++calls === pauseAt ? 400 : 0.01),
          slowMax: 120,
          slowP95: 4,
        },
      );
      return r.reports[0]!.findings.filter((x) => x.kind === "slow");
    };
    expect(slowFindings(() => () => undefined, 60)).toEqual([]);
    expect(slowFindings((clock) => () => void (clock.ms += 300))).toHaveLength(1);
  });

  it("finds a game that ignores its buttons, one that never ends, one that draws a raw string and one that differs run to run", () => {
    const deaf = playtestGeneral(
      createCustomRuntime(ctxFor(walkSpec({ update: (s) => void (s.x += 0.05) }))),
      { faultsOf, maxSeconds: 30 },
    );
    expect(deaf.reports[0]!.findings.map((f) => f.kind)).toContain("no-input");

    const stuck = playtestGeneral(
      createCustomRuntime(ctxFor(walkSpec({ update: () => undefined, pilot: () => NO_BUTTONS }))),
      { faultsOf, maxSeconds: 30 },
    );
    expect(stuck.reports[0]!.findings.some((f) => f.kind === "softlock" && f.blocks)).toBe(true);

    const raw = playtestGeneral(
      createCustomRuntime(ctxFor(walkSpec({ draw: (_s, d) => d.text("You win!", 10, 10) }))),
      { faultsOf, maxSeconds: 30 },
    );
    expect(raw.reports[0]!.findings.some((f) => f.kind === "scene" && f.blocks)).toBe(true);

    let leak = 0;
    const random = playtestGeneral(
      createCustomRuntime(
        ctxFor(
          walkSpec({
            update: (s, g) => void (s.x += g.pad.x * 0.1 + (leak++ % 7 === 0 ? 0.01 : 0)),
          }),
        ),
      ),
      { faultsOf, maxSeconds: 30 },
    );
    expect(random.reports[0]!.findings.map((f) => f.kind)).toContain("nondeterministic");
  });

  it("holds a score level to beating doing nothing", () => {
    const lazy = walkSpec({
      goal: "score",
      status: (s) => ({ outcome: s.coins >= 5 ? "lost" : "playing", score: s.coins }),
    });
    const r = playtestGeneral(createCustomRuntime(ctxFor(lazy)), { faultsOf, maxSeconds: 30 });
    expect(r.reports[0]!.findings.some((f) => f.kind === "no-score" && f.blocks)).toBe(true);
  });
});
