/**
 * The adventure's checks on small fixtures: one bad fixture per cross-reference rule, the key-order
 * proof, a boss whose weakness the hero cannot have, a signature first met beside spikes, the area
 * parser, the depth report (a corridor is `flat`), the curve and the bot finding a softlock.
 */
import { describe, expect, it } from "vitest";
import { playLevel, playWithDepth } from "../bot/play.ts";
import { checkAdventure } from "./area-check.ts";
import type { AreaData } from "./data.ts";
import { adventureCurve, depthProblems } from "./depth.ts";
import { fixtureContext } from "./fixture.ts";
import { parseArea, roomAt } from "./parse.ts";
import { createAdventureRuntime } from "./runtime.ts";
import { T } from "./tiles.ts";

type Files = Record<string, unknown>;
type Mutate = (d: Files) => void;
const clone = <V>(v: V): V => JSON.parse(JSON.stringify(v)) as V;

/** The fixture's data, changed by `mutate`, with extra text keys. */
function fixture(mutate?: Mutate) {
  const f = fixtureContext();
  const data = clone(f.data);
  mutate?.(data);
  return { ...f, data };
}
const area = (d: Files, id: string) => d[`data/areas/${id}.json`] as AreaData & Files;
const world = (d: Files) => d["data/world.json"] as Files;

/** The check's problems, leaving out the looks, themes and backgrounds the fixture never has. */
function problems(mutate?: Mutate, extraSchemas: Record<string, string> = {}): string[] {
  const f = fixture(mutate);
  return checkAdventure({
    definition: { family: "adventure", hero: "tansy" },
    data: f.data,
    schemas: { ...f.schemas, ...extraSchemas },
    text: f.text,
  }).filter(
    (p) => !p.includes("looks.json") && !p.includes("tile theme") && !p.includes("background"),
  );
}
const expectProblem = (mutate: Mutate, part: string) =>
  expect(problems(mutate).join("\n")).toContain(part);

function runtime(mutate?: Mutate, seed = 1) {
  const f = fixture(mutate);
  return createAdventureRuntime({
    definition: { family: "adventure", hero: "tansy" },
    data: f.data,
    schemas: f.schemas,
    textKeys: new Set(Object.keys(f.text)),
    textLengths: Object.fromEntries(Object.entries(f.text).map(([k, v]) => [k, v.length])),
    save: null,
    seed,
    assist: { invulnerable: true },
    maxSaveBytes: 4096,
  });
}

describe("the adventure's cross-reference check, one rule at a time", () => {
  it("the fixture itself is clean", () => {
    expect(problems()).toEqual([]);
  });
  it("a start area that does not exist", () => {
    expectProblem((d) => {
      world(d).start = { area: "nowhere", entry: "start" };
    }, "the start area does not exist");
  });
  it("a start entry that does not exist", () => {
    expectProblem((d) => {
      world(d).start = { area: "yard", entry: "nope" };
    }, "the start entry does not exist");
  });
  it("a chapter area that does not exist, and one without a chapter block", () => {
    expectProblem((d) => {
      world(d).chapters = ["yard", "ghost"];
    }, 'chapter area "ghost" does not exist');
    expectProblem((d) => {
      world(d).chapters = ["yard", "cellar"];
    }, "listed as a chapter but has no chapter block");
  });
  it("a bonus area that does not exist", () => {
    expectProblem((d) => {
      world(d).bonus = "ghost";
    }, "the bonus area does not exist");
  });
  it("an npc whose talk names no conversation", () => {
    expectProblem((d) => {
      (d["data/npcs.json"] as Files).elder = {
        look: "elder",
        name: "npc.elder",
        talk: [{ start: "missing" }],
      };
    }, 'no conversation "missing"');
  });
  it("a conversation with no start node, a missing next node or a missing speaker", () => {
    expectProblem((d) => {
      (d["data/dialogue.json"] as { elder: Files }).elder.start = "zz";
    }, 'no start node "zz"');
    expectProblem((d) => {
      const n = (d["data/dialogue.json"] as { elder: { nodes: Record<string, Files> } }).elder
        .nodes;
      n.b!.next = "gone";
    }, 'no node "gone"');
    expectProblem((d) => {
      const n = (d["data/dialogue.json"] as { elder: { nodes: Record<string, Files> } }).elder
        .nodes;
      n.b!.speaker = "stranger";
    }, 'no speaker "stranger"');
  });
  it("a text key that is not in text.json", () => {
    expectProblem((d) => {
      area(d, "yard").title = "area.unwritten";
    }, 'no text "area.unwritten"');
  });
  it("a part that opens something that is not a gate", () => {
    expectProblem((d) => {
      area(d, "yard").parts!.push({ kind: "plate", x: 30, y: 2, opens: ["keychest"] });
    }, 'opens "keychest", which is not a gate');
  });
  it("an exit to an area or an entry that does not exist", () => {
    expectProblem((d) => {
      area(d, "yard").exits = [{ x: 38, y: 8, w: 1, h: 1, to: ["attic", "in"] }];
    }, 'an exit goes to "attic"');
    expectProblem((d) => {
      area(d, "yard").exits = [{ x: 38, y: 8, w: 1, h: 1, to: ["cellar", "roof"] }];
    }, 'an exit goes to entry "cellar/roof"');
  });
  it("an entry that is not on a floor", () => {
    expectProblem((d) => {
      area(d, "yard").entries.start = [0, 0, "e"];
    }, 'entry "start" is not on a floor');
  });
  it("a pickup that is not on open ground", () => {
    expectProblem((d) => {
      area(d, "yard").parts!.push({ kind: "petal", x: 0, y: 5 });
    }, "the petal at 0,5 is not on open ground");
  });
  it("a part id used twice", () => {
    expectProblem((d) => {
      area(d, "yard").parts!.push({ kind: "plate", id: "keychest", x: 3, y: 3, opens: ["gate"] });
    }, '"keychest" is used twice');
  });
  it("a chapter that starts with an item that does not exist", () => {
    expectProblem((d) => {
      area(d, "yard").chapter!.start = { area: "yard", entry: "start", items: ["wand"] };
    }, 'chapter start item "wand" does not exist');
  });
  it("conditions and effects that name nothing", () => {
    expectProblem((d) => {
      area(d, "yard").chapter!.goal = { has: "crown" };
    }, 'no item "crown"');
    expectProblem((d) => {
      area(d, "yard").chapter!.goal = { quest: ["hunt", "done"] };
    }, 'no quest "hunt"');
    expectProblem((d) => {
      area(d, "yard").parts!.push({ kind: "chest", x: 5, y: 2, give: [{ story: "saga" }] });
    }, 'no story "saga"');
  });
  it("a story panel over an area or a room that does not exist", () => {
    const story =
      (panel: Files): Mutate =>
      (d) => {
        d["data/story.json"] = {
          sequences: { intro: [{ look: "elder", text: "d.no", ...panel }] },
        };
      };
    const check = (panel: Files) =>
      problems(story(panel), { "data/story.json": "adventure.story" }).join("\n");
    expect(check({ area: "attic" })).toContain('no area "attic"');
    expect(check({ area: "yard", room: 9 })).toContain("area yard has no room 9");
    expect(check({ area: "yard", room: 1 })).not.toContain("story");
  });
  it("a boss door that is not a shutter, and an arena outside the area", () => {
    const boss =
      (b: Files): Mutate =>
      (d) => {
        area(d, "cellar").boss = {
          id: "mole",
          kind: "bud",
          look: "mole",
          name: "area.cellar",
          x: 10,
          y: 3,
          arena: [1, 1, 18, 5],
          hearts: 3,
          phases: [{ need: "grow" }],
          ...b,
        } as AreaData["boss"];
        area(d, "yard").chapter!.start = { area: "yard", entry: "start", items: ["can"] };
      };
    expectProblem(boss({ door: "bar" }), 'the boss door "bar" is not a shutter gate');
    expectProblem(boss({ arena: [10, 1, 18, 5] }), "the boss arena is outside the area");
  });
});

describe("the key-order proof", () => {
  /**
   * Two locks in a row of rooms: the start room has one key. Lock A leads to a dead end; lock B
   * leads to the second key and the rest. Opening A first spends the only key.
   */
  const rows = (lockA: string, lockB: string, deadEnd: string) => [
    "##############################",
    "#........#.........#.........#",
    "#........#.........#.........#",
    "#........#.........#.........#",
    `#........${lockB}.........${deadEnd}.........#`,
    "#........#.........#.........#",
    "#####" + lockA + "########################",
    "#........#....................",
    "#........#....................",
    "#........#....................",
    "##############################",
  ];
  const dungeon =
    (lockA: string, lockB: string, deadEnd: string, keys: Files[]): Mutate =>
    (d) => {
      d["data/areas/cellar.json"] = {
        schema: "adventure.area",
        title: "area.cellar",
        kind: "dungeon",
        theme: "cellar",
        background: "dark",
        room: [10, 11],
        rows: rows(lockA, lockB, deadEnd),
        legend: {
          "1": { part: { kind: "gate", id: "lock-a", w: 1, h: 1, style: "lock" } },
          "2": { part: { kind: "gate", id: "lock-b", w: 1, h: 1, style: "lock" } },
        },
        parts: keys,
        entries: { in: [2, 2, "s"] },
      };
      delete (d["data/areas/cellar.json"] as Files).schema;
    };
  it("passes when any order leaves a key for the lock that matters", () => {
    // two keys in the start room: whichever lock goes first, one key is left
    const ok = problems(
      dungeon("1", "2", "#", [
        { kind: "key", x: 3, y: 3 },
        { kind: "key", x: 4, y: 3 },
      ]),
    );
    expect(ok.filter((p) => p.includes("small keys"))).toEqual([]);
  });
  it("fails when opening the dead-end lock first leaves the hero stuck", () => {
    // one key in the start room, the second behind lock B: spend it on A and B never opens
    expectProblem(
      dungeon("1", "2", "#", [
        { kind: "key", x: 3, y: 3 },
        { kind: "key", x: 14, y: 2 },
      ]),
      "a wrong order of small keys can leave the hero stuck",
    );
  });
  it("counts a chest that gives a small key as a key", () => {
    const ok = problems(
      dungeon("1", "2", "#", [
        { kind: "key", x: 3, y: 3 },
        { kind: "chest", x: 4, y: 3, give: [{ give: "small-key" }] },
      ]),
    );
    expect(ok.filter((p) => p.includes("small keys"))).toEqual([]);
  });
});

describe("a boss's weakness", () => {
  const boss =
    (need: string, startItems: string[]): Mutate =>
    (d) => {
      area(d, "cellar").boss = {
        id: "mole",
        kind: "bud",
        look: "mole",
        name: "area.cellar",
        x: 10,
        y: 3,
        arena: [1, 1, 18, 5],
        hearts: 3,
        phases: [{ need }],
      } as AreaData["boss"];
      const yard = area(d, "yard");
      yard.chapter!.goal = { boss: "mole" };
      yard.chapter!.start = { area: "yard", entry: "start", items: startItems };
    };
  it("is refused when it is a tool the hero cannot have by the fight", () => {
    expectProblem(boss("gust", ["can"]), 'phase 1 needs a "gust" tool');
  });
  it("is accepted when the hero starts the chapter with that tool", () => {
    expect(problems(boss("grow", ["can"])).filter((p) => p.includes("tool"))).toEqual([]);
  });
});

describe("where a chapter's signature is first met", () => {
  it("fails when the first one is beside spikes, and passes when it is somewhere safe", () => {
    const spikes =
      (x: number): Mutate =>
      (d) => {
        const a = area(d, "yard");
        a.rows = a.rows!.map((r, y) => (y === 6 ? r.slice(0, x) + "x" + r.slice(x + 1) : r));
      };
    // the yard's signature is the plate at 26,5
    expectProblem(spikes(27), 'the signature "plate" is first met at 26,5 beside spikes');
    expect(problems(spikes(15)).filter((p) => p.includes("signature"))).toEqual([]);
  });
});

describe("the area parser", () => {
  const yard = () => fixture().data["data/areas/yard.json"] as AreaData;
  it("turns rows into tiles, legend characters into parts and floors under them", () => {
    const a = parseArea("yard", yard());
    expect(a.width).toBe(40);
    expect(a.height).toBe(11);
    expect(a.tiles[0]).toBe(T.WALL);
    expect(a.tiles[1 * 40 + 1]).toBe(T.GRASS);
    const elder = a.parts.find((p) => p.def.kind === "npc");
    expect(elder && [elder.x, elder.y]).toEqual([37, 5]);
    expect(a.tiles[5 * 40 + 37]).toBe(T.GRASS);
    expect(a.tiles[5 * 40 + 23]).toBe(T.LOCK);
    expect(a.problems).toEqual([]);
  });
  it("gives every part a unique index and id", () => {
    const a = parseArea("yard", yard());
    expect(new Set(a.parts.map((p) => p.idx)).size).toBe(a.parts.length);
    expect(new Set(a.parts.map((p) => p.id)).size).toBe(a.parts.length);
    expect(a.partById.get("keychest")?.def.kind).toBe("chest");
  });
  it("cuts the area into rooms of the default size and finds the room at a point", () => {
    const a = parseArea("yard", yard());
    expect(a.rooms.length).toBe(2);
    expect(roomAt(a, 3, 3)?.index).toBe(a.rooms[0]!.index);
    expect(roomAt(a, 30, 3)?.index).toBe(a.rooms[1]!.index);
  });
  it("reports a character that is neither a tile nor in the legend", () => {
    const d = yard();
    const a = parseArea("yard", {
      ...d,
      rows: d.rows!.map((r, y) => (y === 2 ? "#Q" + r.slice(2) : r)),
    });
    expect(a.problems.join("\n")).toContain('"Q" is not a tile or in the legend');
  });
});

describe("the depth report and the curve", () => {
  /** A chapter that is one straight corridor: walk right, open the chest, done. */
  const corridor: Mutate = (d) => {
    const a = area(d, "yard");
    a.rows = [
      "########################################",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "#......................................#",
      "########################################",
    ];
    a.legend = {};
    a.parts = [{ kind: "chest", x: 30, y: 5, give: [{ set: "done" }] }];
    a.exits = [];
    a.chapter!.challenge = 3;
  };
  it("calls a corridor flat", () => {
    const game = runtime(corridor);
    const r = playWithDepth(game.test, "yard", { maxSeconds: 120, assist: true, seed: 1 });
    expect(r.won).toBe(true);
    const flat = r.findings.filter((f) => f.kind === "flat").map((f) => f.detail);
    expect(flat.join("\n")).toContain("rooms seen");
    expect(flat.join("\n")).toContain("kinds of puzzle");
  });
  it("has no problems for a run that meets its band, and none for a lost run", () => {
    const base = {
      measures: {},
      whole: false,
      signature: "plate",
      bossFight: false,
    };
    expect(
      depthProblems({
        ...base,
        challenge: 1,
        won: true,
        rooms: 4,
        mechanics: 2,
        signatureUses: 1,
        seconds: 30,
      }),
    ).toEqual([]);
    expect(
      depthProblems({
        ...base,
        challenge: 5,
        won: false,
        rooms: 1,
        mechanics: 0,
        signatureUses: 0,
        seconds: 3,
      }),
    ).toEqual([]);
  });
  it("fails a chapter that adds nothing new, a drop in challenge, a thin finale and a game too short", () => {
    const four = ["stick", "can", "pods", "fan"];
    const out = adventureCurve(
      [
        { id: "one", challenge: 2, kinds: ["plate", "roll"], tools: [] },
        { id: "two", challenge: 1, kinds: ["plate"], tools: [] },
        { id: "end", challenge: 3, kinds: ["boss"], tools: ["can"] },
      ],
      120,
    ).join("\n");
    expect(out).toContain("two: challenge 1 drops after 2");
    expect(out).toContain("two: brings no kind of puzzle the game has not used before");
    expect(out).toContain("end: the finale uses 1 tools");
    expect(out).toContain("the whole game takes the pilot 120 s");
    expect(
      adventureCurve(
        [
          { id: "one", challenge: 1, kinds: ["plate"], tools: [] },
          { id: "end", challenge: 2, kinds: ["boss"], tools: four },
        ],
        900,
      ),
    ).toEqual([]);
  });
});

describe("the bot", () => {
  it("finishes the fixture", () => {
    const r = playLevel(runtime().test, "yard", { maxSeconds: 200, assist: true, seed: 3 });
    expect(r.findings).toEqual([]);
    expect(r.won).toBe(true);
  });
  it("finds a softlock when the goal is walled off", () => {
    // the cellar's chest sits behind a wall with no way round: the chapter can never be won
    const walled: Mutate = (d) => {
      const c = area(d, "cellar");
      c.rows = c.rows!.map((r, y) => (y === 8 ? "#..........#....#..#" : r));
      c.parts = c.parts!.filter((p) => p.kind !== "sprout");
      c.parts.push({ kind: "chest", x: 18, y: 8, give: [{ set: "done" }] });
      c.parts = c.parts.filter((p) => !(p.kind === "chest" && p.x === 15));
    };
    const r = playLevel(runtime(walled).test, "yard", { maxSeconds: 240, assist: true, seed: 3 });
    expect(r.won).toBe(false);
    expect(r.findings.map((f) => f.kind)).toContain("softlock");
    // and says where the game stood, from its own facts
    const lock = r.findings.find((f) => f.kind === "softlock")!;
    expect(lock.detail).toMatch(/\(.*screen play/);
  });
});
