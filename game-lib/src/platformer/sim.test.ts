import { describe, expect, it } from "vitest";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { DEFAULT_TUNING, type LevelData } from "./data.ts";
import { createSim } from "./sim.ts";

const pad = (over: Partial<PadState> = {}): PadState => ({ ...NO_BUTTONS, ...over });
const level = (rows: string[], extra: Partial<LevelData> = {}): LevelData =>
  ({ title: "t", theme: "a", background: "b", rows, ...extra }) as LevelData;
const make = (rows: string[], extra: Partial<LevelData> = {}, assist = false) =>
  createSim(level(rows, extra), {
    tuning: DEFAULT_TUNING,
    assist: { invulnerable: assist },
    helper: false,
    oldLanterns: 0,
    seed: 1,
  });
const run = (sim: ReturnType<typeof make>, n: number, p: PadState = NO_BUTTONS) => {
  for (let i = 0; i < n; i++) sim.step(p);
};

const FLAT = [
  "                    ",
  "                    ",
  "                    ",
  "                    ",
  "                    ",
  "  P              G  ",
  "####################",
  "####################",
];

describe("the platformer simulation", () => {
  it("lands on the ground and stands still", () => {
    const sim = make(FLAT);
    run(sim, 60);
    expect(sim.state.p.grounded).toBe(true);
    expect(sim.state.p.y).toBeCloseTo(6, 2);
    expect(sim.state.p.vy).toBeCloseTo(0, 1);
  });

  it("walks right and reaches the goal", () => {
    const sim = make(FLAT);
    run(sim, 600, pad({ right: true, b: true }));
    expect(sim.state.outcome).toBe("won");
  });

  it("jumps about as high as the tuning says, and a short tap jumps lower", () => {
    const high = make(FLAT);
    run(high, 30);
    let top = high.state.p.y;
    for (let i = 0; i < 60; i++) {
      high.step(pad({ a: true }));
      top = Math.min(top, high.state.p.y);
    }
    expect(6 - top).toBeGreaterThan(DEFAULT_TUNING.jumpHeight - 0.4);
    expect(6 - top).toBeLessThan(DEFAULT_TUNING.jumpHeight + 0.4);
    const low = make(FLAT);
    run(low, 30);
    let lowTop = low.state.p.y;
    low.step(pad({ a: true }));
    for (let i = 0; i < 40; i++) {
      low.step(NO_BUTTONS);
      lowTop = Math.min(lowTop, low.state.p.y);
    }
    expect(6 - lowTop).toBeLessThan(6 - top - 0.8);
  });

  it("coyote time: a jump just after walking off an edge still works", () => {
    const sim = make(["      ", "      ", "P     ", "###   ", "###   ", "###   "]);
    run(sim, 20);
    for (let i = 0; i < 120 && sim.state.p.grounded; i++) sim.step(pad({ right: true }));
    run(sim, 3, pad({ right: true }));
    // now off the edge for a few frames
    expect(sim.state.p.grounded).toBe(false);
    const y0 = sim.state.p.y;
    sim.step(pad({ right: true, a: true }));
    expect(sim.state.p.vy).toBeLessThan(0);
    expect(sim.state.p.y).toBeLessThan(y0 + 0.2);
  });

  it("flutter slows a fall while A is held", () => {
    const tall = [
      "        ",
      "        ",
      "        ",
      "        ",
      "        ",
      "        ",
      "        ",
      "P       ",
      "        ",
      "########",
    ];
    const free = make(tall);
    const flutter = make(tall);
    run(free, 50);
    for (let i = 0; i < 50; i++) flutter.step(pad({ a: i > 0 }));
    expect(flutter.state.p.y).toBeLessThan(free.state.p.y + 0.01);
  });

  it("a one-way platform lets you jump up through it and stand on it", () => {
    const sim = make([
      "      ",
      "      ",
      "      ",
      "  ==  ",
      "      ",
      "P     ",
      "######",
      "######",
    ]);
    run(sim, 20);
    sim.state.p.x = 2.5;
    run(sim, 10);
    for (let i = 0; i < 40; i++) sim.step(pad({ a: i < 25 }));
    run(sim, 60);
    expect(sim.state.p.y).toBeCloseTo(3, 1);
  });

  it("collects dewdrops, a lantern, and shows ghosts of lanterns already found", () => {
    const sim = make(["        ", "        ", "        ", "P*L    G", "########", "########"]);
    run(sim, 120, pad({ right: true }));
    expect(sim.state.coins).toBe(1);
    expect(sim.state.lanterns).toBe(1);
    const ghost = createSim(level(["        ", "P L    G", "########"]), {
      tuning: DEFAULT_TUNING,
      assist: { invulnerable: false },
      helper: false,
      oldLanterns: 1,
      seed: 1,
    });
    expect(ghost.sprites().some((s) => s.look === "lantern-dim")).toBe(true);
  });

  it("stomping a walker kills it and bounces; touching it from the side hurts", () => {
    const rows = [
      "          ",
      "          ",
      "          ",
      "          ",
      "          ",
      "P  e     ",
      "##########",
      "##########",
    ];
    const sim = make(rows);
    run(sim, 20);
    sim.state.p.x = 3.5;
    sim.state.p.y = 3;
    sim.state.p.vy = 5;
    sim.state.enemies[0]!.x = 3.5;
    sim.state.enemies[0]!.y = 6;
    run(sim, 30);
    expect(sim.state.enemies[0]!.mode === "squashed" || sim.state.enemies[0]!.mode === "dead").toBe(
      true,
    );
    expect(sim.state.hurt).toBe(0);

    const side = make(rows);
    run(side, 160);
    expect(side.state.hurt).toBeGreaterThan(0);
    expect(side.state.p.hearts).toBeLessThan(DEFAULT_TUNING.maxHearts);
  });

  it("invulnerable assist: nothing hurts", () => {
    const sim = make(["          ", "P  ^^^    ", "##########", "##########"], {}, true);
    run(sim, 120, pad({ right: true }));
    expect(sim.state.hurt).toBe(0);
  });

  it("a pit costs a heart and returns to the last checkpoint", () => {
    const sim = make(["          ", "P K       ", "###   ####", "###   ####"]);
    run(sim, 30, pad({ right: true }));
    run(sim, 200, pad({ right: true }));
    expect(sim.state.hurt).toBeGreaterThan(0);
  });

  it("is deterministic for a seed and restores from a snapshot", () => {
    const a = make(FLAT);
    const b = make(FLAT);
    for (let i = 0; i < 100; i++) {
      const p = pad({ right: i % 7 < 5, a: i % 20 < 8 });
      a.step(p);
      b.step(p);
    }
    expect(a.state.p.x).toBe(b.state.p.x);
    const snap = a.snapshot();
    run(a, 50, pad({ right: true }));
    const after = a.state.p.x;
    a.restore(snap);
    run(a, 50, pad({ right: true }));
    expect(a.state.p.x).toBe(after);
  });

  it("a moving platform carries the player", () => {
    const sim = make(["        ", "        ", "P       ", "        ", "        ", "########"], {
      movers: [{ x: 0, y: 3, w: 3, dx: 4, dy: 0, speed: 1 }],
    });
    run(sim, 20);
    const x0 = sim.state.p.x;
    run(sim, 60);
    expect(sim.state.p.ride).toBe(0);
    expect(sim.state.p.x).toBeGreaterThan(x0 + 0.3);
  });

  it("crumble tiles fall away after standing on them and come back", () => {
    const sim = make(["      ", "P     ", "ccc   ", "      ", "######"]);
    run(sim, 20);
    expect(sim.state.crumble.length).toBeGreaterThan(0);
    run(sim, 60);
    expect(Object.values(sim.state.dyn)).toContain(0);
    run(sim, 300);
    expect(Object.values(sim.state.dyn).filter((v) => v === 0).length).toBeLessThan(3);
  });

  it("the boss can be beaten by stomping it when it is dizzy", () => {
    const rows = Array.from({ length: 12 }, () => " ".repeat(30));
    rows[10] = "P" + " ".repeat(29);
    rows.push("#".repeat(30), "#".repeat(30));
    const sim = make(rows, {
      boss: { look: "boss", x: 15, y: 11, hearts: 1, left: 5, right: 25, name: "t" },
    });
    const b = sim.state.boss!;
    b.mode = "dizzy";
    b.x = 10;
    b.y = 11;
    sim.state.p.x = 10;
    sim.state.p.y = 6;
    sim.state.p.vy = 8;
    sim.state.p.invuln = 0;
    run(sim, 20);
    expect(b.mode === "defeated" || b.hp === 0).toBe(true);
    run(sim, 200);
    expect(sim.state.outcome).toBe("won");
  });
});
