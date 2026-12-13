/** Chapter 5: Saltreed Shore, an overworld of dunes, rock pools and a tide that comes and goes. */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  berries,
  block,
  box,
  challenge,
  chest,
  corner,
  enemy,
  fill,
  gate,
  npc,
  petal,
  plate,
  put,
  roller,
  room,
  scatter,
  sign,
  torch,
  waystone,
} from "./dsl.ts";

t("area.saltreed", "Saltreed Shore");
talk("sign-tide", [
  ["hero", "A sign: The sea goes out and comes in. When it is out, the sandbar is a path!"],
]);
talk("sign-dune", [["hero", "A sign: Push the big stone onto the round plate."]]);
talk("sign-pool", [["hero", "A sign: The rock wall looks tired. A pop-pod would crack it."]]);
talk("sign-rocks", [["hero", "A sign: Rolling stones keep a beat. Wait for the gap."]]);

const shoreBox = (edits: [number, number, string][] = []) => box("R", ":", edits);

let beach = shoreBox();
beach = fill(beach, 12, 2, 5, 3, "-");
beach = fill(beach, 1, 3, 5, 1, "#");
beach = fill(beach, 6, 1, 1, 2, "#");
beach = put(beach, [
  [3, 3, "%"],
  [0, 5, ":"],
]);
beach = scatter(beach, "B", 5, 11, ":", [
  [3, 4],
  [2, 5],
  [1, 5],
  [3, 5],
]);

let dune = shoreBox();
dune = fill(dune, 2, 3, 4, 1, "R");
dune = fill(dune, 14, 6, 3, 1, "R");
dune = scatter(dune, "B", 4, 12, ":");

let cove = shoreBox();
cove = fill(cove, 4, 4, 12, 3, "-");
cove = fill(cove, 13, 3, 6, 1, "#");
cove = fill(cove, 13, 1, 1, 2, "#");
cove = put(cove, [[16, 3, "%"]]);
cove = scatter(cove, "B", 3, 13, ":");

let rocks = shoreBox();
rocks = fill(rocks, 1, 3, 5, 1, "#");
rocks = fill(rocks, 6, 1, 1, 2, "#");
rocks = put(rocks, [[3, 3, "%"]]);
rocks = fill(rocks, 8, 1, 1, 3, "R");
rocks = fill(rocks, 8, 7, 1, 3, "R");

let bar = shoreBox();
bar = fill(bar, 4, 1, 12, 9, "~");
bar = fill(bar, 4, 5, 12, 1, "u");
bar = fill(bar, 1, 5, 3, 1, ":");
bar = fill(bar, 16, 5, 3, 1, ":");

let pool = shoreBox();
pool = fill(pool, 3, 6, 7, 3, "-");
pool = fill(pool, 13, 3, 6, 1, "#");
pool = fill(pool, 13, 1, 1, 2, "#");
pool = put(pool, [[16, 3, "%"]]);

const hut = put(shoreBox(), [[19, 5, ":"]]);

export const SALTREED: AreaSpec = {
  id: "saltreed",
  title: "area.saltreed",
  kind: "overworld",
  theme: "shore",
  music: "amb-shore",
  floor: "sand",
  grid: [
    ["dune", "cove", "rocks", ""],
    ["beach", "bar", "pool", "hut"],
  ],
  rooms: {
    dune: room(dune),
    cove: room(cove),
    rocks: room(rocks),
    beach: room(beach),
    bar: room(bar),
    pool: room(pool),
    hut: room(hut),
  },
  walls: [
    ["cove", "bar"],
    ["pool", "bar"],
  ],
  tide: { low: 14, high: 9 },
  parts: [
    waystone("beach", 3, 8),
    petal("beach", 2, 1),
    chest("beach", 4, 1, [{ berries: 20 }]),
    sign("beach", 8, 4, "sign-tide"),
    enemy("beach", 13, 7, "snapper"),
    enemy("beach", 6, 2, "mudbug"),
    berries("beach", 16, 8, 4),
    // the dune path: a stone onto a plate
    sign("dune", 4, 7, "sign-dune"),
    block("dune", 8, 4),
    plate("dune", 13, 8, ["g-dune"], true),
    gate("g-dune", "dune", 18, 4, 1, 3),
    enemy("dune", 6, 8, "hopper"),
    enemy("dune", 15, 3, "gull"),
    // the cove
    enemy("cove", 8, 8, "snapper"),
    enemy("cove", 14, 2, "gull"),
    berries("dune", 16, 8, 4),
    chest("cove", 10, 2, [{ give: "small-key" }]),
    chest("cove", 16, 1, [{ berries: 30 }]),
    chest("rocks", 3, 1, [{ berries: 30 }]),
    challenge(
      "cove",
      2,
      7,
      16,
      3,
      [
        { enemy: "snapper", x: 5, y: 8 },
        { enemy: "hopper", x: 9, y: 8 },
        { enemy: "snapper", x: 13, y: 8 },
        { enemy: "thistle", x: 16, y: 8 },
      ],
      ["g-pool"],
      [{ petal: true }],
    ),
    corner("cove", 2, 8),
    // the rocks
    sign("rocks", 5, 6, "sign-rocks"),
    roller("rocks", 1, 3, [18, 3], 5),
    roller("rocks", 18, 7, [1, 7], 6, 2),
    enemy("rocks", 12, 5, "thistle"),
    // the sandbar
    enemy("bar", 2, 3, "gull"),
    waystone("bar", 2, 2),
    chest("bar", 17, 2, [{ give: "small-key" }]),
    petal("bar", 17, 8),
    chest("bar", 2, 8, [{ berries: 25 }]),
    // the rock pools
    sign("pool", 3, 4, "sign-pool"),
    enemy("pool", 5, 7, "snapper"),
    enemy("pool", 8, 2, "mudbug"),
    corner("pool", 16, 1),
    gate("g-pool", "pool", 18, 4, 1, 3),
    chest("pool", 17, 7, [{ petal: true }]),
    // Ottoline's hut and the way on
    gate("g-hut", "hut", 1, 4, 1, 3, "lock"),
    npc("hut", 5, 3, "ottoline"),
    torch("hut", 14, 2),
    chest("hut", 15, 4, [{ set: "shore-done" }, { berries: 30 }]),
  ],
  entries: {
    west: ["beach", 2, 5, "e"],
    "from-grotto": ["hut", 17, 5, "w"],
  },
  exits: [
    { room: "beach", x: 0, y: 5, to: ["quarry", "from-shore"] },
    { room: "hut", x: 19, y: 5, to: ["kelpglass", "in"], when: { flag: "shore-done" } },
  ],
  chapter: {
    id: "saltreed",
    order: 5,
    challenge: 3,
    signature: "pop",
    start: {
      area: "saltreed",
      entry: "west",
      items: ["roll", "can", "pods"],
      flags: ["willow-found", "met-hollis", "mill-done"],
    },
    goal: { flag: "shore-done" },
    done: {
      bosses: ["grumblebud", "chalkjaw"],
      visited: ["thimblewick", "burrow", "hall", "mossmere", "mill-in", "quarry"],
    },
  },
};
