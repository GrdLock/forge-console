/**
 * The starter templates in game-kit/templates: each must validate, carry its own template
 * name, give the safety filter its text, and be playable headless to a win and a loss.
 */
import { describe, expect, it } from "vitest";
import { makeInput } from "./input.ts";
import type { Vec3 } from "./math/vec3.ts";
import { collectPlayerText } from "./recipe/text.ts";
import { formatErrors, validateRecipe } from "./recipe/validate.ts";
import type { FrameResult } from "./runtime/commands.ts";
import { createSession } from "./runtime/session.ts";
import { SAMPLES, TEMPLATES } from "./templates.ts";
import { createFakeWorld, play } from "./testing/fake-world.ts";

function load(name: string) {
  const v = validateRecipe(TEMPLATES[name]);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  const session = createSession(v.recipe);
  return { recipe: v.recipe, session, world: createFakeWorld(session.game) };
}

const events = (results: FrameResult[]) => results.flatMap((r) => r.events.map((e) => e.type));

function visit(s: ReturnType<typeof load>, points: Vec3[], frames = 3): FrameResult[] {
  return points.flatMap((p) => {
    s.world.place(p);
    return play(s.session, s.world, frames);
  });
}

describe("starter templates", () => {
  it("there is one for each of the first three templates", () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(
      ["kart-racer", "platformer-3d", "topdown-adventure"].sort(),
    );
  });

  it.each(Object.keys(TEMPLATES))("%s validates and names its own template", (name) => {
    const v = validateRecipe(TEMPLATES[name]);
    expect(v.ok ? [] : v.errors).toEqual([]);
    if (v.ok) expect(v.recipe.meta.template).toBe(name);
  });

  it.each(Object.keys(TEMPLATES))("%s has player text for the safety filter", (name) => {
    const text = collectPlayerText(load(name).recipe);
    expect(text.length).toBeGreaterThan(2);
  });

  it("the samples are exported too and validate", () => {
    for (const json of Object.values(SAMPLES)) expect(validateRecipe(json).ok).toBe(true);
  });
});

describe("3D platformer template", () => {
  it("collect the stars, ride up and reach the flag: won", () => {
    const s = load("platformer-3d");
    play(s.session, s.world, 30);
    visit(s, [
      [0, 1, 2],
      [0, 1.5, 6],
      [0, 2, 10],
    ]);
    expect(s.session.snapshot().collected).toEqual(["star-1", "star-2", "star-3"]);
    visit(s, [[0, 4.1, 23]]);
    expect(s.session.snapshot().outcome).toBe("won");
  });

  it("a real run and jump lands on the first step", () => {
    const s = load("platformer-3d");
    play(s.session, s.world, 140, () => {
      const z = s.world.player.position[2];
      return makeInput({ stick: { x: 0, y: z < 6 ? 1 : 0 }, a: z > 2.5 && z < 4 });
    });
    expect(s.world.player.grounded).toBe(true);
    expect(s.world.player.position[1]).toBeCloseTo(0.5);
  });

  it("falling off three times loses", () => {
    const s = load("platformer-3d");
    play(s.session, s.world, 60 * 30, () => makeInput({ stick: { x: 0, y: -1 } }));
    expect(s.session.snapshot()).toMatchObject({ outcome: "lost", reason: "out of lives" });
  });
});

describe("top-down adventure template", () => {
  it("three keys open the gate, then the exit wins", () => {
    const s = load("topdown-adventure");
    play(s.session, s.world, 30);
    visit(s, [
      [-10, 0, -10],
      [10, 0, -4],
      [8, 0, 8],
    ]);
    expect(s.session.snapshot().removed).toContain("gate");
    visit(s, [[0, 0, 17]]);
    expect(s.session.snapshot()).toMatchObject({ outcome: "won", score: 300 });
  });

  it("the guard chases and hurts the player until out of lives: lost", () => {
    const s = load("topdown-adventure");
    play(s.session, s.world, 30);
    let guardAt: Vec3 = [-8, 0, 8];
    const results: FrameResult[] = [];
    for (let i = 0; i < 20 && s.session.snapshot().outcome === "running"; i++) {
      s.world.place(guardAt); // walk into the guard, wait out the moment of safety
      for (const r of play(s.session, s.world, 70)) {
        results.push(r);
        for (const c of r.commands) if (c.type === "move" && c.id === "guard") guardAt = c.position;
      }
    }
    expect(events(results)).toContain("player.hurt");
    expect(s.session.snapshot()).toMatchObject({ outcome: "lost", reason: "out of lives" });
  });
});

describe("kart racer template", () => {
  const lap: Vec3[] = [
    [30, 0, 0],
    [0, 0, 20],
    [-30, 0, 0],
    [0, 0, -20],
  ];

  it("holding A drives down the straight onto the boost pad", () => {
    const s = load("kart-racer");
    play(s.session, s.world, 150, () => makeInput({ a: true }));
    expect(s.session.snapshot().collected).toContain("boost-south");
  });

  it("three laps wins", () => {
    const s = load("kart-racer");
    play(s.session, s.world, 10);
    visit(s, [...lap, ...lap, ...lap]);
    expect(s.session.snapshot()).toMatchObject({ laps: 3, outcome: "won" });
  });

  it("running out of time loses", () => {
    const s = load("kart-racer");
    play(s.session, s.world, 60 * 181);
    expect(s.session.snapshot()).toMatchObject({ outcome: "lost", reason: "time ran out" });
  });
});
