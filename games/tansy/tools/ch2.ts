/** Chapter 2: Willow Burrow, the first dungeon (the Watering Can). */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  berries,
  block,
  box,
  chest,
  corner,
  enemy,
  fill,
  gate,
  petal,
  plate,
  put,
  room,
  sign,
  sprout,
  torch,
  waystone,
} from "./dsl.ts";

t("area.burrow", "Willow Burrow");
t("boss.grumblebud", "Grumblebud");
talk("sign-can", [["hero", "A sign: A little can for little sprouts. Water them and watch."]]);
talk("sign-lock", [["hero", "A great door. It wants a big root key."]]);
talk("sign-sprout", [["hero", "A tiny sprout by the water. Face it and use the can."]]);

const W = "#";
const F = "_";
const dungeonBox = (edits: [number, number, string][] = []) => box(W, F, edits);

let inRoom = dungeonBox([[1, 5, "s"]]);
inRoom = fill(inRoom, 5, 1, 1, 3, "R");

let hall = dungeonBox();
hall = fill(hall, 5, 3, 2, 1, "R");
hall = fill(hall, 13, 7, 2, 1, "R");
hall = put(hall, [
  [2, 1, "B"],
  [1, 2, "B"],
]);

let cache = dungeonBox();
cache = fill(cache, 14, 1, 1, 9, "#");
cache = put(cache, [
  [14, 4, "_"],
  [14, 5, "_"],
  [14, 6, "_"],
]);
cache = fill(cache, 3, 1, 1, 4, "#");

let wells = dungeonBox();
wells = fill(wells, 13, 1, 3, 9, "~");
wells = fill(wells, 3, 7, 3, 1, "R");

let roots = dungeonBox();
roots = fill(roots, 5, 1, 3, 9, "~");
roots = fill(roots, 10, 2, 1, 3, "R");
roots = fill(roots, 12, 7, 3, 1, "R");

let key = dungeonBox();
key = fill(key, 1, 4, 18, 3, "~");
key = put(key, [
  [5, 8, "R"],
  [14, 8, "R"],
  [4, 2, "R"],
  [15, 2, "R"],
]);

let boss = dungeonBox();
boss = put(boss, [
  [3, 2, "R"],
  [16, 2, "R"],
  [3, 8, "R"],
  [16, 8, "R"],
]);

export const BURROW: AreaSpec = {
  id: "burrow",
  title: "area.burrow",
  kind: "dungeon",
  theme: "burrow",
  music: "amb-cave",
  floor: "stone",
  grid: [
    ["in", "hall", "cache", ""],
    ["", "wells", "roots", "boss"],
    ["", "", "key", ""],
  ],
  rooms: {
    in: room(inRoom, F),
    hall: room(hall, F),
    cache: room(cache, F),
    wells: room(wells, F),
    roots: room(roots, F),
    key: room(key, F),
    boss: room(boss, F),
  },
  walls: [["cache", "roots"]],
  parts: [
    waystone("in", 4, 7),
    torch("in", 3, 2),
    torch("hall", 16, 2),
    enemy("hall", 14, 4, "mudbug"),
    enemy("hall", 5, 8, "mudbug"),
    corner("hall", 1, 1),
    // the cache: a block on a plate opens the way to the can
    sign("cache", 4, 5, "sign-can"),
    block("cache", 6, 4),
    plate("cache", 6, 8, ["g-cache"], true),
    gate("g-cache", "cache", 14, 4, 1, 3),
    chest("cache", 17, 5, [{ give: "can" }]),
    torch("cache", 17, 2),
    // wells: the first sprout bridge to a key
    sign("wells", 9, 3, "sign-sprout"),
    sprout("wells", 12, 5, "e", 3),
    chest("wells", 17, 2, [{ give: "small-key" }, { set: "map-burrow" }]),
    enemy("wells", 6, 4, "mudbug"),
    berries("wells", 17, 8, 3),
    // roots: a second water to cross, beetles about
    sprout("roots", 4, 5, "e", 3),
    enemy("roots", 9, 2, "thistle"),
    enemy("roots", 9, 8, "mudbug"),
    enemy("roots", 16, 3, "mudbug"),
    gate("g-key", "roots", 9, 9, 2, 1, "lock"),
    gate("g-boss", "roots", 18, 4, 1, 3, "biglock", "bigkey-willow"),
    sign("roots", 17, 7, "sign-lock"),
    waystone("roots", 17, 9),
    petal("roots", 17, 1),
    // the key room
    sprout("key", 9, 3, "s", 3),
    chest("key", 15, 8, [{ give: "bigkey-willow" }]),
    enemy("key", 5, 2, "thistle"),
    enemy("key", 13, 2, "mudbug"),
    enemy("key", 8, 8, "mudbug"),
    torch("key", 11, 1),
    // Grumblebud
    sprout("boss", 4, 3, "e", 1, "bridge", true),
    sprout("boss", 15, 3, "e", 1, "bridge", true),
    sprout("boss", 4, 8, "e", 1, "bridge", true),
    sprout("boss", 15, 8, "e", 1, "bridge", true),
    gate("bossdoor", "boss", 0, 4, 1, 3, "shutter"),
    { ...chest("boss", 10, 9, [{ petal: true }]), when: { boss: "grumblebud" } },
  ],
  entries: {
    in: ["in", 3, 5, "e"],
  },
  exits: [{ room: "in", x: 1, y: 5, to: ["thimblewick", "willow"] }],
  chapter: {
    id: "burrow",
    order: 2,
    challenge: 2,
    signature: "grow",
    start: { area: "thimblewick", entry: "willow", flags: ["willow-found", "met-hollis"] },
    goal: { boss: "grumblebud" },
    done: { visited: ["thimblewick"] },
  },
  boss: {
    arenaRoom: "boss",
    id: "grumblebud",
    kind: "bud",
    look: "grumblebud",
    name: "boss.grumblebud",
    at: [10, 5],
    hearts: 4,
    door: "bossdoor",
    phases: [{ need: "grow" }],
    reward: [{ corner: true }, { heal: true }],
  },
};
