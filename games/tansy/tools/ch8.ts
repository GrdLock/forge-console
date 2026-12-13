/** Chapter 8: The Torn Edge, the finale. A room for each tool, two that need two, and Whirl. */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  berries,
  box,
  challenge,
  chest,
  corner,
  enemy,
  fill,
  gate,
  petal,
  pinwheel,
  post,
  put,
  RH,
  RW,
  rng,
  room,
  sign,
  sprout,
  torch,
  waystone,
} from "./dsl.ts";

t("area.edge", "The Torn Edge");
t("boss.whirl", "Whirl");
talk("sign-edge", [
  ["hero", "A sign: The torn edge of the map! Everything Tansy learned will be needed up here."],
]);
talk("sign-fan2", [["hero", "A sign: The pinwheel spins when you fan it. Stand in line with it."]]);
talk("sign-pop2", [["hero", "A sign: A cracked wall in the way. Pop-pod time."]]);
talk("sign-grow2", [["hero", "A sign: Water the sprout and a bridge grows. Then hop across."]]);
talk("sign-line2", [["hero", "A sign: Posts on both banks again. Burr line!"]]);
talk("sign-whirl", [
  ["hero", "A sign: Whirl is angry because it has no home. Be gentle but brave."],
]);

const sky = (edits: [number, number, string][] = []) => box("#", "_", edits);

const inRoom = put(sky(), [[0, 5, "_"]]);

let yard = sky();
yard = fill(yard, 5, 2, 2, 1, "R");
yard = fill(yard, 12, 1, 4, 9, "o");

let gust = sky();
gust = fill(gust, 12, 1, 1, 3, "#");
gust = fill(gust, 12, 7, 1, 3, "#");

let line = sky();
line = fill(line, 6, 1, 4, 9, "o");

let grow = sky();
grow = fill(grow, 6, 1, 4, 9, "~");

let pop = sky();
pop = fill(pop, 18, 4, 1, 1, "#");
pop = fill(pop, 18, 6, 1, 1, "#");
pop = put(pop, [[18, 5, "%"]]);

let combo1 = sky();
combo1 = fill(combo1, 16, 6, 1, 1, "#");
combo1 = fill(combo1, 14, 1, 1, 2, "#");
combo1 = fill(combo1, 14, 3, 5, 1, "#");
combo1 = put(combo1, [[16, 3, "%"]]);

let combo2 = sky();
combo2 = fill(combo2, 4, 1, 4, 9, "~");
combo2 = fill(combo2, 12, 1, 4, 9, "o");

let boss = sky();
boss = put(boss, [
  [3, 2, "R"],
  [16, 2, "R"],
  [3, 8, "R"],
  [16, 8, "R"],
]);

const EDGE_SPEC: AreaSpec = {
  id: "edge",
  title: "area.edge",
  kind: "dungeon",
  theme: "edge",
  background: "valley",
  music: "amb-wind",
  floor: "stone",
  grid: [
    ["in", "gust", "line", "grow"],
    ["yard", "pop", "combo1", "combo2"],
    ["", "", "", "boss"],
  ],
  rooms: {
    in: room(inRoom, "_"),
    gust: room(gust, "_"),
    line: room(line, "_"),
    grow: room(grow, "_"),
    yard: room(yard, "_"),
    pop: room(pop, "_"),
    combo1: room(combo1, "_"),
    combo2: room(combo2, "_"),
    boss: room(boss, "_"),
  },
  links: [
    ["in", "gust"],
    ["gust", "line"],
    ["line", "grow"],
    ["in", "yard"],
    ["yard", "pop"],
    ["pop", "combo1"],
    ["combo1", "combo2"],
    ["grow", "combo2"],
    ["combo2", "boss"],
  ],
  parts: [
    waystone("in", 4, 7),
    sign("in", 4, 3, "sign-edge"),
    torch("in", 15, 2),
    chest("in", 16, 7, [{ berries: 30 }, { set: "map-edge" }]),
    // a room for each tool
    sign("gust", 3, 3, "sign-fan2"),
    pinwheel("gust", 15, 5, ["g-gust"]),
    gate("g-gust", "gust", 18, 4, 1, 3),
    enemy("gust", 6, 7, "wisp"),
    enemy("gust", 8, 2, "snowrunt"),
    sign("line", 2, 3, "sign-line2"),
    post("line", 11, 5),
    post("line", 4, 5),
    enemy("line", 15, 3, "wisp"),
    enemy("line", 15, 8, "gull"),
    petal("line", 17, 9),
    sign("grow", 2, 3, "sign-grow2"),
    sprout("grow", 5, 5, "e", 4),
    enemy("grow", 14, 3, "wisp"),
    enemy("grow", 14, 8, "snowrunt"),
    chest("grow", 17, 5, [{ berries: 25 }]),
    // the yard and the pop room
    enemy("yard", 8, 3, "snowrunt"),
    enemy("yard", 10, 7, "wisp"),
    corner("yard", 2, 8),
    challenge(
      "yard",
      7,
      4,
      9,
      4,
      [
        { enemy: "snowrunt", x: 9, y: 5 },
        { enemy: "wisp", x: 12, y: 6 },
        { enemy: "snowrunt", x: 14, y: 4 },
      ],
      [],
      [{ petal: true }],
    ),
    pinwheel("yard", 18, 2, ["g-yard"]),
    post("yard", 10, 5),
    post("yard", 17, 5),
    gate("g-yard", "yard", 18, 4, 1, 3),
    sign("pop", 4, 3, "sign-pop2"),
    enemy("pop", 8, 6, "snowrunt"),
    enemy("pop", 12, 3, "snowrunt"),
    torch("pop", 14, 2),
    // two that need two together
    sign("combo1", 4, 3, "sign-fan2"),
    enemy("combo1", 8, 7, "snapper"),
    pinwheel("combo1", 15, 1, ["g-combo1"]),
    gate("g-combo1", "combo1", 18, 4, 1, 3),
    chest("combo1", 17, 2, [{ berries: 40 }]),
    sprout("combo2", 3, 5, "e", 4),
    post("combo2", 10, 5),
    post("combo2", 17, 5),
    enemy("combo2", 9, 3, "wisp"),
    enemy("combo2", 9, 8, "gull"),
    torch("combo2", 17, 8),
    corner("combo2", 18, 1),
    challenge(
      "combo2",
      4,
      1,
      8,
      9,
      [
        { enemy: "wisp", x: 9, y: 2 },
        { enemy: "snowrunt", x: 10, y: 8 },
        { enemy: "wisp", x: 11, y: 5 },
        { enemy: "snapper", x: 9, y: 4 },
      ],
      [],
      [{ berries: 30 }],
    ),
    challenge(
      "grow",
      11,
      1,
      7,
      9,
      [
        { enemy: "wisp", x: 13, y: 2 },
        { enemy: "snowrunt", x: 15, y: 8 },
        { enemy: "wisp", x: 16, y: 4 },
      ],
      [],
      [{ berries: 30 }],
    ),
    challenge(
      "line",
      11,
      1,
      7,
      9,
      [
        { enemy: "wisp", x: 13, y: 2 },
        { enemy: "gull", x: 15, y: 8 },
        { enemy: "snowrunt", x: 16, y: 4 },
      ],
      [],
      [{ berries: 30 }],
    ),
    challenge(
      "pop",
      6,
      1,
      11,
      9,
      [
        { enemy: "snowrunt", x: 9, y: 2 },
        { enemy: "wisp", x: 12, y: 7 },
        { enemy: "snowrunt", x: 15, y: 3 },
      ],
      [],
      [{ berries: 30 }],
    ),
    // Whirl
    sign("boss", 2, 3, "sign-whirl"),
    gate("bossdoor", "boss", 0, 4, 1, 3, "shutter"),
    berries("boss", 17, 9, 5),
  ],
  entries: { in: ["in", 3, 5, "e"] },
  exits: [{ room: "in", x: 1, y: 5, to: ["highwhistle", "from-edge"] }],
  chapter: {
    id: "edge",
    order: 8,
    challenge: 5,
    signature: "gust",
    start: {
      area: "edge",
      entry: "in",
      items: ["roll", "can", "pods", "burr", "fan"],
      flags: ["willow-found", "met-hollis", "mill-done", "shore-done", "kite"],
    },
    goal: { flag: "ending" },
    done: {
      bosses: ["grumblebud", "chalkjaw", "brinewhisker"],
      visited: [
        "thimblewick",
        "burrow",
        "mossmere",
        "quarry",
        "saltreed",
        "kelpglass",
        "highwhistle",
      ],
    },
  },
  boss: {
    arenaRoom: "boss",
    id: "whirl",
    kind: "storm",
    look: "whirl-boss",
    name: "boss.whirl",
    at: [10, 5],
    hearts: 8,
    door: "bossdoor",
    phases: [{ need: "gust" }, { need: "line" }, { need: "grow" }, { need: "pop" }],
    reward: [{ corner: true }, { heal: true }, { set: "ending" }],
  },
};

/**
 * Cloud islands: each room loses seeded bites of its outer floor to the open sky, so the rooms
 * read as islands over the valley. Never on the lanes between doorways, never on or beside a part.
 */
function islands(spec: AreaSpec): AreaSpec {
  const rooms: AreaSpec["rooms"] = {};
  for (const [id, rm] of Object.entries(spec.rooms)) {
    const keep = new Set<string>();
    const hold = (x: number, y: number) => {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) keep.add(`${x + dx},${y + dy}`);
    };
    for (const part of spec.parts ?? []) {
      if (part.room !== id) continue;
      hold(part.x, part.y);
      for (const e of (part.enemies as { x: number; y: number }[] | undefined) ?? [])
        hold(e.x, e.y);
      if (typeof part.w === "number" && typeof part.h === "number")
        for (let y = part.y; y < part.y + part.h; y++)
          for (let x = part.x; x < part.x + part.w; x++) if (part.kind !== "challenge") hold(x, y);
    }
    const r = rng([...id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7));
    const out = rm.rows.map((row) => row.split(""));
    const bite = (x: number, y: number) => {
      if (x < 1 || y < 1 || x > RW - 2 || y > RH - 2) return;
      if ((y >= 3 && y <= 7 && (x <= 3 || x >= RW - 4)) || (x >= 8 && x <= 11)) return;
      if (keep.has(`${x},${y}`) || out[y]![x] !== "_") return;
      out[y]![x] = "#";
    };
    const boss = id === "boss";
    // the four corners: a stepped bite
    for (const [cx, cy, sx, sy] of [
      [1, 1, 1, 1],
      [RW - 2, 1, -1, 1],
      [1, RH - 2, 1, -1],
      [RW - 2, RH - 2, -1, -1],
    ] as const) {
      const a = 1 + Math.floor(r() * (boss ? 2 : 4));
      for (let i = 0; i < a; i++) {
        const depth = Math.max(1, Math.floor((a - i) * (0.6 + r() * 0.5)));
        for (let j = 0; j < Math.min(depth, 2); j++) bite(cx + sx * i, cy + sy * j);
      }
    }
    // notches along the top and bottom edges
    if (!boss)
      for (const y of [1, RH - 2]) {
        let x = 3 + Math.floor(r() * 3);
        while (x < RW - 3) {
          const len = 1 + Math.floor(r() * 3);
          if (r() < 0.6) for (let i = 0; i < len; i++) bite(x + i, y);
          x += len + 2 + Math.floor(r() * 3);
        }
      }
    rooms[id] = { ...rm, rows: out.map((row) => row.join("")) };
  }
  return { ...spec, rooms };
}

export const EDGE: AreaSpec = islands(EDGE_SPEC);
