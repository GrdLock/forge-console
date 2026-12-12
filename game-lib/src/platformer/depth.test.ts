import { describe, expect, it } from "vitest";
import type { LevelData } from "./data.ts";
import { type DepthRun, depthProblems, platformerDepth } from "./depth.ts";
import { parseLevel } from "./parse.ts";

/** A grid of spaces to draw a fixture on. */
function grid(w: number, h: number) {
  const g = Array.from({ length: h }, () => Array<string>(w).fill(" "));
  const put = (x: number, y: number, s: string) => {
    for (let i = 0; i < s.length; i++) g[y]![x + i] = s[i]!;
  };
  return { put, rows: () => g.map((r) => r.join("")) };
}
const level = (rows: string[], extra: Partial<LevelData> = {}): LevelData =>
  ({ title: "t", theme: "a", background: "b", rows, ...extra }) as LevelData;
const RUN: DepthRun = {
  won: true,
  seconds: 120,
  checkpointTimes: [40, 80],
  met: [],
  topY: 0,
  bottomY: 0,
};
const depth = (data: LevelData, run: DepthRun = RUN) =>
  platformerDepth(parseLevel(data), data, run);

describe("the depth report", () => {
  it("a flat corridor has one route and is flat for a middle challenge", () => {
    const g = grid(80, 8);
    g.put(0, 6, "#".repeat(80));
    g.put(0, 7, "#".repeat(80));
    g.put(2, 5, "P");
    g.put(77, 5, "G");
    g.put(30, 5, "K");
    const r = depth(level(g.rows(), { challenge: 3 }));
    expect(r.routes).toBe(1);
    expect(r.vertical).toBe(0);
    const problems = depthProblems(r);
    expect(problems.some((p) => p.includes("route"))).toBe(true);
    expect(problems.some((p) => p.includes("rows high"))).toBe(true);
    expect(problems.some((p) => p.includes("mechanics"))).toBe(true);
  });

  it("counts three routes stacked 4 rows apart", () => {
    const g = grid(48, 20);
    g.put(0, 18, "#".repeat(48));
    g.put(0, 19, "#".repeat(48));
    // steps up at the left, then two long planks above the floor that end before the goal
    g.put(3, 16, "===");
    g.put(6, 14, "=".repeat(36));
    g.put(3, 12, "===");
    g.put(6, 10, "=".repeat(36));
    g.put(1, 17, "P");
    g.put(46, 17, "G");
    const r = depth(level(g.rows()));
    expect(r.routes).toBe(3);
    expect(r.vertical).toBeGreaterThanOrEqual(8);
    // stepping off a plank lands on the route below
    expect(r.softFalls).toBe(1);
  });

  it("times the longest stretch between checkpoints", () => {
    const g = grid(40, 6);
    g.put(0, 4, "#".repeat(40));
    g.put(0, 5, "#".repeat(40));
    g.put(1, 3, "P");
    g.put(38, 3, "G");
    const r = depth(level(g.rows()), { ...RUN, seconds: 100, checkpointTimes: [20, 70] });
    expect(r.longestStretch).toBe(50);
  });

  it("holds a signature to four places, the first one safe", () => {
    const g = grid(120, 10);
    g.put(0, 8, "#".repeat(120));
    g.put(0, 9, "#".repeat(120));
    g.put(1, 7, "P");
    g.put(117, 7, "G");
    // crumble floors in four places; the first sits right beside spikes
    for (const x of [20, 45, 70, 95]) g.put(x, 8, "ccc");
    g.put(23, 7, "^^");
    const unsafe = depth(level(g.rows(), { signature: "crumble", challenge: 1 }));
    expect(unsafe.signatureUses).toBe(4);
    expect(unsafe.signatureSafe).toBe(false);
    expect(depthProblems(unsafe).some((p) => p.includes("pit or hazard"))).toBe(true);
    // move the spikes beside a later use and it's fine
    const g2 = grid(120, 10);
    for (let y = 0; y < 10; y++) g2.put(0, y, g.rows()[y]!);
    g2.put(23, 7, "  ");
    g2.put(73, 7, "^^");
    const safe = depth(level(g2.rows(), { signature: "crumble", challenge: 1 }));
    expect(safe.signatureSafe).toBe(true);
    const few = grid(120, 10);
    for (let y = 0; y < 10; y++) few.put(0, y, g2.rows()[y]!);
    few.put(95, 8, "###");
    few.put(70, 8, "###");
    expect(depthProblems(depth(level(few.rows(), { signature: "crumble" }))).join()).toContain(
      "used in 2 place(s)",
    );
  });

  it("lists mechanics and set pieces from the level's parts", () => {
    const g = grid(80, 8);
    g.put(0, 6, "#".repeat(80));
    g.put(0, 7, "#".repeat(80));
    g.put(2, 5, "P");
    g.put(77, 5, "G");
    g.put(10, 5, "[[");
    const r = depth(
      level(g.rows(), {
        switches: [{ x: 6, y: 3, color: "red", mode: "timed", seconds: 5 }],
        movers: [{ x: 30, y: 3, w: 2, path: "ride", dx: 10 }],
        scroll: [{ axis: "x", from: 0, to: 80, speed: 3 }],
        hazards: [{ kind: "saw", x: 50, y: 4, dx: 4, dy: 0, speed: 2 }],
      }),
    );
    expect(r.mechanics).toEqual(expect.arrayContaining(["switches", "lifts", "chase", "hazards"]));
    expect(r.setPieces).toEqual(expect.arrayContaining(["chase", "timed-switch", "lift"]));
  });
});
