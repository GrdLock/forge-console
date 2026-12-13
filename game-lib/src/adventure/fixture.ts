/** A small adventure for the library's own tests: two areas, a key and a lock, a plate and a gate, a block on a heavy plate, a sprout across a pit, a talk and a fight. */
import { REQUIRED_UI } from "./area-check.ts";

const area1 = [
  "########################################",
  "#......................#.......#.......#",
  "#......................#.......#.......#",
  "#......................#.......#.......#",
  "#......................#.......G.......#",
  "#......................L.......#.....N.#",
  "#......................#.......#.......#",
  "#......................#.......#.......#",
  "#......................#...E...#.......#",
  "#......................#.......#.......#",
  "########################################",
];

export const FIXTURE_FILES = {
  "data/world.json": {
    schema: "adventure.world",
    value: {
      start: { area: "yard", entry: "start" },
      chapters: ["yard"],
    },
  },
  "data/items.json": {
    schema: "adventure.items",
    value: {
      can: { name: "item.can", desc: "item.can-desc", look: "can", kind: "grow" },
    },
  },
  "data/enemies.json": {
    schema: "adventure.enemies",
    value: { slime: { look: "slime", hearts: 2, speed: 2, brain: "chase" } },
  },
  "data/npcs.json": {
    schema: "adventure.npcs",
    value: {
      elder: { look: "elder", name: "npc.elder", talk: [{ start: "elder" }] },
    },
  },
  "data/dialogue.json": {
    schema: "adventure.dialogue",
    value: {
      elder: {
        start: "a",
        nodes: {
          a: {
            speaker: "elder",
            say: "d.elder1",
            choices: [
              { text: "d.yes", yes: true, go: "b", do: [{ give: "can" }] },
              { text: "d.no" },
            ],
          },
          b: { speaker: "elder", say: "d.elder2" },
        },
      },
    },
  },
  "data/areas/yard.json": {
    schema: "adventure.area",
    value: {
      title: "area.yard",
      kind: "overworld",
      theme: "meadow",
      background: "sky",
      rows: area1,
      legend: {
        N: { npc: "elder" },
        E: { enemy: "slime" },
        L: { part: { kind: "gate", w: 1, h: 2, style: "lock" } },
        G: { part: { kind: "gate", id: "gate", w: 1, h: 3, style: "door" } },
      },
      parts: [
        { kind: "chest", id: "keychest", x: 10, y: 3, give: [{ give: "small-key" }] },
        { kind: "plate", x: 26, y: 5, opens: ["gate"] },
      ],
      entries: { start: [2, 5, "e"], back: [36, 5, "w"] },
      exits: [{ x: 38, y: 8, w: 1, h: 1, to: ["cellar", "in"] }],
      chapter: {
        id: "yard",
        order: 1,
        challenge: 1,
        signature: "plate",
        start: { area: "yard", entry: "start" },
        goal: { flag: "done" },
      },
    },
  },
  "data/areas/cellar.json": {
    schema: "adventure.area",
    value: {
      title: "area.cellar",
      kind: "dungeon",
      theme: "cellar",
      background: "dark",
      rows: [
        "####################",
        "#..................#",
        "#..................#",
        "#..................#",
        "#..................#",
        "#....K.......P.....#",
        "#..................#",
        "####################",
        "#.........ooo......#",
        "####################",
        "####################",
      ],
      legend: {
        K: { part: { kind: "block" } },
        P: { part: { kind: "plate", id: "hp", heavy: true, opens: ["bar"] } },
      },
      parts: [
        { kind: "gate", id: "bar", x: 1, y: 7, w: 1, h: 1, style: "door" },
        { kind: "sprout", x: 9, y: 8, dir: "e", len: 3 },
        {
          kind: "chest",
          x: 15,
          y: 8,
          give: [{ set: "done" }],
        },
      ],
      entries: { in: [2, 2, "s"] },
    },
  },
} as const;

/** The pieces a runtime context needs, from the fixture's files. */
export function fixtureContext(): {
  data: Record<string, unknown>;
  schemas: Record<string, string>;
  text: Record<string, string>;
} {
  const data: Record<string, unknown> = {};
  const schemas: Record<string, string> = {};
  for (const [path, f] of Object.entries(FIXTURE_FILES)) {
    data[path] = f.value;
    schemas[path] = f.schema;
  }
  const text: Record<string, string> = {};
  for (const k of REQUIRED_UI) text[k] = k;
  for (const k of [
    "item.can",
    "item.can-desc",
    "npc.elder",
    "d.elder1",
    "d.elder2",
    "d.yes",
    "d.no",
    "area.yard",
    "area.cellar",
  ])
    text[k] = `Some words for ${k}`;
  return { data, schemas, text };
}
