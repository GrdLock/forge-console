/**
 * Session 13d's shooter additions on the fixture: `death: wreck | sink` with crews, `tuning.fx`,
 * `boss.crew` with each way of leaving, the strike `flyover`, and text roles (only with a style
 * file). With none of them set the fixture's scenes don't change (tests/scene-golden.test.ts).
 */
import { describe, expect, it } from "vitest";
import { defineShooter } from "../api.ts";
import { NO_BUTTONS } from "../core/input.ts";
import type { RuntimeContext } from "../core/runtime.ts";
import type { FrameScene } from "../scene/protocol.ts";
import { Boss, type BossHost } from "./bosses.ts";
import { bossSchema, tuningSchema, waveSchema } from "./data.ts";
import { FIXTURE_FILES, fixtureContext } from "./fixture.ts";
import { loadCatalog } from "./parse.ts";
import { NO_INTENT } from "./player.ts";
import { createShooterRuntime } from "./runtime.ts";
import { StageSim, WRECK_TIME } from "./stage.ts";
import { checkShooter } from "./stage-check.ts";

const definition = defineShooter({ craft: "craft", intro: "intro", ending: "ending" });
const fx = fixtureContext();
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function ctx(data: Record<string, unknown>, schemas = fx.schemas): RuntimeContext {
  return {
    definition,
    data,
    schemas,
    textKeys: new Set(Object.keys(fx.text)),
    save: null,
    seed: 1,
    assist: { invulnerable: true },
    maxSaveBytes: 4096,
  };
}
function withData(change: (d: Record<string, Record<string, unknown>>) => void) {
  const data = clone(fx.data) as Record<string, Record<string, unknown>>;
  change(data);
  return data;
}
function simOf(data: Record<string, unknown>) {
  const cat = loadCatalog(ctx(data));
  return new StageSim(cat, cat.stages.get("isle")!, {
    seed: 1,
    invulnerable: true,
    helper: false,
    carry: { power: 1, weapon: "spread", bombs: 3, lives: 3, score: 0 },
  });
}
/** Launches a row of bees and beats them all at once. */
function beatBees(sim: StageSim) {
  sim.launch(
    waveSchema.parse({
      row: 0,
      formation: "line",
      enemy: "bee",
      count: 3,
      move: { kind: "hover", to: [12, 6], hold: 30 },
    }),
    12,
    6,
  );
  for (let i = 0; i < 90; i++) sim.step(NO_INTENT);
  sim.step(NO_INTENT);
  for (const e of sim.enemies) sim.hitEnemy(e, 99, false);
}
const idle = NO_INTENT;

describe("shooter: wrecks and sinking", () => {
  it("a beaten plane falls away trailing smoke and its crew's parachute opens", () => {
    const sim = simOf(
      withData((d) => {
        Object.assign(d["data/enemies.json"]!.bee as object, { death: "wreck", crew: true });
      }),
    );
    beatBees(sim);
    expect(sim.wrecks.length).toBe(3);
    expect(sim.wrecks.every((w) => w.kind === "wreck")).toBe(true);
    expect(sim.effects.some((e) => e.name === "smoke-trail")).toBe(true);
    const seen = new Set<string>();
    const start = sim.wrecks.map((w) => w.y);
    for (let i = 0; i < 30; i++) {
      sim.step(idle);
      for (const e of sim.effects) seen.add(e.name);
    }
    expect(seen.has("chute")).toBe(true);
    expect(sim.wrecks[0]!.y).toBeGreaterThan(start[0]!);
    for (let i = 0; i < WRECK_TIME.wreck * 60; i++) sim.step(idle);
    expect(sim.wrecks.length).toBe(0);
  });
  it("a beaten boat throws up water and goes down where it was", () => {
    const sim = simOf(
      withData((d) => {
        Object.assign(d["data/enemies.json"]!.bee as object, { death: "sink" });
      }),
    );
    beatBees(sim);
    expect(sim.effects.some((e) => e.name === "water-column")).toBe(true);
    const w = sim.wrecks[0]!;
    expect(w.kind).toBe("sink");
    sim.step(idle);
    expect(w.y).toBeCloseTo(sim.terrain.fy(w.wy));
    for (let i = 0; i < WRECK_TIME.sink * 60 + 2; i++) sim.step(idle);
    expect(sim.wrecks.length).toBe(0);
  });
  it("a burst death is unchanged, and leaves no wreck", () => {
    const sim = simOf(fx.data);
    beatBees(sim);
    expect(sim.wrecks.length).toBe(0);
    expect(sim.effects.some((e) => e.name === "boom")).toBe(true);
  });
});

describe("shooter: tuning.fx and the strike's flyover", () => {
  it("fx defaults to the library's gears and takes any effect name", () => {
    expect(tuningSchema.parse({}).fx).toEqual({ plate: "gears", down: "gears", lost: "gears" });
    expect(tuningSchema.parse({ fx: { plate: "debris" } }).fx.plate).toBe("debris");
    expect(tuningSchema.safeParse({ fx: { plate: "fireworks" } }).success).toBe(false);
  });
  it("a beaten armour plate and a boss going down use the game's bursts", () => {
    const names: string[] = [];
    const host = {
      bullets: { add: () => 0 },
      rng: { next: () => 0.5 },
      craftX: 12,
      craftY: 15,
      craftBombs: 0,
      patterns: {},
      lookIndex: () => 0,
      glint: () => {},
      lance: () => {},
      launch: () => 0,
      formation: () => ({ alive: false, wiped: true }),
      effect: (n: string) => names.push(n),
      sound: () => {},
      drop: () => {},
      fx: { plate: "debris", down: "smoke" },
    } as unknown as BossHost;
    const spec = bossSchema.parse({
      kind: "shell",
      name: "boss.gunship",
      look: "gunship",
      pilot: "bolt",
      tests: "bomb",
      parts: [
        { id: "core", look: "core", x: 0, y: 0, hp: 20, role: "core" },
        { id: "plate", look: "plate", x: 0, y: 1, hp: 2, role: "armour" },
      ],
      phases: [{ at: 1, mode: "shell" }],
    });
    const b = new Boss("g", spec, host);
    for (let i = 0; i < 400 && b.state !== "fight"; i++) b.step(1 / 60);
    b.damage(
      b.parts.find((p) => p.spec.role === "armour")!,
      99,
    );
    expect(names).toContain("debris");
    // phases keep their time, so the fight is ended by hand here
    b.core.hp = 0;
    for (let i = 0; i < 60 * 4; i++) b.step(1 / 60);
    expect(names).toContain("smoke");
    expect(names).not.toContain("gears");
  });
  it("a strike sends the flyover's look up the playfield, then it's gone", () => {
    const data = withData((d) => {
      Object.assign(d["data/tuning.json"]!, { flyover: { look: "bee", time: 1 } });
    });
    const sim = simOf(data);
    sim.step({ ...idle, bomb: true });
    expect(sim.strikeT).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 70; i++) sim.step(idle);
    expect(sim.strikeT).toBe(-1);
    expect(checkShooter({ definition, data, schemas: fx.schemas, text: fx.text })).toEqual([]);
    const bad = withData((d) => {
      Object.assign(d["data/tuning.json"]!, { flyover: { look: "no-such-look" } });
    });
    expect(
      checkShooter({ definition, data: bad, schemas: fx.schemas, text: fx.text }).join(),
    ).toContain("flyover");
  });
});

describe("shooter: the guns' muzzle flash", () => {
  it("counts the steps since the craft fired, and the check wants the flash's look", () => {
    const data = withData((d) => {
      Object.assign(d["data/tuning.json"]!, { muzzle: "bee" });
    });
    const sim = simOf(data);
    for (let i = 0; i < 20; i++) sim.step({ ...idle, fire: true });
    expect(sim.craft.sinceFire).toBeLessThan(10);
    for (let i = 0; i < 20; i++) sim.step(idle);
    expect(sim.craft.sinceFire).toBeGreaterThanOrEqual(20);
    expect(checkShooter({ definition, data, schemas: fx.schemas, text: fx.text })).toEqual([]);
    const bad = withData((d) => {
      Object.assign(d["data/tuning.json"]!, { muzzle: "no-such-look" });
    });
    expect(
      checkShooter({ definition, data: bad, schemas: fx.schemas, text: fx.text }).join(),
    ).toContain("muzzle");
  });
});

describe("shooter: the stage-clear jingle", () => {
  it("must be a sound the game can play", () => {
    const ok = withData((d) => {
      Object.assign(d["data/tuning.json"]!, { clear: "ww-clear" });
    });
    expect(checkShooter({ definition, data: ok, schemas: fx.schemas, text: fx.text })).toEqual([]);
    const bad = withData((d) => {
      Object.assign(d["data/tuning.json"]!, { clear: "no-such-sound" });
    });
    expect(
      checkShooter({ definition, data: bad, schemas: fx.schemas, text: fx.text }).join(),
    ).toContain("stage-clear jingle");
  });
});

describe("shooter: boss crews", () => {
  const base = clone((FIXTURE_FILES["data/bosses.json"]!.value as Record<string, unknown>).gunship);
  it("needs a pilot or a crew, and takes either", () => {
    const rest: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    delete rest.pilot;
    expect(bossSchema.safeParse(rest).success).toBe(false);
    for (const leave of ["float", "chute", "boat"])
      expect(bossSchema.safeParse({ ...rest, crew: { look: "bolt", leave } }).success).toBe(true);
    expect(bossSchema.parse({ ...rest, crew: { look: "bolt" } }).crew!.leave).toBe("float");
  });
});

describe("shooter: text roles", () => {
  const titleTexts = (schemas: Record<string, string>, data: Record<string, unknown>) => {
    const inst = createShooterRuntime(ctx(data, schemas));
    let frame: FrameScene | null = null;
    for (let i = 0; i < 30; i++)
      for (const s of inst.step(NO_BUTTONS).scenes) if (s.type === "frame") frame = s;
    return frame!.texts;
  };
  it("are left out without a style file, so the scenes are as before", () => {
    expect(titleTexts(fx.schemas, fx.data).some((t) => "role" in t)).toBe(false);
  });
  it("are set with a style file: the title, the menu and the small hints", () => {
    const texts = titleTexts(
      { ...fx.schemas, "data/style.json": "style2d" },
      { ...fx.data, "data/style.json": {} },
    );
    const roles = new Set(texts.map((t) => t.role));
    expect(roles.has("title")).toBe(true);
    expect(roles.has("menu")).toBe(true);
    expect(roles.has("small")).toBe(true);
  });
});
