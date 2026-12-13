/**
 * The adventure simulation's moves, tools, enemies and bosses, each on a tiny one-room area built
 * here. Every number asserted comes from the rules in `sim.ts` and the default tuning.
 */
import { describe, expect, it } from "vitest";
import type { RuntimeContext } from "../core/runtime.ts";
import { loadCatalog } from "./catalog.ts";
import {
  type AreaData,
  BRAINS,
  DEFAULT_TUNING,
  type EnemiesFile,
  type ItemsFile,
  type LegendEntry,
  type Part,
  TOOL_KINDS,
  type ToolKind,
  areaSchema,
  enemiesFileSchema,
  itemsFileSchema,
} from "./data.ts";
import { type Progress, cloneProgress, newProgress } from "./logic.ts";
import { type Sim, type SimHost, type SimInput, NO_INPUT, createSim } from "./sim.ts";
import { T } from "./tiles.ts";

const STEP = 1 / 60;
const WALK = DEFAULT_TUNING.walkSpeed * STEP;
const AREA = "test";

/** One item per tool kind; the hero holds only the ones a test gives. */
const ITEMS: ItemsFile = itemsFileSchema.parse({
  boots: { name: "item.boots", desc: "item.boots-d", look: "boots", kind: "dash" },
  can: { name: "item.can", desc: "item.can-d", look: "can", kind: "grow" },
  pods: { name: "item.pods", desc: "item.pods-d", look: "pods", kind: "pop" },
  burr: { name: "item.burr", desc: "item.burr-d", look: "burr", kind: "line", range: 10 },
  fan: { name: "item.fan", desc: "item.fan-d", look: "fan", kind: "gust" },
  sling: { name: "item.sling", desc: "item.sling-d", look: "sling", kind: "sling" },
  lamp: { name: "item.lamp", desc: "item.lamp-d", look: "lamp", kind: "light" },
});
const ITEM_OF: Readonly<Record<ToolKind, string>> = {
  dash: "boots",
  grow: "can",
  pop: "pods",
  line: "burr",
  gust: "fan",
  sling: "sling",
  light: "lamp",
};

type Put = (x: number, y: number, ch: string) => void;

/** A 20x11 room: walls round the edge, grass inside, then whatever `paint` puts. */
function grid(paint?: (put: Put) => void): string[] {
  const g = Array.from({ length: 11 }, (_, y) =>
    Array.from({ length: 20 }, (_, x): string =>
      x === 0 || y === 0 || x === 19 || y === 10 ? "#" : ".",
    ),
  );
  paint?.((x, y, ch) => {
    g[y]![x] = ch;
  });
  return g.map((r) => r.join(""));
}
/** Fills a column of the room's inside (rows 1 to 9). */
const column = (put: Put, x: number, ch: string): void => {
  for (let y = 1; y <= 9; y++) put(x, y, ch);
};

interface Setup {
  readonly rows?: readonly string[];
  readonly entry: readonly [number, number, "n" | "e" | "s" | "w"];
  readonly legend?: Record<string, LegendEntry>;
  readonly parts?: readonly Part[];
  readonly boss?: AreaData["boss"];
  readonly enemies?: EnemiesFile;
  readonly have?: readonly string[];
  readonly invulnerable?: boolean;
  readonly seed?: number;
  readonly progress?: Progress;
}

interface Made {
  readonly sim: Sim;
  readonly p: Progress;
  readonly log: string[];
  /** Steps with these buttons held (or pressed) every step. */
  run(n: number, input?: Partial<SimInput>): void;
  /** One step with a button pressed. */
  press(button: "a" | "b" | "x" | "l" | "r"): void;
  /** Steps with nothing held until `done` holds; fails after `max` steps. Returns the steps taken. */
  until(done: () => boolean, max: number, input?: Partial<SimInput>): number;
  partIdx(id: string): number;
  tile(x: number, y: number): number;
}

function make(s: Setup): Made {
  const area = areaSchema.parse({
    title: "area.test",
    kind: "overworld",
    theme: "meadow",
    background: "sky",
    rows: s.rows ?? grid(),
    legend: s.legend,
    parts: s.parts,
    entries: { start: s.entry },
    boss: s.boss,
  });
  const files: Record<string, { schema: string; value: unknown }> = {
    "data/world.json": {
      schema: "adventure.world",
      value: { start: { area: AREA, entry: "start" }, chapters: [AREA] },
    },
    "data/items.json": { schema: "adventure.items", value: ITEMS },
    "data/enemies.json": {
      schema: "adventure.enemies",
      value: enemiesFileSchema.parse(s.enemies ?? {}),
    },
    [`data/areas/${AREA}.json`]: { schema: "adventure.area", value: area },
  };
  const ctx: RuntimeContext = {
    definition: { family: "adventure", hero: "tansy" },
    data: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.value])),
    schemas: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f.schema])),
    textKeys: new Set<string>(),
    save: null,
    seed: 1,
    assist: { invulnerable: s.invulnerable ?? true },
    maxSaveBytes: 4096,
  };
  const catalog = loadCatalog(ctx);
  const p = s.progress ?? newProgress();
  for (const item of s.have ?? []) p.items.add(item);
  const log: string[] = [];
  const host: SimHost = {
    sound: (n) => log.push(`sound:${n}`),
    effect: (n) => log.push(`effect:${n}`),
    talk: (c) => log.push(`talk:${c}`),
    itemGet: (i) => log.push(`itemGet:${i}`),
    got: (k) => log.push(`got:${k}`),
    areaChanged: (a) => log.push(`area:${a}`),
    story: (id) => log.push(`story:${id}`),
    shop: (id) => log.push(`shop:${id}`),
    banner: (k) => log.push(`banner:${k}`),
    dizzy: (a) => log.push(`dizzy:${a}`),
    bossDown: (id) => log.push(`bossDown:${id}`),
    waystone: () => log.push("waystone"),
  };
  const sim = createSim({
    catalog,
    progress: p,
    host,
    seed: s.seed ?? 1,
    invulnerable: s.invulnerable ?? true,
    helper: false,
    start: { area: AREA, entry: "start" },
  });
  const run = (n: number, input: Partial<SimInput> = {}): void => {
    for (let i = 0; i < n; i++) sim.step({ ...NO_INPUT, ...input });
  };
  return {
    sim,
    p,
    log,
    run,
    press: (button) => run(1, { [button]: true }),
    until(done, max, input = {}) {
      for (let i = 0; i < max; i++) {
        if (done()) return i;
        sim.step({ ...NO_INPUT, ...input });
      }
      if (done()) return max;
      throw new Error(`still waiting after ${String(max)} steps`);
    },
    partIdx(id) {
      const part = sim.area.partById.get(id);
      if (!part) throw new Error(`no part ${id}`);
      return part.idx;
    },
    tile: (x, y) => sim.tileAt(x + 0.5, y + 0.5),
  };
}

const opened = (m: Made, id: string): boolean => m.p.opened[AREA]?.has(m.partIdx(id)) === true;
/** Waits for the hero to be back on their feet after a swing, a roll or a tool. */
const settle = (m: Made): void => {
  m.until(() => m.sim.hero.mode === "walk", 120);
};
/** Picks a held tool with R, then uses it with X. */
function useTool(m: Made, item: string): void {
  m.until(() => m.sim.tool === item, 10, { r: true });
  m.press("x");
  settle(m);
}
function swing(m: Made): void {
  m.press("a");
  settle(m);
}

// ---- moving --------------------------------------------------------------------------------

describe("walking", () => {
  it("moves at the tuned walking speed and stops at a wall", () => {
    const m = make({ entry: [2, 5, "e"] });
    m.run(30, { dx: 1 });
    expect(m.sim.hero.x).toBeCloseTo(2.5 + 30 * WALK, 6);
    expect(m.sim.hero.y).toBe(5.5);
    m.run(300, { dx: 1 });
    // the east wall is column 19 and the hero is 0.6 wide
    expect(m.sim.hero.x).toBeLessThanOrEqual(19 - 0.3);
    expect(m.sim.hero.x).toBeGreaterThan(19 - 0.3 - WALK);
  });

  it("is no faster on a diagonal", () => {
    const m = make({ entry: [5, 4, "e"] });
    m.run(20, { dx: 1, dy: 1 });
    const moved = Math.hypot(m.sim.hero.x - 5.5, m.sim.hero.y - 4.5);
    expect(moved).toBeCloseTo(20 * WALK, 6);
    expect(m.sim.hero.x - 5.5).toBeCloseTo(m.sim.hero.y - 4.5, 6);
  });
});

describe("the roll", () => {
  it("B rolls the way the hero faces, further than a walk, and nothing hurts during it", () => {
    const m = make({ entry: [3, 5, "e"], invulnerable: false });
    m.run(40); // the half second of safety after entering wears off
    const x0 = m.sim.hero.x;
    const hp = m.sim.hero.hp;
    m.press("b");
    expect(m.sim.hero.mode).toBe("roll");
    m.run(3);
    m.sim.hurtHero(2, m.sim.hero.x + 1, m.sim.hero.y);
    expect(m.sim.hero.hp).toBe(hp);
    const steps = 3 + m.until(() => m.sim.hero.mode === "walk", 60);
    const rolled = m.sim.hero.x - x0;
    expect(rolled).toBeCloseTo(steps * DEFAULT_TUNING.rollSpeed * STEP, 6);
    expect(rolled).toBeGreaterThan((steps + 1) * WALK * 1.5);
    expect(m.sim.hero.y).toBe(5.5);
    // a cooldown follows: B straight away does not roll again
    m.press("b");
    expect(m.sim.hero.mode).toBe("walk");
    // and out of the roll a hit counts
    m.sim.hurtHero(2, m.sim.hero.x + 1, m.sim.hero.y);
    expect(m.sim.hero.hp).toBe(hp - 2);
  });
});

describe("ice", () => {
  it("keeps the hero sliding after letting go, to the last ice before a wall", () => {
    const rows = grid((put) => {
      for (let x = 5; x <= 18; x++) put(x, 5, "i");
    });
    const m = make({ rows, entry: [2, 5, "e"] });
    m.until(() => m.sim.hero.mode === "slide", 120, { dx: 1 });
    const x0 = m.sim.hero.x;
    const steps = m.until(() => m.sim.hero.mode === "walk", 300);
    expect(steps).toBeGreaterThan(10);
    expect(m.sim.hero.x).toBeGreaterThan(x0 + 10);
    expect(m.sim.hero.x).toBe(18.5);
    expect(m.sim.hero.y).toBe(5.5);
  });

  it("stops at the centre of the first ordinary tile after the ice", () => {
    const rows = grid((put) => {
      for (let x = 5; x <= 10; x++) put(x, 5, "i");
    });
    const m = make({ rows, entry: [2, 5, "e"] });
    m.until(() => m.sim.hero.mode === "slide", 120, { dx: 1 });
    m.until(() => m.sim.hero.mode === "walk", 300);
    expect(m.sim.hero.x).toBe(11.5);
  });
});

describe("water", () => {
  const rows = grid((put) => {
    for (let x = 3; x <= 12; x++) column(put, x, "-");
    for (let x = 13; x <= 18; x++) column(put, x, "~");
  });

  it("wading through shallow water is slower than walking on grass", () => {
    const wade = make({ rows, entry: [4, 5, "e"] });
    const walk = make({ entry: [4, 5, "e"] });
    wade.run(30, { dx: 1 });
    walk.run(30, { dx: 1 });
    expect(walk.sim.hero.x - 4.5).toBeCloseTo(30 * WALK, 6);
    expect(wade.sim.hero.x - 4.5).toBeCloseTo(30 * WALK * 0.6, 6);
  });

  it("deep water stops the hero like a wall", () => {
    const m = make({ rows, entry: [4, 5, "e"] });
    m.run(600, { dx: 1 });
    expect(m.sim.hero.x).toBeLessThanOrEqual(13 - 0.3);
    expect(m.sim.hero.x).toBeGreaterThan(13 - 0.3 - WALK);
    expect(m.sim.hero.mode).toBe("walk");
  });
});

describe("ledges", () => {
  it("a south ledge lets the hero hop down but not walk back up", () => {
    const rows = grid((put) => {
      for (let x = 1; x <= 18; x++) put(x, 5, "v");
    });
    const m = make({ rows, entry: [5, 2, "s"] });
    m.run(120, { dy: 1 });
    expect(m.sim.hero.y).toBeGreaterThan(6.3);
    expect(m.sim.hero.y).toBeLessThanOrEqual(10 - 0.3);
    m.run(120, { dy: -1 });
    expect(m.sim.hero.y).toBeGreaterThanOrEqual(6.3);
    expect(m.sim.hero.y).toBeLessThan(6.3 + WALK);
  });
});

describe("pits", () => {
  const rows = grid((put) => column(put, 8, "o"));

  it("the hero falls, loses half a heart and comes back on the last safe tile", () => {
    const m = make({ rows, entry: [2, 5, "e"], invulnerable: false });
    const hp = m.sim.hero.hp;
    m.until(() => m.sim.hero.mode === "fall", 120, { dx: 1 });
    expect(m.log).toContain("sound:fall");
    m.until(() => m.sim.hero.mode === "walk", 60);
    // tile 7 touches the pit, so the last safe tile is 6
    expect(m.sim.hero.x).toBe(6.5);
    expect(m.sim.hero.y).toBe(5.5);
    expect(m.sim.hero.hp).toBe(hp - 1);
    expect(m.sim.hero.invuln).toBeGreaterThan(0.9);
  });

  it("comes back at the entry when no safer tile was stood on", () => {
    const m = make({ rows, entry: [7, 5, "e"], invulnerable: false });
    m.until(() => m.sim.hero.mode === "fall", 60, { dx: 1 });
    m.until(() => m.sim.hero.mode === "walk", 60);
    expect([m.sim.hero.x, m.sim.hero.y]).toEqual([7.5, 5.5]);
  });
});

// ---- getting hurt --------------------------------------------------------------------------

describe("knockback", () => {
  it("an enemy's touch takes its damage, pushes the hero away and gives safe time", () => {
    const m = make({
      entry: [4, 5, "e"],
      invulnerable: false,
      legend: { E: { enemy: "bug" } },
      rows: grid((put) => put(8, 5, "E")),
      enemies: { bug: { look: "bug", hearts: 2, speed: 2, brain: "chase", damage: 2 } },
    });
    const hp = m.sim.hero.hp;
    m.until(() => m.sim.hero.hp < hp, 300);
    expect(m.sim.hero.hp).toBe(hp - 2);
    expect(m.sim.hero.invuln).toBeCloseTo(DEFAULT_TUNING.invulnSeconds, 6);
    // the enemy came from the east, so the push is west
    expect(m.sim.hero.kx).toBeLessThan(0);
    const xHit = m.sim.hero.x;
    m.run(10);
    expect(m.sim.hero.x).toBeLessThan(xHit - 0.3);
    // still touching, but the safe time holds
    m.run(30);
    expect(m.sim.hero.hp).toBe(hp - 2);
  });
});

describe("the stick", () => {
  const enemies: EnemiesFile = { bug: { look: "bug", hearts: 2, speed: 0.3, brain: "wander" } };

  it("A hurts an enemy in front, and it dies after its hearts", () => {
    const m = make({
      entry: [17, 5, "e"],
      legend: { E: { enemy: "bug" } },
      rows: grid((put) => put(18, 5, "E")),
      enemies,
    });
    const bug = m.sim.enemies[0]!;
    expect(bug.hp).toBe(2);
    swing(m);
    expect(bug.hp).toBe(1);
    swing(m);
    expect(bug.hp).toBe(0);
    expect(bug.state).toBe("dead");
    expect(m.log).toContain("got:kill");
    m.run(30);
    expect(m.sim.enemies).toHaveLength(0);
  });

  it("does nothing to an enemy out of reach", () => {
    const m = make({
      entry: [12, 5, "e"],
      legend: { E: { enemy: "bug" } },
      rows: grid((put) => put(18, 5, "E")),
      enemies,
    });
    swing(m);
    swing(m);
    expect(m.sim.enemies[0]!.hp).toBe(2);
    expect(m.log).not.toContain("got:kill");
  });
});

describe("dizzy", () => {
  function setup(withWaystone: boolean): Made {
    const p = newProgress();
    p.items.add("can");
    p.keys[AREA] = 2;
    p.berries = 7;
    p.flags.add("met-the-elder");
    p.counters.bells = 3;
    p.opened[AREA] = new Set([0]);
    return make({
      entry: [2, 5, "e"],
      invulnerable: false,
      progress: p,
      parts: [
        { kind: "berries", id: "pile", x: 2, y: 8, n: 5 },
        ...(withWaystone ? [{ kind: "waystone" as const, id: "stone", x: 6, y: 5 }] : []),
      ],
    });
  }

  it("at no hearts the hero wakes at the last waystone, hearts full, nothing lost", () => {
    const m = setup(true);
    m.run(100, { dx: 1 });
    expect(m.log).toContain("waystone");
    expect(m.sim.respawn).toEqual({ area: AREA, x: 6, y: 5 });
    expect(m.sim.hero.x).toBeGreaterThan(9);
    const before = cloneProgress(m.p);
    m.sim.hurtHero(99, m.sim.hero.x + 1, m.sim.hero.y);
    expect(m.sim.hero.hp).toBe(0);
    expect(m.sim.hero.mode).toBe("dizzy");
    m.until(() => m.log.includes(`dizzy:${AREA}`), 200);
    m.until(() => m.sim.pending === null, 60);
    expect([m.sim.hero.x, m.sim.hero.y]).toEqual([6.5, 5.5]);
    expect(m.sim.hero.mode).toBe("walk");
    expect(m.sim.hero.hp).toBe(m.sim.hero.maxHp);
    expect(m.sim.hero.hp).toBe(DEFAULT_TUNING.hearts * 2);
    expect(m.p).toEqual(before);
    expect(m.sim.dizzyCount).toBe(1);
  });

  it("with no waystone touched the hero wakes at the entry", () => {
    const m = setup(false);
    m.run(100, { dx: 1 });
    m.sim.hurtHero(99, m.sim.hero.x + 1, m.sim.hero.y);
    m.until(() => m.log.includes(`dizzy:${AREA}`), 200);
    m.until(() => m.sim.pending === null, 60);
    expect([m.sim.hero.x, m.sim.hero.y]).toEqual([2.5, 5.5]);
    expect(m.sim.hero.hp).toBe(DEFAULT_TUNING.hearts * 2);
    expect(m.p.berries).toBe(7);
    expect(m.p.items.has("can")).toBe(true);
  });

  it("stays where it wakes (the blow's knockback is gone after the dizzy spell)", () => {
    const m = setup(true);
    m.run(100, { dx: 1 });
    m.sim.hurtHero(99, m.sim.hero.x + 1, m.sim.hero.y);
    m.until(() => m.log.includes(`dizzy:${AREA}`), 200);
    m.until(() => m.sim.pending === null, 60);
    m.run(30);
    expect([m.sim.hero.x, m.sim.hero.y]).toEqual([6.5, 5.5]);
  });
});

// ---- tools on what they are for ------------------------------------------------------------

describe("tools on their gates", () => {
  it("covers every tool kind", () => {
    expect([...TOOL_KINDS].sort()).toEqual(
      ["dash", "grow", "gust", "light", "line", "pop", "sling"].sort(),
    );
  });

  describe("grow: the watering can sprouts a bridge across a pit", () => {
    const setup = (have: string[]) =>
      make({
        entry: [7, 5, "e"],
        have,
        invulnerable: false,
        rows: grid((put) => {
          for (let x = 9; x <= 11; x++) column(put, x, "o");
        }),
        parts: [{ kind: "sprout", id: "sprout", x: 8, y: 5, dir: "e", len: 3 }],
      });

    it("with the can, the bridge grows and the hero walks across", () => {
      const m = setup([ITEM_OF.grow]);
      m.press("x");
      expect(opened(m, "sprout")).toBe(true);
      for (let x = 9; x <= 11; x++) expect(m.tile(x, 5)).toBe(T.BRIDGE);
      expect(m.tile(9, 4)).toBe(T.PIT);
      settle(m);
      const hp = m.sim.hero.hp;
      m.run(80, { dx: 1 });
      expect(m.sim.hero.x).toBeGreaterThan(12);
      expect(m.sim.hero.hp).toBe(hp);
      expect(m.log).not.toContain("sound:fall");
    });

    it("without it, X does nothing and the pit stays", () => {
      const m = setup([]);
      m.press("x");
      m.run(20);
      expect(opened(m, "sprout")).toBe(false);
      expect(m.tile(9, 5)).toBe(T.PIT);
    });
  });

  describe("pop: a pod breaks a cracked wall", () => {
    const setup = (have: string[]) =>
      make({ entry: [6, 5, "e"], have, rows: grid((put) => column(put, 8, "%")) });

    it("with pods, the cracked wall in front breaks after the pod's fuse", () => {
      const m = setup([ITEM_OF.pop]);
      m.press("x");
      expect(m.sim.pods).toHaveLength(1);
      m.run(30);
      expect(m.tile(8, 5)).toBe(T.CRACKED);
      m.run(40);
      expect(m.sim.pods).toHaveLength(0);
      expect(m.tile(8, 5)).toBe(T.GRASS);
      expect(opened(m, "crack-8-5")).toBe(true);
      // the blast reaches the cracks next to it but not two rows away
      expect(m.tile(8, 4)).toBe(T.GRASS);
      expect(m.tile(8, 3)).toBe(T.CRACKED);
      m.run(60, { dx: 1 });
      expect(m.sim.hero.x).toBeGreaterThan(9);
    });

    it("without pods, X and the stick leave the wall standing", () => {
      const m = setup([]);
      m.press("x");
      m.run(5, { dx: 1 }); // up against the wall
      swing(m);
      m.run(70);
      expect(m.tile(8, 5)).toBe(T.CRACKED);
      expect(opened(m, "crack-8-5")).toBe(false);
      m.run(60, { dx: 1 });
      expect(m.sim.hero.x).toBeLessThanOrEqual(8 - 0.3);
    });
  });

  describe("line: the burr pulls the hero to a post over a pit", () => {
    const setup = (have: string[]) =>
      make({
        entry: [4, 5, "e"],
        have,
        invulnerable: false,
        rows: grid((put) => {
          for (let x = 7; x <= 9; x++) column(put, x, "o");
        }),
        parts: [{ kind: "post", id: "post", x: 13, y: 5 }],
      });

    it("with the burr, the hero is pulled to the tile before the post", () => {
      const m = setup([ITEM_OF.line]);
      m.press("x");
      expect(m.sim.hero.mode).toBe("pulled");
      m.until(() => m.sim.hero.mode === "walk", 120);
      expect([m.sim.hero.x, m.sim.hero.y]).toEqual([12.5, 5.5]);
      m.run(10);
      expect(m.log).not.toContain("sound:fall");
    });

    it("without it, the hero stays put", () => {
      const m = setup([]);
      m.press("x");
      m.run(30);
      expect(m.sim.hero.x).toBe(4.5);
    });
  });

  describe("gust: the leaf fan turns a pinwheel that opens a door", () => {
    const setup = (have: string[]) =>
      make({
        entry: [4, 5, "e"],
        have,
        parts: [
          { kind: "pinwheel", id: "wheel", x: 9, y: 5, opens: ["door"] },
          { kind: "gate", id: "door", x: 14, y: 1, w: 1, h: 9, style: "door" },
        ],
      });

    it("with the fan, the pinwheel turns and the door opens", () => {
      const m = setup([ITEM_OF.gust]);
      expect(m.tile(14, 5)).toBe(T.DOOR);
      m.press("x");
      expect(opened(m, "wheel")).toBe(true);
      expect(opened(m, "door")).toBe(true);
      expect(m.tile(14, 5)).toBe(T.OPEN);
    });

    it("without it, the door stays shut", () => {
      const m = setup([]);
      m.press("x");
      swing(m);
      expect(opened(m, "wheel")).toBe(false);
      expect(m.tile(14, 5)).toBe(T.DOOR);
    });
  });

  describe("sling: a seed hits a far switch that opens a door", () => {
    const setup = (have: string[]) =>
      make({
        entry: [4, 5, "e"],
        have,
        parts: [
          { kind: "switch", id: "switch", x: 14, y: 5, opens: ["door"] },
          { kind: "gate", id: "door", x: 16, y: 1, w: 1, h: 9, style: "door" },
        ],
      });

    it("with the sling, the seed flies to the switch and the door opens", () => {
      const m = setup([ITEM_OF.sling]);
      m.press("x");
      expect(m.sim.projectiles.some((pr) => pr.kind === "hero-seed")).toBe(true);
      m.run(60);
      expect(opened(m, "switch")).toBe(true);
      expect(m.tile(16, 5)).toBe(T.OPEN);
    });

    it("without it, the switch is out of the stick's reach", () => {
      const m = setup([]);
      m.press("x");
      swing(m);
      m.run(60);
      expect(opened(m, "switch")).toBe(false);
      expect(m.tile(16, 5)).toBe(T.DOOR);
    });
  });

  describe("dash: rolling with the boots breaks a clod", () => {
    const setup = (have: string[]) =>
      make({ entry: [5, 5, "e"], have, rows: grid((put) => column(put, 9, "&")) });

    it("with the boots, the roll breaks the clod it meets", () => {
      const m = setup([ITEM_OF.dash]);
      m.press("b");
      settle(m);
      expect(m.tile(9, 5)).toBe(T.GRASS);
      expect(opened(m, "crack-9-5")).toBe(true);
      expect(m.tile(9, 4)).toBe(T.CLOD);
      m.run(60, { dx: 1 });
      expect(m.sim.hero.x).toBeGreaterThan(10);
    });

    it("without them, the roll stops at the clod", () => {
      const m = setup([]);
      m.press("b");
      settle(m);
      expect(m.tile(9, 5)).toBe(T.CLOD);
      expect(m.sim.hero.x).toBeLessThanOrEqual(9 - 0.3);
    });
  });

  it.skip("light: the lamp opens nothing in the simulation (it only shows a sparkle)", () => {
    // left out: no part or tile in sim.ts reacts to the light tool
  });
});

// ---- enemy brains --------------------------------------------------------------------------

describe("enemy brains", () => {
  it("the list of brains is the one these tests cover", () => {
    expect([...BRAINS].sort()).toEqual(
      ["burrow", "charge", "chase", "flyer", "guard", "hopper", "shooter", "wander"].sort(),
    );
  });

  const one = (
    brain: (typeof BRAINS)[number],
    at: [number, number],
    entry: [number, number, "n" | "e" | "s" | "w"],
    extra: { speed?: number; sight?: number; rows?: (put: Put) => void } = {},
    invulnerable = true,
  ) =>
    make({
      entry,
      invulnerable,
      legend: { E: { enemy: "foe" } },
      rows: grid((put) => {
        extra.rows?.(put);
        put(at[0], at[1], "E");
      }),
      enemies: {
        foe: {
          look: "foe",
          hearts: 2,
          speed: extra.speed ?? 1,
          brain,
          ...(extra.sight ? { sight: extra.sight } : {}),
        },
      },
    });

  it("wander: walks one way at a time at six tenths of its speed and stays in the room", () => {
    const m = one("wander", [10, 5], [2, 8, "e"]);
    const e = m.sim.enemies[0]!;
    const per = 1 * 0.6 * STEP;
    let moved = 0;
    for (let i = 0; i < 240; i++) {
      const [x, y] = [e.x, e.y];
      m.run(1);
      const dx = Math.abs(e.x - x);
      const dy = Math.abs(e.y - y);
      expect(dx === 0 || dy === 0).toBe(true);
      const d = dx + dy;
      if (d > 0) {
        expect(d).toBeCloseTo(per, 9);
        moved++;
      }
      expect(e.x).toBeGreaterThan(1.29);
      expect(e.x).toBeLessThan(18.71);
    }
    expect(moved).toBeGreaterThan(20);
  });

  it("chase: comes straight at a hero it can see, but not through a wall", () => {
    const m = one("chase", [9, 5], [3, 5, "e"], {
      speed: 2,
      sight: 8,
      rows: (put) => put(6, 5, "%"),
    });
    const e = m.sim.enemies[0]!;
    m.run(10);
    // the cracked wall hides the hero: it waits to wander, so it has not moved
    expect([e.x, e.y]).toEqual([9.5, 5.5]);
    m.sim.openById("crack-6-5");
    expect(m.tile(6, 5)).toBe(T.GRASS);
    m.run(10);
    expect(e.x).toBeCloseTo(9.5 - 10 * 2 * STEP, 6);
    expect(e.y).toBeCloseTo(5.5, 6);
  });

  it("flyer: chases over a pit that stops a walking chaser", () => {
    const pits = (put: Put): void => {
      column(put, 6, "o");
      column(put, 7, "o");
    };
    const walker = one("chase", [11, 5], [3, 5, "e"], { speed: 2, sight: 10, rows: pits });
    const flyer = one("flyer", [11, 5], [3, 5, "e"], { speed: 2, sight: 10, rows: pits });
    walker.run(300);
    flyer.run(300);
    expect(walker.sim.enemies[0]!.x).toBeGreaterThanOrEqual(8.3 - 1e-9);
    const f = flyer.sim.enemies[0]!;
    expect(Math.hypot(f.x - 3.5, f.y - 5.5)).toBeLessThan(0.5);
  });

  it("charge: winds up when the hero is in line, dashes fast, then is stunned", () => {
    const m = one("charge", [12, 5], [3, 5, "e"], { sight: 12 });
    const e = m.sim.enemies[0]!;
    m.run(1);
    expect(e.state).toBe("wind");
    const xWind = e.x;
    m.until(() => e.state === "dash", 60);
    expect(e.x).toBe(xWind);
    const x0 = e.x;
    m.run(1);
    expect(e.x - x0).toBeCloseTo(-3.4 * STEP, 9);
    m.until(() => e.state === "stun", 120);
    expect(e.x).toBeLessThan(x0 - 3);
  });

  it("shooter: keeps its distance and shoots a seed that hurts the hero", () => {
    const m = one("shooter", [7, 5], [3, 5, "e"], {}, false);
    const e = m.sim.enemies[0]!;
    m.until(() => m.sim.projectiles.length > 0, 120);
    const seed = m.sim.projectiles[0]!;
    expect(seed.kind).toBe("seed");
    expect(seed.vx).toBeCloseTo(-5.5, 6);
    expect(seed.vy).toBeCloseTo(0, 6);
    expect(e.x).toBe(7.5);
    const hp = m.sim.hero.hp;
    m.until(() => m.sim.hero.hp < hp, 120);
    expect(m.sim.hero.hp).toBe(hp - 1);
  });

  it("guard: patrols and turns at a wall", () => {
    const m = one("guard", [10, 5], [2, 8, "e"], { speed: 2, rows: (put) => put(13, 5, "#") });
    const e = m.sim.enemies[0]!;
    m.run(1);
    expect(e.vx).toBeCloseTo(2 * 0.8, 9);
    expect(e.face).toBe(1);
    m.until(() => e.vx < 0, 200);
    expect(e.x).toBeGreaterThan(12.6);
    m.run(1);
    expect(e.face).toBe(3);
  });

  it("guard: the stick glances off its front but hurts it from behind", () => {
    // behind: the guard walks east, away from the hero
    const behind = one("guard", [5, 5], [4, 5, "e"], { speed: 0.3 });
    swing(behind);
    expect(behind.sim.enemies[0]!.hp).toBe(1);
    // front: the guard walks east, towards the hero
    const front = one("guard", [7, 5], [8, 5, "w"], { speed: 0.3 });
    swing(front);
    expect(front.sim.enemies[0]!.hp).toBe(2);
    expect(front.log).toContain("sound:thud");
  });

  it("hopper: stands still between hops and hops towards a hero it sees", () => {
    const m = one("hopper", [10, 5], [3, 5, "e"], { sight: 10 });
    const e = m.sim.enemies[0]!;
    let hops = 0;
    for (let i = 0; i < 240; i++) {
      const was = e.state;
      const [x, y] = [e.x, e.y];
      m.run(1);
      if (was === "idle") expect([e.x, e.y]).toEqual([x, y]);
      if (was === "idle" && e.state === "hop") hops++;
    }
    expect(hops).toBeGreaterThan(1);
    expect(e.x).toBeLessThan(10.5 - 1);
  });

  it("burrow: hides underground, pops up near the hero, then goes under again", () => {
    const m = one("burrow", [10, 5], [8, 5, "e"]);
    const e = m.sim.enemies[0]!;
    expect(e.state).toBe("under");
    m.until(() => e.state === "up", 120);
    const d = Math.hypot(e.x - m.sim.hero.x, e.y - m.sim.hero.y);
    expect(d).toBeGreaterThan(1.2);
    expect(Math.abs(e.x - m.sim.hero.x)).toBeLessThanOrEqual(3.5);
    expect(Math.abs(e.y - m.sim.hero.y)).toBeLessThanOrEqual(3.5);
    expect(e.x % 1).toBe(0.5);
    expect(e.y % 1).toBe(0.5);
    m.run(119);
    expect(e.state).toBe("up");
    m.run(2);
    expect(e.state).toBe("under");
  });

  it("burrow: the stick cannot hit it while it is underground", () => {
    const m = one("burrow", [9, 5], [8, 5, "e"]);
    swing(m);
    expect(m.sim.enemies[0]!.hp).toBe(2);
  });
});

// ---- bosses --------------------------------------------------------------------------------

describe("bosses", () => {
  const ALL_TOOLS = ["can", "pods", "burr", "fan", "sling"];
  type Kind = NonNullable<AreaData["boss"]>["kind"];
  const arena = (kind: Kind, hearts: number, needs: ToolKind[], entry: [number, number, "n"]) =>
    make({
      entry,
      have: ALL_TOOLS,
      parts:
        kind === "bud"
          ? [{ kind: "sprout", id: "bs", x: 11, y: 4, dir: "e", len: 1, boss: true }]
          : [],
      boss: {
        id: `boss-${kind}`,
        kind,
        look: "boss",
        name: "boss.name",
        x: 10.5,
        y: 3,
        arena: [9, 1, 3, 9],
        hearts,
        phases: needs.map((need) => ({ need })),
      },
    });

  const cases: { kind: Kind; needs: [ToolKind, ToolKind] }[] = [
    { kind: "shell", needs: ["pop", "gust"] },
    { kind: "deep", needs: ["sling", "line"] },
    { kind: "vane", needs: ["gust", "grow"] },
    { kind: "storm", needs: ["line", "sling"] },
  ];

  for (const { kind, needs } of cases) {
    it(`${kind}: only each phase's tool hurts it, and beating both phases marks it beaten`, () => {
      const m = arena(kind, 2, needs, [10, 8, "n"]);
      const b = m.sim.boss!;
      const [first, second] = [ITEM_OF[needs[0]], ITEM_OF[needs[1]]];
      // closed: even the right tool does nothing
      useTool(m, first);
      m.run(70);
      expect(b.hp).toBe(2);
      // open, phase one: the stick and the second phase's tool do nothing
      m.until(() => b.mode === "open", 600);
      swing(m);
      useTool(m, second);
      expect(b.hp).toBe(2);
      useTool(m, first);
      m.until(() => b.hp < 2, 90);
      expect(b.hp).toBe(1);
      expect(b.phase).toBe(1);
      expect(b.mode).toBe("hurt");
      // open again, phase two: now the first tool and the stick do nothing
      m.until(() => b.mode === "open", 600);
      swing(m);
      useTool(m, first);
      expect(b.hp).toBe(1);
      useTool(m, second);
      m.until(() => b.defeated, 90);
      expect(b.hp).toBe(0);
      expect(m.p.bosses.has(`boss-${kind}`)).toBe(true);
      expect(m.log).toContain(`bossDown:boss-${kind}`);
    });
  }

  it("bud: opens only when its sprouts are watered, then the stick (not a tool) hurts it", () => {
    const m = arena("bud", 1, ["grow"], [10, 4, "n"]);
    const b = m.sim.boss!;
    const faceNorth = () => m.run(1, { dy: -1 });
    const faceEast = () => m.run(1, { dx: 1 });
    // closed: the stick does nothing
    faceNorth();
    swing(m);
    expect(b.hp).toBe(1);
    expect(b.mode).toBe("idle");
    // water the boss sprout
    faceEast();
    useTool(m, "can");
    expect(opened(m, "bs")).toBe(true);
    m.until(() => b.mode === "open", 120);
    faceNorth();
    useTool(m, "fan");
    useTool(m, "burr");
    expect(b.hp).toBe(1);
    swing(m);
    expect(b.hp).toBe(0);
    expect(b.defeated).toBe(true);
    expect(m.p.bosses.has("boss-bud")).toBe(true);
    expect(m.log).toContain("bossDown:boss-bud");
  });
});
