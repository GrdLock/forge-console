/** Chapter 4: Pebblestep Quarry, the second dungeon (the Pop-pods). */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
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
  roller,
  room,
  sign,
  torch,
  waystone,
} from "./dsl.ts";

t("area.quarry", "Pebblestep Quarry");
t("boss.chalkjaw", "Chalkjaw");
talk("sign-pods", [["hero", "A sign: Plant a pod near a cracked wall. Stand back. Pop!"]]);
talk("sign-rollers", [
  ["hero", "A sign: Boulders on a timetable. Count the rumbles and go between."],
]);
talk("sign-crack", [["hero", "A sign: Something sounds hollow behind that cracked wall."]]);

const quarryBox = (edits: [number, number, string][] = []) => box("#", "_", edits);

let inRoom = quarryBox([[1, 5, "s"]]);
inRoom = fill(inRoom, 6, 1, 1, 3, "R");

let hall = quarryBox();
hall = fill(hall, 4, 3, 2, 1, "R");
hall = fill(hall, 13, 7, 2, 1, "R");
hall = fill(hall, 15, 1, 4, 1, "#");
hall = fill(hall, 15, 3, 4, 1, "#");
hall = put(hall, [
  [15, 2, "%"],
  [18, 2, "#"],
]);

let pods = quarryBox();
pods = fill(pods, 14, 1, 1, 9, "#");
pods = put(pods, [
  [14, 4, "_"],
  [14, 5, "_"],
  [14, 6, "_"],
]);

let crack = quarryBox();
crack = fill(crack, 13, 1, 6, 1, "#");
crack = fill(crack, 13, 3, 6, 1, "#");
crack = fill(crack, 18, 2, 1, 1, "#");
crack = put(crack, [[13, 2, "%"]]);
crack = fill(crack, 5, 6, 2, 1, "R");

const rolls = quarryBox();

let gallery = quarryBox();
gallery = fill(gallery, 4, 5, 2, 1, "R");
gallery = fill(gallery, 13, 7, 6, 1, "#");
gallery = fill(gallery, 13, 9, 6, 1, "#");
gallery = put(gallery, [
  [13, 8, "%"],
  [18, 8, "#"],
]);

let cross = quarryBox();
cross = fill(cross, 8, 1, 5, 1, "#");
cross = fill(cross, 8, 3, 5, 1, "#");
cross = put(cross, [
  [8, 2, "#"],
  [12, 2, "#"],
  [10, 3, "%"],
]);
cross = fill(cross, 3, 7, 2, 1, "R");
cross = fill(cross, 15, 7, 2, 1, "R");

let boss = quarryBox();
boss = put(boss, [
  [3, 2, "R"],
  [16, 2, "R"],
  [3, 8, "R"],
  [16, 8, "R"],
  [19, 5, "_"],
]);

export const QUARRY: AreaSpec = {
  id: "quarry",
  title: "area.quarry",
  kind: "dungeon",
  theme: "quarry",
  music: "amb-cave",
  floor: "stone",
  grid: [
    ["in", "hall", "pods", "crack"],
    ["gallery", "rolls", "cross", "boss"],
  ],
  rooms: {
    in: room(inRoom, "_"),
    hall: room(hall, "_"),
    pods: room(pods, "_"),
    crack: room(crack, "_"),
    rolls: room(rolls, "_"),
    gallery: room(gallery, "_"),
    cross: room(cross, "_"),
    boss: room(boss, "_"),
  },
  walls: [
    ["pods", "cross"],
    ["crack", "boss"],
  ],
  parts: [
    waystone("in", 4, 7),
    torch("in", 3, 2),
    torch("hall", 9, 2),
    sign("hall", 4, 5, "sign-crack"),
    enemy("hall", 6, 7, "snapper"),
    enemy("hall", 13, 3, "mudbug"),
    corner("hall", 16, 2),
    // pods: a block on a plate opens the chest
    sign("pods", 4, 7, "sign-pods"),
    block("pods", 5, 3),
    plate("pods", 9, 7, ["g-pods"], true),
    gate("g-pods", "pods", 14, 4, 1, 3),
    chest("pods", 17, 5, [{ give: "pods" }]),
    torch("pods", 17, 2),
    enemy("pods", 8, 2, "mudbug"),
    // the quiet room with a cracked wall
    chest("crack", 16, 2, [{ give: "small-key" }, { set: "map-quarry" }]),
    enemy("crack", 8, 8, "snapper"),
    // the gallery: a second block and plate, and shells to pop
    chest("gallery", 16, 8, [{ petal: true }]),
    enemy("gallery", 11, 4, "snapper"),
    enemy("gallery", 7, 8, "snapper"),
    enemy("gallery", 4, 2, "mudbug"),
    torch("gallery", 2, 8),
    // the rolling boulders
    sign("rolls", 3, 4, "sign-rollers"),
    roller("rolls", 1, 3, [18, 3], 6),
    roller("rolls", 18, 7, [1, 7], 7, 2),
    roller("rolls", 15, 1, [15, 9], 5, 1),
    gate("g-q", "rolls", 18, 4, 1, 3, "lock"),
    waystone("rolls", 17, 9),
    // the crossroads
    chest("cross", 10, 2, [{ give: "bigkey-quarry" }]),
    enemy("cross", 4, 3, "snapper"),
    enemy("cross", 15, 3, "thistle"),
    gate("g-boss", "cross", 18, 4, 1, 3, "biglock", "bigkey-quarry"),
    petal("cross", 2, 9),
    // Chalkjaw
    gate("bossdoor", "boss", 0, 4, 1, 3, "shutter"),
    { ...chest("boss", 10, 9, [{ petal: true }]), when: { boss: "chalkjaw" } },
  ],
  entries: { in: ["in", 3, 5, "e"], "from-shore": ["boss", 17, 5, "w"] },
  exits: [
    { room: "in", x: 1, y: 5, to: ["mossmere", "quarry-out"] },
    { room: "boss", x: 19, y: 5, to: ["saltreed", "west"], when: { boss: "chalkjaw" } },
  ],
  chapter: {
    id: "quarry",
    order: 4,
    challenge: 3,
    signature: "pop",
    start: {
      area: "quarry",
      entry: "in",
      items: ["roll", "can"],
      flags: ["willow-found", "met-hollis", "mill-done"],
    },
    goal: { boss: "chalkjaw" },
    done: {
      bosses: ["grumblebud"],
      visited: ["thimblewick", "burrow", "hall", "mossmere", "mill-in"],
    },
  },
  boss: {
    arenaRoom: "boss",
    id: "chalkjaw",
    kind: "shell",
    look: "chalkjaw",
    name: "boss.chalkjaw",
    at: [10, 5],
    hearts: 3,
    door: "bossdoor",
    phases: [{ need: "pop" }],
    reward: [{ corner: true }, { heal: true }, { story: "piece3" }],
  },
};
