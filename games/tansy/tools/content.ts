/** Tansy's shared data: items, enemies, NPCs, quests, shop, story, tuning, tiles, backgrounds, screen words. */
import { t, talk, TEXT } from "./text.ts";

type Json = Record<string, unknown>;

// ---- the screens' words (REQUIRED_UI and friends) -----------------------------------------------
Object.assign(TEXT, {
  "game.title": "Tansy and the Windborne Map",
  "game.description":
    "Help Tansy the pangolin follow the torn pieces of the Great Map across the valley and bring the wind home.",
  "ui.new": "New game",
  "ui.continue-game": "Continue",
  "ui.leave": "{btn:back} Leave the game",
  "ui.skip": "{btn:back} Skip",
  "ui.continue": "Press {btn:a}",
  "ui.paused": "Paused",
  "ui.resume": "Keep playing",
  "ui.items": "Tansy's things",
  "ui.helper-on": "Helping hand: ON",
  "ui.helper-off": "Helping hand: off",
  "ui.helper-offer": "A helping hand is in the pause menu",
  "ui.back-title": "Back to the title",
  "ui.back": "Press {btn:back} to go back",
  "ui.back-item": "Back",
  "ui.count": "{0}",
  "ui.price": "{0} berries",
  "ui.owned": "Yours",
  "ui.equipped": "Wearing it",
  "ui.got-item": "You found something!",
  "ui.got-key": "A little key!",
  "ui.got-petal": "A heart petal!",
  "ui.got-corner": "A piece of the old map!",
  "ui.locked": "It is locked",
  "ui.saved": "Remembered",
  "ui.tide-warn": "The tide is coming in!",
  "ui.challenge": "Beat them all to open the door",
  "ui.cleared": "All clear!",
  "ui.quest-done": "A job well done!",
  "ui.tool-hint": "{btn:x} use   {btn:l} {btn:r} change",
  "ui.petals": "Petals {0}",
  "ui.corners": "Map pieces {0} of {1}",
  "ui.the-end": "The End",
  "ui.end-stats": "Petals {0}   Map pieces {1}",
  "ui.map": "The map ({btn:y})",
  "ui.map-hint": "{btn:l} {btn:r} another place",
  "ui.journal": "Journal",
  "ui.journal-empty": "Nothing to do yet. Go and explore!",
  "ui.quest-finished": "All done!",
  "ui.new-sure": "Start a new game? The game you saved will be gone.",
  "ui.yes": "Yes, start again",
  "ui.no": "No, keep it",
  "ui.got-map": "A map page! The whole place is on your map now.",
});

// ---- items ------------------------------------------------------------------------------------
const item = (
  id: string,
  name: string,
  desc: string,
  look: string,
  kind: string,
  extra: Json = {},
) => ({
  [id]: { name: t(`item.${id}`, name), desc: t(`item.${id}.desc`, desc), look, kind, ...extra },
});
export const ITEMS = {
  ...item(
    "roll",
    "Tansy's Roll",
    "Curl up and roll! It bumps clods, rings bells and knocks little things over.",
    "roll-boots",
    "dash",
  ),
  ...item(
    "can",
    "Watering Can",
    "Water a sprout and watch it grow a bridge or a ladder.",
    "watering-can",
    "grow",
  ),
  ...item(
    "pods",
    "Pop-pods",
    "Plant a seed pod. It goes pop and cracks weak walls.",
    "pop-pods",
    "pop",
  ),
  ...item("burr", "Burr Line", "Throw the burr at a post and swing across.", "burr-line", "line", {
    range: 7,
  }),
  ...item(
    "fan",
    "Leaf Fan",
    "A big gust of wind. It pushes blocks and spins pinwheels.",
    "leaf-fan",
    "gust",
  ),
  ...item(
    "scarf-gold",
    "Golden Scarf",
    "The mapmakers' own scarf. Only the best explorers wear it.",
    "scarf-gold",
    "keepsake",
  ),
  ...item(
    "bigkey-willow",
    "Root Key",
    "Opens the great door under the willow.",
    "big-key",
    "bigkey",
  ),
  ...item(
    "bigkey-quarry",
    "Quarry Key",
    "Opens the great door in the quarry.",
    "big-key",
    "bigkey",
  ),
  ...item(
    "bigkey-grotto",
    "Grotto Key",
    "Opens the great door in the grotto.",
    "big-key",
    "bigkey",
  ),
  ...item(
    "bigkey-spire",
    "Spire Key",
    "Opens the great door at the top of the spire.",
    "big-key",
    "bigkey",
  ),
};

// ---- enemies ----------------------------------------------------------------------------------
export const ENEMIES = {
  mudbug: { look: "mudbug", hearts: 1, speed: 1.4, brain: "wander", damage: 1, drops: [0, 2] },
  thistle: {
    look: "thistle",
    hearts: 2,
    speed: 2.4,
    brain: "chase",
    sight: 5,
    damage: 1,
    drops: [0, 2],
  },
  hopper: {
    look: "hopper",
    hearts: 2,
    speed: 2.4,
    brain: "hopper",
    sight: 5,
    damage: 1,
    drops: [1, 2],
  },
  burrower: {
    look: "burrower",
    hearts: 2,
    speed: 2,
    brain: "burrow",
    sight: 5,
    damage: 1,
    drops: [1, 2],
  },
  snapper: {
    look: "snapper",
    hearts: 3,
    speed: 1.6,
    brain: "guard",
    weak: ["pop"],
    damage: 2,
    drops: [1, 3],
  },
  gull: { look: "gull", hearts: 2, speed: 2.6, brain: "flyer", sight: 6, damage: 1, drops: [0, 2] },
  spitter: {
    look: "spitter",
    hearts: 2,
    speed: 1,
    brain: "shooter",
    sight: 7,
    damage: 1,
    drops: [1, 2],
  },
  snowrunt: {
    look: "snowrunt",
    hearts: 2,
    speed: 5,
    brain: "charge",
    sight: 7,
    damage: 1,
    drops: [1, 2],
  },
  wisp: {
    look: "wisp",
    hearts: 2,
    speed: 2.2,
    brain: "flyer",
    sight: 6,
    damage: 1,
    drops: [1, 2],
    weak: ["gust"],
  },
};

// ---- the cast ---------------------------------------------------------------------------------
const npc = (id: string, look: string, name: string, talks: Json[]) => ({
  [id]: { look, name: t(`npc.${id}`, name), talk: talks },
});
export const NPCS = {
  ...npc("hollis", "hollis", "Elder Hollis", [
    { if: { flag: "ending" }, start: "hollis-end" },
    { if: { flag: "willow-found" }, start: "hollis-after" },
    { if: { flag: "met-hollis" }, start: "hollis-again" },
    { start: "hollis-1" },
  ]),
  ...npc("burdock", "burdock", "Burdock", [{ start: "burdock-shop" }]),
  ...npc("pim", "pim", "Pim", [
    { if: { quest: ["kite", "done"] }, start: "pim-done" },
    { start: "pim-1" },
  ]),
  ...npc("posy", "posy", "Posy", [{ start: "posy-1" }]),
  ...npc("mother-quack", "mother-quack", "Mother Quack", [
    { if: { flag: "quack-paid" }, start: "quack-thanks" },
    { if: { count: ["ducklings", 3] }, start: "quack-done" },
    { start: "quack-1" },
  ]),
  ...["1", "2", "3"].reduce(
    (o, n) => ({
      ...o,
      ...npc(`duck${n}`, "duckling", "Duckling", [
        { if: { flag: `d${n}` }, start: "duck-again" },
        { start: `duck-${n}` },
      ]),
    }),
    {},
  ),
  ...npc("ottoline", "ottoline", "Ottoline", [{ start: "ottoline-1" }]),
  ...npc("whirl", "whirl", "Whirl", [{ start: "whirl-1" }]),
};

// ---- some conversations used by several chapters -------------------------------------------------
talk(
  "hollis-1",
  [
    ["hollis", "Ah, Tansy! Just in time for your first day as the mapkeeper's apprentice."],
    [
      "hollis",
      "Everything in the valley stays where it belongs because of the Great Map in the hall.",
    ],
    ["hero", "It is so big and so pretty!"],
    ["hollis", "Take a good look. A wind is coming in. Oh dear, here it comes now!"],
  ],
  [{ set: "met-hollis" }, { quest: "map" }],
);
talk("hollis-again", [
  ["hollis", "Whirl blew the map to pieces and the paths have started to wander."],
  ["hollis", "Follow the scraps, Tansy. Start by the old willow, past the orchard."],
]);
talk("hollis-after", [
  ["hollis", "You found the willow! Be careful down in the roots. Take the can if you find it."],
]);
talk("hollis-end", [
  ["hollis", "Look at that! The wind has a home on the map, and the village windmill is turning."],
  ["hollis", "You are the best apprentice the valley has ever had."],
]);
talk(
  "burdock-shop",
  [["burdock", "Berries for a bargain! Scarves, hats and a heart petal for the lucky."]],
  [{ shop: "burdock" }],
);
talk("whirl-1", [["whirl", "Hmph. Everybody has a place on that map but me."]]);
talk(
  "pim-1",
  [
    ["pim", "My kite flew off to the high ridge and we cannot reach it!"],
    ["posy", "Maybe someone with a good line could fetch it."],
  ],
  [{ quest: "kite" }],
);
talk("pim-done", [["pim", "Thank you for finding our kite!"]]);
talk("posy-1", [["posy", "Pim lost our kite. Now we have to make a new one."]]);
talk(
  "quack-1",
  [
    ["mother-quack", "Quack! My three ducklings wandered off along the creek."],
    ["mother-quack", "Could you bring them back to me? They like to hide."],
  ],
  [{ quest: "ducklings" }],
);
talk(
  "quack-done",
  [["mother-quack", "All three! Thank you, dear. Take this petal."]],
  [{ petal: true }, { berries: 20 }, { set: "quack-paid" }],
);
talk("quack-thanks", [["mother-quack", "My little ones are safe because of you."]]);
for (const n of ["1", "2", "3"])
  talk(
    `duck-${n}`,
    [[`duck${n}`, "Peep! Mama said to wait here. Peep!"]],
    [{ set: `d${n}` }, { add: ["ducklings", 1] }],
  );
talk("duck-again", [["duck1", "Peep peep! Home soon!"]]);
talk("ottoline-1", [
  ["ottoline", "Hop aboard whenever the shore tide lets you. I ferry anyone for free."],
]);

// ---- quests -----------------------------------------------------------------------------------
export const QUESTS = {
  map: {
    title: t("quest.map", "Find the torn map"),
    steps: [
      {
        text: t("quest.map.1", "Follow the scrap to the old willow."),
        done: { flag: "willow-found" },
      },
      { text: t("quest.map.2", "Find the first piece of the map."), done: { corners: 1 } },
      { text: t("quest.map.3", "Bring the wind home."), done: { flag: "ending" } },
    ],
  },
  ducklings: {
    title: t("quest.ducklings", "Mother Quack's ducklings"),
    steps: [
      {
        text: t("quest.ducklings.1", "Find the three ducklings."),
        done: { count: ["ducklings", 3] },
      },
    ],
    reward: [{ berries: 20 }],
  },
  kite: {
    title: t("quest.kite", "Pim and Posy's kite"),
    steps: [{ text: t("quest.kite.1", "Fetch the kite from the ridge."), done: { flag: "kite" } }],
    reward: [{ berries: 25 }],
  },
};

// ---- the shop ---------------------------------------------------------------------------------
export const SHOP = {
  burdock: {
    keeper: "burdock",
    name: t("shop.burdock", "Burdock's Cart"),
    items: [
      {
        id: "hat-leaf",
        kind: "hat",
        look: "hat-leaf",
        price: 15,
        name: t("shop.hat-leaf", "Leaf hat"),
      },
      {
        id: "hat-bow",
        kind: "hat",
        look: "hat-bow",
        price: 20,
        name: t("shop.hat-bow", "Pink bow"),
      },
      {
        id: "scarf-red",
        kind: "scarf",
        color: "#e8564a",
        price: 10,
        name: t("shop.scarf-red", "Red scarf"),
      },
      {
        id: "scarf-teal",
        kind: "scarf",
        color: "#2fb8b0",
        price: 10,
        name: t("shop.scarf-teal", "Teal scarf"),
      },
      {
        id: "scarf-plum",
        kind: "scarf",
        color: "#9b5fd0",
        price: 10,
        name: t("shop.scarf-plum", "Plum scarf"),
      },
      { id: "petal-buy", kind: "petal", price: 60, name: t("shop.petal", "A heart petal") },
      { id: "ink-buy", kind: "ink", price: 40, name: t("shop.ink", "Mapmaker's ink") },
      {
        id: "hat-crown",
        kind: "hat",
        look: "hat-crown",
        price: 90,
        name: t("shop.hat-crown", "Little crown"),
      },
    ],
  },
};

// ---- tuning ---------------------------------------------------------------------------------
export const TUNING = { zoom: 1.6 };

// ---- tiles: one theme per chapter --------------------------------------------------------------
type Style = Record<string, string>;
const BASE: Record<string, Style> = {};
function theme(over: Record<string, Style>): { styles: Record<string, Style> } {
  const styles: Record<string, Style> = {};
  for (const [k, v] of Object.entries({ ...BASE, ...over })) styles[k] = v;
  return { styles };
}
export const TILES = {
  village: theme({
    "1": {
      fill: "#74c45a",
      edge: "#5eaa48",
      accent: "#98de80",
      front: "#4c9440",
      pattern: "flowers",
    },
    "2": { fill: "#e0c086", edge: "#c8a266", accent: "#b88a50", pattern: "pebbles" },
    "8": {
      fill: "#d8a64c",
      edge: "#8a5a2c",
      accent: "#f2cc78",
      front: "#f1e2c2",
      pattern: "thatch",
    },
    "9": { fill: "#2f8a47", edge: "#256c38", accent: "#4fae62", front: "#6b4a2b" },
  }),
  burrow: theme({
    "1": { fill: "#6a5a3c", edge: "#564830", accent: "#8a7650", front: "#40341f" },
    "2": { fill: "#7a6444", edge: "#604e34", accent: "#947a54", pattern: "roots" },
    "4": {
      fill: "#8a7350",
      edge: "#4a3a24",
      accent: "#a68e64",
      front: "#40361f",
      pattern: "roots",
    },
    "8": { fill: "#5e4a30", edge: "#2a1e12", accent: "#8f7650", front: "#3c2b1a" },
    "0": { fill: "#120d09", edge: "#120d09", accent: "#120d09", front: "#120d09" },
    "14": { fill: "#0c0805", edge: "#050302", accent: "#1c140c", front: "#050302" },
  }),
  meadow: theme({
    "1": {
      fill: "#9bd45a",
      edge: "#84be48",
      accent: "#c8ec78",
      front: "#68a038",
      pattern: "flowers",
    },
    "2": { fill: "#e3c682", edge: "#cbae68", accent: "#b9954e", pattern: "pebbles" },
    "19": { fill: "#3a86cf", edge: "#2f72b4", accent: "#68b0f0", front: "#245a96" },
    "20": { fill: "#7ec8ee", edge: "#62b0d8", accent: "#b4e4f8", front: "#4a94bc" },
  }),
  quarry: theme({
    "1": { fill: "#9aa066", edge: "#828850", accent: "#b8be80", front: "#6a7040" },
    "4": {
      fill: "#b4a890",
      edge: "#7a6e5c",
      accent: "#d0c6b0",
      front: "#7a6e5c",
      pattern: "pebbles",
    },
    "8": { fill: "#8a7f72", edge: "#5a5046", accent: "#aa9e90", front: "#6c6256" },
    "0": { fill: "#14110d", edge: "#14110d", accent: "#14110d", front: "#14110d" },
  }),
  shore: theme({
    "1": { fill: "#8ecb6c", edge: "#76b258", accent: "#b0e08c", front: "#5c9440" },
    "3": { fill: "#f0dca4", edge: "#dcc88a", accent: "#caae6e", pattern: "shells" },
    "19": { fill: "#2a9ec4", edge: "#2288ac", accent: "#5cc8e8", front: "#1a6f8c" },
    "20": { fill: "#74d4e0", edge: "#58bccc", accent: "#b8f0f4", front: "#3f94a4" },
    "35": { fill: "#2a9ec4", edge: "#2288ac", accent: "#5cc8e8", front: "#1a6f8c" },
  }),
  grotto: theme({
    "4": { fill: "#4f8490", edge: "#2c525c", accent: "#74aab8", front: "#2c525c", pattern: "kelp" },
    "8": { fill: "#2c4e60", edge: "#1c3444", accent: "#46788c", front: "#1c3444" },
    "19": { fill: "#1c5a86", edge: "#164a70", accent: "#3a86b8", front: "#103a58" },
    "20": { fill: "#3a98b0", edge: "#2c8098", accent: "#74c8d8", front: "#1f6a7c" },
    "0": { fill: "#05101a", edge: "#05101a", accent: "#05101a", front: "#05101a" },
    "14": { fill: "#030a10", edge: "#02060a", accent: "#0c1c28", front: "#02060a" },
  }),
  pines: theme({
    "1": { fill: "#a8c8a0", edge: "#90b088", accent: "#c8e4c0", front: "#6c9468" },
    "6": {
      fill: "#f2f7fc",
      edge: "#d8e6f2",
      accent: "#ffffff",
      front: "#bcd0e4",
      pattern: "frost",
    },
    "7": { fill: "#b4e2f6", edge: "#88c8e4", accent: "#e8fbff", front: "#68a4c4" },
    "8": { fill: "#7a8498", edge: "#4e566a", accent: "#98a2b6", front: "#5c657a" },
    "9": { fill: "#2a6a4e", edge: "#1e5038", accent: "#46906a", front: "#5a4028" },
    // a snowy chasm: blue shadow falling away under a white lip
    "14": { fill: "#3a4a66", edge: "#26324a", accent: "#e8f0fa", front: "#8ea2bc" },
  }),
  spire: theme({
    "4": { fill: "#8090a0", edge: "#667688", accent: "#a2b2c2", front: "#4e5c6c" },
    "5": { fill: "#a8703c", edge: "#845428", accent: "#c4884a", front: "#6a4220" },
    "8": { fill: "#5e6e80", edge: "#3a4858", accent: "#7e8ea0", front: "#46566a" },
    "0": { fill: "#101820", edge: "#101820", accent: "#101820", front: "#101820" },
  }),
  edge: theme({
    "1": {
      fill: "#a6d48a",
      edge: "#84b86c",
      accent: "#cdeeb0",
      front: "#6a9a58",
      pattern: "flowers",
    },
    "4": { fill: "#d9d4c4", edge: "#a8a090", accent: "#f2eee2", front: "#8a7f6c", pattern: "moss" },
    "8": {
      fill: "#9cc4f0",
      edge: "#9cc4f0",
      accent: "#e4ecfa",
      front: "#8a7a64",
      pattern: "clouds",
    },
    "0": {
      fill: "#9cc4f0",
      edge: "#9cc4f0",
      accent: "#9cc4f0",
      front: "#8a7a64",
      pattern: "clouds",
    },
    "14": {
      fill: "#7aa8e0",
      edge: "#6694d0",
      accent: "#a6c6f0",
      front: "#8a7a64",
      pattern: "clouds",
    },
  }),
  margin: theme({
    "1": { fill: "#efe2b8", edge: "#d8c898", accent: "#fff4d0", front: "#bba878" },
    "4": { fill: "#e8d9a8", edge: "#cdbd8a", accent: "#fff0c0", front: "#a89868" },
    "8": { fill: "#8a6a44", edge: "#5a4026", accent: "#b08a5c", front: "#6e5030" },
    "0": { fill: "#3a2a1a", edge: "#3a2a1a", accent: "#3a2a1a", front: "#3a2a1a" },
    "14": { fill: "#4e3a24", edge: "#3a2a1a", accent: "#6e5238", front: "#3a2a1a" },
  }),
};

export const BACKGROUNDS = {
  none: { sky: ["#000000", "#000000"], layers: [] },
  // the Torn Edge: the valley far below, clouds drifting between
  valley: {
    sky: ["#8fc0ee", "#cfe6fa"],
    layers: [
      { kind: "valley", color: "#7fae6a", factor: 0.12, seed: 4, alpha: 0.55 },
      { kind: "cloudbank", color: "#eef6ff", factor: 0.25, seed: 7, alpha: 0.45, speed: 0.3 },
      { kind: "clouds", color: "#ffffff", factor: 0.55, seed: 11, alpha: 0.85, speed: 0.8 },
    ],
  },
};

// ---- story ------------------------------------------------------------------------------------
export const STORY = {
  sequences: {
    intro: [
      {
        look: "tansy",
        area: "thimblewick",
        text: t(
          "story.intro.1",
          "In the village of Thimblewick, every path stays where it belongs, thanks to the Great Map.",
        ),
      },
      {
        look: "whirl",
        area: "hall",
        text: t(
          "story.intro.2",
          "On Tansy's very first day as the mapmaker's apprentice, a sulky wind burst through the hall!",
        ),
      },
      {
        look: "map-corner",
        area: "hall",
        text: t(
          "story.intro.3",
          "Whirl tore the Great Map into pieces and blew them far away. Now the paths are wandering!",
        ),
      },
    ],
    piece1: [
      {
        look: "map-corner",
        area: "burrow",
        text: t(
          "story.p1.1",
          "One piece found! The roots under the willow grow quiet and the paths there stop wandering.",
        ),
      },
    ],
    piece2: [
      {
        look: "map-corner",
        area: "mossmere",
        text: t("story.p2.1", "Two pieces! The old mill and the meadows are back in their places."),
      },
    ],
    piece3: [
      {
        look: "map-corner",
        area: "saltreed",
        text: t("story.p3.1", "Three pieces! The shore tide keeps its time again."),
      },
    ],
    piece4: [
      {
        look: "map-corner",
        area: "edge",
        text: t("story.p4.1", "Four pieces! But a torn edge shows a way up into the clouds..."),
      },
    ],
    ending: [
      {
        look: "whirl",
        area: "edge",
        text: t(
          "story.end.1",
          "Whirl was never being mean. The wind just had no place on the map.",
        ),
      },
      {
        look: "tansy",
        area: "edge",
        text: t(
          "story.end.2",
          "So Tansy drew the wind a home in the sky above the valley, with a little swirl of its own.",
        ),
      },
      {
        look: "whirl",
        area: "thimblewick",
        text: t(
          "story.end.3",
          "The paths settled and the village windmill began to turn. Thank you, Tansy.",
        ),
      },
    ],
  },
};
