import { describe, expect, it } from "vitest";
import * as b3 from "./body3d.ts";
import { checkPlain } from "./state.ts";

const floor: b3.Solid = { x: 0, y: -0.5, z: 0, w: 20, h: 1, d: 20 };
const DT = 1 / 60;

describe("3D bodies", () => {
  it("a walker falls, lands, is stopped by a wall and slides along it", () => {
    const w = b3.walker(0, 2, 0);
    const solids = [floor, { x: 3, y: 1, z: 0, w: 1, h: 2, d: 10 }];
    for (let i = 0; i < 120; i++) {
      w.vx = 4;
      w.vz = 1;
      b3.moveWalker(w, solids, DT);
    }
    expect(w.ground).toBe(true);
    expect(w.on).toBe(0);
    expect(w.y).toBeCloseTo(0);
    expect(w.x).toBeCloseTo(3 - 0.5 - 0.4);
    expect(w.z).toBeGreaterThan(1.5);
    expect(() => checkPlain(w)).not.toThrow();
  });

  it("climbs a low step but not a high one", () => {
    for (const [h, up] of [
      [0.3, true],
      [0.8, false],
    ] as const) {
      const w = b3.walker(0, 0, 0);
      const solids = [floor, { x: 3, y: h / 2, z: 0, w: 3, h, d: 4 }];
      for (let i = 0; i < 60; i++) {
        w.vx = 3;
        b3.moveWalker(w, solids, DT);
      }
      expect(w.y).toBeCloseTo(up ? h : 0);
      expect(w.x > 1.6).toBe(up);
    }
  });

  it("walks up a ramp and back down with its feet on it", () => {
    const solids = [floor, { x: 4, y: 1, z: 0, w: 4, h: 2, d: 4, ramp: "east" as const }];
    const w = b3.walker(0, 0, 0, 0.3);
    let high = 0;
    for (let i = 0; i < 110; i++) {
      w.vx = 3;
      b3.moveWalker(w, solids, DT);
      high = Math.max(high, w.y);
    }
    expect(high).toBeGreaterThan(1.5);
    const w2 = b3.walker(5.5, 1.75, 0, 0.3);
    b3.moveWalker(w2, solids, DT);
    w2.ground = true;
    let off = 0;
    for (let i = 0; i < 60; i++) {
      w2.vx = -3;
      b3.moveWalker(w2, solids, DT);
      if (!w2.ground) off++;
    }
    expect(off).toBe(0);
    expect(w2.y).toBeLessThan(0.3);
  });

  it("a fast body never passes through a thin wall", () => {
    const solids = [floor, { x: 5, y: 1, z: 0, w: 0.2, h: 4, d: 10 }];
    const ball = b3.ball(0, 0.5, 0);
    const w = b3.walker(0, 0, 3);
    ball.vx = 60;
    for (let i = 0; i < 30; i++) {
      b3.moveBall(ball, solids, DT);
      w.vx = 60;
      b3.moveWalker(w, solids, DT);
    }
    expect(ball.x).toBeLessThan(5);
    expect(w.x).toBeLessThan(5);
  });

  it("a ball rolls down a ramp, settles on the flat and turns as it rolls", () => {
    const solids = [
      { ...floor, w: 60 },
      { x: 0, y: 1, z: 0, w: 4, h: 2, d: 4, ramp: "west" as const },
    ];
    const ball = b3.ball(-1.5, 2.4, 0, 0.4);
    for (let i = 0; i < 90; i++) b3.moveBall(ball, solids, DT, { drag: 1 });
    expect(ball.x).toBeGreaterThan(2);
    expect(Math.abs(ball.f[2] - 1) < 1e-9 && Math.abs(ball.u[1]! - 1) < 1e-3).toBe(false);
    for (let i = 0; i < 900; i++) b3.moveBall(ball, solids, DT, { drag: 1 });
    expect(Math.hypot(ball.vx, ball.vz)).toBeLessThan(0.05);
    expect(ball.y).toBeCloseTo(0.4, 2);
    expect(Math.hypot(...ball.f)).toBeCloseTo(1);
  });

  it("rolls over the join of two blocks without catching", () => {
    const solids = [0, 1, 2, 3, 4].map((k) => ({ x: k * 2, y: -0.5, z: 0, w: 2, h: 1, d: 2 }));
    const ball = b3.ball(0, 0.4, 0, 0.4);
    ball.vx = 5;
    for (let i = 0; i < 60; i++) {
      b3.moveBall(ball, solids, DT, { drag: 0 });
      expect(Math.abs(ball.y - 0.4)).toBeLessThan(0.03);
    }
    expect(ball.vx).toBeGreaterThan(4.9);
  });

  it("is carried by a moving platform", () => {
    const solids = [{ ...floor, vx: 2 }];
    const w = b3.walker(0, 0, 0);
    for (let i = 0; i < 61; i++) b3.moveWalker(w, solids, DT);
    expect(w.x).toBeCloseTo(2, 1);
  });

  it("rays hit the nearest box, and walls block sight", () => {
    const solids = [
      { x: 5, y: 1, z: 0, w: 1, h: 2, d: 2 },
      { x: 9, y: 1, z: 0, w: 1, h: 2, d: 2 },
    ];
    const hit = b3.raycast(solids, 0, 1, 0, 1, 0, 0)!;
    expect(hit.index).toBe(0);
    expect(hit.x).toBeCloseTo(4.5);
    expect(b3.raycast(solids, 0, 5, 0, 1, 0, 0)).toBeNull();
    expect(b3.canSee(solids, 0, 1, 0, 7, 1, 0)).toBe(false);
    expect(b3.canSee(solids, 0, 1, 3, 7, 1, 3)).toBe(true);
  });

  it("joins the walls of a map along its rows and finds cells again", () => {
    const rows = ["www", "w.w", "www"];
    const walls = b3.wallsFromRows(rows, "w");
    expect(walls).toHaveLength(4);
    expect(walls[0]).toMatchObject({ x: 0, z: 2, w: 6, d: 2 });
    const c = b3.cellCentre(rows, 2, 0);
    expect(b3.cellAt(rows, c.x, c.z)).toEqual({ i: 2, j: 0 });
  });

  it("finds what is underneath", () => {
    const solids = [floor, { x: 0, y: 1, z: 0, w: 4, h: 2, d: 4, ramp: "north" as const }];
    expect(b3.surfaceBelow(solids, 0, 5, 0)).toBeCloseTo(1);
    expect(b3.surfaceBelow(solids, 8, 5, 0)).toBeCloseTo(0);
    expect(b3.surfaceBelow(solids, 50, 5, 0)).toBeNull();
    expect(b3.surfaceBelow(solids, 50, 5, 0, 0)).toBe(0);
  });
});
