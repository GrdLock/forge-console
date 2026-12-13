/**
 * A small shooter for the library's own tests: one stage over an island (a sea, a shore, turrets,
 * five kinds of wave), a gunship boss that launches a formation, the hangar, the high scores and
 * the story. Its looks file only names the looks (the check reads names; the tests draw nothing).
 */
import { REQUIRED_LOOKS, REQUIRED_UI } from "./stage-check.ts";

export const FIXTURE_HEIGHT = 156;

/** The island stage's rows: sea, then an island with a shore and turrets, then sea. */
export function fixtureRows(): string[] {
  const rows: string[] = [];
  for (let y = 0; y < FIXTURE_HEIGHT; y++) {
    let r = "";
    for (let x = 0; x < 24; x++) {
      const inIsland = y >= 40 && y <= 86 && x >= 5 && x <= 18;
      const edge = inIsland && (y === 40 || y === 86 || x === 5 || x === 18);
      r += inIsland ? (edge ? ":" : ".") : y % 9 === 0 && x % 7 === 3 ? "-" : "~";
    }
    rows.push(r);
  }
  const put = (x: number, y: number, ch: string) => {
    rows[y] = rows[y]!.slice(0, x) + ch + rows[y]!.slice(x + 1);
  };
  put(8, 76, "G");
  put(15, 70, "G");
  put(11, 58, "G");
  put(7, 50, "G");
  put(16, 46, "G");
  return rows;
}

const ui = (extra: Record<string, unknown> = {}) => extra;

export const FIXTURE_STAGE = {
  title: "stage.isle",
  goal: "stage.isle-goal",
  radio: "stage.isle-radio",
  theme: "sea",
  background: "sky",
  music: "sky-harbour",
  bossMusic: "sky-boss",
  challenge: 1,
  signature: "formation",
  rows: fixtureRows(),
  legend: { G: { enemy: "turret", ground: "." } },
  waves: [
    {
      row: 120,
      formation: "v",
      enemy: "bee",
      count: 5,
      move: { kind: "line", angle: 90, speed: 4 },
      beat: "teach",
    },
    {
      row: 112,
      formation: "line",
      enemy: "bee",
      count: 4,
      from: 6,
      move: { kind: "swoop", to: [12, 10], speed: 6 },
    },
    {
      row: 104,
      formation: "column",
      enemy: "wasp",
      count: 3,
      from: 18,
      move: { kind: "hover", to: [18, 5], hold: 2, leave: "up" },
      beat: "danger",
    },
    { row: 96, enemy: "wasp", move: { kind: "sine", amp: 4, freq: 0.4, speed: 3 }, from: 8 },
    {
      row: 88,
      formation: "v",
      enemy: "bee",
      count: 5,
      from: 16,
      move: { kind: "line", angle: 90, speed: 5 },
      mirror: true,
    },
    {
      row: 78,
      formation: "single",
      enemy: "beetle",
      from: 12,
      move: { kind: "hover", to: [12, 6], hold: 4, leave: "up" },
    },
    {
      row: 66,
      formation: "pincer",
      enemy: "bee",
      count: 6,
      move: { kind: "dive", speed: 9 },
      beat: "mix",
    },
    {
      row: 52,
      formation: "snake",
      enemy: "wasp",
      count: 5,
      from: 4,
      move: {
        kind: "path",
        points: [
          [4, -1],
          [12, 6],
          [20, 4],
          [26, 8],
        ],
        speed: 6,
      },
    },
    {
      id: "last",
      row: 36,
      formation: "ring",
      enemy: "bee",
      count: 6,
      move: { kind: "orbit", to: [12, 6], r: 3, spin: 90, hold: 4, leave: "up" },
    },
    {
      after: "last",
      wait: 1,
      enemy: "wasp",
      count: 3,
      formation: "line",
      move: { kind: "line", angle: 90, speed: 4 },
    },
    {
      row: 116,
      formation: "line",
      enemy: "bee",
      count: 4,
      from: 18,
      move: { kind: "swoop", to: [12, 10], speed: 6 },
      mirror: true,
    },
    {
      row: 92,
      formation: "stack",
      enemy: "bee",
      count: 4,
      from: 6,
      move: { kind: "line", angle: 80, speed: 5 },
    },
    {
      row: 72,
      formation: "box",
      enemy: "bee",
      count: 4,
      from: 12,
      move: { kind: "line", angle: 90, speed: 4 },
    },
    {
      row: 20,
      formation: "wall",
      enemy: "bee",
      count: 6,
      move: { kind: "line", angle: 90, speed: 4 },
    },
  ],
  checkpoints: [100, 40],
  setpieces: [{ kind: "gauntlet", row: 70, until: 50 }],
  medal: { reveal: "bomb", at: [12, 62], hint: "glint" },
  boss: "gunship",
  ranks: { s: 30000, a: 15000, b: 5000 },
  after: "ending",
};

export const FIXTURE_FILES: Record<string, { schema: string; value: unknown }> = {
  "data/world.json": {
    schema: "shooter.world",
    value: {
      title: "game.title",
      stages: ["isle"],
      titleScene: { stage: "isle", row: 100 },
      callsigns: ["cs.ace", "cs.bee", "cs.cloud", "cs.dash"],
      map: { isle: [640, 360] },
      mapScene: { stage: "isle", row: 60 },
      credits: ["cr.one", "cr.two"],
    },
  },
  "data/stages/isle.json": { schema: "shooter.stage", value: FIXTURE_STAGE },
  "data/enemies.json": {
    schema: "shooter.enemies",
    value: {
      bee: { look: "bee", hp: 1, score: 100, drops: [{ item: "star", chance: 0.5 }] },
      wasp: {
        look: "wasp",
        hp: 3,
        score: 300,
        fire: ["aim1"],
        drops: [{ item: "pchip", chance: 0.6 }],
      },
      beetle: {
        look: "beetle",
        hp: 4,
        score: 800,
        armour: "shell",
        fire: ["ring8"],
        drops: [{ item: "bomb" }],
      },
      turret: {
        look: "turret",
        hp: 5,
        score: 500,
        air: false,
        fire: ["fan3"],
        drops: [{ item: "cap-lance", chance: 0.3 }],
      },
    },
  },
  "data/patterns.json": {
    schema: "shooter.patterns",
    value: {
      aim1: { kind: "aimed", look: "pellet", speed: 6, rate: 1.6, volleys: 0, delay: 1 },
      ring8: { kind: "ring", look: "pellet", count: 8, speed: 3.5, rate: 2, volleys: 0, delay: 1 },
      fan3: {
        kind: "aimed",
        look: "pellet",
        count: 3,
        spread: 30,
        speed: 5,
        rate: 2.2,
        volleys: 0,
        delay: 1.2,
      },
      boss1: {
        kind: "spiral",
        look: "pellet",
        count: 3,
        speed: 4,
        rate: 0.25,
        volleys: 0,
        turn: 23,
        delay: 1,
      },
    },
  },
  "data/weapons.json": {
    schema: "shooter.weapons",
    value: {
      spread: {
        look: "shot",
        levels: [
          { every: 6, shots: [{ dx: -0.2 }, { dx: 0.2 }] },
          { every: 6, shots: [{ angle: -8 }, { dx: 0 }, { angle: 8 }] },
          { every: 5, shots: [{ angle: -12 }, { angle: -4 }, { angle: 4 }, { angle: 12 }] },
          {
            every: 5,
            shots: [{ angle: -16 }, { angle: -8 }, { dx: 0 }, { angle: 8 }, { angle: 16 }],
          },
        ],
      },
      lance: {
        look: "lance-shot",
        pierce: true,
        levels: [
          { every: 8, shots: [{ damage: 1.5 }] },
          { every: 7, shots: [{ damage: 2 }] },
          {
            every: 6,
            shots: [
              { dx: -0.3, damage: 2 },
              { dx: 0.3, damage: 2 },
            ],
          },
          {
            every: 5,
            shots: [
              { dx: -0.4, damage: 2.5 },
              { dx: 0.4, damage: 2.5 },
            ],
          },
        ],
      },
      bees: {
        look: "bee-shot",
        home: 360,
        levels: [
          {
            every: 9,
            shots: [
              { angle: -20, speed: 14 },
              { angle: 20, speed: 14 },
            ],
          },
          {
            every: 8,
            shots: [
              { angle: -20, speed: 14 },
              { angle: 20, speed: 14 },
            ],
          },
          {
            every: 7,
            shots: [
              { angle: -30, speed: 14 },
              { angle: 0, speed: 14 },
              { angle: 30, speed: 14 },
            ],
          },
          {
            every: 6,
            shots: [
              { angle: -30, speed: 14 },
              { angle: 0, speed: 14 },
              { angle: 30, speed: 14 },
            ],
          },
        ],
      },
      mate: { look: "mate-shot", every: 8, damage: 0.6 },
    },
  },
  "data/bosses.json": {
    schema: "shooter.bosses",
    value: {
      gunship: {
        kind: "gunship",
        name: "boss.gunship",
        look: "gunship",
        pilot: "bolt",
        tests: "formation",
        sway: 3,
        par: 40,
        parts: [
          {
            id: "core",
            look: "core",
            x: 0,
            y: 0,
            hp: 50,
            size: 1.2,
            role: "core",
            fire: ["boss1"],
          },
          { id: "plate-l", look: "plate", x: -2, y: 0.5, hp: 12, role: "armour", phases: [0, 1] },
          { id: "plate-r", look: "plate", x: 2, y: 0.5, hp: 12, role: "armour", phases: [0, 1] },
          { id: "gun-l", look: "gun", x: -3.5, y: 1, hp: 10, role: "gun", fire: ["aim1"] },
          { id: "gun-r", look: "gun", x: 3.5, y: 1, hp: 10, role: "gun", fire: ["aim1"] },
        ],
        phases: [
          {
            at: 1,
            mode: "launch",
            launch: [
              {
                row: 0,
                formation: "v",
                enemy: "bee",
                count: 5,
                move: { kind: "line", angle: 90, speed: 4 },
              },
            ],
          },
          {
            at: 0.99,
            mode: "launch",
            launch: [
              {
                row: 0,
                formation: "line",
                enemy: "bee",
                count: 4,
                move: { kind: "swoop", to: [12, 12], speed: 6 },
              },
            ],
          },
          { at: 0.5, mode: "guns" },
        ],
      },
    },
  },
  "data/story.json": {
    schema: "shooter.story",
    value: {
      sequences: {
        intro: [
          {
            text: "st.one",
            speaker: "nana",
            stage: "isle",
            row: 110,
            sprites: [{ look: "craft", x: 12, y: 10, lift: 3 }],
          },
          { text: "st.two", stage: "isle", row: 100 },
        ],
        ending: [{ text: "st.end", stage: "isle", row: 20 }],
      },
    },
  },
  "data/hangar.json": {
    schema: "shooter.hangar",
    value: {
      colours: [
        { id: "blue", look: "craft", name: "col.blue", unlock: { start: true } },
        { id: "gold", look: "craft-gold", name: "col.gold", unlock: { rank: "a", stage: "isle" } },
      ],
    },
  },
  "data/tuning.json": { schema: "shooter.tuning", value: ui({}) },
};

/** The names the fixture's looks file declares (the check reads only names). */
export const FIXTURE_LOOKS = [
  ...REQUIRED_LOOKS,
  "craft",
  "craft-gold",
  "bee",
  "wasp",
  "beetle",
  "turret",
  "pellet",
  "shot",
  "lance-shot",
  "bee-shot",
  "mate-shot",
  "gunship",
  "bolt",
  "core",
  "plate",
  "gun",
];

export const FIXTURE_TEXT_KEYS = [
  "game.title",
  "stage.isle",
  "stage.isle-goal",
  "stage.isle-radio",
  "cs.ace",
  "cs.bee",
  "cs.cloud",
  "cs.dash",
  "cr.one",
  "cr.two",
  "boss.gunship",
  "st.one",
  "st.two",
  "st.end",
  "col.blue",
  "col.gold",
];

/** The pieces a runtime context (and the check) needs, from the fixture's files. */
export function fixtureContext(): {
  data: Record<string, unknown>;
  schemas: Record<string, string>;
  text: Record<string, string>;
} {
  const data: Record<string, unknown> = {};
  const schemas: Record<string, string> = {};
  for (const [path, f] of Object.entries(FIXTURE_FILES)) {
    data[path] = f.value;
    schemas[path] = f.schema;
  }
  data["data/looks.json"] = Object.fromEntries(FIXTURE_LOOKS.map((l) => [l, {}]));
  schemas["data/looks.json"] = "looks";
  data["data/tiles.json"] = { sea: {} };
  schemas["data/tiles.json"] = "tiles";
  data["data/backgrounds.json"] = { sky: {} };
  schemas["data/backgrounds.json"] = "backgrounds";
  const text: Record<string, string> = {};
  for (const k of REQUIRED_UI) text[k] = k === "ui.number" ? "{0}" : k;
  for (const k of FIXTURE_TEXT_KEYS) text[k] = `Some words for ${k}`;
  return { data, schemas, text };
}
