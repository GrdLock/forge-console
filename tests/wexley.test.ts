/**
 * Plays The Keeper of Wexley Hall (the horror reference game, games/wexley/) with the game's own
 * pilot, headless: each night to dawn with the assist, every scene against the safety boundary.
 */
import { resolve } from "node:path";
import {
  type Bundle,
  type GameUnderTest,
  NO_BUTTONS,
  type RuntimeContext,
  checkFrameScene3d,
  checkLevelScene3d,
  createHorrorRuntime,
  defineHorror,
  horror,
} from "@forge/game-lib";
import { vocabularyFor } from "@forge/game-lib/host";
import { buildBundle } from "@forge/game-lib/build";
import { beforeAll, describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";
import { ROOMS } from "../games/wexley/tools/building.ts";

let bundle: Bundle;
beforeAll(async () => {
  const r = await buildBundle(readGameFolder(resolve("games/wexley")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  bundle = r.bundle;
});

const ctxFor = (assist: boolean, seed = 1, extra: Record<string, unknown> = {}): RuntimeContext =>
  ({
    definition: defineHorror({ intro: "intro", ending: "ending" }),
    data: bundle.data,
    schemas: Object.fromEntries(
      Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
    ),
    textKeys: new Set(Object.keys(bundle.text)),
    save: null,
    seed,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
    ...extra,
  }) as RuntimeContext;

describe("The Keeper of Wexley Hall", () => {
  it.each([0, 1, 2, 3, 4, 5])(
    "the pilot keeps night %i to dawn with the assist, and every scene passes the check",
    (n) => {
      const vocab = vocabularyFor(bundle);
      const game: GameUnderTest = createHorrorRuntime(ctxFor(true)).test;
      const level = game.levels()[n]!;
      game.start(level, { seed: 3, assist: { invulnerable: true } });
      const faults = new Set<string>();
      let steps = 0;
      let lastTask = "";
      const log: string[] = [];
      while (game.status().outcome === "playing" && steps < 60 * 60 * 14) {
        game.step(game.pilot());
        steps++;
        const f = game.facts();
        if (f.task !== lastTask || steps % 1800 === 0) {
          lastTask = String(f.task);
          log.push(
            `${(steps / 60).toFixed(0)}s ${f.phase} task=${f.task} at ${f.floor}:${f.x},${f.z} hour ${f.hour}`,
          );
        }
        if (steps % 30 === 0) {
          const r = checkFrameScene3d(game.scene(), vocab);
          for (const x of r.faults) faults.add(x);
        }
      }
      const st = game.status();
      if (st.outcome !== "won") console.log(log.join("\n"));
      expect(st.outcome).toBe("won");
      expect([...faults]).toEqual([]);
      const depth = game.depth?.();
      console.log(level, log.join("\n"), JSON.stringify(depth?.measures));
    },
  );

  it("sends an interior level the page accepts", () => {
    const game = createHorrorRuntime(ctxFor(false));
    const out = game.step(NO_BUTTONS);
    const level = out.scenes.find((s) => s.type === "level3d");
    const r = checkLevelScene3d(level, vocabularyFor(bundle));
    expect(r.faults).toEqual([]);
    expect(r.scene?.interior?.floors.map((f) => f.w)).toEqual([48, 48, 48]);
  });

  it("dresses every room with furniture the check accepts, and refuses a piece of no kind", () => {
    const game = createHorrorRuntime(ctxFor(false));
    const level = game.step(NO_BUTTONS).scenes.find((s) => s.type === "level3d") as unknown as {
      interior: { furniture: { kind: string; floor: number; x: number; z: number }[] };
    };
    const furniture = level.interior.furniture;
    expect(furniture.length).toBeGreaterThan(100);
    // every room has some
    for (const room of ROOMS) {
      const [x, y, w, h] = room.rect;
      const inside = furniture.filter(
        (p) =>
          p.floor === (room.storey ?? 0) &&
          p.x >= x * 2 - 0.5 &&
          p.x <= (x + w) * 2 + 0.5 &&
          p.z >= y * 2 - 0.5 &&
          p.z <= (y + h) * 2 + 0.5,
      );
      expect(inside.length, room.id).toBeGreaterThanOrEqual(w * h >= 24 ? 5 : 2);
    }
    const vocab = vocabularyFor(bundle);
    const bad = structuredClone(level);
    bad.interior.furniture[0]!.kind = "sofa-bed";
    expect(checkLevelScene3d(bad, vocab).faults.length).toBeGreaterThan(0);
  });
});

describe("Wexley's doors", () => {
  it("a door shut on the keeper steps them out of the doorway, free to walk away", () => {
    const { NightSim, parseBuilding, DEFAULT_TUNING } = horror;
    const data = (p: string) => bundle.data[p] as never;
    const building = parseBuilding(data("data/building.json"));
    const sim = new NightSim({
      building,
      night: data("data/nights/1-inventory.json"),
      threats: data("data/threats.json"),
      tuning: DEFAULT_TUNING,
      seed: 1,
      puzzleSeed: 1,
      helper: false,
      gentle: false,
      invulnerable: true,
    });
    const i = building.doors.findIndex((d) => d.x === 10 && d.y === 6);
    expect(i).toBeGreaterThanOrEqual(0);
    const still = {
      move: 0,
      turn: 0,
      sneak: false,
      run: false,
      act: false,
      torch: false,
      back: false,
      up: false,
      down: false,
      left: false,
      right: false,
    };
    // let the night begin, then stand in the doorway
    for (let k = 0; k < 60; k++) sim.step(still as never);
    sim.f = 0;
    sim.x = 10.5 * 2;
    sim.z = 6.5 * 2 - 0.4;
    sim.yaw = 0;
    expect(sim.focus()).toEqual({ kind: "door", index: i });
    sim.step({ ...still, act: true } as never);
    for (let k = 0; k < 60; k++) sim.step(still as never);
    const at = { x: sim.x, z: sim.z };
    // the body is clear of the door's cell (20..22, 12..14)
    const nx = Math.max(20, Math.min(at.x, 22));
    const nz = Math.max(12, Math.min(at.z, 14));
    expect(Math.hypot(at.x - nx, at.z - nz)).toBeGreaterThan(0.3);
    for (let k = 0; k < 30; k++) sim.step({ ...still, move: -1 } as never);
    expect(Math.hypot(sim.x - at.x, sim.z - at.z)).toBeGreaterThan(0.3);
  });

  it("the keeper starts night 1 with the torch, and its button works at once", () => {
    const game = createHorrorRuntime(ctxFor(false)).test;
    game.start(game.levels()[0]!, { seed: 1, assist: { invulnerable: true } });
    for (let k = 0; k < 120; k++) game.step(NO_BUTTONS);
    game.step({ ...NO_BUTTONS, b: true });
    game.step(NO_BUTTONS);
    expect(game.facts().torch).toBe(true);
  });
});

describe("Wexley's guidance", () => {
  it("the compass points the way in the open, and Start opens the journal with the map", () => {
    const vocab = vocabularyFor(bundle);
    const rt = createHorrorRuntime(ctxFor(false));
    let frame: Record<string, unknown> | null = null;
    const press = (p: Partial<typeof NO_BUTTONS>, n = 1) => {
      for (let i = 0; i < n; i++) {
        const out = rt.step({ ...NO_BUTTONS, ...p });
        for (const sc of out.scenes)
          if ((sc as { type: string }).type === "frame3d") frame = sc as never;
      }
      rt.step(NO_BUTTONS);
    };
    // through the title, the story and the night's card, A at a time
    for (let i = 0; i < 40; i++) press({ a: true }, 1);
    // put the work order down and walk a few steps
    press({}, 120);
    press({ up: true }, 30);
    const room = () => (frame as { room?: { guide?: unknown; map?: unknown } } | null)?.room;
    expect(room()?.guide).toBeDefined();
    press({ start: true });
    expect(room()?.map).toMatchObject({ floor: 0 });
    expect((room()?.map as { seen: number[] }).seen.length).toBeGreaterThan(0);
    const checked = checkFrameScene3d(frame, vocab);
    expect(checked.faults).toEqual([]);
  });
});
