/** Chapter 6: Kelpglass Grotto, the third dungeon (the Burr Line). */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  bells,
  challenge,
  block,
  box,
  chest,
  corner,
  crystal,
  enemy,
  fill,
  gate,
  petal,
  plate,
  post,
  put,
  room,
  sign,
  torch,
  waystone,
} from "./dsl.ts";

t("area.kelpglass", "Kelpglass Grotto");
t("boss.brinewhisker", "Brinewhisker");
talk("sign-burr", [
  ["hero", "A sign: Throw the burr at a post across the gap. It pulls you right over!"],
]);
talk("sign-bells2", [
  ["hero", "A sign: Ring the bells low, high, middle. Tap each with your stick."],
]);
talk("sign-pegs", [["hero", "A sign: Strike the glass crystal and the blue pegs swap places."]]);
talk("sign-whisker", [
  ["hero", "A sign: Something big sleeps in the water. Tug her whisker bell!"],
]);

const grot = (edits: [number, number, string][] = []) => box("#", "_", edits);

const inRoom = grot();

// a puddle: four tiles of deep water, a post on the far bank
let puddle = grot();
puddle = fill(puddle, 6, 1, 4, 9, "~");

// a pit with flutter moths over it
let pit = grot();
pit = fill(pit, 6, 1, 4, 9, "o");

let moth = grot();
moth = fill(moth, 14, 1, 1, 3, "#");
moth = fill(moth, 14, 7, 1, 3, "#");

let hub = grot();
hub = fill(hub, 4, 3, 2, 1, "R");
hub = fill(hub, 14, 7, 2, 1, "R");

// the peg room: a wall of blue pegs, then a pit with a post
let pegs = grot();
pegs = fill(pegs, 9, 1, 2, 9, "[");
pegs = fill(pegs, 13, 1, 3, 9, "o");

let cellar = grot();
cellar = fill(cellar, 7, 1, 4, 9, "o");

let boss = grot();
boss = fill(boss, 4, 3, 12, 5, "~");
boss = put(boss, [[19, 5, "_"]]);

export const KELPGLASS: AreaSpec = {
  id: "kelpglass",
  title: "area.kelpglass",
  kind: "dungeon",
  theme: "grotto",
  music: "amb-cave",
  floor: "stone",
  dark: true,
  grid: [
    ["in", "puddle", "pit", "moth"],
    ["cellar", "hub", "pegs", "boss"],
  ],
  rooms: {
    in: room(inRoom, "_"),
    puddle: room(puddle, "_"),
    pit: room(pit, "_"),
    moth: room(moth, "_"),
    hub: room(hub, "_"),
    cellar: room(cellar, "_"),
    pegs: room(pegs, "_"),
    boss: room(boss, "_"),
  },
  walls: [
    ["in", "cellar"],
    ["pit", "pegs"],
    ["moth", "boss"],
  ],
  parts: [
    waystone("in", 4, 7),
    torch("in", 3, 2),
    torch("in", 15, 8),
    chest("in", 16, 3, [{ give: "burr" }, { set: "map-kelpglass" }]),
    enemy("in", 12, 6, "mudbug"),
    // the puddle
    sign("puddle", 2, 3, "sign-burr"),
    post("puddle", 11, 5),
    post("puddle", 4, 5),
    torch("puddle", 12, 2),
    enemy("puddle", 3, 8, "mudbug"),
    enemy("puddle", 15, 7, "snapper"),
    petal("puddle", 16, 2),
    // the pit
    post("pit", 11, 5),
    post("pit", 4, 5),
    enemy("pit", 7, 2, "gull"),
    enemy("pit", 7, 8, "gull"),
    enemy("pit", 15, 4, "mudbug"),
    torch("pit", 15, 8),
    // the moth room: three bells
    sign("moth", 4, 8, "sign-bells2"),
    bells(
      "moth",
      [
        [4, 2],
        [8, 8],
        [12, 4],
      ],
      [0, 2, 1],
      ["g-moth"],
    ),
    gate("g-moth", "moth", 16, 4, 1, 3),
    chest("moth", 17, 5, [{ give: "bigkey-grotto" }]),
    enemy("moth", 6, 5, "gull"),
    enemy("moth", 11, 8, "snapper"),
    torch("moth", 2, 8),
    // the hub: a stone on a plate
    block("hub", 6, 5),
    plate("hub", 12, 5, ["g-hub"], true),
    gate("g-hub", "hub", 18, 4, 1, 3),
    enemy("hub", 4, 8, "snapper"),
    enemy("hub", 9, 2, "mudbug"),
    corner("hub", 2, 2),
    torch("hub", 16, 2),
    // the cellar: two posts over a pit, a fight, and a locked-away chest
    post("cellar", 5, 5),
    post("cellar", 12, 5),
    torch("cellar", 15, 2),
    torch("cellar", 3, 8),
    gate("g-cellar", "cellar", 3, 1, 1, 9),
    chest("cellar", 2, 5, [{ petal: true }]),
    challenge(
      "cellar",
      13,
      1,
      5,
      9,
      [
        { enemy: "snapper", x: 15, y: 3 },
        { enemy: "gull", x: 16, y: 7 },
        { enemy: "mudbug", x: 14, y: 8 },
        { enemy: "snapper", x: 17, y: 2 },
      ],
      ["g-cellar"],
      [{ berries: 30 }],
    ),
    // the peg room
    sign("pegs", 3, 3, "sign-pegs"),
    crystal("pegs", 4, 5),
    post("pegs", 17, 5),
    post("pegs", 11, 5),
    enemy("pegs", 5, 8, "mudbug"),
    gate("g-boss", "pegs", 18, 4, 1, 3, "biglock", "bigkey-grotto"),
    torch("pegs", 8, 2),
    // Brinewhisker
    sign("boss", 2, 2, "sign-whisker"),
    gate("bossdoor", "boss", 0, 4, 1, 3, "shutter"),
    { ...chest("boss", 17, 8, [{ petal: true }]), when: { boss: "brinewhisker" } },
  ],
  entries: { in: ["in", 3, 5, "e"], "from-pines": ["boss", 17, 5, "w"] },
  exits: [
    { room: "in", x: 1, y: 5, to: ["saltreed", "from-grotto"] },
    { room: "boss", x: 19, y: 5, to: ["highwhistle", "west"], when: { boss: "brinewhisker" } },
  ],
  chapter: {
    id: "kelpglass",
    order: 6,
    challenge: 4,
    signature: "line",
    start: {
      area: "kelpglass",
      entry: "in",
      items: ["roll", "can", "pods", "burr"],
      flags: ["willow-found", "met-hollis", "mill-done", "shore-done"],
    },
    goal: { boss: "brinewhisker" },
    done: {
      bosses: ["grumblebud", "chalkjaw"],
      visited: ["thimblewick", "burrow", "hall", "mossmere", "mill-in", "quarry", "saltreed"],
    },
  },
  boss: {
    arenaRoom: "boss",
    id: "brinewhisker",
    kind: "deep",
    look: "brinewhisker",
    name: "boss.brinewhisker",
    at: [10, 5],
    hearts: 3,
    door: "bossdoor",
    phases: [{ need: "line" }],
    reward: [{ corner: true }, { heal: true }, { story: "piece4" }],
  },
};
