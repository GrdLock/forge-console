/**
 * The sample recipes in game-kit/samples: each must validate and be playable headless,
 * both to a win and to a loss.
 */
import { describe, expect, it } from "vitest";
import kartJson from "../samples/beach-kart-race.json" with { type: "json" };
import catJson from "../samples/cat-cloud-jump.json" with { type: "json" };
import forestJson from "../samples/forest-gem-quest.json" with { type: "json" };
import { makeInput } from "./input.ts";
import type { Vec3 } from "./math/vec3.ts";
import { collectPlayerText } from "./recipe/text.ts";
import { formatErrors, validateRecipe } from "./recipe/validate.ts";
import type { FrameResult } from "./runtime/commands.ts";
import { createSession } from "./runtime/session.ts";
import { createFakeWorld, play } from "./testing/fake-world.ts";

const samples = { cat: catJson, forest: forestJson, kart: kartJson };

function load(json: unknown) {
  const v = validateRecipe(json);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  const session = createSession(v.recipe);
  return { recipe: v.recipe, session, world: createFakeWorld(session.game) };
}

const events = (results: FrameResult[]) => results.flatMap((r) => r.events.map((e) => e.type));
const messages = (results: FrameResult[]) =>
  results.flatMap((r) => r.commands).flatMap((c) => (c.type === "message" ? [c.text] : []));

/** Put the player at each point in turn for a few frames. */
function visit(s: ReturnType<typeof load>, points: Vec3[], frames = 3): FrameResult[] {
  return points.flatMap((p) => {
    s.world.place(p);
    return play(s.session, s.world, frames);
  });
}

describe("sample recipes", () => {
  it.each(Object.entries(samples))("%s validates", (_, json) => {
    const r = validateRecipe(json);
    expect(r.ok ? [] : r.errors).toEqual([]);
  });

  it.each(Object.entries(samples))("%s has player text for the safety filter", (_, json) => {
    const text = collectPlayerText(load(json).recipe);
    expect(text.length).toBeGreaterThan(2);
    expect(text.every((t) => t.text.length > 0)).toBe(true);
  });
});

describe("Cat Cloud Jump", () => {
  it("a real run and jump lands on the first cloud and grabs a fish on the way", () => {
    const s = load(catJson);
    const results = play(s.session, s.world, 120, () =>
      makeInput({ stick: { x: 0, y: 1 }, a: s.world.player.position[2] > 2.2 }),
    );
    expect(s.session.snapshot().collected).toContain("fish-1");
    expect(s.world.player.grounded).toBe(true);
    expect(s.world.player.position[1]).toBeCloseTo(1); // top of cloud-a
    expect(events(results)).not.toContain("player.fell");
  });

  it("collecting 4 fish shows the bonus cloud; reaching the flag wins", () => {
    const s = load(catJson);
    play(s.session, s.world, 30);
    const results = visit(s, [
      [0, 1, 2],
      [0, 1, 5],
      [0, 1, 8.5],
      [0, 4, 20],
    ]);
    expect(messages(results)).toContain("So many fish! A golden cloud appeared.");
    const shown = results
      .flatMap((r) => r.commands)
      .filter((c) => c.type === "visible" && c.visible)
      .map((c) => (c.type === "visible" ? c.id : ""));
    expect(shown).toEqual(["bonus-cloud", "fish-bonus"]);

    visit(s, [[5, 4, 20]]);
    expect(s.session.snapshot().collected).toContain("fish-bonus");

    visit(s, [[0, 6, 29]]);
    expect(s.session.snapshot()).toMatchObject({ outcome: "won", score: 90 });
  });

  it("stomping the crab defeats it", () => {
    const s = load(catJson);
    play(s.session, s.world, 2);
    const crab = s.session.game.entities.find((e) => e.id === "crab")!;
    expect(crab.part).toBe("enemy");
    s.world.place([-1.5, 2.2, 8]);
    s.world.player.velocity = [0, -2, 0];
    const results = play(s.session, s.world, 30);
    expect(events(results)).toContain("enemy.defeated");
  });

  it("walking off the back of the start cloud three times loses", () => {
    const s = load(catJson);
    const results = play(s.session, s.world, 60 * 30, () => makeInput({ stick: { x: 0, y: -1 } }));
    expect(events(results).filter((e) => e === "player.fell")).toHaveLength(3);
    expect(s.session.snapshot()).toMatchObject({ outcome: "lost", reason: "out of lives" });
  });
});

describe("Forest Gem Quest", () => {
  it("the gate opens after all 3 gems, then the exit wins", () => {
    const s = load(forestJson);
    play(s.session, s.world, 30);
    const results = visit(s, [
      [-12, 0, -6],
      [12, 0, -2],
      [6, 0, 6],
    ]);
    expect(messages(results)).toContain("The gate is open!");
    expect(s.session.snapshot().removed).toContain("gate");
    visit(s, [[0, 0, 14]]);
    expect(s.session.snapshot()).toMatchObject({ outcome: "won", score: 300 });
  });

  it("a slime chases the player and two B hits defeat it", () => {
    const s = load(forestJson);
    play(s.session, s.world, 30);
    s.world.place([-4, 0, -6]); // 3 m from slime-1: inside its aggro radius
    const results = play(s.session, s.world, 60, (f) => makeInput({ b: f > 20 && f % 6 < 3 }));
    const moves = results
      .flatMap((r) => r.commands)
      .filter((c) => c.type === "move" && c.id === "slime-1");
    expect(moves.length).toBeGreaterThan(0);
    expect(events(results)).toContain("enemy.defeated");
    expect(s.session.snapshot().defeated).toEqual(["slime-1"]);
  });

  it("the thorns hurt", () => {
    const s = load(forestJson);
    play(s.session, s.world, 30);
    const results = visit(s, [[-10, 0, 0]]);
    expect(events(results)).toContain("player.hurt");
  });

  it("walking off the edge of the forest three times loses", () => {
    const s = load(forestJson);
    play(s.session, s.world, 60 * 30, () => makeInput({ stick: { x: 0, y: -1 } }));
    expect(s.session.snapshot()).toMatchObject({ outcome: "lost", reason: "out of lives" });
  });
});

describe("Beach Kart Race", () => {
  const lap: Vec3[] = [
    [30, 0, 0],
    [0, 0, 20],
    [-30, 0, 0],
    [0, 0, -20],
  ];

  it("holding A drives down the straight and hits the first boost pad", () => {
    const s = load(kartJson);
    const results = play(s.session, s.world, 150, () => makeInput({ a: true }));
    expect(s.session.snapshot().collected).toContain("boost-south");
    expect(s.world.player.position[0]).toBeGreaterThan(15);
    expect(s.world.player.position[2]).toBeCloseTo(-20);
    expect(events(results)).not.toContain("player.fell");
  });

  it("three laps through the checkpoints wins", () => {
    const s = load(kartJson);
    play(s.session, s.world, 10);
    const results = [...visit(s, lap), ...visit(s, lap), ...visit(s, lap)];
    expect(events(results).filter((e) => e === "lap.completed")).toHaveLength(3);
    expect(messages(results)).toContain("Final lap!");
    expect(s.session.snapshot()).toMatchObject({ laps: 3, outcome: "won" });
  });

  it("skipping a checkpoint doesn't count the lap", () => {
    const s = load(kartJson);
    play(s.session, s.world, 10);
    visit(s, [
      [30, 0, 0],
      [-30, 0, 0],
      [0, 0, -20],
    ]);
    expect(s.session.snapshot().laps).toBe(0);
  });

  it("running out of time loses", () => {
    const s = load(kartJson);
    play(s.session, s.world, 60 * 241);
    expect(s.session.snapshot()).toMatchObject({ outcome: "lost", reason: "time ran out" });
  });
});
