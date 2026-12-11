import { describe, expect, it } from "vitest";
import {
  DOG_RACE,
  NO_BUTTONS,
  TEXT,
  checkScene,
  createDogRaceGame,
  createRace,
  formatText,
  locate,
  playLevel,
  pointAt,
} from "./index.ts";

describe("dog race, played headless by the bot", () => {
  const game = createDogRaceGame();
  const report = playLevel(game, "meadow", { seed: 1 });

  it("finishes with no findings", () => {
    expect(report.findings).toEqual([]);
    expect(report.outcome).not.toBe("playing");
    expect(game.race.player.finishedAt).not.toBeNull();
  });

  it("the pilot gets on the podium", () => {
    expect(report.outcome).toBe("won");
  });

  it("every rival dog and the car finish, three laps each", () => {
    // Give the stragglers time to come in.
    for (let i = 0; i < 60 * 60 && game.race.racers.some((r) => r.finishedAt === null); i++) {
      game.race.step(1 / 60, { steer: 0, throttle: 0, brake: 0 });
    }
    for (const r of game.race.racers) {
      expect(r.finishedAt, r.id).not.toBeNull();
      expect(r.lap, r.id).toBe(DOG_RACE.laps);
    }
  });

  it("dogs collect bones and the car never does", () => {
    const dogs = game.race.racers.filter((r) => r.kind === "dog");
    expect(dogs.reduce((n, r) => n + r.bones, 0)).toBeGreaterThan(20);
    expect(game.race.racers.find((r) => r.kind === "car")!.bones).toBe(0);
  });

  it("reports what the request asked for", () => {
    expect(game.facts()).toMatchObject({
      "player.kind": "dog",
      "rivals.dog": 3,
      "rivals.car": 1,
      laps: 3,
    });
    expect(game.facts()["pickups.bone"]).toBeGreaterThan(10);
  });

  it("a step is cheap", () => {
    console.info(
      `dog race: ${report.frames} steps, mean ${report.stepMs.mean.toFixed(3)} ms, max ${report.stepMs.max.toFixed(2)} ms`,
    );
    expect(report.stepMs.mean).toBeLessThan(1);
  });
});

describe("race rules", () => {
  it("the same seed plays the same race", () => {
    const a = playLevel(createDogRaceGame(), "meadow", { seed: 7 });
    const b = playLevel(createDogRaceGame(), "meadow", { seed: 7 });
    expect(a.frames).toBe(b.frames);
    expect(a.seconds).toBe(b.seconds);
  });

  it("nobody moves during the countdown", () => {
    const race = createRace(DOG_RACE, 1);
    const start = race.player.pos;
    for (let i = 0; i < 60 * 2; i++) race.step(1 / 60, { steer: 0, throttle: 1, brake: 0 });
    expect(race.phase).toBe("countdown");
    expect(race.player.pos).toEqual(start);
  });

  it("running backwards over the line takes a lap away", () => {
    const race = createRace(DOG_RACE, 1);
    const p = race.player;
    // Stand just past the line, facing back the way the race comes.
    p.pos = pointAt(race.track, 2);
    p.s = locate(race.track, p.pos, 2).s;
    p.lap = 0;
    p.heading += Math.PI;
    for (let i = 0; i < 60 * 4; i++) race.step(1 / 60, { steer: 0, throttle: 1, brake: 0 });
    expect(p.lap).toBe(-1);
  });

  it("the race ends at the time limit and the player loses", () => {
    const game = createDogRaceGame({ ...DOG_RACE, timeLimit: 10 });
    game.start("meadow", { seed: 1 });
    for (let i = 0; i < 60 * 11; i++) game.step(NO_BUTTONS);
    expect(game.status().outcome).toBe("lost");
  });

  it("the bot calls a race nobody can finish a softlock", () => {
    const stuck = createDogRaceGame();
    const report = playLevel(
      {
        ...stuck,
        pilot: () => NO_BUTTONS,
        status: stuck.status,
        start: stuck.start,
        step: stuck.step,
      },
      "meadow",
      {
        stallSeconds: 5,
      },
    );
    expect(report.findings.join()).toMatch(/softlock/);
  });

  it("Start after the results begins a new race", () => {
    const game = createDogRaceGame({ ...DOG_RACE, timeLimit: 4 });
    game.start("meadow", { seed: 1 });
    for (let i = 0; i < 60 * 5; i++) game.step(NO_BUTTONS);
    expect(game.race.phase).toBe("done");
    game.step({ ...NO_BUTTONS, start: true });
    expect(game.race.phase).toBe("countdown");
  });
});

describe("the scene boundary (safety layer 4)", () => {
  const scene = createDogRaceGame().scene();

  it("a real scene passes untouched", () => {
    const checked = checkScene(scene, TEXT);
    expect(checked.faults).toEqual([]);
    expect(checked.scene.texts).toHaveLength(scene.texts.length);
  });

  it("drops and counts a raw string, an unknown key and a string argument", () => {
    const bad = {
      ...scene,
      texts: [
        ...scene.texts,
        { slot: "centre", key: "Hello from the game code" },
        { slot: "centre", key: "hud.nope" },
        { slot: "centre", key: "hud.bones", args: ["sneaky"] },
        { slot: "centre", key: "results.row", args: [1, { key: "not.a.key" }, 2] },
      ],
    };
    const checked = checkScene(bad, TEXT);
    expect(checked.faults).toHaveLength(4);
    expect(checked.scene.texts).toHaveLength(scene.texts.length);
  });

  it("drops a sprite with a look that isn't listed", () => {
    const checked = checkScene(
      {
        ...scene,
        sprites: [
          ...scene.sprites,
          { id: "x", look: "picture-from-anywhere", x: 0, y: 0, angle: 0, tint: 0 },
        ],
      },
      TEXT,
    );
    expect(checked.faults).toHaveLength(1);
    expect(checked.scene.sprites).toHaveLength(scene.sprites.length);
  });

  it("survives garbage", () => {
    expect(checkScene(null, TEXT).scene.sprites).toEqual([]);
    expect(checkScene("nonsense", TEXT).faults.length).toBeGreaterThan(0);
  });
});

describe("text", () => {
  it("fills numbers, names and times", () => {
    expect(formatText(TEXT, "hud.lap", [2, 3])).toBe("Lap 2 of 3");
    expect(formatText(TEXT, "results.row", [1, { key: "name.car" }, 75.25])).toBe(
      "1. Red Car  1:15.3",
    );
  });
});
