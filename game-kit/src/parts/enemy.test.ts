import { describe, expect, it } from "vitest";
import type { Vec3 } from "../math/vec3.ts";
import {
  type EnemySettings,
  type EnemyState,
  enemySettings,
  hitEnemy,
  inAttackRange,
  initialEnemyState,
  knockbackVelocity,
  nextPathIndex,
  resolveContact,
  stepEnemy,
} from "./enemy.ts";

const DT = 1 / 60;
const FAR: Vec3 = [500, 0, 500];
const parse = (extra: object): EnemySettings => enemySettings.parse({ part: "enemy", ...extra });

function run(s: EnemySettings, state: EnemyState, player: Vec3, seconds: number): EnemyState {
  for (let t = 0; t < seconds; t += DT) state = stepEnemy(s, state, player, DT);
  return state;
}

describe("enemy", () => {
  it("patrol: walks back and forth along its path", () => {
    const s = parse({
      path: [
        [0, 0, 0],
        [4, 0, 0],
      ],
      speed: 2,
    });
    let e = initialEnemyState(s, [9, 9, 9]);
    expect(e.position).toEqual([0, 0, 0]);
    e = run(s, e, FAR, 1);
    expect(e.position[0]).toBeCloseTo(2, 1);
    expect(e.yaw).toBeCloseTo(90);
    e = run(s, e, FAR, 1.5);
    expect(e.pathIndex).toBe(0); // reached the end, heading back
    e = run(s, e, FAR, 1); // turned at x = 4, now walking back
    expect(e.position[0]).toBeLessThan(4);
    expect(e.yaw).toBeCloseTo(-90);
  });

  it("path order: pingpong and loop", () => {
    expect(nextPathIndex(3, 2, 1, "pingpong")).toEqual({ pathIndex: 1, pathDir: -1 });
    expect(nextPathIndex(3, 0, -1, "pingpong")).toEqual({ pathIndex: 1, pathDir: 1 });
    expect(nextPathIndex(3, 2, 1, "loop")).toEqual({ pathIndex: 0, pathDir: 1 });
  });

  it("chase: waits, chases when near, gives up when far, then goes home", () => {
    const s = parse({
      behaviour: "chase",
      aggroRadius: 5,
      giveUpRadius: 8,
      chaseSpeed: 3,
      speed: 2,
    });
    let e = initialEnemyState(s, [0, 0, 0]);
    e = run(s, e, [7, 0, 0], 1);
    expect(e.mode).toBe("idle");
    expect(e.position).toEqual([0, 0, 0]);

    e = run(s, e, [4, 0, 0], 0.5);
    expect(e.mode).toBe("chase");
    expect(e.position[0]).toBeGreaterThan(1);

    // Between the two radii it keeps chasing (no flicker).
    e = stepEnemy(s, e, [e.position[0] + 6.5, 0, 0], DT);
    expect(e.mode).toBe("chase");

    e = stepEnemy(s, e, [e.position[0] + 9, 0, 0], DT);
    expect(e.mode).toBe("return");
    e = run(s, e, [100, 0, 0], 5);
    expect(e.mode).toBe("idle");
    expect(e.position).toEqual([0, 0, 0]);
  });

  it("chase: stays on its own height", () => {
    const s = parse({ behaviour: "chase" });
    const e = run(s, initialEnemyState(s, [0, 1, 0]), [2, 5, 0], 0.5);
    expect(e.position[1]).toBe(1);
  });

  it("guard: never moves", () => {
    const s = parse({ behaviour: "guard" });
    const e = run(s, initialEnemyState(s, [1, 0, 1]), [1.5, 0, 1], 2);
    expect(e.position).toEqual([1, 0, 1]);
  });

  it("contact: landing on top is a stomp, walking into it hurts", () => {
    const s = parse({ behaviour: "guard" });
    const e = initialEnemyState(s, [0, 0, 0]);
    expect(resolveContact(s, e, 1, { position: [0, 0.8, 0], velocity: [0, -5, 0] })).toBe("stomp");
    expect(resolveContact(s, e, 1, { position: [0.6, 0, 0], velocity: [3, 0, 0] })).toBe("hurt");
    expect(resolveContact(s, e, 1, { position: [3, 0, 0], velocity: [0, 0, 0] })).toBe("none");
    expect(resolveContact(s, e, 1, { position: [0, 3, 0], velocity: [0, -5, 0] })).toBe("none");
  });

  it("contact: can't stomp an enemy that isn't stompable", () => {
    const s = parse({ behaviour: "guard", defeatBy: "none" });
    expect(
      resolveContact(s, initialEnemyState(s, [0, 0, 0]), 1, {
        position: [0, 0.8, 0],
        velocity: [0, -5, 0],
      }),
    ).toBe("hurt");
  });

  it("takes hits until defeated, then stops mattering", () => {
    const s = parse({ behaviour: "guard", health: 2 });
    let e = initialEnemyState(s, [0, 0, 0]);
    let r = hitEnemy(e);
    expect(r.defeated).toBe(false);
    r = hitEnemy(r.state);
    expect(r.defeated).toBe(true);
    e = r.state;
    expect(hitEnemy(e).defeated).toBe(false);
    expect(resolveContact(s, e, 1, { position: [0, 0, 0], velocity: [0, 0, 0] })).toBe("none");
    expect(inAttackRange(e, 1, [0, 0, 0])).toBe(false);
  });

  it("attack range", () => {
    const s = parse({ behaviour: "guard" });
    const e = initialEnemyState(s, [0, 0, 0]);
    expect(inAttackRange(e, 1, [2, 0, 0])).toBe(true);
    expect(inAttackRange(e, 1, [3, 0, 0])).toBe(false);
  });

  it("knocks the player away from it", () => {
    const s = parse({ behaviour: "guard", knockback: 6 });
    const v = knockbackVelocity(s, initialEnemyState(s, [0, 0, 0]), [1, 0, 0]);
    expect(v[0]).toBeCloseTo(6);
    expect(v[1]).toBeGreaterThan(0);
  });
});
