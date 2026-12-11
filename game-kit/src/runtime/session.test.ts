import { describe, expect, it } from "vitest";
import { type GameInput, NO_INPUT, makeInput } from "../input.ts";
import type { Vec3 } from "../math/vec3.ts";
import { minimalRecipe } from "../recipe/fixtures.ts";
import { formatErrors, validateRecipe } from "../recipe/validate.ts";
import { createFakeWorld, play } from "../testing/fake-world.ts";
import type { FrameResult, KitCommand } from "./commands.ts";
import { createSession } from "./session.ts";

type Draft = ReturnType<typeof minimalRecipe>;

function start(edit: (r: Draft) => void = () => {}) {
  const draft = minimalRecipe();
  edit(draft);
  const v = validateRecipe(draft);
  if (!v.ok) throw new Error(formatErrors(v.errors));
  const session = createSession(v.recipe);
  const world = createFakeWorld(session.game);
  return { session, world };
}

const commandsOf = <T extends KitCommand["type"]>(results: FrameResult[], type: T) =>
  results
    .flatMap((r) => r.commands)
    .filter((c): c is Extract<KitCommand, { type: T }> => c.type === type);
const eventsOf = (results: FrameResult[]) => results.flatMap((r) => r.events.map((e) => e.type));

describe("game session", () => {
  it("starts: game.start event, the player lands on the ground, camera and HUD every frame", () => {
    const { session, world } = start();
    const results = play(session, world, 60);
    expect(results[0]!.events).toEqual([{ type: "game.start" }]);
    expect(world.player.grounded).toBe(true);
    expect(world.player.position[1]).toBeCloseTo(0);
    expect(commandsOf(results, "camera")).toHaveLength(60);
    const hud = commandsOf(results, "hud").at(-1)!.hud;
    expect(hud).toMatchObject({
      score: 0,
      health: { current: 3, max: 3 },
      lives: 3,
      timeLeft: null,
    });
  });

  it("is deterministic", () => {
    const run = () => {
      const { session, world } = start();
      return play(session, world, 120, (f) => makeInput({ stick: { x: 0, y: 1 }, a: f % 40 < 10 }));
    };
    expect(run()).toEqual(run());
  });

  it("walking forward collects coins and reaches the flag: won", () => {
    const { session, world } = start((r) => {
      r.entities![0] = {
        id: "coin",
        part: "pickup.collectible",
        position: [0, 0, 2],
        repeat: { count: 3, step: [0, 0, 2] },
      };
      r.entities!.pop(); // no crab
      r.hud = { counter: { target: "coin", label: "Coins" } };
    });
    const results = play(session, world, 600, () => makeInput({ stick: { x: 0, y: 1 } }));
    const snap = session.snapshot();
    expect(snap.collected).toEqual(["coin-1", "coin-2", "coin-3"]);
    expect(snap.score).toBe(30);
    expect(snap.outcome).toBe("won");
    expect(commandsOf(results, "remove").map((c) => c.id)).toEqual(["coin-1", "coin-2", "coin-3"]);
    expect(commandsOf(results, "outcome")).toEqual([
      { type: "outcome", outcome: "won", reason: "goal reached" },
    ]);
    expect(commandsOf(results, "hud").at(-1)!.hud.counter).toEqual({ label: "Coins", value: 3 });
    expect(eventsOf(results)).toContain("zone.entered");
  });

  it("stops after the game is over", () => {
    const { session, world } = start();
    world.place([0, 0, 8]);
    play(session, world, 2);
    expect(session.snapshot().outcome).toBe("won");
    expect(session.step(1 / 60, NO_INPUT, world.observe())).toEqual({
      commands: [],
      events: [],
      outcome: "won",
    });
  });

  it("moves patrolling enemies and moving platforms", () => {
    const { session, world } = start((r) => {
      r.level!.push({
        id: "lift",
        size: [2, 0.5, 2],
        motion: {
          path: [
            [5, 0, 0],
            [5, 4, 0],
          ],
          speed: 2,
        },
      });
    });
    const results = play(session, world, 60);
    const moves = commandsOf(results, "move");
    expect(moves.filter((m) => m.id === "lift").at(-1)!.position[1]).toBeCloseTo(2, 1);
    expect(moves.filter((m) => m.id === "crab").at(-1)!.position[0]).toBeLessThan(3);
  });

  it("falling below killY costs a life and respawns at the start", () => {
    const { session, world } = start();
    play(session, world, 10);
    world.place([50, 0, 50]); // off the ground: falls
    const results = play(session, world, 120);
    expect(eventsOf(results)).toContain("player.fell");
    expect(commandsOf(results, "player.teleport")[0]).toMatchObject({ position: [0, 1, 0] });
    expect(session.snapshot().lives).toBe(2);
  });

  it("running out of lives loses the game", () => {
    const { session, world } = start((r) => (r.player.lives = 1));
    world.place([50, 0, 50]);
    play(session, world, 300);
    expect(session.snapshot()).toMatchObject({ outcome: "lost", reason: "out of lives", lives: 0 });
  });

  it("touching an enemy hurts, knocks back, then gives a moment of safety", () => {
    const { session, world } = start((r) => {
      r.entities![1] = { id: "crab", part: "enemy", behaviour: "guard", position: [0, 0, 3] };
    });
    play(session, world, 30); // land
    world.place([0, 0, 2.7]);
    const results = play(session, world, 2);
    expect(eventsOf(results)).toContain("player.hurt");
    expect(session.snapshot().health).toBe(2);
    const v = commandsOf(results, "player.velocity")[0]!.velocity;
    expect(v[2]).toBeLessThan(0); // pushed back, away from the crab
    world.place([0, 0, 2.7]);
    play(session, world, 2);
    expect(session.snapshot().health).toBe(2); // still invulnerable
  });

  it("stomping an enemy defeats it and bounces the player", () => {
    const { session, world } = start((r) => {
      r.entities = [
        { id: "crab", part: "enemy", behaviour: "guard", position: [0, 0, 3], points: 50 },
      ];
      r.goal = { part: "goal.defeat" };
    });
    world.place([0, 1.2, 3]);
    world.player.velocity = [0, -3, 0];
    const results = play(session, world, 20);
    expect(eventsOf(results)).toContain("enemy.defeated");
    expect(commandsOf(results, "remove").map((c) => c.id)).toContain("crab");
    expect(commandsOf(results, "player.velocity").at(-1)!.velocity[1]).toBeGreaterThan(0);
    expect(session.snapshot()).toMatchObject({ score: 50, health: 3, outcome: "won" });
  });

  it("B attacks nearby enemies that are defeated by attack", () => {
    const { session, world } = start((r) => {
      r.player.controller = { part: "player.topdown" };
      r.camera = { part: "camera.topdown" };
      r.entities![1] = {
        id: "slime",
        part: "enemy",
        behaviour: "guard",
        position: [0, 0, 1.5],
        defeatBy: "attack",
        health: 2,
      };
      r.goal = { part: "goal.defeat", target: "slime" };
    });
    play(session, world, 30);
    world.place([0, 0, 0]);
    const tap = (f: number): GameInput => makeInput({ b: f % 4 < 2 });
    play(session, world, 8, tap);
    expect(session.snapshot().outcome).toBe("won");
  });

  it("hazards hurt", () => {
    const { session, world } = start((r) => {
      r.level!.push({
        id: "lava",
        role: "hazard",
        size: [2, 1, 2],
        position: [5, -0.4, 5],
        material: "lava",
      });
    });
    world.place([5, 0.1, 5]);
    play(session, world, 2);
    expect(session.snapshot().health).toBe(2);
  });

  it("rules: show, hide, despawn, messages, sounds, score, heal and win", () => {
    const { session, world } = start((r) => {
      r.entities![0]!.repeat = { count: 3, step: [3, 0, 0] };
      r.level!.push({ id: "bridge", hidden: true, size: [2, 1, 2], position: [10, 0, 0] });
      r.rules = [
        {
          when: { event: "game.start" },
          do: [
            { action: "message", text: "Go!" },
            { action: "sound", sound: "lib:go" },
          ],
        },
        {
          when: { event: "pickup.collected", target: "coin", count: 2 },
          do: [
            { action: "show", target: "bridge" },
            { action: "addScore", amount: 100 },
            { action: "despawn", target: "crab" },
          ],
        },
        {
          when: { event: "timer.elapsed", seconds: 1 },
          do: [
            { action: "damage", amount: 1 },
            { action: "heal", amount: 1 },
            { action: "hide", target: "flag" },
          ],
        },
        { when: { event: "pickup.collected", target: "coin", count: 3 }, do: [{ action: "win" }] },
      ] as never;
    });
    const results: FrameResult[] = [];
    results.push(...play(session, world, 2));
    expect(commandsOf(results, "message")).toEqual([{ type: "message", text: "Go!", seconds: 3 }]);
    expect(commandsOf(results, "sound")).toEqual([{ type: "sound", sound: "lib:go" }]);

    for (const x of [0, 3]) {
      world.place([x, 1, 2]);
      results.push(...play(session, world, 2));
    }
    expect(commandsOf(results, "visible")).toContainEqual({
      type: "visible",
      id: "bridge",
      visible: true,
    });
    expect(commandsOf(results, "remove").map((c) => c.id)).toContain("crab");
    expect(session.snapshot().score).toBe(120);

    results.push(...play(session, world, 70));
    expect(commandsOf(results, "visible")).toContainEqual({
      type: "visible",
      id: "flag",
      visible: false,
    });
    expect(session.snapshot().health).toBe(3);

    world.place([6, 1, 2]);
    play(session, world, 2);
    expect(session.snapshot()).toMatchObject({ outcome: "won", reason: "a rule" });
  });

  it("a hidden zone can't be reached until shown", () => {
    const { session, world } = start((r) => (r.level![1]!.hidden = true));
    world.place([0, 0, 8]);
    play(session, world, 5);
    expect(session.snapshot().outcome).toBe("running");
  });

  it("boost pickups speed the player up for a while", () => {
    const { session, world } = start((r) => {
      r.entities![0] = {
        id: "zoom",
        part: "pickup.boost",
        position: [0, 0, 0],
        multiplier: 2,
        seconds: 1,
      };
    });
    const forward = () => makeInput({ stick: { x: 0, y: 1 } });
    const boosted = play(session, world, 30, forward);
    const fast = commandsOf(boosted, "player.velocity").at(-1)!.velocity[2];
    expect(fast).toBeCloseTo(12, 0);
    world.place([0, 0, -5]);
    const later = play(session, world, 90, forward);
    expect(commandsOf(later, "player.velocity").at(-1)!.velocity[2]).toBeCloseTo(6, 0);
  });

  it("a time limit loses the game and shows the time left", () => {
    const { session, world } = start(
      (r) => (r.goal = { part: "goal.reach", target: "flag", timeLimit: 5 }),
    );
    const results = play(session, world, 400);
    expect(commandsOf(results, "hud")[0]!.hud.timeLeft).toBeCloseTo(5, 1);
    expect(session.snapshot()).toMatchObject({ outcome: "lost", reason: "time ran out" });
  });

  it("long frames are cut short", () => {
    const { session, world } = start();
    session.step(5, NO_INPUT, world.observe());
    expect(session.snapshot().elapsed).toBeCloseTo(0.1);
  });

  it("race: laps through checkpoints, respawn at the last checkpoint", () => {
    const zone = (id: string, x: number, z: number) => ({
      id,
      role: "zone" as const,
      size: [4, 3, 4],
      position: [x, 1.5, z],
    });
    const { session, world } = start((r) => {
      r.player.controller = { part: "player.kart" };
      r.camera = { part: "camera.chase" };
      r.level!.push(zone("start", 0, 0), zone("cp1", 0, 6), zone("cp2", 6, 6));
      r.goal = { part: "goal.race", checkpoints: ["start", "cp1", "cp2"], laps: 2 };
    });
    play(session, world, 20);
    const lap = () => {
      for (const p of [
        [0, 0, 6],
        [6, 0, 6],
        [0, 0, 0],
      ] as Vec3[]) {
        world.place(p);
        play(session, world, 2);
      }
    };
    lap();
    expect(session.snapshot().laps).toBe(1);

    world.place([0, 0, 6]);
    play(session, world, 2);
    world.place([50, 0, 50]);
    const fell = play(session, world, 200);
    expect(commandsOf(fell, "player.teleport")[0]!.position).toEqual([0, 0.5, 6]);
    expect(commandsOf(fell, "player.teleport")[0]!.yaw).toBeCloseTo(90);

    for (const p of [
      [6, 0, 6],
      [0, 0, 0],
    ] as Vec3[]) {
      world.place(p);
      play(session, world, 2);
    }
    expect(session.snapshot()).toMatchObject({ laps: 2, outcome: "won" });
  });
  describe("player animations", () => {
    const names = (results: FrameResult[]) =>
      commandsOf(results, "player.animation").map((c) => c.name);

    it("asks for each animation only when it changes: fall, idle, move, jump, fall, idle", () => {
      const { session, world } = start((r) => {
        r.entities = [];
      });
      const results = play(session, world, 150, (f) =>
        makeInput({ stick: { x: 0, y: f >= 40 && f < 60 ? 1 : 0 }, a: f >= 90 && f < 95 }),
      );
      const seen = names(results);
      expect(seen[0]).toBe("fall");
      expect(seen).toEqual(["fall", "idle", "move", "idle", "jump", "fall", "idle"]);
      for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
    });

    it("loops idle, move and fall but not jump", () => {
      const { session, world } = start((r) => {
        r.entities = [];
      });
      const results = play(session, world, 100, (f) => makeInput({ a: f >= 40 && f < 45 }));
      const loops = Object.fromEntries(
        commandsOf(results, "player.animation").map((c) => [c.name, c.loop]),
      );
      expect(loops).toMatchObject({ fall: true, idle: true, jump: false });
    });

    it("plays attack on B and hurt on a hit, holding each for a moment", () => {
      const { session, world } = start((r) => {
        r.entities = [];
      });
      play(session, world, 30);
      const attack = play(session, world, 30, (f) => makeInput({ b: f === 0 }));
      expect(names(attack)).toEqual(["attack", "idle"]);
      expect(commandsOf(attack, "player.animation")[0]!.loop).toBe(false);

      const hurt = start((r) => {
        r.entities = [{ id: "crab", part: "enemy", behaviour: "guard", position: [0, 0, 3] }];
      });
      play(hurt.session, hurt.world, 30);
      hurt.world.place([0, 0, 2.7]);
      expect(names(play(hurt.session, hurt.world, 2))[0]).toBe("hurt");
    });

    it("is idle after a respawn", () => {
      const { session, world } = start((r) => {
        r.entities = [];
      });
      play(session, world, 30);
      world.place([50, 5, 50]);
      expect(names(play(session, world, 5))).toEqual(["fall"]);
      world.place([50, -30, 50]);
      const results = play(session, world, 1);
      expect(commandsOf(results, "player.teleport")).toHaveLength(1);
      expect(names(results)).toEqual(["idle"]);
    });
  });
});
