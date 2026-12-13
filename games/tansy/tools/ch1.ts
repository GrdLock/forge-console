/** Chapter 1: Thimblewick Green (the village and the meadow) and the hall. */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  RH,
  RW,
  berries,
  bells,
  box,
  chest,
  corner,
  enemy,
  fill,
  gate,
  npc,
  petal,
  put,
  room,
  scatter,
  scrap,
  sign,
  waystone,
} from "./dsl.ts";

t("area.thimblewick", "Thimblewick Green");
t("area.hall", "The Mapmakers' Hall");
t("npc.sign", "Sign");

talk("sign-roll", [["hero", "A sign: Press {btn:b} to roll. A good roll breaks a clod!"]]);
talk("sign-bells", [["hero", "Two bells and a gate. Maybe the bells ring in the right order."]]);
talk("sign-hall", [["hero", "The Mapmakers' Hall. The Great Map hangs inside."]]);
talk("sign-map", [
  ["hero", "The Great Map is in pieces. Four torn corners are blowing about the valley."],
]);
talk("sign-willow", [
  ["hero", "A sign: The old willow. Do not go down in the roots without a can."],
]);

const G = ".";
const treeBox = (edits: [number, number, string][] = []) => box("T", G, edits);

// ---- rooms ---------------------------------------------------------------------------------
let home = treeBox();
home = fill(home, 3, 1, 5, 3, "#");
home = fill(home, 1, 5, 17, 1, ",");
home = put(home, [
  [5, 4, ","],
  [5, 3, ","],
]);
// the clod nook
home = fill(home, 13, 7, 5, 1, "h");
home = fill(home, 13, 9, 5, 1, "h");
home = put(home, [
  [13, 8, "&"],
  [17, 8, "h"],
]);
home = scatter(home, "B", 3, 11);
home = scatter(home, "T", 5, 12);

let square = treeBox();
square = fill(square, 1, 5, 18, 1, ",");
square = fill(square, 9, 1, 2, 9, ",");
square = fill(square, 13, 1, 5, 3, "#");
square = put(square, [
  [15, 3, ","],
  [15, 4, ","],
]);
square = scatter(square, "B", 3, 21);
square = scatter(square, "T", 4, 22);

let orchard = treeBox();
orchard = fill(orchard, 9, 1, 2, 9, ",");
orchard = scatter(
  orchard,
  "T",
  9,
  31,
  ".",
  [
    [16, 5],
    [15, 5],
    [17, 5],
    [16, 6],
    [15, 6],
    [17, 6],
  ],
  false,
);
orchard = scatter(orchard, "B", 5, 32);
orchard = fill(orchard, 14, 1, 4, 1, "h");
orchard = fill(orchard, 14, 4, 4, 1, "h");
orchard = fill(orchard, 14, 1, 1, 4, "h");
orchard = fill(orchard, 17, 1, 1, 4, "h");
orchard = put(orchard, [
  [15, 4, "h"],
  [16, 4, "B"],
]);

let meadow = treeBox();
meadow = fill(meadow, 1, 5, 18, 1, ",");
meadow = fill(meadow, 9, 1, 2, 9, ",");
meadow = fill(meadow, 14, 1, 1, 9, "h");
meadow = put(meadow, [[14, 5, "&"]]);
meadow = scatter(meadow, "B", 4, 41);
meadow = scatter(meadow, "T", 4, 42);

let ledge = treeBox();
ledge = fill(ledge, 3, 4, 12, 1, "v");
ledge = put(ledge, [
  [1, 4, "."],
  [2, 4, "."],
]);
ledge = fill(ledge, 15, 4, 3, 1, "h");
ledge = fill(ledge, 1, 5, 18, 1, ",");
ledge = fill(ledge, 9, 1, 2, 3, ",");
ledge = scatter(ledge, "B", 3, 51);

let willow = treeBox();
willow = fill(willow, 1, 5, 12, 1, ",");
willow = fill(willow, 11, 1, 8, 8, "T");
willow = fill(willow, 13, 2, 5, 5, ".");
willow = fill(willow, 11, 5, 3, 1, ",");
willow = put(willow, [
  [17, 3, "s"],
  [19, 5, ","],
]);
willow = fill(willow, 11, 5, 9, 1, ",");
willow = scatter(willow, "B", 3, 61);

export const THIMBLEWICK: AreaSpec = {
  id: "thimblewick",
  title: "area.thimblewick",
  kind: "overworld",
  theme: "village",
  music: "happy-tune",
  floor: "grass",
  grid: [
    ["home", "square", "orchard", ""],
    ["", "meadow", "ledge", "willow"],
  ],
  rooms: {
    home: room(home),
    square: room(square),
    orchard: room(orchard),
    meadow: room(meadow),
    ledge: room(ledge),
    willow: room(willow),
  },
  walls: [["orchard", "ledge"]],
  parts: [
    waystone("home", 3, 7),
    sign("home", 6, 5, "sign-roll"),
    chest("home", 15, 8, [{ berries: 15 }]),
    npc("square", 12, 6, "hollis"),
    npc("square", 7, 7, "burdock"),
    sign("square", 17, 5, "sign-map"),
    sign("square", 13, 4, "sign-hall"),
    {
      ...scrap(
        "square",
        14,
        7,
        [
          ["meadow", 9, 5],
          ["meadow", 15, 5],
          ["ledge", 5, 5],
          ["ledge", 16, 5],
          ["willow", 7, 5],
          ["willow", 12, 5],
        ],
        [],
        [{ set: "willow-found" }],
      ),
      when: { flag: "met-hollis" },
    },
    enemy("meadow", 5, 8, "mudbug"),
    enemy("meadow", 6, 2, "mudbug"),
    enemy("meadow", 17, 8, "thistle"),
    berries("meadow", 17, 2, 3),
    enemy("ledge", 6, 2, "mudbug"),
    bells(
      "ledge",
      [
        [4, 2],
        [14, 2],
      ],
      [0, 1],
      ["g-ledge"],
    ),
    sign("ledge", 8, 2, "sign-bells"),
    gate("g-ledge", "ledge", 18, 4, 1, 3),
    waystone("ledge", 3, 7),
    enemy("orchard", 5, 7, "thistle"),
    enemy("orchard", 14, 7, "mudbug"),
    petal("orchard", 16, 2),
    corner("orchard", 16, 3),
    sign("willow", 8, 4, "sign-willow"),
    gate("g-east", "willow", 18, 5, 1, 1, "door", undefined, { not: { boss: "grumblebud" } }),
  ],
  entries: {
    home: ["home", 4, 5, "e"],
    hall: ["square", 15, 4, "s"],
    willow: ["willow", 16, 4, "s"],
    east: ["willow", 17, 5, "w"],
  },
  exits: [
    { room: "square", x: 15, y: 3, to: ["hall", "in"] },
    { room: "willow", x: 17, y: 3, to: ["burrow", "in"] },
    { room: "willow", x: 19, y: 5, to: ["mossmere", "west"], when: { boss: "grumblebud" } },
  ],
  chapter: {
    id: "thimblewick",
    order: 1,
    challenge: 1,
    signature: "roll",
    start: { area: "thimblewick", entry: "home" },
    goal: { flag: "willow-found" },
  },
};

// ---- the hall --------------------------------------------------------------------------------
let hall = box("#", "'");
hall = fill(hall, 4, 1, 12, 2, "_");
// the map-shaped door to the Margin, the bonus, in the corner
hall = put(hall, [[17, 1, "s"]]);

export const HALL: AreaSpec = {
  id: "hall",
  title: "area.hall",
  kind: "interior",
  theme: "village",
  music: "happy-tune",
  floor: "wood",
  grid: [["hall"]],
  rooms: { hall: room(hall, "'") },
  parts: [
    sign("hall", 10, 1, "sign-map"),
    chest("hall", 16, 8, [{ berries: 20 }]),
    corner("hall", 3, 8),
    sign("hall", 15, 1, "sign-margin-door"),
    gate("g-margin", "hall", 17, 1, 1, 1, "door", undefined, { not: { corners: 16 } }),
  ],
  entries: { in: ["hall", 10, 7, "n"], margin: ["hall", 17, 2, "s"] },
  exits: [
    { room: "hall", x: 9, y: 9, w: 2, to: ["thimblewick", "hall"] },
    { room: "hall", x: 17, y: 1, to: ["margin", "in"], when: { corners: 16 } },
  ],
};

void RH;
void RW;
