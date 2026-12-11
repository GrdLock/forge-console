import { type FrameResult, SAMPLES, TEMPLATES, makeInput } from "@forge/game-kit";
import { afterEach, describe, expect, it } from "vitest";
import { NO_SOUND } from "./audio.ts";
import type { RunningGame } from "./game.ts";
import { type MenuView, NO_HUD } from "./hud.ts";
import { run, startTestGame } from "./testing/harness.ts";

const all = { ...TEMPLATES, ...SAMPLES };
const events = (results: FrameResult[]) => results.flatMap((r) => r.events.map((e) => e.type));

let game: RunningGame | null = null;
async function start(json: unknown, options: Parameters<typeof startTestGame>[1] = {}) {
  game = await startTestGame(json, options);
  return game;
}
afterEach(() => {
  game?.dispose();
  game = null;
});

describe("every template and sample", () => {
  it.each(Object.keys(all))("%s builds and runs 10 seconds without errors", async (name) => {
    const g = await start(all[name]);
    const visible = g.game.level.filter((o) => !o.hidden).length;
    const built = g.game.level.filter((o) => g.node(o.id)?.isEnabled()).length;
    expect(built).toBe(visible);
    for (const e of g.game.entities) expect(g.node(e.id)).toBeDefined();
    const results = run(g, 600);
    expect(results.at(-1)!.outcome).toBe("running");
    expect(events(results)).not.toContain("player.fell");
    expect(g.lastObservations!.player.grounded).toBe(true);
  });
});

describe("player collision", () => {
  it("the platformer player falls and stands on the start platform", async () => {
    const g = await start(TEMPLATES["platformer-3d"]);
    run(g, 90);
    const obs = g.lastObservations!.player;
    expect(obs.grounded).toBe(true);
    expect(obs.position[1]).toBeCloseTo(0, 1);
    expect(obs.velocity[1]).toBe(0);
    expect(g.player.animation).toBe("idle");
  });

  it("the cat's lift carries the player up", async () => {
    const g = await start(SAMPLES["cat-cloud-jump"]);
    run(g, 2);
    const lift = g.node("lift")!;
    // The lift (0.5 m thick) starts at y 1 and rises to y 3.5 at 1.5 m/s.
    g.placePlayer([0, lift.getAbsolutePosition().y + 0.3, 14]);
    run(g, 10);
    expect(g.lastObservations!.player.grounded).toBe(true);
    const low = g.lastObservations!.player.position[1];
    run(g, 60);
    const high = g.lastObservations!.player.position[1];
    expect(high - low).toBeGreaterThan(1);
    expect(high).toBeCloseTo(lift.getAbsolutePosition().y + 0.25, 0);
    expect(g.lastObservations!.player.grounded).toBe(true);
  });

  it("the top-down player can't walk through a wall", async () => {
    const g = await start(TEMPLATES["topdown-adventure"]);
    run(g, 30);
    run(g, 60 * 8, () => makeInput({ stick: { x: -1, y: 0 } }));
    const x = g.lastObservations!.player.position[0];
    expect(x).toBeLessThan(-12);
    expect(x).toBeGreaterThan(-14.6); // the west wall's inner face is at -14.5
  });

  it("holding A drives the kart down the straight through the first checkpoint", async () => {
    const g = await start(TEMPLATES["kart-racer"]);
    const results = run(g, 150, () => makeInput({ a: true }));
    expect(g.session.snapshot().collected).toContain("boost-south");
    expect(g.lastObservations!.player.position[0]).toBeGreaterThan(15);
    expect(g.lastObservations!.player.position[2]).toBeCloseTo(-20);
    expect(events(results)).not.toContain("player.fell");
  });
});

describe("determinism", () => {
  it("the same inputs give the same observations", async () => {
    const play = async () => {
      const g = await startTestGame(TEMPLATES["platformer-3d"]);
      const trace = run(g, 180, (t) => makeInput({ stick: { x: 0, y: 1 }, a: t % 50 < 8 })).map(
        () => g.lastObservations,
      );
      g.dispose();
      return trace;
    };
    expect(await play()).toEqual(await play());
  });
});

describe("format 2: menus, save data and levels", () => {
  it("draws menus, hands save data to its owner, and starts a replay from the newest save", async () => {
    const menus: (string | null)[] = [];
    const saves: unknown[] = [];
    const hud = { ...NO_HUD, menu: (m: MenuView | null) => menus.push(m?.title ?? null) };
    const g = await start(SAMPLES["key-dungeon"], {
      hud,
      saved: { coins: 4, best: 120 },
      onSave: (data) => saves.push(data),
    });
    run(g, 2);
    expect(g.menu).toBe("title");
    expect(menus).toEqual(["Key Dungeon"]);
    run(g, 2, () => makeInput({ a: true }));
    expect(g.menu).toBeNull();
    expect(menus).toEqual(["Key Dungeon", null]);
    expect(g.session.snapshot().variables.coins).toBe(4);

    g.apply({ type: "save", data: { coins: 9, best: 300 } });
    expect(saves).toEqual([{ coins: 9, best: 300 }]);
    g.restart();
    expect(g.session.snapshot()).toMatchObject({ variables: { coins: 9 }, best: 300 });
  });

  it("switches levels: the new level's things, sky and music", async () => {
    const music: (string | undefined)[] = [];
    const g = await start(SAMPLES["key-dungeon"], {
      sound: { ...NO_SOUND, music: (m) => music.push(m) },
    });
    const before = g.scene.clearColor.toHexString();
    g.apply({ type: "level.load", id: "boss-room" });
    expect(g.levelId).toBe("boss-room");
    expect(g.node("boss")).toBeDefined();
    expect(g.node("door")).toBeUndefined();
    expect(g.scene.clearColor.toHexString()).not.toBe(before);
    expect(music).toEqual(["lib:forest-walk", "lib:forest-walk"]);
  });
});
