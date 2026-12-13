/**
 * The Margin, the bonus: the map's own edge, opened by all sixteen lost corners. Twelve rooms,
 * three ways to the prize, every kind of puzzle again with more in the way, a gauntlet and the
 * golden scarf at the end.
 */
import { t, talk } from "./text.ts";
import {
  type AreaSpec,
  bells,
  berries,
  block,
  box,
  challenge,
  chest,
  crystal,
  enemy,
  fill,
  gate,
  pinwheel,
  plate,
  post,
  put,
  room,
  sign,
  sprout,
  sw,
  torch,
  waystone,
} from "./dsl.ts";

t("area.margin", "The Margin");
talk("sign-margin", [
  ["hero", "A sign: The edge of the map itself. Three ways in, one prize. Good luck, explorer!"],
]);
talk("sign-margin-door", [
  ["hero", "A door shaped like the map. Sixteen empty corners... Find them all and it opens."],
]);
talk("sign-margin-bells", [
  ["hero", "A sign: Ring them bottom right, bottom left, top right, then top left."],
]);
talk("sign-margin-seals", [
  ["hero", "A sign: Three seals keep the prize. One waits at the end of each way."],
]);
talk("sign-margin-race", [["hero", "A sign: Hit the knob, then run! The gate will not wait."]]);

const page = (edits: [number, number, string][] = []) => box("#", "_", edits);

const inRoom = put(page(), [[0, 5, "_"]]);

// the first way, along the top: an icy lake, pegs and a pit, three bells
let ice = page();
ice = fill(ice, 3, 1, 14, 9, "~");
ice = fill(ice, 3, 2, 14, 1, "i");
ice = fill(ice, 3, 8, 14, 1, "i");

let pegs = page();
pegs = fill(pegs, 9, 1, 2, 9, "[");
pegs = fill(pegs, 13, 1, 3, 9, "o");

let bellRoom = page();
// the top way ends in an alcove the bells open
bellRoom = fill(bellRoom, 17, 1, 1, 9, "#");
bellRoom = fill(bellRoom, 6, 3, 1, 5, "#");
bellRoom = fill(bellRoom, 13, 3, 1, 5, "#");

// the second way, through the middle: a stone on a plate, a cracked wall, a chasm
let blocks = page();
blocks = fill(blocks, 4, 3, 2, 1, "R");
blocks = fill(blocks, 14, 7, 2, 1, "R");

let hub = page();
hub = fill(hub, 18, 1, 1, 9, "#");
hub = put(hub, [[18, 5, "%"]]);
hub = fill(hub, 6, 2, 1, 2, "R");
hub = fill(hub, 12, 7, 1, 2, "R");

let chasm = page();
chasm = fill(chasm, 6, 1, 4, 9, "o");

const gauntlet = page();

// the third way, along the bottom: a race, a sprout bridge, a pinwheel
let race = page();
race = fill(race, 15, 1, 1, 3, "~");
race = fill(race, 15, 7, 1, 3, "~");

let grow = page();
grow = fill(grow, 6, 1, 4, 9, "~");

let fans = page();
fans = fill(fans, 12, 1, 1, 3, "#");
fans = fill(fans, 12, 7, 1, 3, "#");

let prize = page();
prize = fill(prize, 13, 1, 3, 9, "o");

export const MARGIN: AreaSpec = {
  id: "margin",
  title: "area.margin",
  kind: "dungeon",
  theme: "margin",
  music: "amb-wind",
  floor: "stone",
  grid: [
    ["in", "ice", "pegs", "bells"],
    ["blocks", "hub", "chasm", "gauntlet"],
    ["race", "grow", "fans", "prize"],
  ],
  rooms: {
    in: room(inRoom, "_"),
    ice: room(ice, "_"),
    pegs: room(pegs, "_"),
    bells: room(bellRoom, "_"),
    blocks: room(blocks, "_"),
    hub: room(hub, "_"),
    chasm: room(chasm, "_"),
    gauntlet: room(gauntlet, "_"),
    race: room(race, "_"),
    grow: room(grow, "_"),
    fans: room(fans, "_"),
    prize: room(prize, "_"),
  },
  links: [
    ["in", "ice"],
    ["ice", "pegs"],
    ["pegs", "bells"],
    ["bells", "gauntlet"],
    ["in", "blocks"],
    ["blocks", "hub"],
    ["hub", "chasm"],
    ["chasm", "gauntlet"],
    ["gauntlet", "prize"],
    ["blocks", "race"],
    ["race", "grow"],
    ["grow", "fans"],
    ["fans", "prize"],
  ],
  parts: [
    waystone("in", 4, 7),
    sign("in", 4, 3, "sign-margin"),
    torch("in", 15, 2),
    chest("in", 16, 8, [{ berries: 20 }, { set: "map-margin" }]),
    enemy("in", 13, 5, "wisp"),
    // the top way
    enemy("ice", 1, 8, "snowrunt"),
    chest("ice", 18, 1, [{ berries: 25 }]),
    sign("pegs", 3, 3, "sign-pegs"),
    crystal("pegs", 4, 5),
    post("pegs", 11, 5),
    post("pegs", 17, 5),
    enemy("pegs", 5, 8, "snapper"),
    enemy("pegs", 6, 2, "gull"),
    sign("bells", 2, 8, "sign-margin-bells"),
    bells(
      "bells",
      [
        [4, 2],
        [16, 8],
        [16, 2],
        [4, 8],
      ],
      [1, 3, 2, 0],
      ["g-bells", "g-seal"],
    ),
    gate("g-bells", "bells", 9, 9, 2, 1),
    gate("g-seal", "bells", 17, 4, 1, 3),
    chest("bells", 18, 5, [{ set: "seal-top" }, { berries: 20 }]),
    enemy("bells", 10, 3, "wisp"),
    enemy("bells", 16, 7, "snowrunt"),
    // the middle way
    block("blocks", 6, 5),
    plate("blocks", 12, 5, ["g-blocks"], true),
    gate("g-blocks", "blocks", 9, 9, 2, 1),
    enemy("blocks", 4, 8, "snapper"),
    enemy("blocks", 15, 2, "mudbug"),
    enemy("hub", 9, 3, "snowrunt"),
    enemy("hub", 10, 7, "snapper"),
    enemy("hub", 14, 5, "wisp"),
    torch("hub", 3, 8),
    berries("hub", 16, 2, 5),
    post("chasm", 4, 5),
    post("chasm", 11, 5),
    enemy("chasm", 7, 2, "gull"),
    enemy("chasm", 8, 8, "gull"),
    enemy("chasm", 15, 4, "snowrunt"),
    chest("chasm", 17, 8, [{ berries: 25 }]),
    // where the top and middle ways meet: the gauntlet
    challenge(
      "gauntlet",
      2,
      1,
      16,
      8,
      [
        { enemy: "snowrunt", x: 5, y: 3 },
        { enemy: "wisp", x: 14, y: 3 },
        { enemy: "snapper", x: 6, y: 7 },
        { enemy: "gull", x: 13, y: 7 },
        { enemy: "snowrunt", x: 10, y: 5 },
        { enemy: "wisp", x: 4, y: 5 },
        { enemy: "snapper", x: 15, y: 5 },
      ],
      ["g-gaunt"],
      [{ set: "seal-mid" }, { berries: 40 }],
    ),
    gate("g-gaunt", "gauntlet", 9, 9, 2, 1),
    torch("gauntlet", 2, 8),
    torch("gauntlet", 17, 2),
    // the bottom way
    sign("race", 2, 7, "sign-margin-race"),
    sw("race", 3, 8, ["g-race"], 14, ["race", 17, 5]),
    gate("g-race", "race", 15, 4, 1, 3),
    enemy("race", 6, 3, "mudbug"),
    sprout("grow", 5, 5, "e", 4),
    enemy("grow", 14, 3, "wisp"),
    enemy("grow", 14, 8, "snapper"),
    berries("grow", 17, 2, 5),
    pinwheel("fans", 15, 5, ["g-fans"]),
    gate("g-fans", "fans", 18, 4, 1, 3),
    enemy("fans", 6, 7, "wisp"),
    enemy("fans", 8, 2, "snowrunt"),
    chest("fans", 16, 8, [{ set: "seal-low" }, { berries: 20 }]),
    // the prize, across one last pit
    post("prize", 11, 5),
    post("prize", 17, 5),
    sign("prize", 4, 2, "sign-margin-seals"),
    {
      ...chest("prize", 17, 8, [{ give: "scarf-gold" }, { berries: 50 }]),
      when: { all: [{ flag: "seal-top" }, { flag: "seal-mid" }, { flag: "seal-low" }] },
    },
    torch("prize", 17, 2),
    enemy("prize", 5, 6, "wisp"),
  ],
  entries: { in: ["in", 3, 5, "e"] },
  exits: [{ room: "in", x: 1, y: 5, to: ["hall", "margin"] }],
  chapter: {
    id: "margin",
    order: 9,
    challenge: 5,
    signature: "line",
    start: {
      area: "margin",
      entry: "in",
      items: ["roll", "can", "pods", "burr", "fan"],
      flags: ["willow-found", "met-hollis", "mill-done", "shore-done", "kite", "ending"],
      hearts: 8,
    },
    goal: { has: "scarf-gold" },
    done: {
      bosses: ["grumblebud", "chalkjaw", "brinewhisker", "whirl"],
      visited: [
        "thimblewick",
        "hall",
        "burrow",
        "mossmere",
        "mill-in",
        "quarry",
        "saltreed",
        "kelpglass",
        "highwhistle",
        "edge",
      ],
    },
  },
};
