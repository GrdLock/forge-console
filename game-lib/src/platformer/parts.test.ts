/** The level parts added for deeper levels: slopes, switches, movers, hazards, doors, scrolling. */
import { describe, expect, it } from "vitest";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { DEFAULT_TUNING, levelSchema, TILE, type LevelData } from "./data.ts";
import { levelRows } from "./layout.ts";
import { BODY_H, createSim, HW } from "./sim.ts";

const pad = (over: Partial<PadState> = {}): PadState => ({ ...NO_BUTTONS, ...over });
const level = (rows: string[], extra: Partial<LevelData> = {}): LevelData =>
  ({ title: "t", theme: "a", background: "b", rows, ...extra }) as LevelData;
const make = (
  rows: string[],
  extra: Partial<LevelData> = {},
  o: { hurt?: boolean; helper?: boolean } = {},
) =>
  createSim(level(rows, extra), {
    tuning: DEFAULT_TUNING,
    assist: { invulnerable: !o.hurt },
    helper: o.helper ?? false,
    oldLanterns: 0,
    seed: 1,
  });
type S = ReturnType<typeof make>;
const run = (sim: S, n: number, p: PadState = NO_BUTTONS) => {
  for (let i = 0; i < n; i++) sim.step(p);
};
const sec = (s: number) => Math.round(s * 60);
/** Is the player's body inside a solid tile? */
const stuck = (sim: S) => {
  const p = sim.state.p;
  // on a slope the feet stand in the slope's own row, where a corner may cross the tile beside it
  const low = Math.floor(p.y - (p.slope ? 0.55 : 0.05));
  for (let ty = Math.floor(p.y - BODY_H + 0.05); ty <= low; ty++)
    for (let tx = Math.floor(p.x - HW + 0.05); tx <= Math.floor(p.x + HW - 0.05); tx++) {
      const c = sim.tileAt(tx, ty);
      if (c === TILE.SOLID || c === TILE.RED_ON || c === TILE.BLUE_ON || c === TILE.GREEN_ON)
        return true;
    }
  return false;
};

describe("slopes", () => {
  const UP = [
    "                              ",
    "                              ",
    "                              ",
    "                              ",
    "                          G   ",
    "            /#################",
    "           /##################",
    "  P       /###################",
    "##############################",
    "##############################",
  ];
  it("walks up a ramp onto the higher floor", () => {
    const sim = make(UP);
    run(sim, 30);
    let onSlope = false;
    for (let i = 0; i < sec(4) && sim.state.outcome === "playing"; i++) {
      sim.step(pad({ right: true }));
      if (sim.state.p.slope) onSlope = true;
      expect(stuck(sim)).toBe(false);
    }
    expect(onSlope).toBe(true);
    expect(sim.state.outcome).toBe("won");
    expect(sim.state.met).toContain("slopes");
  });

  it("stands on a slope's surface, part way up a tile", () => {
    const sim = make(UP);
    run(sim, 30);
    // walk until the middle of the feet is over the middle of the first slope tile
    while (sim.state.p.x < 10.5) sim.step(pad({ right: true }));
    run(sim, 40);
    const p = sim.state.p;
    // the `/` at column 10, row 7 has its surface at 8 - (x - 10) under the feet
    expect(p.grounded).toBe(true);
    expect(p.y).toBeLessThan(8);
    expect(p.y).toBeGreaterThan(6.9);
  });

  it("runs faster downhill than on the flat", () => {
    const rows = [
      "                                        ",
      "  P                                     ",
      "#####\\                                  ",
      "######\\                                 ",
      "#######\\                                ",
      "########\\                               ",
      "#########\\                              ",
      "##########\\                             ",
      "###########\\                            ",
      "############\\                       G   ",
      "########################################",
      "########################################",
    ];
    const sim = make(rows);
    run(sim, 30);
    let top = 0;
    for (let i = 0; i < sec(6) && sim.state.outcome === "playing"; i++) {
      sim.step(pad({ right: true, b: true }));
      if (sim.state.p.slope) top = Math.max(top, sim.state.p.vx);
    }
    expect(top).toBeGreaterThan(DEFAULT_TUNING.runSpeed + 0.5);
    expect(sim.state.outcome).toBe("won");
  });
});

describe("switches and switch blocks", () => {
  const ROWS = [
    "                    ",
    "     P              ",
    "                    ",
    "                    ",
    "                    ",
    "                    ",
    "                    ",
    "#########[]#####  G ",
    "####################",
  ];
  const sw = (mode: "toggle" | "timed", seconds?: number) => ({
    switches: [{ x: 5, y: 6, color: "red" as const, mode, ...(seconds ? { seconds } : {}) }],
  });

  it("a toggle switch, landed on, flips its colour's blocks and bounces the player", () => {
    const sim = make(ROWS, sw("toggle"));
    expect(sim.tileAt(9, 7)).toBe(TILE.RED_ON);
    let bounced = false;
    for (let i = 0; i < sec(1); i++) {
      sim.step(NO_BUTTONS);
      if (!sim.state.on.red && sim.state.p.vy < 0) bounced = true;
    }
    expect(sim.state.on.red).toBe(false);
    expect(bounced).toBe(true);
    expect(sim.tileAt(9, 7)).toBe(TILE.RED_OFF);
    expect(sim.tileAt(10, 7)).toBe(TILE.RED_ON);
    expect(sim.state.met).toContain("switches");
  });

  it("a timed switch flips back by itself, later in helper mode", () => {
    const fast = make(ROWS, sw("timed", 2));
    const helper = make(ROWS, sw("timed", 2), { helper: true });
    let flippedAt = -1;
    let backAt = -1;
    let helperBack = -1;
    for (let i = 0; i < sec(6); i++) {
      fast.step(NO_BUTTONS);
      helper.step(NO_BUTTONS);
      if (flippedAt < 0 && !fast.state.on.red) flippedAt = i;
      if (flippedAt >= 0 && backAt < 0 && fast.state.on.red) backAt = i;
      if (helperBack < 0 && helper.state.timers.red === 0 && i > sec(1) && helper.state.on.red)
        helperBack = i;
    }
    expect(flippedAt).toBeGreaterThan(0);
    expect((backAt - flippedAt) / 60).toBeCloseTo(2, 1);
    expect(helperBack - flippedAt).toBeGreaterThan(backAt - flippedAt + sec(0.8));
  });

  it("beat blocks flip on their own beat", () => {
    const rows = ["  P   ", "      ", "##]#G#", "######"];
    const sim = make(rows, { beats: [{ color: "red", seconds: 1 }] });
    const seen: boolean[] = [];
    for (let i = 0; i < sec(3.2); i++) {
      sim.step(NO_BUTTONS);
      if (i % 30 === 29) seen.push(sim.state.on.red);
    }
    expect(seen.slice(0, 6)).toEqual([true, false, false, false, true, true]);
    expect(sim.state.met).toContain("beat-blocks");
  });

  it("a block that turns solid where the player stands lifts them out", () => {
    const rows = [
      "          ",
      "          ",
      "          ",
      " P  ]   G ",
      "##########",
      "##########",
    ];
    const sim = make(rows, { beats: [{ color: "red", seconds: 1 }] });
    // walk into the see-through block and wait there for the beat that makes it solid
    while (sim.state.p.x < 4.5) sim.step(pad({ right: true }));
    expect(sim.state.on.red).toBe(true);
    for (let i = 0; i < sec(1); i++) {
      sim.step(NO_BUTTONS);
      expect(stuck(sim)).toBe(false);
    }
    expect(sim.state.on.red).toBe(false);
  });
});

describe("moving platforms", () => {
  const ROWS = [
    "                              ",
    "                              ",
    "                              ",
    "                              ",
    "   P                       G  ",
    "######                 #######",
    "######                 #######",
  ];

  it("a falling platform shakes, drops when stood on and comes back", () => {
    const sim = make(ROWS, { movers: [{ x: 6, y: 5, w: 3, path: "fall" }] });
    run(sim, 20);
    while (sim.state.p.x < 7.5) sim.step(pad({ right: true }));
    run(sim, 5);
    const m = sim.state.movers[0]!;
    expect(["shake", "drop"]).toContain(m.mode);
    run(sim, sec(1.5));
    expect(m.y).toBeGreaterThan(6);
    expect(sim.state.met).toContain("falling-platforms");
    run(sim, sec(5));
    expect(m.mode).toBe("idle");
    expect(m.y).toBe(5);
  });

  it("a lift waits for the player, then travels its line once", () => {
    const sim = make(ROWS, {
      movers: [{ x: 6, y: 5, w: 3, path: "ride", dx: 14, dy: 0, speed: 4 }],
    });
    run(sim, sec(2));
    expect(sim.state.movers[0]!.x).toBe(6);
    while (sim.state.p.x < 7.5) sim.step(pad({ right: true }));
    run(sim, sec(4.5));
    expect(sim.state.movers[0]!.x).toBeCloseTo(20, 1);
    expect(sim.state.p.x).toBeGreaterThan(19);
    expect(sim.state.met).toContain("lifts");
  });

  it("a wheel platform goes round its circle", () => {
    const sim = make(ROWS, { movers: [{ x: 14, y: 3, w: 2, path: "loop", r: 3, speed: 3 }] });
    for (let i = 0; i < 120; i++) {
      sim.step(NO_BUTTONS);
      const m = sim.state.movers[0]!;
      expect(Math.hypot(m.x + 1 - 14, m.y - 3)).toBeCloseTo(3, 5);
    }
  });
});

describe("hazards", () => {
  const ROWS = [
    "                    ",
    "                    ",
    "                    ",
    "                    ",
    "   P             G  ",
    "####################",
  ];

  it("a spinner's balls hurt", () => {
    const sim = make(
      ROWS,
      { hazards: [{ kind: "spinner", x: 3.5, y: 2, balls: 4, speed: 0.5 }] },
      { hurt: true },
    );
    run(sim, sec(2));
    expect(sim.state.hurt).toBeGreaterThan(0);
    expect(sim.state.met).toContain("hazards");
  });

  it("a crusher warns before it drops, and longer in helper mode", () => {
    const crusher = { hazards: [{ kind: "crusher" as const, x: 3, y: 0, w: 1, drop: 4 }] };
    const normal = make(ROWS, crusher, { hurt: true });
    const helper = make(ROWS, crusher, { hurt: true, helper: true });
    run(normal, sec(0.55));
    run(helper, sec(0.55));
    expect(normal.state.hazards[0]!.mode).toBe("warn");
    expect(normal.state.hurt).toBe(0);
    run(normal, sec(0.5));
    run(helper, sec(0.1));
    expect(normal.state.hazards[0]!.off).toBeGreaterThan(0);
    expect(helper.state.hazards[0]!.mode).toBe("warn");
    run(normal, sec(1));
    expect(normal.state.hurt).toBeGreaterThan(0);
  });

  it("a geyser is safe while off and hurts while on", () => {
    const sim = make(
      ROWS,
      { hazards: [{ kind: "geyser", x: 3, y: 4, h: 3, on: 1, off: 1.5 }] },
      { hurt: true },
    );
    run(sim, sec(1.4));
    expect(sim.state.hurt).toBe(0);
    run(sim, sec(0.5));
    expect(sim.state.hurt).toBeGreaterThan(0);
  });

  it("a saw travels its line and back", () => {
    const sim = make(ROWS, { hazards: [{ kind: "saw", x: 8, y: 2, dx: 6, dy: 0, speed: 3 }] });
    const xs: number[] = [];
    for (let i = 0; i < sec(4); i++) {
      sim.step(NO_BUTTONS);
      const saw = sim.sprites().find((sp) => sp.look === "hazard-saw");
      if (saw) xs.push(saw.x);
    }
    expect(Math.min(...xs)).toBeCloseTo(8, 0);
    expect(Math.max(...xs)).toBeCloseTo(14, 0);
  });
});

describe("formations, wind, doors, rooms and scrolling", () => {
  const ROWS = [
    "                                                                        ",
    "                                                                        ",
    "                                                                        ",
    "                                                                        ",
    "  P                                                                  G  ",
    "########################################################################",
  ];

  it("a formation places its enemies as one group", () => {
    const sim = make(ROWS, {
      formations: [
        { kind: "walker", x: 20, y: 4, count: 4, gap: 2, pattern: "row" },
        { kind: "flyer", x: 40, y: 2, count: 3, gap: 1.5, pattern: "circle" },
      ],
    });
    const xs = sim.state.enemies.map((e) => e.x);
    expect(xs.slice(0, 4)).toEqual([20, 22, 24, 26]);
    expect(sim.state.enemies.filter((e) => e.kind === "flyer")).toHaveLength(3);
  });

  it("wind pushes the player", () => {
    const sim = make(ROWS, { wind: [{ x: 0, y: 0, w: 20, h: 6, force: 6 }] });
    run(sim, sec(1));
    expect(sim.state.p.x).toBeGreaterThan(3.5);
    expect(sim.state.met).toContain("wind");
  });

  it("a door takes the player to its other end when they press Up in it", () => {
    const sim = make(ROWS, { doors: [{ x: 2, y: 4, to: [50, 4] }] });
    run(sim, 20);
    sim.step(pad({ up: true }));
    expect(sim.state.p.x).toBeCloseTo(50.5, 5);
    expect(sim.state.met).toContain("doors");
  });

  it("the camera stays inside a room while the player is in it", () => {
    const roomed = make(ROWS, { rooms: [{ x: 0, y: 0, w: 24, h: 6, kind: "secret" }] });
    const open = make(ROWS);
    while (roomed.state.p.x < 22) {
      roomed.step(pad({ right: true }));
      open.step(pad({ right: true }));
    }
    expect(roomed.camera().x).toBeCloseTo(0, 5);
    expect(open.camera().x).toBeGreaterThan(3);
  });

  it("an auto-scroll stretch pushes a player who waits, and ends at its far side", () => {
    const sim = make(ROWS, { scroll: [{ axis: "x", from: 0, to: 72, speed: 4 }] });
    while (sim.state.p.x < 7) sim.step(pad({ right: true }));
    expect(sim.state.scroll).not.toBeNull();
    expect(sim.state.met).toContain("chase");
    for (let i = 0; i < sec(14) && sim.state.scroll; i++) {
      sim.step(NO_BUTTONS);
      expect(sim.state.p.x).toBeGreaterThanOrEqual(sim.state.scroll ? sim.state.scroll.s : 0);
    }
    expect(sim.state.scroll).toBeNull();
    expect(sim.state.scrolled).toEqual([0]);
  });

  it("a rising scroll keeps a player who climbs ahead of it on the screen", () => {
    const rows = Array.from({ length: 60 }, () => "#          #");
    rows[30] = "############";
    rows[58] = "# P      G #";
    rows[59] = "############";
    const sim = make(rows, { scroll: [{ axis: "up", from: 58, to: 0, speed: 0.5 }] });
    run(sim, 10);
    // up past a slow scroll in one go (as a spring or a wheel can take you)
    sim.state.p.y = 30;
    sim.state.p.vy = 0;
    run(sim, 60);
    expect(sim.state.scroll).not.toBeNull();
    expect(sim.state.p.y - BODY_H).toBeGreaterThanOrEqual(sim.camera().y);
  });

  it("pinned against a wall by the scrolling edge, the player goes back to the checkpoint", () => {
    const rows = ROWS.map((r) => r);
    rows[4] = "  P             #                                                    G  ";
    rows[3] = "                #                                                       ";
    rows[2] = "                #                                                       ";
    rows[1] = "                #                                                       ";
    rows[0] = "                #                                                       ";
    const sim = make(rows, { scroll: [{ axis: "x", from: 0, to: 72, speed: 6 }] });
    const events: string[] = [];
    while (sim.state.p.x < 7) sim.step(pad({ right: true }));
    for (let i = 0; i < sec(6); i++) {
      sim.step(NO_BUTTONS);
      events.push(...sim.drain().events);
    }
    expect(events).toContain("too-slow");
  });
});

describe("layouts", () => {
  it("draws pieces on an empty grid, later ones on top, with . erasing", () => {
    const rows = levelRows({
      layout: {
        width: 12,
        height: 5,
        pieces: [
          { x: 0, y: 3, rows: ["############", "############"] },
          { x: 1, y: 2, rows: ["P"] },
          { x: 4, y: 3, rows: ["..."], name: "pit" },
          { x: 10, y: 2, rows: ["G"] },
        ],
      },
    });
    expect(rows).toEqual([
      "            ",
      "            ",
      " P        G ",
      "####...#####".replace(/\./g, " "),
      "############",
    ]);
  });

  it("a level gives rows or a layout, not both and not neither", () => {
    const layout = {
      width: 10,
      height: 4,
      pieces: [{ x: 0, y: 0, rows: [" P      G ", "##########"] }],
    };
    expect(levelSchema.safeParse({ title: "t", theme: "a", background: "b", layout }).success).toBe(
      true,
    );
    expect(levelSchema.safeParse({ title: "t", theme: "a", background: "b" }).success).toBe(false);
    expect(
      levelSchema.safeParse({
        title: "t",
        theme: "a",
        background: "b",
        layout,
        rows: [" P      G ", "##########", "          ", "          "],
      }).success,
    ).toBe(false);
  });
});
