/** Chapter 7: Highwhistle Pines, a snowy mountain of ice slides, chasms and the Leaf Fan. */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  bells,
  berries,
  block,
  box,
  challenge,
  chest,
  corner,
  enemy,
  fill,
  gate,
  item,
  petal,
  plate,
  post,
  put,
  roller,
  room,
  scatter,
  sign,
  sw,
  torch,
  waystone,
} from "./dsl.ts";

t("area.highwhistle", "Highwhistle Pines");
talk("sign-ice", [["hero", "A sign: Ice is slippery! You slide until something stops you."]]);
talk("sign-lake", [["hero", "A sign: The frozen lake. Slide, turn at the corner, slide again."]]);
talk("sign-chasm", [["hero", "A sign: A long way down. Posts on both banks. Throw the burr!"]]);
talk("sign-fan", [
  ["hero", "A sign: The top of the mountain. The wind here is very, very strong."],
]);
talk("sign-snowball", [["hero", "A sign: Snowballs roll down the pass. Run between them."]]);

const snowBox = (edits: [number, number, string][] = []) => box("T", ";", edits);

let pass = put(snowBox(), [[0, 5, ";"]]);
pass = fill(pass, 8, 1, 1, 3, "T");
pass = fill(pass, 8, 7, 1, 3, "T");
pass = scatter(pass, "T", 6, 21, ";", [[2, 5]]);

let slope = snowBox();
slope = fill(slope, 1, 4, 18, 1, "T");
slope = fill(slope, 1, 6, 18, 1, "T");
slope = fill(slope, 2, 5, 16, 1, "i");
// a gap up to the sign, and one down to the far bank where the petal is
slope = put(slope, [
  [1, 4, ";"],
  [18, 6, ";"],
]);

let posts = snowBox();
posts = fill(posts, 6, 1, 4, 9, "o");

let hut = snowBox();
hut = scatter(hut, "T", 5, 22, ";");

let peak = snowBox();
peak = put(peak, [[19, 5, ";"]]);

let cabin = snowBox();
cabin = fill(cabin, 12, 1, 1, 9, "T");
cabin = scatter(cabin, "T", 4, 24, ";");

let ridge = snowBox();
ridge = fill(ridge, 12, 3, 1, 5, "T");
ridge = scatter(ridge, "T", 5, 23, ";");

let lake = snowBox();
lake = fill(lake, 3, 1, 14, 9, "~");
lake = fill(lake, 3, 2, 14, 1, "i");
lake = fill(lake, 3, 8, 14, 1, "i");

let cave = snowBox();
cave = fill(cave, 13, 3, 6, 1, "#");
cave = fill(cave, 13, 1, 1, 2, "#");
cave = put(cave, [[16, 3, "%"]]);

export const HIGHWHISTLE: AreaSpec = {
  id: "highwhistle",
  title: "area.highwhistle",
  kind: "overworld",
  theme: "pines",
  music: "amb-wind",
  floor: "snow",
  grid: [
    ["ridge", "lake", "cave", "peak"],
    ["pass", "slope", "posts", "hut"],
    ["", "", "", "cabin"],
  ],
  rooms: {
    ridge: room(ridge),
    lake: room(lake),
    cave: room(cave),
    peak: room(peak),
    pass: room(pass),
    slope: room(slope),
    posts: room(posts),
    hut: room(hut),
    cabin: room(cabin),
  },
  links: [
    ["pass", "slope"],
    ["slope", "posts"],
    ["posts", "hut"],
    ["hut", "peak"],
    ["hut", "cabin"],
    ["pass", "ridge"],
    ["ridge", "lake"],
    ["posts", "cave"],
  ],
  parts: [
    waystone("pass", 3, 8),
    sign("pass", 5, 4, "sign-snowball"),
    roller("pass", 1, 3, [18, 3], 5),
    roller("pass", 18, 7, [1, 7], 6, 2),
    enemy("pass", 13, 3, "snowrunt"),
    enemy("pass", 14, 8, "snowrunt"),
    berries("pass", 16, 5, 4),
    challenge(
      "pass",
      13,
      1,
      6,
      9,
      [
        { enemy: "snowrunt", x: 15, y: 2 },
        { enemy: "wisp", x: 16, y: 8 },
        { enemy: "snowrunt", x: 17, y: 5 },
        { enemy: "snowrunt", x: 14, y: 9 },
      ],
      [],
      [{ berries: 20 }],
    ),
    // the slope
    sign("slope", 1, 3, "sign-ice"),
    enemy("slope", 10, 2, "snowrunt"),
    enemy("slope", 10, 8, "snowrunt"),
    petal("slope", 17, 8),
    // the chasm
    sign("posts", 3, 3, "sign-chasm"),
    post("posts", 4, 5),
    post("posts", 11, 5),
    gate("g-posts", "posts", 17, 4, 1, 3),
    challenge(
      "posts",
      11,
      1,
      6,
      9,
      [
        { enemy: "snowrunt", x: 13, y: 3 },
        { enemy: "wisp", x: 15, y: 7 },
        { enemy: "snowrunt", x: 14, y: 8 },
        { enemy: "snowrunt", x: 16, y: 2 },
      ],
      ["g-posts"],
      [{ berries: 20 }],
    ),
    enemy("posts", 14, 8, "wisp"),
    torch("posts", 16, 2),
    // the ridge: Pim and Posy's kite
    sign("ridge", 5, 3, "sign-lake"),
    item("ridge", 15, 3, [{ set: "kite" }], "scrap"),
    block("ridge", 8, 5),
    plate("ridge", 15, 8, ["g-ridge"], true),
    gate("g-ridge", "ridge", 18, 4, 1, 3),
    enemy("ridge", 7, 7, "snowrunt"),
    enemy("ridge", 16, 7, "wisp"),
    challenge(
      "ridge",
      13,
      1,
      5,
      9,
      [
        { enemy: "snowrunt", x: 14, y: 2 },
        { enemy: "wisp", x: 16, y: 6 },
        { enemy: "snowrunt", x: 17, y: 9 },
      ],
      [],
      [{ berries: 20 }],
    ),
    // the frozen lake
    chest("lake", 18, 5, [{ give: "small-key" }]),
    petal("lake", 18, 9),
    torch("lake", 1, 2),
    // the cave behind a cracked wall
    corner("cave", 16, 1),
    enemy("cave", 5, 3, "wisp"),
    enemy("cave", 7, 8, "snowrunt"),
    chest("cave", 17, 7, [{ berries: 30 }]),
    challenge(
      "cave",
      2,
      6,
      9,
      4,
      [
        { enemy: "snowrunt", x: 4, y: 8 },
        { enemy: "wisp", x: 8, y: 7 },
        { enemy: "snowrunt", x: 9, y: 9 },
      ],
      [],
      [{ petal: true }],
    ),
    // the cabin: a timed knob and a gate that will not stay open
    sw("cabin", 3, 8, ["g-cabin"], 14, ["cabin", 16, 5]),
    gate("g-cabin", "cabin", 12, 4, 1, 3),
    chest("cabin", 17, 5, [{ give: "small-key" }]),
    enemy("cabin", 5, 3, "snowrunt"),
    enemy("cabin", 8, 7, "wisp"),
    torch("cabin", 16, 2),
    challenge(
      "hut",
      1,
      1,
      7,
      9,
      [
        { enemy: "snowrunt", x: 3, y: 3 },
        { enemy: "wisp", x: 5, y: 7 },
        { enemy: "snowrunt", x: 2, y: 8 },
      ],
      [],
      [{ berries: 20 }],
    ),
    // the hut and the way up
    torch("hut", 14, 2),
    bells(
      "hut",
      [
        [4, 2],
        [9, 8],
        [13, 3],
      ],
      [1, 0, 2],
      ["g-hut"],
    ),
    gate("g-hut", "hut", 16, 4, 1, 3),
    chest("hut", 17, 5, [{ give: "small-key" }]),
    chest("hut", 17, 9, [{ berries: 25 }]),
    enemy("hut", 8, 7, "snowrunt"),
    gate("g-peak", "peak", 9, 9, 2, 1, "lock"),
    sign("peak", 6, 4, "sign-fan"),
    gate("g-peak2", "peak", 13, 1, 1, 9, "lock"),
    chest("peak", 17, 5, [{ give: "fan" }, { berries: 30 }]),
    gate("g-peak3", "peak", 16, 1, 1, 9, "lock"),
    torch("peak", 4, 2),
    torch("peak", 15, 2),
  ],
  entries: {
    west: ["pass", 2, 5, "e"],
    "from-edge": ["peak", 17, 5, "w"],
  },
  exits: [
    { room: "pass", x: 0, y: 5, to: ["kelpglass", "from-pines"] },
    { room: "peak", x: 19, y: 5, to: ["edge", "in"], when: { has: "fan" } },
  ],
  chapter: {
    id: "highwhistle",
    order: 7,
    challenge: 4,
    signature: "ice",
    start: {
      area: "highwhistle",
      entry: "west",
      items: ["roll", "can", "pods", "burr"],
      flags: ["willow-found", "met-hollis", "mill-done", "shore-done"],
    },
    goal: { has: "fan" },
    done: {
      bosses: ["grumblebud", "chalkjaw", "brinewhisker"],
      visited: [
        "thimblewick",
        "burrow",
        "hall",
        "mossmere",
        "mill-in",
        "quarry",
        "saltreed",
        "kelpglass",
      ],
    },
  },
};
