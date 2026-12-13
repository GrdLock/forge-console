/** Chapter 3: Mossmere Meadows (creeks, a mill and the ducklings) and the mill inside. */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  berries,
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
  sign,
  sprout,
  sw,
  waystone,
} from "./dsl.ts";

t("area.mossmere", "Mossmere Meadows");
t("area.mill", "The Old Mill");
talk("sign-shallows", [["hero", "A sign: Shallow water is safe to wade, but it slows you down."]]);
talk("sign-creek", [["hero", "A sign: Deep water. A little sprout by the bank could help."]]);
talk("sign-sluice", [
  ["hero", "A sign: Hit the knob and the sluice gate opens for a short while. Be quick!"],
]);
talk("sign-ridge", [["hero", "A sign: Ducklings like to hide up on the ridge."]]);

const meadowBox = (edits: [number, number, string][] = []) => box("T", ".", edits);

let ford = meadowBox([[0, 5, ","]]);
ford = fill(ford, 1, 5, 11, 1, ",");
ford = fill(ford, 12, 1, 3, 9, "-");
ford = fill(ford, 15, 5, 4, 1, ",");
ford = scatter(ford, "B", 4, 3);
ford = scatter(ford, "T", 3, 4);

let creek = meadowBox();
creek = fill(creek, 12, 1, 4, 9, "~");
creek = fill(creek, 1, 5, 11, 1, ",");
creek = fill(creek, 16, 5, 3, 1, ",");
creek = scatter(creek, "B", 4, 5);

let reeds = meadowBox();
reeds = fill(reeds, 8, 1, 3, 9, "~");
reeds = fill(reeds, 1, 5, 7, 1, ",");
reeds = fill(reeds, 11, 5, 8, 1, ",");
reeds = scatter(reeds, "B", 5, 6);

let mill = meadowBox();
mill = fill(mill, 8, 1, 1, 3, "~");
mill = fill(mill, 8, 7, 1, 3, "~");
mill = fill(mill, 13, 1, 6, 3, "#");
mill = put(mill, [[16, 3, "s"]]);
mill = fill(mill, 1, 5, 17, 1, ",");
mill = put(mill, [[16, 4, ","]]);
mill = scatter(mill, "B", 3, 7);

let hill = meadowBox();
hill = fill(hill, 9, 1, 2, 9, ",");
hill = fill(hill, 13, 1, 5, 1, "h");
hill = fill(hill, 13, 4, 5, 1, "h");
hill = fill(hill, 13, 1, 1, 4, "h");
hill = fill(hill, 17, 1, 1, 4, "h");
hill = put(hill, [[15, 4, "B"]]);
hill = scatter(
  hill,
  "T",
  8,
  8,
  ".",
  [
    [15, 5],
    [14, 5],
    [16, 5],
    [15, 6],
  ],
  false,
);
hill = fill(hill, 11, 5, 8, 1, ",");

let ridge = meadowBox();
ridge = fill(ridge, 1, 5, 18, 1, ",");
ridge = scatter(ridge, "B", 5, 9);
ridge = scatter(ridge, "T", 4, 10);
ridge = put(ridge, [[19, 5, ","]]);

export const MOSSMERE: AreaSpec = {
  id: "mossmere",
  title: "area.mossmere",
  kind: "overworld",
  theme: "meadow",
  music: "forest-walk",
  floor: "grass",
  grid: [
    ["", "hill", "ridge", ""],
    ["ford", "creek", "reeds", "mill"],
  ],
  rooms: {
    ford: room(ford),
    creek: room(creek),
    reeds: room(reeds),
    mill: room(mill),
    hill: room(hill),
    ridge: room(ridge),
  },
  walls: [["ridge", "reeds"]],
  parts: [
    waystone("ford", 3, 3),
    npc("ford", 5, 7, "mother-quack"),
    sign("ford", 9, 4, "sign-shallows"),
    npc("ford", 17, 8, "duck1"),
    enemy("ford", 6, 2, "mudbug"),
    sign("creek", 10, 4, "sign-creek"),
    sprout("creek", 11, 5, "e", 4),
    enemy("creek", 4, 3, "mudbug"),
    enemy("creek", 5, 8, "thistle"),
    enemy("creek", 17, 3, "gull"),
    chest("creek", 17, 8, [{ berries: 20 }]),
    sprout("reeds", 7, 5, "e", 3),
    enemy("reeds", 3, 3, "hopper"),
    enemy("reeds", 15, 3, "gull"),
    enemy("reeds", 16, 8, "hopper"),
    berries("reeds", 16, 5, 4),
    waystone("reeds", 3, 8),
    sign("mill", 5, 4, "sign-sluice"),
    sw("mill", 3, 8, ["sluice"], 16, ["mill", 11, 5]),
    sw("mill", 12, 8, ["sluice"], 16),
    gate("sluice", "mill", 8, 4, 1, 3),
    enemy("mill", 4, 3, "thistle"),
    petal("hill", 16, 3),
    corner("hill", 16, 2),
    npc("hill", 4, 3, "duck2"),
    enemy("hill", 5, 8, "mudbug"),
    sign("ridge", 5, 4, "sign-ridge"),
    gate("g-quarry", "ridge", 18, 5, 1, 1, "door", undefined, { not: { flag: "mill-done" } }),
    npc("ridge", 15, 3, "duck3"),
    berries("ridge", 10, 8, 4),
    enemy("ridge", 7, 3, "thistle"),
  ],
  entries: {
    west: ["ford", 2, 5, "e"],
    "mill-out": ["mill", 16, 4, "s"],
    "quarry-out": ["ridge", 17, 5, "w"],
  },
  exits: [
    { room: "ford", x: 0, y: 5, to: ["thimblewick", "east"] },
    { room: "mill", x: 16, y: 3, to: ["mill-in", "in"] },
    { room: "ridge", x: 19, y: 5, to: ["quarry", "in"], when: { flag: "mill-done" } },
  ],
  chapter: {
    id: "mossmere",
    order: 3,
    challenge: 2,
    signature: "grow",
    start: {
      area: "mossmere",
      entry: "west",
      items: ["roll", "can"],
      flags: ["willow-found", "met-hollis"],
    },
    goal: { flag: "mill-done" },
    done: { bosses: ["grumblebud"], visited: ["thimblewick", "burrow", "hall"] },
  },
};

// ---- inside the mill -------------------------------------------------------------------------
let inside = box("#", "'");
inside = fill(inside, 3, 2, 3, 2, "_");

export const MILL_IN: AreaSpec = {
  id: "mill-in",
  title: "area.mill",
  kind: "interior",
  theme: "meadow",
  music: "forest-walk",
  floor: "wood",
  grid: [["in"]],
  rooms: { in: room(inside, "'") },
  parts: [
    chest("in", 10, 3, [{ corner: true }, { set: "mill-done" }, { story: "piece2" }]),
    chest("in", 16, 8, [{ berries: 25 }]),
  ],
  entries: { in: ["in", 10, 7, "n"] },
  exits: [{ room: "in", x: 9, y: 9, w: 2, to: ["mossmere", "mill-out"] }],
};
