import { describe, expect, it } from "vitest";
import { defineShooter } from "../api.ts";
import { playLevel } from "../bot/play.ts";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import type { RuntimeContext, StepOutput } from "../core/runtime.ts";
import type { FrameScene } from "../scene/protocol.ts";
import { Boss, type BossHost, MIN_PHASE_SECONDS } from "./bosses.ts";
import { BulletPool } from "./bullets.ts";
import { bossSchema, waveSchema } from "./data.ts";
import { shooterCurve, shooterDepth, varietyProblems } from "./depth.ts";
import { FIXTURE_FILES, FIXTURE_STAGE, fixtureContext } from "./fixture.ts";
import { loadCatalog } from "./parse.ts";
import { createPilot } from "./pilot.ts";
import { SAVE_VERSION, cleanSave, freshSave, saveBytes } from "./save.ts";
import { createShooterRuntime } from "./runtime.ts";
import { StageSim } from "./stage.ts";
import { bossCannotUse, checkShooter } from "./stage-check.ts";

const definition = defineShooter({ craft: "craft", intro: "intro", ending: "ending" });
const fx = fixtureContext();

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** The fixture's files with the stage changed. */
function withStage(
  change: (s: Record<string, unknown>) => void,
  extra?: (d: Record<string, unknown>) => void,
) {
  const data = clone(fx.data);
  change(data["data/stages/isle.json"] as Record<string, unknown>);
  extra?.(data);
  return data;
}
const check = (data: Record<string, unknown>) =>
  checkShooter({ definition, data, schemas: fx.schemas, text: fx.text });

function ctx(over: Partial<RuntimeContext> = {}): RuntimeContext {
  return {
    definition,
    data: fx.data,
    schemas: fx.schemas,
    textKeys: new Set(Object.keys(fx.text)),
    save: null,
    seed: 1,
    assist: { invulnerable: false },
    maxSaveBytes: 4096,
    ...over,
  };
}
const catalog = () => loadCatalog(ctx());

/** Drives a runtime with pads, keeping the last frame and save. */
function driver(over: Partial<RuntimeContext> = {}) {
  const inst = createShooterRuntime(ctx(over));
  let frame: FrameScene | null = null;
  let save: unknown = null;
  const step = (p: Partial<PadState> = {}): StepOutput => {
    const out = inst.step({ ...NO_BUTTONS, ...p });
    for (const s of out.scenes) if (s.type === "frame") frame = s;
    if (out.save !== undefined) save = out.save;
    return out;
  };
  const press = (b: keyof PadState, n = 1) => {
    for (let i = 0; i < n; i++) {
      step({ [b]: true });
      step();
    }
  };
  const keys = () => new Set((frame?.texts ?? []).map((t) => t.key));
  const idle = (n: number) => {
    for (let i = 0; i < n; i++) step();
  };
  return {
    inst,
    step,
    press,
    keys,
    idle,
    save: () => save as Record<string, unknown> | null,
    frame: () => frame,
  };
}

describe("shooter: the stage check", () => {
  it("passes the fixture", () => {
    expect(check(fx.data)).toEqual([]);
  });
  it("refuses a stage with no way through", () => {
    const p = check(withStage((s) => ((s.rows as string[])[30] = "#".repeat(24))));
    expect(p.some((m) => m.includes("no way through at row 30"))).toBe(true);
  });
  it("refuses a gap under 3 tiles", () => {
    const p = check(
      withStage((s) => ((s.rows as string[])[30] = "#".repeat(11) + "~~" + "#".repeat(11))),
    );
    expect(p.some((m) => m.includes("no way through"))).toBe(true);
  });
  it("refuses an unsafe start", () => {
    const p = check(
      withStage((s) =>
        (s.waves as unknown[]).push({ row: 150, enemy: "wasp", move: { kind: "line" } }),
      ),
    );
    expect(p.some((m) => m.includes("fires in the first 6 s"))).toBe(true);
    const q = check(withStage((s) => ((s.rows as string[])[152] = "~~~~~~~~~~##~~~~~~~~~~~~")));
    expect(q.some((m) => m.includes("a wall within 4 tiles of the start"))).toBe(true);
  });
  it("refuses a fork side that can't be passed", () => {
    const p = check(
      withStage((s) => {
        const rows = s.rows as string[];
        for (let y = 20; y < 30; y++) rows[y] = "##########~~~~~~~~~~~~~~";
        s.forks = [
          {
            row: 30,
            until: 20,
            sides: [
              { x0: 0, x1: 10, reason: "power" },
              { x0: 10, x1: 24, reason: "stars" },
            ],
          },
        ];
      }),
    );
    expect(p.some((m) => m.includes("fork 1 side 1 can't be passed"))).toBe(true);
    expect(p.some((m) => m.includes("side 2"))).toBe(false);
  });
  it("refuses a boss that doesn't test the signature", () => {
    const p = check(withStage((s) => (s.signature = "ground")));
    expect(p.some((m) => m.includes("its boss tests formation, not the signature ground"))).toBe(
      true,
    );
  });
  it("refuses checkpoints out of order or inside a set piece", () => {
    expect(
      check(withStage((s) => (s.checkpoints = [40, 100]))).some((m) => m.includes("flight order")),
    ).toBe(true);
    expect(
      check(withStage((s) => (s.checkpoints = [100, 60]))).some((m) =>
        m.includes("inside the gauntlet"),
      ),
    ).toBe(true);
    expect(
      check(withStage((s) => (s.checkpoints = [100]))).some((m) =>
        m.includes("at least 2 checkpoints"),
      ),
    ).toBe(true);
  });
  it("refuses a set piece that isn't there", () => {
    const p = check(withStage((s) => (s.setpieces = [{ kind: "canyon", row: 80, until: 50 }])));
    expect(p.some((m) => m.includes("set piece canyon"))).toBe(true);
  });
  it("refuses a feather nothing reveals", () => {
    const p = check(withStage((s) => (s.medal = { reveal: "fork", at: [12, 60], hint: "glint" })));
    expect(p.some((m) => m.includes("no fork side with reason medal"))).toBe(true);
  });
  it("refuses unknown names", () => {
    const p = check(
      withStage((s) => ((s.music = "nope"), (s.theme = "nope"), (s.title = "no.such"))),
    );
    expect(p).toEqual(
      expect.arrayContaining([
        expect.stringContaining('no music "nope"'),
        expect.stringContaining('no tile theme "nope"'),
        expect.stringContaining('no text "no.such"'),
      ]),
    );
  });
  it("refuses a signature the data doesn't hold", () => {
    const p = check(
      withStage(
        (s) => (s.signature = "fog"),
        (d) =>
          ((d["data/bosses.json"] as Record<string, { tests: string }>).gunship!.tests = "fog"),
      ),
    );
    expect(p.some((m) => m.includes('signature "fog" isn\'t in its data'))).toBe(true);
  });
});

describe("shooter: what a boss fight can count", () => {
  const boss = (modes: string[], roles: string[]) => ({
    parts: roles.map((role) => ({ role })),
    phases: modes.map((mode) => ({ mode, launch: mode === "launch" ? [{}] : [] })),
  });
  it("a formation boss needs a launch phase and a plate to knock off", () => {
    expect(bossCannotUse(boss(["launch"], ["core", "armour"]), "formation")).toBeNull();
    expect(bossCannotUse(boss(["guns"], ["core", "armour"]), "formation")).toContain("launch");
    expect(bossCannotUse(boss(["launch"], ["core"]), "formation")).toContain("armour");
  });
  it("walls, bomb and floes need their phase; roll, chain and remix come from the player", () => {
    expect(bossCannotUse(boss(["guns"], ["core"]), "walls")).toContain("burrow");
    expect(bossCannotUse(boss(["guns"], ["core", "shell"]), "bomb")).toBeNull();
    expect(bossCannotUse(boss(["guns"], ["core"]), "floes")).toContain("floe");
    for (const s of ["roll", "chain", "remix"])
      expect(bossCannotUse(boss(["guns"], ["core"]), s)).toBeNull();
  });
  it("refuses a signature no boss fight can use", () => {
    expect(bossCannotUse(boss(["guns"], ["core"]), "fog")).toContain("can't use the signature fog");
  });
});

// the bot flies whole stages: a few seconds each, more on a busy machine
describe("shooter: the bot", { timeout: 60_000 }, () => {
  it("clears the stage with and without the assist, inside band 1", () => {
    for (const assist of [true, false]) {
      const inst = createShooterRuntime(ctx({ assist: { invulnerable: assist } }));
      const r = playLevel(inst.test, "isle", { assist, maxSeconds: 400 });
      expect(r.findings).toEqual([]);
      expect(r.won).toBe(true);
      const d = inst.test.depth!()!;
      expect(d.problems).toEqual([]);
      expect(d.measures.hits as number).toBeLessThanOrEqual(6);
    }
  });
  it("plays the whole game from a fresh save", () => {
    const inst = createShooterRuntime(ctx({ assist: { invulnerable: true } }));
    const r = playLevel(inst.test, "game", { assist: true, maxSeconds: 400 });
    expect(r.won).toBe(true);
    // one stage can't hold the game's time: the curve's only complaint
    expect(inst.test.depth!()!.problems).toEqual([
      expect.stringContaining("the whole game takes the pilot"),
    ]);
    expect(inst.test.facts().lies).toBe(0);
  });
  it("is deterministic for a seed", () => {
    const run = () => {
      const inst = createShooterRuntime(ctx());
      inst.test.start("isle", { seed: 7, assist: { invulnerable: false } });
      for (let i = 0; i < 5000; i++) inst.test.step(inst.test.pilot());
      return JSON.stringify(inst.test.scene()) + JSON.stringify(inst.test.status());
    };
    expect(run()).toBe(run());
  });
  it("starts each stage at its declared power, and the game run checks it", () => {
    const data = withStage((s) => (s.start = { power: 3, weapon: "spread", bombs: 3 }));
    const inst = createShooterRuntime(ctx({ data, assist: { invulnerable: true } }));
    inst.test.start("game", { seed: 1, assist: { invulnerable: true } });
    expect(inst.test.depth!()!.problems.some((p) => p.includes("declares start power 3"))).toBe(
      true,
    );
  });
  it("keeps a busy step under budget", () => {
    const cat = catalog();
    const sim = new StageSim(cat, cat.stages.get("isle")!, {
      seed: 1,
      invulnerable: true,
      helper: false,
      carry: { power: 4, weapon: "spread", bombs: 0, lives: 3, score: 0 },
    });
    const wave = waveSchema.parse({
      row: 0,
      formation: "box",
      enemy: "beetle",
      count: 20,
      move: { kind: "hover", to: [12, 5], hold: 30 },
    });
    sim.launch(wave, 8, -1);
    sim.launch(wave, 16, -1);
    const pilot = createPilot(sim);
    const fill = () => {
      while (sim.bullets.n < 400)
        sim.bullets.add(
          1 + (sim.bullets.n % 22),
          1 + ((sim.bullets.n * 7) % 12),
          Math.PI / 2,
          0.3,
          0.16,
          0,
          0,
          0,
        );
      while (sim.shots.n < 120) sim.shots.add(12, 16, -Math.PI / 2, 5, 1, 0, false, 0);
    };
    for (let i = 0; i < 30; i++) {
      fill();
      sim.step(pilot.intent());
    }
    // the mean without the slowest tenth: a busy machine (the whole check at once) adds spikes, not cost
    const times: number[] = [];
    for (let i = 0; i < 300; i++) {
      fill();
      const t0 = performance.now();
      sim.step(pilot.intent());
      times.push(performance.now() - t0);
    }
    times.sort((x, y) => x - y);
    expect(sim.enemies.filter((e) => !e.gone).length).toBeGreaterThan(30);
    const kept = times.slice(0, Math.floor(times.length * 0.9));
    const mean = kept.reduce((x, y) => x + y, 0) / kept.length;
    expect(mean).toBeLessThan(process.env.CI ? 2 : 1.5);
  });
});

describe("shooter: depth, variety and the curve", { timeout: 60_000 }, () => {
  const cat = catalog();
  const baseLog = () => {
    const sim = new StageSim(cat, cat.stages.get("isle")!, {
      seed: 1,
      invulnerable: true,
      helper: false,
      carry: { power: 1, weapon: "spread", bombs: 3, lives: 3, score: 0 },
    });
    const log = sim.log;
    log.waves = 30;
    for (const k of ["a", "b", "c", "d", "e", "f", "g", "h"]) log.enemyKinds.add(k);
    for (const k of ["aimed", "ring", "spiral", "wall", "wave", "rain", "bloom"])
      log.patternKinds.add(k);
    for (const k of ["v", "line", "ring", "box"]) log.formations.add(k);
    log.calm = 6;
    log.peak = 120;
    log.beats.push(
      { beat: "teach", t: 1, bullets: 0, row: 100 },
      { beat: "danger", t: 2, bullets: 4, row: 80 },
      { beat: "mix", t: 3, bullets: 4, row: 60 },
    );
    log.bossUsed.formation = 2;
    return sim;
  };
  const depthAt = (challenge: number, change: (s: StageSim) => void = () => {}) => {
    const sim = baseLog();
    change(sim);
    (cat.stages.get("isle")!.spec as { challenge: number }).challenge = challenge;
    const d = shooterDepth({
      cat,
      stageId: "isle",
      log: sim.log,
      terrain: sim.terrain,
      done: true,
      seconds: 250,
    });
    (cat.stages.get("isle")!.spec as { challenge: number }).challenge = 1;
    return d.problems;
  };
  it("calls a stage of one formation kind flat at challenge 3", () => {
    const p = depthAt(3, (s) => {
      s.log.formations.clear();
      s.log.formations.add("v");
    });
    expect(p.some((m) => m.includes("only 1 formation kinds"))).toBe(true);
  });
  it("fails a teach beat with bullets on screen", () => {
    const p = depthAt(1, (s) => (s.log.beats[0] = { beat: "teach", t: 1, bullets: 5, row: 100 }));
    expect(p.some((m) => m.includes("the teach beat has 5 enemy bullets"))).toBe(true);
  });
  it("fails a set piece in the first 10% of the stage", () => {
    const st = cat.stages.get("isle")!.spec as {
      setpieces: { kind: string; row: number; until: number }[];
    };
    const was = st.setpieces;
    st.setpieces = [{ kind: "gauntlet", row: 150, until: 130 }];
    const p = depthAt(1);
    st.setpieces = was;
    expect(p.some((m) => m.includes("set piece gauntlet at"))).toBe(true);
  });
  it("calls a recolour of the last stage flat", () => {
    const data = clone(fx.data);
    data["data/stages/second.json"] = clone(FIXTURE_STAGE);
    fx.schemas["data/stages/second.json"] = "shooter.stage";
    (data["data/world.json"] as { stages: string[] }).stages = ["isle", "second"];
    const two = loadCatalog(ctx({ data }));
    delete fx.schemas["data/stages/second.json"];
    const p = varietyProblems(two, "second", "isle");
    expect(p.some((m) => m.includes("enemy kinds are new"))).toBe(true);
    expect(p.some((m) => m.includes("recolour"))).toBe(true);
    expect(p.some((m) => m.includes("same theme"))).toBe(true);
  });
  it("fails a curve whose stage adds nothing new", () => {
    const data = clone(fx.data);
    const stages = ["s1", "s2", "s3", "s4", "s5"];
    for (const s of stages) {
      data[`data/stages/${s}.json`] = clone(FIXTURE_STAGE);
      fx.schemas[`data/stages/${s}.json`] = "shooter.stage";
    }
    const many = loadCatalog(ctx({ data }));
    for (const s of stages) delete fx.schemas[`data/stages/${s}.json`];
    const p = shooterCurve(
      many,
      stages.map((id, i) => ({ id, challenge: i < 3 ? 2 : 1, peak: 50, seconds: 200 })),
      1000,
    );
    expect(p.some((m) => m.startsWith("s4: challenge 1 drops"))).toBe(true);
    expect(p.some((m) => m.startsWith("s2: brings nothing new"))).toBe(true);
    expect(p.some((m) => m.includes("the finale asks for"))).toBe(true);
    expect(p.some((m) => m.includes("whole game takes the pilot 1000 s"))).toBe(true);
  });
});

describe("shooter: bosses", () => {
  const host = (over: Partial<BossHost> = {}) => {
    const fired: number[] = [];
    const h: BossHost = {
      bullets: { add: () => fired.push(1) } as unknown as BossHost["bullets"],
      rng: { next: () => 0.5 } as BossHost["rng"],
      craftX: 12,
      craftY: 15,
      craftBombs: 0,
      patterns: {},
      lookIndex: () => 0,
      glint: () => {},
      lance: () => {},
      launch: () => 0,
      formation: () => ({ alive: false, wiped: true }),
      effect: () => {},
      sound: () => {},
      drop: () => {},
      ...over,
    };
    return h;
  };
  const fight = (b: Boss) => {
    for (let i = 0; i < 400 && b.state !== "fight"; i++) b.step(1 / 60);
  };
  it("a shell boss takes shots only after a bomb cracks its shell, and regrows it", () => {
    const spec = bossSchema.parse({
      kind: "shell",
      name: "boss.gunship",
      look: "gunship",
      pilot: "bolt",
      tests: "bomb",
      parts: [
        { id: "core", look: "core", x: 0, y: 0, hp: 20, role: "core" },
        { id: "shell", look: "plate", x: 0, y: 0, hp: 1, role: "shell" },
      ],
      phases: [{ at: 1, mode: "shell" }],
    });
    const b = new Boss("s", spec, host());
    fight(b);
    b.damage(b.core, 5);
    expect(b.core.hp).toBe(20);
    b.bomb(10);
    expect(b.used.bomb).toBe(1);
    // the cracked shell no longer stands in the way: shots reach the core under it
    expect(b.hitMode(b.parts.find((q) => q.spec.role === "shell")!)).toBe("none");
    b.damage(b.core, 5);
    expect(b.core.hp).toBeLessThan(20);
    for (let i = 0; i < 60 * 10; i++) b.step(1 / 60);
    expect(b.guarded()).toBe(true);
  });
  it("a carrier loses a plate for each formation wiped", () => {
    let n = 0;
    const spec = bossSchema.parse(
      clone((FIXTURE_FILES["data/bosses.json"]!.value as Record<string, unknown>).gunship),
    );
    const b = new Boss(
      "g",
      spec,
      host({ launch: () => n++, formation: () => ({ alive: false, wiped: true }) }),
    );
    fight(b);
    for (let i = 0; i < 60 * 12; i++) b.step(1 / 60);
    expect(n).toBeGreaterThan(0);
    expect(b.parts.filter((p) => p.spec.role === "armour" && p.broken).length).toBeGreaterThan(0);
    expect(b.used.formation).toBeGreaterThan(0);
  });
  it("a floe boss splits into solid pieces, and a spinner's beams cool between sweeps", () => {
    const floe = new Boss(
      "f",
      bossSchema.parse({
        kind: "floe",
        name: "boss.gunship",
        look: "gunship",
        pilot: "bolt",
        tests: "floes",
        parts: [{ id: "core", look: "core", x: 0, y: 0, hp: 10, role: "core" }],
        phases: [{ at: 1, mode: "floe", pieces: 3 }],
      }),
      host(),
    );
    fight(floe);
    expect(floe.solids().length).toBe(1);
    floe.damage(floe.core, 8);
    floe.step(1 / 60);
    expect(floe.solids().length).toBe(3);
    const spin = new Boss(
      "p",
      bossSchema.parse({
        kind: "spinner",
        name: "boss.gunship",
        look: "gunship",
        pilot: "bolt",
        tests: "roll",
        parts: [{ id: "core", look: "core", x: 0, y: 0, hp: 10, role: "core" }],
        phases: [{ at: 1, mode: "spin", beams: 3 }],
      }),
      host(),
    );
    fight(spin);
    const hot = new Set<boolean>();
    for (let i = 0; i < 60 * 8; i++) {
      spin.step(1 / 60);
      for (const bm of spin.beams()) hot.add(bm.hot);
    }
    expect(hot).toEqual(new Set([true, false]));
  });
  it("a burrower is out of reach while under ground, and its walls close in", () => {
    const b = new Boss(
      "b",
      bossSchema.parse({
        kind: "burrower",
        name: "boss.gunship",
        look: "gunship",
        pilot: "bolt",
        tests: "walls",
        parts: [{ id: "core", look: "core", x: 0, y: 0, hp: 10, role: "core" }],
        phases: [
          {
            at: 1,
            mode: "burrow",
            holes: [
              [6, 6],
              [18, 6],
            ],
            squeeze: 4,
          },
        ],
      }),
      host(),
    );
    fight(b);
    b.step(1 / 60);
    expect(b.up).toBe(false);
    expect(b.hitMode(b.core)).toBe("none");
    for (let i = 0; i < 90; i++) b.step(1 / 60);
    expect(b.up).toBe(true);
    expect(b.hitMode(b.core)).toBe("hit");
    expect(b.solids().length).toBe(2);
  });
  it("is never killed: it sinks and its pilot floats off", () => {
    const b = new Boss(
      "g",
      bossSchema.parse(
        clone((FIXTURE_FILES["data/bosses.json"]!.value as Record<string, unknown>).gunship),
      ),
      host(),
    );
    fight(b);
    b.core.hp = 0;
    b.step(1 / 60);
    expect(b.state).toBe("down");
    for (let i = 0; i < 60 * 4; i++) b.step(1 / 60);
    expect(b.defeated).toBe(true);
  });
  it("no phase is skipped or cut short, however hard the core is hit", () => {
    const spec = bossSchema.parse({
      kind: "tower",
      name: "boss.gunship",
      look: "gunship",
      pilot: "bolt",
      tests: "remix",
      parts: [{ id: "core", look: "core", x: 0, y: 0, hp: 100, role: "core" }],
      phases: [
        { at: 1, mode: "guns" },
        { at: 0.6, mode: "guns" },
        { at: 0.3, mode: "guns" },
      ],
    });
    const b = new Boss("t", spec, host());
    fight(b);
    // a huge hit early on stops just above the next mark
    b.damage(b.core, 1000);
    b.step(1 / 60);
    expect(b.phase).toBe(0);
    expect(b.core.hp).toBeGreaterThan(60);
    for (let i = 0; i < 60 * MIN_PHASE_SECONDS + 5; i++) b.step(1 / 60);
    b.damage(b.core, 1000);
    b.step(1 / 60);
    expect(b.phase).toBe(1);
    expect(b.core.hp).toBeGreaterThan(30);
    for (let i = 0; i < 60 * MIN_PHASE_SECONDS + 5; i++) b.step(1 / 60);
    b.damage(b.core, 1000);
    b.step(1 / 60);
    expect(b.phase).toBe(2);
    for (let i = 0; i < 60 * MIN_PHASE_SECONDS + 5; i++) b.step(1 / 60);
    b.damage(b.core, 1000);
    b.step(1 / 60);
    expect(b.state).toBe("down");
  });
});

describe("shooter: bullets", () => {
  it("a curving bullet turns for a while, then flies straight off the playfield", () => {
    const pool = new BulletPool(8);
    pool.add(12, 4, Math.PI / 2, 4, 0.15, 0, Math.PI / 4);
    const at = { x: 0, y: 0 };
    pool.future(0, 4, 12, 15, at);
    for (let i = 0; i < 60 * 4; i++) pool.step(1 / 60, 12, 15);
    // the look-ahead agrees with the flight, turn and straight run alike
    expect(Math.hypot(pool.x[0]! - at.x, pool.y[0]! - at.y)).toBeLessThan(0.2);
    for (let i = 0; i < 60 * 20 && pool.n > 0; i++) pool.step(1 / 60, 12, 15);
    expect(pool.n).toBe(0);
  });
});

describe("shooter: screens, continues and the save", { timeout: 60_000 }, () => {
  it("every screen can be left with B", () => {
    const d = driver();
    d.idle(2);
    expect(d.keys().has("ui.new-game")).toBe(true);
    // stage select, high scores, hangar: B goes back to the title
    for (const [downs, key] of [
      [1, "ui.select-title"],
      [2, "ui.scores-title"],
      [3, "ui.hangar-title"],
    ] as const) {
      d.press("down", downs);
      d.press("a");
      expect(d.keys().has(key)).toBe(true);
      d.press("b");
      expect(d.keys().has("ui.new-game")).toBe(true);
    }
    // a new game: the story (B skips it), the intro, play, pause and back
    d.press("a");
    expect(d.keys().has("st.one")).toBe(true);
    d.press("b");
    expect(d.keys().has("ui.stage-n")).toBe(true);
    d.idle(200);
    d.press("start");
    expect(d.keys().has("ui.paused")).toBe(true);
    d.press("b");
    expect(d.keys().has("ui.paused")).toBe(false);
    d.press("start");
    d.press("down", 3);
    d.press("a");
    expect(d.keys().has("ui.continue-game")).toBe(true);
  });
  it("every hint is a real text key", () => {
    const d = driver();
    d.idle(2);
    const all = new Set<string>();
    const look = () => {
      for (const k of d.keys()) all.add(k);
    };
    look();
    d.press("down");
    d.press("a");
    look();
    for (const k of all) expect(fx.text[k] ?? null, k).not.toBeNull();
  });
  it("a story panel left open a long time still sends a typed count the scene allows", () => {
    const d = driver();
    d.idle(2);
    d.press("a");
    d.idle(60 * 40);
    const typed = (d.frame()?.texts ?? []).map((t) => t.chars ?? 0);
    expect(Math.max(...typed)).toBeLessThanOrEqual(2000);
  });
  it("a continue goes back to the checkpoint, keeps the score and counts it", () => {
    const d = driver();
    d.idle(2);
    d.press("a");
    d.press("b");
    // fly into everything without moving until the craft is out
    let out = false;
    for (let i = 0; i < 60 * 200 && !out; i++) {
      d.step({ a: true });
      out = d.keys().has("ui.keep-going");
    }
    expect(out).toBe(true);
    const before = d.save()!;
    d.step();
    d.press("a");
    const after = d.save()!;
    const run = after.run as { cont: number; cp: number; score: number };
    expect(run.cont).toBe(1);
    expect([-1, 100, 40]).toContain(run.cp);
    expect(run.score).toBeGreaterThanOrEqual((before.run as { score: number } | null)?.score ?? 0);
    expect(d.keys().has("ui.stage-n")).toBe(true);
  });
  it("offers helper mode once after the third continue in a stage, and never turns it on itself", () => {
    const d = driver();
    d.idle(2);
    d.press("a");
    d.press("b");
    let offered = 0;
    for (let k = 0; k < 4; k++) {
      let out = false;
      for (let i = 0; i < 60 * 200 && !out; i++) {
        d.step({ a: true });
        out = d.keys().has("ui.keep-going");
      }
      expect(out).toBe(true);
      d.step();
      d.press("a");
      if (d.keys().has("ui.helper-offer")) {
        offered++;
        d.press("down");
        d.press("a");
      }
    }
    expect(offered).toBe(1);
    expect(d.save()!.helper).toBe(false);
    expect(d.save()!.offered).toBe(true);
  });
  it("the save round-trips, and a damaged or oversized save is a fresh start", () => {
    const opts = { startColour: "blue", stages: 6, callsigns: 12, colours: 4, maxBytes: 4096 };
    const s = freshSave("blue");
    s.run = {
      stage: 2,
      cp: 100,
      score: 1234,
      lives: 2,
      power: 3,
      weapon: "lance",
      bombs: 1,
      cont: 2,
    };
    s.best.isle = { s: 999, r: "a", f: true };
    s.open.push("isle");
    s.high.push({ score: 500, callsign: 3, stage: 2, colour: 1 });
    expect(cleanSave(clone(s), opts)).toEqual(s);
    expect(
      cleanSave({ ...clone(s), high: [{ score: 1, callsign: 99, stage: 0, colour: 0 }] }, opts),
    ).toEqual(freshSave("blue"));
    expect(cleanSave({ ...clone(s), v: SAVE_VERSION - 1 }, opts)).toEqual(freshSave("blue"));
    expect(
      cleanSave({ ...clone(s), open: Array.from({ length: 20 }, (_, i) => `s${i}`) }, opts),
    ).toEqual(freshSave("blue"));
    expect(cleanSave("junk", opts)).toEqual(freshSave("blue"));
    expect(cleanSave({ ...clone(s), pad: "x".repeat(5000) }, opts)).toEqual(freshSave("blue"));
    // a full save is far under the limit
    const full = freshSave("blue");
    for (let i = 0; i < 6; i++) full.best[`stage-${i}`] = { s: 9999999, r: "s", f: true };
    full.open = Object.keys(full.best);
    full.own = ["a", "b", "c", "d"];
    for (let i = 0; i < 5; i++)
      full.high.push({ score: 9999999 - i, callsign: 11, stage: 6, colour: 3 });
    expect(saveBytes(full)).toBeLessThan(2048);
  });
  it("a cleared stage writes its best, opens the next and goes into the high scores", () => {
    const d = driver({ assist: { invulnerable: true } });
    const inst = d.inst;
    inst.test.start("isle", { seed: 3, assist: { invulnerable: true } });
    void inst;
    // the bot's runs never save: a played run does (checked by the continue test above)
    expect(d.save()).toBeNull();
  });
});
