/**
 * The adventure world in detail: each puzzle part on a tiny area of its own, dialogue, quests
 * and the shop through the runtime, the camera, the save, determinism and the time a step takes.
 */
import { describe, expect, it } from "vitest";
import { type PadState, NO_BUTTONS } from "../core/input.ts";
import type { RuntimeContext } from "../core/runtime.ts";
import type { FrameScene } from "../scene/protocol.ts";
import { REQUIRED_UI } from "./area-check.ts";
import { loadCatalog } from "./catalog.ts";
import { fixtureContext } from "./fixture.ts";
import { type Progress, isOpened, newProgress } from "./logic.ts";
import { createAdventureRuntime } from "./runtime.ts";
import { type AdventureSave, cleanSave, progressFromSave, saveFromProgress } from "./save.ts";
import { type Sim, type SimHost, type SimInput, NO_INPUT, createSim } from "./sim.ts";
import { T } from "./tiles.ts";

// ---- building small games ------------------------------------------------------------------

type Files = Record<string, { schema: string; value: unknown }>;

const ITEMS = {
  can: { name: "item.can", desc: "item.desc", look: "can", kind: "grow" },
  fan: { name: "item.fan", desc: "item.desc", look: "fan", kind: "gust" },
  burr: { name: "item.burr", desc: "item.desc", look: "burr", kind: "line" },
  lamp: { name: "item.lamp", desc: "item.desc", look: "lamp", kind: "light" },
};
const ENEMIES = {
  blob: { look: "blob", hearts: 1, speed: 2, brain: "chase", sight: 12 },
  spitter: { look: "spitter", hearts: 2, speed: 1.5, brain: "shooter", sight: 12 },
  hop: { look: "hop", hearts: 2, speed: 2, brain: "hopper" },
  roam: { look: "roam", hearts: 2, speed: 2, brain: "wander" },
  bat: { look: "bat", hearts: 1, speed: 2.5, brain: "flyer", sight: 10 },
  shell: { look: "shell", hearts: 2, speed: 1.5, brain: "guard" },
  bull: { look: "bull", hearts: 2, speed: 2, brain: "charge", sight: 10 },
};

/** A world of one area called `a` (and whatever else is given). */
function oneArea(area: Record<string, unknown>, more: Files = {}): Files {
  return {
    "data/world.json": {
      schema: "adventure.world",
      value: { start: { area: "a", entry: "start" }, chapters: ["a"] },
    },
    "data/items.json": { schema: "adventure.items", value: ITEMS },
    "data/enemies.json": { schema: "adventure.enemies", value: ENEMIES },
    "data/areas/a.json": {
      schema: "adventure.area",
      value: { title: "area.a", kind: "dungeon", theme: "cellar", background: "dark", ...area },
    },
    ...more,
  };
}

function contextOf(
  files: Files,
  opts: { text?: readonly string[]; save?: unknown; seed?: number } = {},
): RuntimeContext {
  const data: Record<string, unknown> = {};
  const schemas: Record<string, string> = {};
  for (const [path, f] of Object.entries(files)) {
    data[path] = f.value;
    schemas[path] = f.schema;
  }
  const keys = [...REQUIRED_UI, ...(opts.text ?? [])];
  return {
    definition: { family: "adventure", hero: "tansy" },
    data,
    schemas,
    textKeys: new Set(keys),
    textLengths: Object.fromEntries(keys.map((k) => [k, 10])),
    save: opts.save ?? null,
    seed: opts.seed ?? 1,
    assist: { invulnerable: true },
    maxSaveBytes: 4096,
  };
}

interface Calls {
  talks: string[];
  banners: string[];
  waystones: number;
}

function makeSim(
  files: Files,
  opts: { items?: string[]; invulnerable?: boolean } = {},
): { sim: Sim; p: Progress; calls: Calls } {
  const cat = loadCatalog(contextOf(files));
  const p = newProgress();
  for (const it of opts.items ?? []) p.items.add(it);
  const calls: Calls = { talks: [], banners: [], waystones: 0 };
  const host: SimHost = {
    sound() {},
    effect() {},
    talk: (c) => void calls.talks.push(c),
    itemGet() {},
    got() {},
    areaChanged() {},
    story() {},
    shop() {},
    banner: (k) => void calls.banners.push(k),
    dizzy() {},
    bossDown() {},
    waystone: () => void calls.waystones++,
  };
  const sim = createSim({
    catalog: cat,
    progress: p,
    host,
    seed: 1,
    invulnerable: opts.invulnerable ?? true,
    helper: false,
  });
  return { sim, p, calls };
}

const run = (sim: Sim, input: Partial<SimInput>, n = 1): void => {
  for (let i = 0; i < n; i++) sim.step({ ...NO_INPUT, ...input });
};

/** Walks to a tile's centre, first along x and then along y. */
function walkTo(sim: Sim, x: number, y: number, each?: () => void, max = 900): void {
  const tx = x + 0.5;
  const ty = y + 0.5;
  for (let i = 0; i < max; i++) {
    const dx = Math.abs(tx - sim.hero.x) > 0.1 ? Math.sign(tx - sim.hero.x) : 0;
    const dy = dx === 0 && Math.abs(ty - sim.hero.y) > 0.1 ? Math.sign(ty - sim.hero.y) : 0;
    if (!dx && !dy) return;
    sim.step({ ...NO_INPUT, dx, dy });
    each?.();
  }
}

const FACE: Record<"n" | "e" | "s" | "w", [number, number]> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
};
/** Turns to a side (one step of walking), swings the stick, and waits for the swing to end. */
function swing(sim: Sim, face: keyof typeof FACE, wait = 40): void {
  const [dx, dy] = FACE[face];
  run(sim, { dx, dy });
  run(sim, { a: true });
  run(sim, {}, wait);
}
const tile = (sim: Sim, x: number, y: number): number => sim.tileAt(x + 0.5, y + 0.5);
const partIdx = (sim: Sim, id: string): number => {
  const part = sim.area.partById.get(id);
  if (!part) throw new Error(`no part ${id}`);
  return part.idx;
};

// ---- the puzzle parts ----------------------------------------------------------------------

describe("the puzzle parts", () => {
  it("a plate opens its gate when the hero steps on it, and the gate stays open after", () => {
    const { sim, p } = makeSim(
      oneArea({
        rows: ["##########", "#........#", "#.P....G.#", "#........#", "##########"],
        legend: {
          P: { part: { kind: "plate", id: "p", opens: ["g"] } },
          G: { part: { kind: "gate", id: "g", w: 1, h: 1, style: "door" } },
        },
        entries: { start: [1, 2, "e"] },
      }),
    );
    expect(tile(sim, 7, 2)).toBe(T.DOOR);
    walkTo(sim, 2, 2);
    expect(tile(sim, 7, 2)).toBe(T.OPEN);
    expect(isOpened(p, "a", partIdx(sim, "p"))).toBe(true);
    // a plate is pressed once for good: stepping off does not shut the gate
    walkTo(sim, 4, 3);
    run(sim, {}, 120);
    expect(tile(sim, 7, 2)).toBe(T.OPEN);
  });

  it("a heavy plate ignores the hero and opens only under a block", () => {
    const { sim, p } = makeSim(
      oneArea({
        rows: ["#########", "#.......#", "#..KP.G.#", "#.......#", "#########"],
        legend: {
          K: { part: { kind: "block" } },
          P: { part: { kind: "plate", id: "hp", heavy: true, opens: ["g"] } },
          G: { part: { kind: "gate", id: "g", w: 1, h: 1, style: "door" } },
        },
        entries: { start: [4, 2, "w"] },
      }),
    );
    // standing right on it
    run(sim, {}, 60);
    expect(Math.floor(sim.hero.x)).toBe(4);
    expect(tile(sim, 6, 2)).toBe(T.DOOR);
    // round the block, then push it onto the plate
    walkTo(sim, 4, 3);
    walkTo(sim, 2, 3);
    walkTo(sim, 2, 2);
    for (let i = 0; i < 300 && !isOpened(p, "a", partIdx(sim, "hp")); i++) run(sim, { dx: 1 });
    expect(sim.blocks[0]).toMatchObject({ x: 4, y: 2 });
    expect(tile(sim, 6, 2)).toBe(T.OPEN);
  });

  it("a pushed block slides one tile a push and stops at a wall", () => {
    const { sim } = makeSim(
      oneArea({
        rows: ["#######", "#.....#", "#..K..#", "#.....#", "#######"],
        legend: { K: { part: { kind: "block" } } },
        entries: { start: [1, 2, "e"] },
      }),
    );
    const b = sim.blocks[0]!;
    for (let i = 0; i < 200 && b.x === 3; i++) run(sim, { dx: 1 });
    expect(b).toMatchObject({ x: 4, y: 2 });
    // let go: it does not keep going on its own
    run(sim, {}, 30);
    expect(b.x).toBe(4);
    // keep pushing: it moves once more and then the wall stops it
    run(sim, { dx: 1 }, 400);
    expect(b).toMatchObject({ x: 5, y: 2 });
    expect(tile(sim, 6, 2)).toBe(T.WALL);
  });

  const twoRooms = oneArea({
    rows: [
      "####################",
      "#........#.........#",
      "#..K.....#.........#",
      "#..................#",
      "#........#.........#",
      "#........#.........#",
      "####################",
    ],
    rooms: [
      { x: 0, y: 0, w: 10, h: 7 },
      { x: 10, y: 0, w: 10, h: 7 },
    ],
    legend: { K: { part: { kind: "block" } } },
    entries: { start: [1, 2, "e"] },
  });
  const pushOnce = (sim: Sim): void => {
    const b = sim.blocks[0]!;
    for (let i = 0; i < 200 && b.x === 3; i++) run(sim, { dx: 1 });
    expect(b.x).toBe(4);
  };

  // session 13's plan says a block puzzle's room puts its blocks back when the hero leaves it,
  // but sim.ts only places blocks in loadArea, so a block stays where it was pushed
  it("a pushed block is back at its start when the hero leaves the room and comes back", () => {
    const { sim } = makeSim(twoRooms);
    pushOnce(sim);
    walkTo(sim, 2, 3);
    walkTo(sim, 14, 3);
    expect(sim.room?.index).toBe(1);
    run(sim, {}, 40);
    walkTo(sim, 2, 3);
    run(sim, {}, 40);
    expect(sim.room?.index).toBe(0);
    expect(sim.blocks[0]).toMatchObject({ x: 3, y: 2 });
  });

  it("a pushed block is back at its start when the area is entered again", () => {
    const { sim } = makeSim(twoRooms);
    pushOnce(sim);
    sim.go("a", "start");
    run(sim, {}, 40);
    expect(sim.pending).toBeNull();
    expect(sim.blocks[0]).toMatchObject({ x: 3, y: 2 });
  });

  const switchArea = (seconds?: number) =>
    oneArea({
      rows: ["########", "#......#", "#.S..G.#", "#......#", "########"],
      legend: {
        S: {
          part: { kind: "switch", id: "s", opens: ["g"], ...(seconds ? { seconds } : {}) },
        },
        G: { part: { kind: "gate", id: "g", w: 1, h: 1, style: "door" } },
      },
      entries: { start: [1, 2, "e"] },
    });

  it("a switch hit with the stick opens its gate for good (hitting it again does not shut it)", () => {
    const { sim, p } = makeSim(switchArea());
    expect(tile(sim, 5, 2)).toBe(T.DOOR);
    swing(sim, "e");
    expect(tile(sim, 5, 2)).toBe(T.OPEN);
    expect(isOpened(p, "a", partIdx(sim, "s"))).toBe(true);
    swing(sim, "e");
    swing(sim, "e");
    expect(tile(sim, 5, 2)).toBe(T.OPEN);
  });

  it("a timed switch opens its gate and shuts it again when the time runs out", () => {
    const { sim, p } = makeSim(switchArea(2));
    swing(sim, "e", 10);
    expect(tile(sim, 5, 2)).toBe(T.OPEN);
    run(sim, {}, 60);
    expect(tile(sim, 5, 2)).toBe(T.OPEN);
    run(sim, {}, 80);
    expect(tile(sim, 5, 2)).toBe(T.DOOR);
    expect(isOpened(p, "a", partIdx(sim, "s"))).toBe(false);
    // and it can be hit again for another go
    swing(sim, "e", 10);
    expect(tile(sim, 5, 2)).toBe(T.OPEN);
  });

  it("a crystal hit with the stick swaps the raised and lowered pegs, and back", () => {
    const { sim } = makeSim(
      oneArea({
        rows: ["########", "#......#", "#.C.[].#", "#......#", "########"],
        legend: { C: { part: { kind: "crystal" } } },
        entries: { start: [1, 2, "e"] },
      }),
    );
    expect(tile(sim, 4, 2)).toBe(T.PEG_A_UP);
    expect(tile(sim, 5, 2)).toBe(T.PEG_A_DOWN);
    swing(sim, "e");
    expect(sim.crystal).toBe(1);
    expect(tile(sim, 4, 2)).toBe(T.PEG_A_DOWN);
    expect(tile(sim, 5, 2)).toBe(T.PEG_A_UP);
    swing(sim, "e");
    expect(sim.crystal).toBe(0);
    expect(tile(sim, 4, 2)).toBe(T.PEG_A_UP);
    expect(tile(sim, 5, 2)).toBe(T.PEG_A_DOWN);
  });

  const bells = () =>
    makeSim(
      oneArea({
        rows: ["##########", "#........#", "#........#", "#........#", "##########"],
        parts: [
          {
            kind: "sequence",
            id: "seq",
            x: 0,
            y: 0,
            bells: [
              [2, 1],
              [4, 1],
              [6, 1],
            ],
            order: [1, 0, 2],
            opens: ["g"],
          },
          { kind: "gate", id: "g", x: 8, y: 3, w: 1, h: 1, style: "door" },
        ],
        entries: { start: [2, 2, "n"] },
      }),
    );
  const ring = (sim: Sim, bell: number): void => {
    walkTo(sim, 2 + bell * 2, 2);
    swing(sim, "n");
  };

  it("sequence bells rung in the right order open the gate", () => {
    const { sim, p } = bells();
    ring(sim, 1);
    ring(sim, 0);
    expect(tile(sim, 8, 3)).toBe(T.DOOR);
    ring(sim, 2);
    expect(tile(sim, 8, 3)).toBe(T.OPEN);
    expect(isOpened(p, "a", partIdx(sim, "seq"))).toBe(true);
  });

  it("a wrong bell starts the sequence over", () => {
    const { sim } = bells();
    const seq = sim.runParts[partIdx(sim, "seq")]!;
    ring(sim, 1);
    expect(seq.n).toBe(1);
    ring(sim, 2);
    expect(seq.n).toBe(0);
    ring(sim, 0);
    expect(seq.n).toBe(0);
    expect(tile(sim, 8, 3)).toBe(T.DOOR);
    // a wrong bell that is also the first one counts as a new start
    ring(sim, 1);
    ring(sim, 1);
    expect(seq.n).toBe(1);
    ring(sim, 0);
    ring(sim, 2);
    expect(tile(sim, 8, 3)).toBe(T.OPEN);
  });

  const pinwheel = (items: string[]) =>
    makeSim(
      oneArea({
        rows: ["##########", "#........#", "#.....W..#", "#........#", "#.....G..#", "##########"],
        legend: {
          W: { part: { kind: "pinwheel", id: "w", opens: ["g"] } },
          G: { part: { kind: "gate", id: "g", w: 1, h: 1, style: "door" } },
        },
        entries: { start: [2, 2, "e"] },
      }),
      { items },
    );

  it("a pinwheel turns for the gust and opens its gate; the stick and an empty X do nothing", () => {
    const none = pinwheel([]);
    run(none.sim, { x: true });
    run(none.sim, {}, 30);
    swing(none.sim, "e");
    expect(tile(none.sim, 6, 4)).toBe(T.DOOR);

    const { sim, p } = pinwheel(["fan"]);
    expect(sim.tool).toBe("fan");
    run(sim, { x: true });
    run(sim, {}, 30);
    expect(tile(sim, 6, 4)).toBe(T.OPEN);
    expect(isOpened(p, "a", partIdx(sim, "w"))).toBe(true);
  });

  const sprout = (items: string[]) =>
    makeSim(
      oneArea({
        rows: ["##########", "#........#", "#.Sooo...#", "#........#", "##########"],
        legend: { S: { part: { kind: "sprout", id: "sp", dir: "e", len: 3 } } },
        entries: { start: [1, 2, "e"] },
      }),
      { items },
    );

  it("a sprout watered with the can grows a bridge over the pits", () => {
    const dry = sprout([]);
    run(dry.sim, { x: true });
    run(dry.sim, {}, 30);
    expect(tile(dry.sim, 4, 2)).toBe(T.PIT);

    const { sim } = sprout(["can"]);
    for (const x of [3, 4, 5]) expect(tile(sim, x, 2)).toBe(T.PIT);
    run(sim, { x: true });
    run(sim, {}, 30);
    for (const x of [3, 4, 5]) expect(tile(sim, x, 2)).toBe(T.BRIDGE);
    // and the hero can walk across
    walkTo(sim, 7, 2);
    expect(Math.floor(sim.hero.x)).toBe(7);
    expect(sim.hero.mode).toBe("walk");
  });

  const post = (items: string[]) =>
    makeSim(
      oneArea({
        rows: ["##########", "#........#", "#..ooo.P.#", "#........#", "##########"],
        legend: { P: { part: { kind: "post" } } },
        entries: { start: [2, 2, "e"] },
      }),
      { items },
    );

  it("the burr pulls the hero over the pits to a post, landing next to it", () => {
    const { sim } = post(["burr"]);
    run(sim, { x: true });
    const modes = new Set<string>();
    for (let i = 0; i < 60; i++) {
      run(sim, {});
      modes.add(sim.hero.mode);
    }
    expect(modes.has("pulled")).toBe(true);
    expect(modes.has("fall")).toBe(false);
    expect(sim.hero.x).toBeCloseTo(6.5, 5);
    expect(sim.hero.y).toBeCloseTo(2.5, 5);
    expect(sim.hero.mode).toBe("walk");

    const none = post([]);
    run(none.sim, { x: true });
    run(none.sim, {}, 60);
    expect(Math.floor(none.sim.hero.x)).toBe(2);
  });

  it("a waystone becomes the place to wake up, and says so once", () => {
    const { sim, calls } = makeSim(
      oneArea({
        rows: ["##########", "#........#", "#...Y....#", "#........#", "##########"],
        legend: { Y: { part: { kind: "waystone" } } },
        entries: { start: [1, 2, "e"] },
      }),
    );
    expect(sim.respawn).toEqual({ area: "a", x: 1, y: 2 });
    walkTo(sim, 4, 2);
    expect(sim.respawn).toEqual({ area: "a", x: 4, y: 2 });
    expect(calls.waystones).toBe(1);
    walkTo(sim, 7, 2);
    walkTo(sim, 4, 2);
    expect(calls.waystones).toBe(1);
  });

  it("a challenge room shuts behind the hero and opens when all its enemies are beaten", () => {
    const { sim, p } = makeSim(
      oneArea({
        rows: [
          "##############",
          "#............#",
          "#............#",
          "#............#",
          "#............#",
          "#............#",
          "#............#",
          "#............#",
          "##############",
        ],
        parts: [
          { kind: "gate", id: "arch", x: 4, y: 1, w: 1, h: 7, style: "shutter" },
          { kind: "gate", id: "g", x: 13, y: 4, w: 1, h: 1, style: "door" },
          {
            kind: "challenge",
            id: "ch",
            x: 5,
            y: 1,
            w: 8,
            h: 7,
            enemies: [
              { enemy: "blob", x: 10, y: 2 },
              { enemy: "blob", x: 10, y: 6 },
            ],
            opens: ["g"],
            give: [{ berries: 3 }],
          },
        ],
        entries: { start: [2, 4, "e"] },
      }),
    );
    expect(tile(sim, 4, 4)).toBe(T.OPEN);
    expect(sim.enemies.length).toBe(0);
    walkTo(sim, 7, 4);
    const idx = partIdx(sim, "ch");
    expect(sim.challengeActive).toBe(idx);
    expect(tile(sim, 4, 4)).toBe(T.SHUTTER);
    expect(sim.enemies.filter((e) => e.challenge === idx).length).toBe(2);
    expect(tile(sim, 13, 4)).toBe(T.DOOR);

    for (let i = 0; i < 3600 && sim.challengeActive >= 0; i++) {
      const live = sim.enemies.filter((e) => e.state !== "dead");
      const e = live.sort(
        (a, b) =>
          Math.hypot(a.x - sim.hero.x, a.y - sim.hero.y) -
          Math.hypot(b.x - sim.hero.x, b.y - sim.hero.y),
      )[0];
      if (!e) {
        run(sim, {});
        continue;
      }
      const ddx = e.x - sim.hero.x;
      const ddy = e.y - sim.hero.y;
      const along = Math.abs(ddx) > Math.abs(ddy);
      const near = Math.hypot(ddx, ddy) < 1.3;
      run(sim, {
        dx: along ? Math.sign(ddx) : 0,
        dy: along ? 0 : Math.sign(ddy),
        a: near && i % 12 === 0,
      });
    }
    expect(sim.challengeActive).toBe(-1);
    expect(isOpened(p, "a", idx)).toBe(true);
    expect(tile(sim, 4, 4)).toBe(T.OPEN);
    expect(tile(sim, 13, 4)).toBe(T.OPEN);
    expect(p.berries).toBeGreaterThanOrEqual(3);
  });
});

// ---- the runtime: dialogue, quests, the shop -----------------------------------------------

const TOWN_TEXT = [
  "area.a",
  "item.can",
  "item.fan",
  "item.burr",
  "item.lamp",
  "item.desc",
  "npc.elder",
  "npc.keeper",
  "d.first",
  "d.secret",
  "d.take",
  "d.leave",
  "d.thanks",
  "d.bye",
  "d.secret-reply",
  "d.again",
  "d.shop",
  "q.chores",
  "q.can",
  "q.met",
  "shop.store",
  "s.red",
  "s.crown",
  "s.petal",
];

const TOWN: Files = oneArea(
  {
    kind: "overworld",
    rows: [
      "############",
      "#..........#",
      "#..........#",
      "#.....E....#",
      "#..........#",
      "#.....K....#",
      "#..........#",
      "############",
    ],
    legend: { E: { npc: "elder" }, K: { npc: "keeper" } },
    entries: { start: [5, 3, "e"], shop: [5, 5, "e"] },
  },
  {
    "data/npcs.json": {
      schema: "adventure.npcs",
      value: {
        elder: {
          look: "elder",
          name: "npc.elder",
          talk: [{ if: { flag: "met" }, start: "again" }, { start: "first" }],
        },
        keeper: { look: "keeper", name: "npc.keeper", talk: [{ start: "shopping" }] },
      },
    },
    "data/dialogue.json": {
      schema: "adventure.dialogue",
      value: {
        first: {
          start: "a",
          nodes: {
            a: {
              speaker: "elder",
              say: "d.first",
              do: [{ set: "met" }, { quest: "chores" }],
              choices: [
                { text: "d.secret", if: { has: "lamp" }, go: "s" },
                { text: "d.take", go: "b", do: [{ give: "can" }] },
                { text: "d.leave" },
              ],
            },
            b: { speaker: "elder", say: "d.thanks", next: "c" },
            c: { speaker: "elder", say: "d.bye" },
            s: { speaker: "elder", say: "d.secret-reply" },
          },
        },
        again: { start: "x", nodes: { x: { speaker: "elder", say: "d.again" } } },
        shopping: {
          start: "x",
          nodes: { x: { speaker: "keeper", say: "d.shop", do: [{ shop: "store" }] } },
        },
      },
    },
    "data/quests.json": {
      schema: "adventure.quests",
      value: {
        chores: {
          title: "q.chores",
          steps: [
            { text: "q.can", done: { has: "can" } },
            { text: "q.met", done: { flag: "met" } },
          ],
          reward: [{ berries: 5 }],
        },
      },
    },
    "data/shop.json": {
      schema: "adventure.shop",
      value: {
        store: {
          keeper: "keeper",
          name: "shop.store",
          items: [
            { id: "red", kind: "scarf", price: 5, name: "s.red" },
            { id: "crown", kind: "hat", price: 50, name: "s.crown" },
            { id: "petal-a", kind: "petal", price: 3, name: "s.petal" },
          ],
        },
      },
    },
  },
);

/** A runtime played like a player: from the title, with presses and releases. */
function player(files: Files, save: unknown = null) {
  const game = createAdventureRuntime(contextOf(files, { text: TOWN_TEXT, save }));
  let frame: FrameScene | null = null;
  let lastSave: AdventureSave | null = null;
  const step = (pad: Partial<PadState> = {}): void => {
    const out = game.step({ ...NO_BUTTONS, ...pad });
    const last = out.scenes[out.scenes.length - 1];
    if (last && last.type === "frame") frame = last as FrameScene;
    if (out.save) lastSave = structuredClone(out.save as AdventureSave);
  };
  const press = (b: keyof PadState): void => {
    step({ [b]: true });
    step();
  };
  const idle = (n: number): void => {
    for (let i = 0; i < n; i++) step();
  };
  step();
  // the title's first item: New game when nothing is saved, Continue when something is
  press("a");
  return {
    game,
    step,
    press,
    idle,
    keys: (): string[] => (frame ? frame.texts.map((t) => t.key) : []),
    facts: () => game.test.facts(),
    save: () => lastSave,
  };
}

describe("dialogue", () => {
  it("talking starts the first talk whose condition holds, shows only the choices that hold, and runs a choice", () => {
    const g = player(TOWN);
    expect(g.facts().screen).toBe("play");
    g.press("a");
    expect(g.facts().screen).toBe("talk");
    expect(g.keys()).toContain("d.first");
    // the line types in; A finishes it, and then the choices show
    g.press("a");
    expect(g.keys()).toContain("d.take");
    expect(g.keys()).toContain("d.leave");
    expect(g.keys()).not.toContain("d.secret");
    // choosing "take" gives the can and goes to its node
    g.press("a");
    expect(g.facts().items).toBe(1);
    expect(g.keys()).toContain("d.thanks");
    // a node with no choices: A finishes the line, then A goes on to the next node
    g.press("a");
    g.press("a");
    expect(g.keys()).toContain("d.bye");
    // B goes on as well, and the last node ends the conversation
    g.press("b");
    g.press("b");
    expect(g.facts().screen).toBe("play");

    // the node's own effect set "met", so the elder now starts the other talk
    g.idle(120);
    g.press("a");
    expect(g.facts().screen).toBe("talk");
    expect(g.keys()).toContain("d.again");
    expect(g.keys()).not.toContain("d.first");
    g.press("a");
    g.press("a");
    expect(g.facts().screen).toBe("play");
  });

  it("a choice with a condition shows once the condition holds, and leads to its node", () => {
    const g = player(TOWN, { vis: ["a"], items: ["lamp"], area: "a", entry: "start" });
    expect(g.facts().screen).toBe("play");
    g.press("a");
    g.press("a");
    expect(g.keys()).toContain("d.secret");
    // the secret choice is first
    g.press("a");
    expect(g.keys()).toContain("d.secret-reply");
  });

  it("the held tool's hint is not drawn under the talk panel", () => {
    const g = player(TOWN, { vis: ["a"], items: ["lamp"], area: "a", entry: "start" });
    expect(g.keys()).toContain("ui.tool-hint");
    g.press("a");
    expect(g.facts().screen).toBe("talk");
    expect(g.keys()).not.toContain("ui.tool-hint");
  });

  it("moving the cursor picks another choice, and a choice with no node ends the talk", () => {
    const g = player(TOWN);
    g.press("a");
    g.press("a");
    g.press("down");
    g.press("a");
    expect(g.facts().screen).toBe("play");
    expect(g.facts().items).toBe(0);
  });
});

describe("quests", () => {
  it("an effect opens a quest, which stays open until every step holds", () => {
    const g = player(TOWN);
    g.press("a");
    g.press("a");
    g.press("down");
    g.press("a");
    g.idle(30);
    // met, but no can
    expect(g.save()?.q).toEqual({ chores: 1 });
    expect(g.facts().berries).toBe(0);
  });

  it("when every step holds the quest is done and its reward is given once", () => {
    const g = player(TOWN);
    g.press("a");
    g.press("a");
    g.press("a");
    // through the rest of the talk
    for (let i = 0; i < 6 && g.facts().screen === "talk"; i++) g.press("a");
    g.idle(10);
    expect(g.save()?.q).toEqual({ chores: 2 });
    expect(g.facts().berries).toBe(5);
    g.idle(300);
    expect(g.facts().berries).toBe(5);
    expect(g.save()?.berries).toBe(5);
  });
});

describe("the shop", () => {
  const openShop = (berries: number) => {
    const g = player(TOWN, { vis: ["a"], berries, area: "a", entry: "shop" });
    g.press("a");
    for (let i = 0; i < 6 && g.facts().screen === "talk"; i++) g.press("a");
    g.idle(2);
    expect(g.facts().screen).toBe("shop");
    expect(g.keys()).toContain("shop.store");
    return g;
  };

  it("buys with enough berries, refuses without, sells petals, and B leaves", () => {
    const g = openShop(12);
    // the scarf: 5 berries, then owned and worn
    g.press("a");
    expect(g.facts().berries).toBe(7);
    expect(g.save()?.own).toEqual(["red"]);
    expect(g.save()?.col).toBe("red");
    // buying it again costs nothing
    g.press("a");
    expect(g.facts().berries).toBe(7);
    // the hat costs 50: nothing happens
    g.press("down");
    g.press("a");
    expect(g.facts().berries).toBe(7);
    expect(g.save()?.own).toEqual(["red"]);
    expect(g.save()?.hat).toBe("");
    // a petal raises petals and can be bought again
    g.press("down");
    g.press("a");
    expect(g.facts().berries).toBe(4);
    expect(g.facts().petals).toBe(1);
    g.press("a");
    expect(g.facts().berries).toBe(1);
    expect(g.facts().petals).toBe(2);
    g.press("a");
    expect(g.facts().berries).toBe(1);
    expect(g.facts().petals).toBe(2);
    expect(g.facts().screen).toBe("shop");
    g.press("b");
    expect(g.facts().screen).toBe("play");
  });

  it("the Back item leaves too", () => {
    const g = openShop(0);
    g.press("up");
    g.press("a");
    expect(g.facts().screen).toBe("play");
    expect(g.facts().berries).toBe(0);
  });
});

// ---- the camera ----------------------------------------------------------------------------

/** Where the camera shows something outside the area (an empty list when it never does). */
function cameraWatch(sim: Sim): { check: () => void; faults: string[] } {
  const faults: string[] = [];
  const zoom = sim.catalog.tuning.zoom;
  const vw = 32 / zoom;
  const vh = 18 / zoom;
  const axis = (c: number, size: number, view: number): boolean =>
    size >= view
      ? c >= -1e-6 && c <= size - view + 1e-6
      : // smaller than the view: the whole area is in sight
        c <= 1e-6 && c + view >= size - 1e-6;
  return {
    faults,
    check() {
      const { x, y } = sim.cam;
      const a = sim.area;
      if (!axis(x, a.width, vw) || !axis(y, a.height, vh))
        if (faults.length < 5)
          faults.push(
            `${a.id} ${String(a.width)}x${String(a.height)}: cam ${x.toFixed(2)},${y.toFixed(2)} hero ${sim.hero.x.toFixed(1)},${sim.hero.y.toFixed(1)}`,
          );
    },
  };
}

/** Walks round the inside edge of every room of the area the sim is in. */
function walkRooms(sim: Sim, check: () => void): void {
  const id = sim.area.id;
  for (const r of sim.area.rooms) {
    const x0 = r.x + 1;
    const y0 = r.y + 1;
    const x1 = Math.min(r.x + r.w, sim.area.width) - 2;
    const y1 = Math.min(r.y + r.h, sim.area.height) - 2;
    sim.loadArea(id, `@${String(x0)},${String(y0)}`);
    check();
    for (const [x, y] of [
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ] as const)
      walkTo(sim, x, y, check, 400);
  }
}

describe("the camera", () => {
  it("never shows outside the fixture's areas while the hero walks round every room", () => {
    const f = fixtureContext();
    const files: Files = {};
    for (const [path, value] of Object.entries(f.data))
      files[path] = { schema: f.schemas[path]!, value };
    const { sim } = makeSim(files);
    const w = cameraWatch(sim);
    for (const area of ["yard", "cellar"]) {
      sim.loadArea(area, Object.keys(sim.catalog.areas.get(area)!.data.entries)[0]!);
      walkRooms(sim, w.check);
    }
    expect(w.faults).toEqual([]);
  });

  it("follows the hero along a room wider than the view without showing past its ends", () => {
    const row = `#${".".repeat(58)}#`;
    const { sim } = makeSim(
      oneArea({
        rows: ["#".repeat(60), row, row, row, row, row, row, row, row, row, "#".repeat(60)],
        rooms: [{ x: 0, y: 0, w: 60, h: 11 }],
        entries: { start: [1, 5, "e"] },
      }),
    );
    const w = cameraWatch(sim);
    walkTo(sim, 58, 5, w.check);
    run(sim, {}, 60);
    w.check();
    expect(sim.cam.x).toBeGreaterThan(30);
    walkTo(sim, 1, 5, w.check);
    walkRooms(sim, w.check);
    expect(w.faults).toEqual([]);
  });

  it("keeps a small area (smaller than the view) all in sight", () => {
    const { sim } = makeSim(
      oneArea({
        rows: ["############", "#..........#", "#..........#", "#..........#", "############"],
        entries: { start: [1, 1, "e"] },
      }),
    );
    const w = cameraWatch(sim);
    walkRooms(sim, w.check);
    expect(w.faults).toEqual([]);
  });

  // parse.ts cuts default rooms on a 20x11 grid without clipping the last one to the area, and
  // camTarget (sim.ts) places a room no wider than the view at its own x: in an area 30 wide the
  // second room is 20..40, so the camera shows 10 tiles past the area's right edge
  it("never shows outside an area whose width is not a whole number of rooms", () => {
    const row = `#${".".repeat(28)}#`;
    const { sim } = makeSim(
      oneArea({
        rows: ["#".repeat(30), row, row, row, row, row, row, row, row, row, "#".repeat(30)],
        entries: { start: [1, 5, "e"] },
      }),
    );
    const w = cameraWatch(sim);
    walkRooms(sim, w.check);
    expect(w.faults).toEqual([]);
  });
});

// ---- the save ------------------------------------------------------------------------------

describe("the save", () => {
  it("keeps items, keys, flags, counters, berries, petals, opened, seen, bosses and quests through JSON", () => {
    const p = newProgress();
    p.items.add("can").add("fan");
    p.keys = { yard: 2 };
    p.flags.add("met").add("done");
    p.counters = { bells: 3 };
    p.berries = 1234;
    p.petals = 7;
    p.corners = 4;
    p.opened = { yard: new Set([0, 1, 29, 30, 59, 61]), cellar: new Set([3]) };
    p.seen = { yard: new Set([0, 1]), cellar: new Set([0]) };
    p.bosses.add("bramble");
    p.visited.add("yard").add("cellar");
    p.quests = { chores: 1, lost: 2 };
    const save = cleanSave(null, "yard", "start");
    saveFromProgress(save, p);
    const back = progressFromSave(cleanSave(JSON.parse(JSON.stringify(save)), "yard", "start"));
    expect(back).toEqual(p);
  });

  const damaged: [string, unknown][] = [
    ["a string", "garbage"],
    ["a number", 42],
    ["null", null],
    ["an array", [1, 2, 3]],
    [
      "wrong types",
      { items: "can", flags: 7, berries: "lots", op: "x", q: [1], area: 5, vis: "yard" },
    ],
    [
      "huge numbers",
      {
        vis: ["yard"],
        berries: 1e12,
        petals: 1e9,
        hp: 1e9,
        keys: { yard: 1e9 },
        op: { yard: [2 ** 40, -1, 1.5] },
        q: { a: 99 },
      },
    ],
    ["an unknown area", { vis: ["yard"], area: "nowhere", entry: "start" }],
    ["bad ids", { vis: ["Yard!", "yard"], items: ["../x", "can"], area: "../../etc" }],
  ];
  for (const [name, raw] of damaged)
    it(`starts at the world's start from a damaged save (${name})`, () => {
      const g = createAdventureRuntime({ ...fixtureContext(), ...baseCtx(), save: raw });
      expect(() => {
        g.step(NO_BUTTONS);
        g.step({ ...NO_BUTTONS, a: true });
        g.step(NO_BUTTONS);
        for (let i = 0; i < 60; i++) g.step(NO_BUTTONS);
      }).not.toThrow();
      const f = g.test.facts();
      expect(f.screen).toBe("play");
      expect(f.area).toBe("yard");
      expect(f.x).toBe(2.5);
      expect(f.y).toBe(5.5);
      expect(f.berries).toBe(0);
    });

  // cleanSave accepts any "@x,y" entry up to 999,999 and loadArea puts the hero there without
  // checking it is inside the area, so a damaged entry leaves the hero in the void
  it("puts the hero inside the area when a saved entry points outside it", () => {
    const g = createAdventureRuntime({
      ...fixtureContext(),
      ...baseCtx(),
      save: { vis: ["yard"], area: "yard", entry: "@999,999" },
    });
    g.step(NO_BUTTONS);
    g.step({ ...NO_BUTTONS, a: true });
    g.step(NO_BUTTONS);
    const f = g.test.facts();
    expect(Number(f.x)).toBeLessThan(40);
    expect(Number(f.y)).toBeLessThan(11);
  });
});

function baseCtx() {
  const f = fixtureContext();
  return {
    definition: { family: "adventure", hero: "tansy" },
    textKeys: new Set(Object.keys(f.text)),
    textLengths: Object.fromEntries(Object.entries(f.text).map(([k, v]) => [k, v.length])),
    seed: 1,
    assist: { invulnerable: true },
    maxSaveBytes: 4096,
  };
}

// ---- determinism ---------------------------------------------------------------------------

describe("determinism", () => {
  it("two runtimes with the same seed and the same pad give the same frames", () => {
    const make = () => createAdventureRuntime({ ...fixtureContext(), ...baseCtx(), save: null });
    const a = make().test;
    const b = make().test;
    a.start("game", { seed: 5, assist: { invulnerable: true } });
    b.start("game", { seed: 5, assist: { invulnerable: true } });
    for (let i = 0; i < 3000; i++) {
      const pad = a.pilot();
      a.step(pad);
      b.step(pad);
      if (i % 500 === 499) expect(JSON.stringify(b.scene())).toBe(JSON.stringify(a.scene()));
    }
    expect(JSON.stringify(b.scene())).toBe(JSON.stringify(a.scene()));
    // the same world state too (all but the pilot's own note, which only `a` has)
    const facts = (g: typeof a) => JSON.stringify({ ...g.facts(), doing: "" });
    expect(facts(b)).toBe(facts(a));
  });
});

// ---- time --------------------------------------------------------------------------------

describe("time", () => {
  it("a step in a busy room (sixteen enemies, shooters, parts) is quick", () => {
    const g = createAdventureRuntime(
      contextOf(
        oneArea({
          kind: "overworld",
          rows: [
            "####################",
            "#..1....2....3....4#",
            "#.....B......B.....#",
            "#..5..C...W...S..6.#",
            "#.......B....B.....#",
            "#..7...[]..o..()...#",
            "#.....2......3.....#",
            "#..4..K..P....Y..1.#",
            "#...5.....6....7...#",
            "#.2.......3.......2#",
            "####################",
          ],
          legend: {
            "1": { enemy: "blob" },
            "2": { enemy: "spitter" },
            "3": { enemy: "hop" },
            "4": { enemy: "roam" },
            "5": { enemy: "bat" },
            "6": { enemy: "shell" },
            "7": { enemy: "bull" },
            C: { part: { kind: "crystal" } },
            W: { part: { kind: "pinwheel", opens: [] } },
            S: { part: { kind: "switch", opens: [] } },
            K: { part: { kind: "block" } },
            P: { part: { kind: "plate", heavy: true, opens: [] } },
            Y: { part: { kind: "waystone" } },
          },
          entries: { start: [9, 4, "s"] },
        }),
        { text: TOWN_TEXT },
      ),
    );
    g.step(NO_BUTTONS);
    g.step({ ...NO_BUTTONS, a: true });
    const dirs: (keyof PadState)[] = ["left", "up", "right", "down"];
    let k = 0;
    const next = (): PadState => {
      k++;
      const d = dirs[Math.floor(k / 40) % 4]!;
      return { ...NO_BUTTONS, [d]: true, a: k % 20 === 0 };
    };
    for (let i = 0; i < 120; i++) g.step(next());
    expect(g.test.facts().screen).toBe("play");
    const times: number[] = [];
    let sprites = 0;
    for (let i = 0; i < 600; i++) {
      const pad = next();
      const t0 = performance.now();
      const out = g.step(pad);
      times.push(performance.now() - t0);
      const f = out.scenes[out.scenes.length - 1] as FrameScene;
      sprites = Math.max(sprites, f.sprites.length);
    }
    expect(sprites).toBeGreaterThan(20);
    const avg = times.reduce((s, t) => s + t, 0) / times.length;
    expect(avg).toBeLessThan(2);
    expect(Math.max(...times)).toBeLessThan(16);
  });
});
