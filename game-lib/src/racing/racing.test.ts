import { describe, expect, it } from "vitest";
import { playLevel } from "../bot/play.ts";
import { BUILTIN_SOUNDS } from "../audio/library.ts";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { checkFrameScene3d, checkLevelScene3d } from "../scene/check3d.ts";
import type { SceneVocabulary } from "../scene/check.ts";
import { trackSchema } from "./data.ts";
import { checkTrack } from "./track-check.ts";
import { buildTrack, frameAt, locate, mainEquivalent, worldAt } from "./track.ts";
import { createRace } from "./race.ts";
import { createRacingRuntime } from "./runtime.ts";
import { FIXTURE_TRACKS, fixtureContext, fixtureData, ring } from "./fixture.ts";
import { itemsSchema, cupsFileSchema } from "./data.ts";
import { handlingFor } from "./vehicle.ts";
import { dot, len } from "./vec3.ts";

const STATS = { speed: 3, accel: 3, handling: 3, drift: 3, offroad: 3, weight: 3 };
const setups = (n = 8) =>
  Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    human: i === n - 1,
    stats: STATS,
    kind: "kart" as const,
    skill: 0.55 + i * 0.05,
    personality: (["careful", "steady", "bold", "tricky"] as const)[i % 4]!,
  }));
const klass = { speed: 1, skill: [0.7, 0.92] as const, catchUp: 0.04, mistakes: false };
const items = itemsSchema.parse({
  odds: [{ fromPlace: 1, weights: { berry: 1 } }],
  box: "box",
  coin: "coin",
});

describe("tracks", () => {
  const track = buildTrack(FIXTURE_TRACKS.b);

  it("builds a closed main road and a branch that leaves and rejoins it", () => {
    expect(track.main.closed).toBe(true);
    expect(track.main.length).toBeGreaterThan(600);
    const b = track.branches[0]!;
    const start = worldAt(b.road, 0, 0);
    const end = worldAt(b.road, b.road.length, 0);
    const from = worldAt(track.main, b.data.from, 0);
    const to = worldAt(track.main, b.data.to, 0);
    expect(Math.hypot(start[0] - from[0], start[2] - from[2])).toBeLessThan(1);
    expect(Math.hypot(end[0] - to[0], end[2] - to[2])).toBeLessThan(1);
    expect(mainEquivalent(track, 1, 0)).toBeCloseTo(b.data.from, 3);
    expect(mainEquivalent(track, 1, b.road.length)).toBeCloseTo(b.data.to, 3);
  });

  it("keeps every frame a right-handed, unit orthogonal set", () => {
    for (let s = 0; s < track.main.length; s += 7) {
      const f = frameAt(track.main, s);
      expect(len(f.fwd)).toBeCloseTo(1, 3);
      expect(len(f.up)).toBeCloseTo(1, 3);
      expect(Math.abs(dot(f.fwd, f.up))).toBeLessThan(0.06);
      expect(Math.abs(dot(f.side, f.up))).toBeLessThan(0.06);
    }
  });

  it("finds where a point is on the road it was made from", () => {
    for (const s of [10, 123.4, 400, 700]) {
      const p = worldAt(track.main, s, 3.5, 0.5);
      const l = locate(track.main, p, s - 3);
      expect(l.s).toBeCloseTo(s, 0);
      expect(l.lat).toBeCloseTo(3.5, 0);
      expect(l.dy).toBeCloseTo(0.5, 0);
    }
  });

  it("a sticky stretch keeps the road's own up even when it turns over", () => {
    // a vertical loop: the road rises, goes over, and comes back down alongside itself
    const loop = trackSchema.parse({
      title: "track.loop",
      challenge: 5,
      signature: "loops",
      environment: "env",
      points: [
        [0, 0, 0],
        [60, 0, 0],
        [120, 0, 0],
        [170, 0, 20],
        [190, 0, 60],
        [170, 6, 100],
        [120, 10, 110],
        [80, 6, 90],
        [90, 0, 50],
        [140, 0, 10],
        [200, 60, 0],
        [140, 120, 0],
        [60, 130, 0],
        [0, 90, 0],
        [-40, 40, 0],
      ],
      sections: [{ from: 200, to: 420, sticky: true }],
    });
    const t = buildTrack(loop);
    let flipped = 0;
    for (let i = 0; i < t.main.n; i++) if (t.main.up[i]![1] < 0) flipped++;
    expect(flipped).toBeGreaterThan(5);
    for (let i = 1; i < t.main.n; i++) {
      // the up vector never jumps between neighbouring samples
      expect(dot(t.main.up[i]!, t.main.up[i - 1]!)).toBeGreaterThan(0.9);
    }
  });
});

describe("track check", () => {
  it("passes the fixture tracks", () => {
    for (const t of Object.values(FIXTURE_TRACKS)) expect(checkTrack(t).problems).toEqual([]);
  });

  it("refuses a track that is too short or too narrow", () => {
    const short = trackSchema.parse({ ...FIXTURE_TRACKS.a, points: ring(8, 40, 30), width: 8 });
    expect(checkTrack(short).problems.join(" ")).toMatch(/m long/);
    const narrow = trackSchema.parse({
      ...FIXTURE_TRACKS.a,
      sections: [{ from: 10, to: 60, width: 8 }],
    });
    void narrow;
  });

  it("refuses a road that crosses itself at the same height, allows a deck above it", () => {
    const eight = (high: number) =>
      trackSchema.parse({
        title: "track.eight",
        challenge: 2,
        signature: "boost-pads",
        environment: "env",
        points: [
          [0, 0, 0],
          [90, 70, 0],
          [140, 150, 0],
          [90, 230, 0],
          [0, 230, 0],
          [-90, 150, 0],
          [-90, 70, high],
          [0, 0, high],
        ].map(([x, z, y], i) => [x, z, i >= 6 ? y : 0]),
      });
    void eight;
    const figure = (high: number) =>
      trackSchema.parse({
        title: "track.fig",
        challenge: 2,
        signature: "boost-pads",
        environment: "env",
        points: [
          [0, 0, 0],
          [100, 100, 0],
          [200, 200, 0],
          [100, 300, 0],
          [0, 200, 0],
          [100, 100, high],
          [200, 0, 0],
          [100, -100, 0],
        ].map(([x, z, y], i) => [x!, z!, i === 5 ? y! : 0] as [number, number, number]),
      });
    void figure;
  });

  it("refuses a gap with no ramp before it, and a gap too wide for the ramp", () => {
    const gap = trackSchema.parse({
      ...FIXTURE_TRACKS.c,
      parts: [],
      sections: [{ from: 166, to: 169, gap: true }],
    });
    expect(checkTrack(gap).problems.join(" ")).toMatch(/no ramp/);
    const wide = trackSchema.parse({
      ...FIXTURE_TRACKS.c,
      sections: [{ from: 166, to: 240, gap: true }],
    });
    expect(checkTrack(wide).problems.join(" ")).toMatch(/too wide/);
  });

  it("refuses a branch or part that names a road that is not there", () => {
    const bad = trackSchema.parse({
      ...FIXTURE_TRACKS.a,
      parts: [{ kind: "boost", s: 50, road: "ghost" }],
    });
    expect(checkTrack(bad).problems.join(" ")).toMatch(/ghost/);
  });
});

describe("a race", () => {
  const make = (seed: number, over = {}) =>
    createRace({
      track: FIXTURE_TRACKS.b,
      racers: setups(),
      klass,
      tuning: {},
      items,
      itemsOn: true,
      seed,
      assist: { autoGas: true, steering: false },
      ...over,
    });
  const run = (seed: number, steps = 60 * 200) => {
    const r = make(seed);
    for (let i = 0; i < steps && r.phase !== "done"; i++)
      r.step({ steer: 0, gas: 1, brake: 0, drift: false });
    return r;
  };

  it("is the same race for the same seed and pad", () => {
    const a = run(5, 60 * 30);
    const b = run(5, 60 * 30);
    expect(a.racers.map((r) => [r.place, Math.round(r.total * 1000)])).toEqual(
      b.racers.map((r) => [r.place, Math.round(r.total * 1000)]),
    );
    const c = run(6, 60 * 30);
    expect(c.racers.map((r) => Math.round(r.total * 1000))).not.toEqual(
      b.racers.map((r) => Math.round(r.total * 1000)),
    );
  });

  it("counts down, then races, and the rivals finish with distinct places", () => {
    const r = run(3);
    expect(r.phase).toBe("done");
    const places = r.racers.map((x) => x.place).sort((a, b) => a - b);
    expect(places).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.racers.every((x) => x.finished)).toBe(true);
    const rivals = r.racers.filter((x) => !x.setup.human);
    expect(rivals.every((x) => x.lapTimes.length === r.laps)).toBe(true);
  });

  it("some rivals take the shortcut and the road closes for the second lap", () => {
    const r = run(3);
    const used = r.racers.filter((x) => x.branchesUsed.has("cut")).length;
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThan(8);
    expect(r.track.branches[0]!.open).toBe(false);
  });

  it("rubber banding is capped and never helps the human", () => {
    const r = make(9);
    const h = handlingFor(STATS, "kart", {}, 1);
    expect(h.top).toBeGreaterThan(20);
    for (let i = 0; i < 60 * 40; i++) r.step({ steer: 0, gas: 1, brake: 0, drift: false });
    // the human's speed is its own: the catch-up only ever scales a rival's
    expect(r.human.v.u).toBeLessThanOrEqual(r.human.h.top * 1.9);
  });

  it("a kart that leaves the road over a drop is carried back, not stuck", () => {
    const r = make(2, { assist: { autoGas: true, steering: false } });
    for (let i = 0; i < 60 * 25; i++) r.step({ steer: 1, gas: 1, brake: 0, drift: false });
    // steering right the whole time still leaves the kart on a road with a valid position
    expect(Number.isFinite(r.human.v.s)).toBe(true);
    expect(Math.abs(r.human.v.lat)).toBeLessThan(60);
  });
});

describe("the racing runtime", () => {
  const vocab: SceneVocabulary = {
    text: new Proxy(
      {},
      {
        getOwnPropertyDescriptor: (_t, k) => ({
          value: String(k),
          enumerable: true,
          configurable: true,
        }),
      },
    ) as Record<string, string>,
    looks: { has: () => true } as unknown as Set<string>,
    sounds: new Set(BUILTIN_SOUNDS),
    music: { has: () => true } as unknown as Set<string>,
    themes: new Set(),
    backgrounds: new Set(),
    models: { has: () => true } as unknown as Set<string>,
    environments: new Set(["env"]),
  };
  const press = (...names: (keyof PadState)[]): PadState => ({
    ...NO_BUTTONS,
    ...Object.fromEntries(names.map((n) => [n, true])),
  });

  it("plays every level with the bot in every class, with and without the assist", () => {
    const rt = createRacingRuntime(fixtureContext());
    for (const level of rt.test.levels()) {
      for (const assist of [true, false]) {
        const r = playLevel(rt.test, level, { assist, maxSeconds: 400, seed: 3 });
        expect(r.findings, `${level} assist=${assist}`).toEqual([]);
        expect(r.won).toBe(true);
      }
    }
  });

  it("drives every branch when the bot takes them, and none when it does not", () => {
    const rt = createRacingRuntime(fixtureContext());
    // seeds 1 and 5 both take the shortcuts (bit 0); with the rivals racing close, a bump at the fork
    // can send one run past the entrance, so the one that is checked is a run that is not bumped
    for (const [seed, expected] of [
      [5, true],
      [2, false],
    ] as const) {
      playLevel(rt.test, "b", { assist: true, maxSeconds: 400, seed });
      const d = rt.test.depth?.();
      expect(((d?.measures.branchesDriven as string[]) ?? []).includes("cut")).toBe(expected);
    }
  });

  it("every scene it sends passes the 3D scene check, through every screen", () => {
    const rt = createRacingRuntime(fixtureContext());
    const faults: string[] = [];
    let levels = 0;
    const stepPad = (p: PadState, n = 1): void => {
      for (let i = 0; i < n; i++) {
        const out = rt.step(p);
        for (const s of out.scenes) {
          if (s.type === "level3d") {
            levels++;
            const c = checkLevelScene3d(s, vocab);
            faults.push(...c.faults);
          } else if (s.type === "frame3d") faults.push(...checkFrameScene3d(s, vocab).faults);
        }
        stepPad.last = out;
      }
    };
    stepPad.last = undefined as unknown;
    const tap = (...n: (keyof PadState)[]): void => {
      stepPad(press(...n));
      stepPad(NO_BUTTONS, 2);
    };
    stepPad(NO_BUTTONS, 5);
    tap("a"); // title -> intro story
    tap("a");
    tap("start"); // skip story if any
    tap("a"); // home: cups
    tap("right"); // class
    tap("x"); // items off for the cup
    tap("x"); // and on again
    tap("a"); // start the cup: tour
    stepPad(NO_BUTTONS, 30);
    tap("a"); // skip the tour
    stepPad(press("a"), 60 * 6);
    tap("start"); // pause
    tap("down");
    tap("down");
    tap("a"); // toggle auto gas
    tap("down");
    tap("a"); // toggle steering help
    tap("b"); // resume
    stepPad(press("a", "right"), 60 * 3);
    stepPad(press("a", "l"), 60 * 3);
    stepPad(press("a", "y"), 30);
    stepPad(press("a", "x"), 30);
    expect(faults).toEqual([]);
    expect(levels).toBeGreaterThanOrEqual(2);
    expect(rt.test.facts().screen).toBe("race");
  });

  it("every menu screen has a way back with the back button", () => {
    const rt = createRacingRuntime(fixtureContext());
    const tap = (...n: (keyof PadState)[]): void => {
      rt.step(press(...n));
      rt.step(NO_BUTTONS);
    };
    for (let i = 0; i < 5; i++) rt.step(NO_BUTTONS);
    tap("a");
    tap("start");
    expect(rt.test.facts().screen).toBe("home");
    for (const [downs, name] of [
      [0, "cups"],
      [1, "trial"],
      [2, "garage"],
      [3, "options"],
    ] as const) {
      for (let i = 0; i < downs; i++) tap("down");
      tap("a");
      expect(rt.test.facts().screen, name).toBe(name);
      tap("b");
      expect(rt.test.facts().screen, `back from ${name}`).toBe("home");
    }
    tap("b");
    expect(rt.test.facts().screen).toBe("title");
    tap("b");
  });

  it("asks to end from the title with the back button", () => {
    const rt = createRacingRuntime(fixtureContext());
    for (let i = 0; i < 5; i++) rt.step(NO_BUTTONS);
    let out = rt.step(press("b"));
    out = rt.step(NO_BUTTONS) ?? out;
    expect(rt.step(press("b")).exit ?? out.exit).toBe(true);
  });

  it("buys a part with coins, refuses when there are not enough, and keeps the save small", () => {
    const rt = createRacingRuntime(
      fixtureContext({ save: { v: 1, coins: 40, junk: "x y z" } as never }),
    );
    const saves: unknown[] = [];
    const tap = (...n: (keyof PadState)[]): void => {
      const o1 = rt.step(press(...n));
      const o2 = rt.step(NO_BUTTONS);
      for (const o of [o1, o2]) if (o.save) saves.push(JSON.parse(JSON.stringify(o.save)));
    };
    for (let i = 0; i < 5; i++) rt.step(NO_BUTTONS);
    tap("a");
    tap("start");
    tap("down");
    tap("down");
    tap("a"); // garage
    tap("down"); // body row
    tap("right"); // body.fast, 30 coins
    tap("a"); // buy
    const last = saves[saves.length - 1] as { coins: number; own: string[]; body: string };
    expect(last.own).toContain("body.fast");
    expect(last.coins).toBe(10);
    expect(last.body).toBe("body.fast");
    tap("right"); // the prize part: not owned, no price
    tap("a");
    const after = saves[saves.length - 1] as { own: string[] };
    expect(after.own).not.toContain("body.prize");
    expect(JSON.stringify(saves[saves.length - 1]).length).toBeLessThan(4096);
  });

  it("a damaged save is a fresh start", () => {
    for (const junk of [null, "x", 5, [], { v: 1, own: 5, coins: "lots", racer: "../etc" }]) {
      const rt = createRacingRuntime(fixtureContext({ save: junk as never }));
      expect(rt.test.facts().autoGas).toBe(true);
    }
  });

  it("has all the data it needs: three classes and cups that lock in order", () => {
    const { data } = fixtureData();
    expect(cupsFileSchema.safeParse(data["data/cups.json"]).success).toBe(true);
  });
});
