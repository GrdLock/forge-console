import { type KitCommand, MAIN_LEVEL, TEMPLATES, makeInput } from "@forge/game-kit";
import { afterEach, describe, expect, it } from "vitest";
import type { RunningGame } from "./game.ts";
import { run, startTestGame } from "./testing/harness.ts";
import { MeshBuilder, TransformNode } from "./babylon.ts";
import { animate } from "./animation.ts";

let game: RunningGame | null = null;
afterEach(() => {
  game?.dispose();
  game = null;
});

/** A running game, and a way to send it commands as if the kit had. */
async function start() {
  game = await startTestGame(TEMPLATES["platformer-3d"]);
  const g = game;
  const send = (...commands: KitCommand[]) => commands.forEach((c) => g.apply(c));
  return { g, send };
}

describe("kit commands", () => {
  it("remove takes a solid's mesh and body away: the player falls through", async () => {
    const { g, send } = await start();
    run(g, 60);
    expect(g.lastObservations!.player.grounded).toBe(true);
    send({ type: "remove", id: "start" });
    expect(g.node("start")).toBeUndefined();
    run(g, 30);
    expect(g.lastObservations!.player.position[1]).toBeLessThan(-0.5);
  });

  it("hiding a solid lets the player fall through; showing it again catches them", async () => {
    const { g, send } = await start();
    run(g, 60);
    send({ type: "visible", id: "start", visible: false });
    expect(g.node("start")!.isEnabled()).toBe(false);
    run(g, 8);
    const y = g.lastObservations!.player.position[1];
    expect(y).toBeLessThan(-0.05);
    send({ type: "visible", id: "start", visible: true });
    g.placePlayer([0, 1, 0]);
    run(g, 60);
    expect(g.lastObservations!.player.grounded).toBe(true);
    expect(Math.abs(g.lastObservations!.player.position[1])).toBeLessThan(0.08);
  });

  it("player.teleport puts the player there, standing still", async () => {
    const { g, send } = await start();
    run(g, 60);
    send({ type: "player.teleport", position: [0, 4.2, 21], yaw: 90 });
    expect(g.player.feet[2]).toBeCloseTo(21);
    expect(g.player.yaw).toBeCloseTo(90);
    g.stepFrame();
    expect(g.lastObservations!.player.velocity).toEqual([0, 0, 0]);
  });

  it("move places entities; animation plays a named animation on a thing", async () => {
    const { g, send } = await start();
    send({ type: "move", id: "star-1", position: [3, 2, 1], yaw: 0 });
    expect(g.node("star-1")!.position.asArray()).toEqual([3, 2, 1]);
    send({ type: "animation", id: "blob", name: "attack", loop: false });
    send({ type: "animation", id: "no-such-thing", name: "attack", loop: false });
  });

  it("the session's player animations reach the player model", async () => {
    const { g } = await start();
    run(g, 2);
    expect(g.player.animation).toBe("fall");
    run(g, 60);
    expect(g.player.animation).toBe("idle");
  });
});

describe("physics objects", () => {
  it("a spawned crate falls, lands on the ground and shows in observations", async () => {
    const { g, send } = await start();
    send({
      type: "physics.spawn",
      id: "crate",
      shape: "box",
      size: [1, 1, 1],
      position: [2, 3, 0],
      rotation: [0, 0, 0],
      mass: 5,
      material: "wood",
    });
    run(g, 90);
    const crate = g.lastObservations!.physics!.bodies.find((b) => b.id === "crate")!;
    expect(crate.position[1]).toBeCloseTo(0.5, 1);
    expect(Math.abs(crate.velocity[1])).toBeLessThan(0.1);
  });

  it("reports the crate hitting the level, and a push moves it", async () => {
    const { g, send } = await start();
    send({
      type: "physics.spawn",
      id: "crate",
      shape: "box",
      size: [1, 1, 1],
      position: [2, 2, 0],
      rotation: [0, 0, 0],
      mass: 5,
      material: "wood",
    });
    const contacts = [];
    for (let t = 0; t < 60; t++) {
      g.stepFrame();
      contacts.push(...(g.lastObservations!.physics?.contacts ?? []));
    }
    expect(contacts.some((c) => c.id === "crate" && c.with === "start")).toBe(true);
    const before = g.lastObservations!.physics!.bodies[0]!.position;
    send({ type: "physics.push", id: "crate", impulse: [0, 0, 20] });
    run(g, 20);
    const after = g.lastObservations!.physics!.bodies[0]!.position;
    expect(after[2] - before[2]).toBeGreaterThan(0.3);
  });

  it("walking into a crate pushes it and reports touching the player", async () => {
    const { g, send } = await start();
    run(g, 60);
    send({
      type: "physics.spawn",
      id: "crate",
      shape: "box",
      size: [1, 1, 1],
      position: [0, 0.5, 2],
      rotation: [0, 0, 0],
      mass: 10,
      material: "#ff8800",
    });
    const contacts = [];
    for (let t = 0; t < 60; t++) {
      g.stepFrame(makeInput({ stick: { x: 0, y: 1 } }));
      contacts.push(...(g.lastObservations!.physics?.contacts ?? []));
    }
    const withPlayer = contacts.filter((c) => c.withPlayer);
    expect(withPlayer.length).toBeGreaterThan(0);
    for (const c of withPlayer)
      expect(c).toEqual({ id: "crate", with: null, withPlayer: true, impulse: 0 });
    const crate = g.lastObservations!.physics!.bodies[0]!;
    expect(crate.position[2]).toBeGreaterThan(2.3);
  });

  it("remove takes a physics object away", async () => {
    const { g, send } = await start();
    send({
      type: "physics.spawn",
      id: "crate",
      shape: "cylinder",
      size: [1, 1, 1],
      position: [2, 2, 0],
      rotation: [0, 0, 0],
      mass: 5,
      material: "wood",
    });
    run(g, 2);
    send({ type: "remove", id: "crate" });
    run(g, 2);
    expect(g.lastObservations!.physics?.bodies ?? []).toEqual([]);
  });
});

describe("levels", () => {
  it("level.unload clears the level and its physics objects; level.load rebuilds it", async () => {
    const { g, send } = await start();
    run(g, 30);
    send({
      type: "physics.spawn",
      id: "crate",
      shape: "box",
      size: [1, 1, 1],
      position: [2, 2, 0],
      rotation: [0, 0, 0],
      mass: 5,
      material: "wood",
    });
    send({ type: "level.unload", id: MAIN_LEVEL });
    expect(g.levelId).toBeNull();
    expect(g.node("start")).toBeUndefined();
    run(g, 2);
    expect(g.lastObservations!.physics?.bodies ?? []).toEqual([]);

    send({ type: "level.load", id: MAIN_LEVEL });
    expect(g.levelId).toBe(MAIN_LEVEL);
    expect(g.node("start")).toBeDefined();
    expect(g.player.feet).toEqual(g.game.player.spawn);
    run(g, 60);
    expect(g.lastObservations!.player.grounded).toBe(true);
  });

  it("loading an unknown level changes nothing", async () => {
    const { g, send } = await start();
    send({ type: "level.load", id: "castle" });
    expect(g.levelId).toBe(MAIN_LEVEL);
  });
});

describe("named animations", () => {
  it("plays a model's own AnimationGroup when it has one with the name", async () => {
    const { g } = await start();
    const model = new TransformNode("m", g.scene);
    const started: string[] = [];
    const group = (name: string) => ({
      name,
      start: () => started.push(name),
      stop: () => {},
    });
    const a = animate(model, [group("walk"), group("jump")] as never);
    a.play("jump", false);
    expect(started).toEqual(["jump"]);
    expect(a.current).toBe("jump");
  });

  it("moves a placeholder for the generic names, ignores other names", async () => {
    const { g } = await start();
    const model = new TransformNode("m", g.scene);
    MeshBuilder.CreateBox("b", {}, g.scene).parent = model;
    const a = animate(model);
    a.play("jump", false);
    a.update(0.1);
    expect(model.scaling.y).toBeGreaterThan(1);
    a.play("dance", true);
    a.update(0.1);
    expect(model.scaling.asArray()).toEqual([1, 1, 1]);
    expect(model.position.y).toBe(0);
  });
});
