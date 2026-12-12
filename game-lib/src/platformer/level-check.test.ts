import { describe, expect, it } from "vitest";
import { DEFAULT_TUNING, type LevelData, levelSchema } from "./data.ts";
import { levelTileProblems } from "./level-check.ts";
import { parseLevel } from "./parse.ts";
import { createSim } from "./sim.ts";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { TILE } from "./tiles.ts";

const level = (rows: string[]): LevelData =>
  ({ title: "t", theme: "a", background: "b", rows }) as LevelData;

describe("water", () => {
  it("fills the tiles of things drawn inside it, so a pool has no holes", () => {
    const l = parseLevel(level(["P         G", "##www*ww###", "##w*Lwwww##", "###########"]));
    const at = (x: number, y: number) => l.tiles[y * l.width + x];
    expect(at(5, 1)).toBe(TILE.WATER);
    expect(at(3, 2)).toBe(TILE.WATER);
    expect(at(4, 2)).toBe(TILE.WATER);
    expect(l.pickups.filter((p) => p.kind === "coin")).toHaveLength(2);
    // a dewdrop above the surface stays in the air
    const air = parseLevel(level(["P  *     G", "##wwww####", "##########"]));
    expect(air.tiles[3]).toBe(TILE.EMPTY);
  });

  it("must be held in on both sides and below", () => {
    const standing = level(["          ", "          ", "P  wwww  G", "##########"]);
    expect(levelTileProblems(standing).join()).toMatch(/water is not held/);
    expect(levelSchema.safeParse(standing).success).toBe(false);
    const basin = level(["           ", "P         G", "##wwww#####", "###########"]);
    expect(levelTileProblems(basin)).toEqual([]);
    expect(levelSchema.safeParse(basin).success).toBe(true);
    const deep = level(["P     G", "#wwwww#", "#wwwww#", "#######"]);
    expect(levelTileProblems(deep)).toEqual([]);
  });
});

describe("size", () => {
  it("is refused when the map is too big for one level scene", () => {
    const wide = level([
      "P" + " ".repeat(399) + "G",
      "#".repeat(401),
      "#".repeat(401),
      "#".repeat(401),
    ]);
    expect(levelTileProblems(wide).join()).toMatch(/at most 400 wide/);
    expect(levelSchema.safeParse(wide).success).toBe(false);
    const row = (c: string) => c.repeat(300);
    const big = level([
      ...Array.from({ length: 70 }, () => row(" ")),
      "P" + " ".repeat(298) + "G",
      row("#"),
    ]);
    expect(levelTileProblems(big).join()).toMatch(/21600 tiles/);
    const fits = level([
      "P" + " ".repeat(398) + "G",
      "#".repeat(400),
      "#".repeat(400),
      "#".repeat(400),
    ]);
    expect(levelTileProblems(fits)).toEqual([]);
  });
});

describe("secret walls", () => {
  it("can't stand on their own", () => {
    const alone = level(["          ", "    fff   ", "P   fLf  G", "##########"]);
    expect(levelTileProblems(alone).join()).toMatch(/stands on its own/);
    const inHill = level(["    #####  ", "P   ffLf# G", "###########"]);
    expect(levelTileProblems(inHill)).toEqual([]);
  });

  const pad = (over: Partial<PadState> = {}): PadState => ({ ...NO_BUTTONS, ...over });
  const sim = (rows: string[]) =>
    createSim(level(rows), {
      tuning: DEFAULT_TUNING,
      assist: { invulnerable: true },
      helper: false,
      oldLanterns: 0,
      seed: 1,
    });

  it("have a top you can stand on", () => {
    const s = sim([
      "    P          ",
      "               ",
      "   ffff#       ",
      "   ffff#      G",
      "###############",
    ]);
    for (let i = 0; i < 90; i++) s.step(NO_BUTTONS);
    expect(s.state.p.grounded).toBe(true);
    expect(s.state.p.y).toBeCloseTo(2, 2);
  });

  it("let you walk in from the side", () => {
    const s = sim(["               ", " P  fffff#     ", "##########    G", "###############"]);
    for (let i = 0; i < 60; i++) s.step(pad({ right: true }));
    expect(s.state.p.x).toBeGreaterThan(6);
    expect(s.state.p.x).toBeLessThan(9);
  });
});
