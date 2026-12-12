/**
 * A small racing game made in memory, for the library's tests: enough tracks, racers, parts,
 * cups and items to drive every code path without the real game's data.
 */
import type { RuntimeContext } from "../core/runtime.ts";
import {
  cupsFileSchema,
  itemsSchema,
  kartsFileSchema,
  racersFileSchema,
  racingStorySchema,
  trackSchema,
} from "./data.ts";
import { environmentsFileSchema } from "../world3d/schema.ts";
import type { RacingDefinition } from "./runtime.ts";

type P = [number, number, number];

/** A rounded loop of control points: radius `r`, `n` points, with a height wave. */
export function ring(n: number, rx: number, rz: number, wave = 0, start = 0): P[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ((i + start) / n) * Math.PI * 2;
    // y of the data is the third number: [x, z, height]
    return [Math.sin(a) * rx, -Math.cos(a) * rz + rz, wave * Math.sin(a * 2)] as P;
  });
}

const track = (over: Record<string, unknown>) =>
  trackSchema.parse({
    title: "track.a",
    challenge: 1,
    signature: "boost-pads",
    environment: "env",
    laps: 2,
    points: ring(12, 130, 90),
    width: 14,
    ...over,
  });

export const FIXTURE_TRACKS = {
  a: track({
    title: "track.a",
    parts: [
      { kind: "boost", s: 80 },
      { kind: "boost", s: 250 },
      { kind: "boost", s: 400 },
      { kind: "items", s: 120, count: 3 },
      { kind: "acorns", from: 20, to: 60 },
    ],
  }),
  b: track({
    title: "track.b",
    challenge: 3,
    signature: "shortcuts",
    points: ring(14, 150, 110, 6),
    sections: [{ from: 300, to: 380, surface: "sand", edge: "none" }],
    branches: [
      { id: "cut", kind: "shortcut", from: 120, to: 300, entry: "right", points: [[150, 20, 2]] },
    ],
    parts: [
      { kind: "items", s: 60, count: 3 },
      { kind: "boost", s: 200 },
    ],
    hazards: [{ kind: "roller", s: 450, to: 480, period: 6, model: "barrel" }],
    wind: [{ from: 500, to: 560, force: 4 }],
    changes: [{ lap: 2, close: "cut" }],
  }),
  c: track({
    title: "track.c",
    challenge: 2,
    signature: "jumps",
    points: ring(12, 120, 80),
    parts: [{ kind: "ramp", s: 160, lift: 10 }],
    sections: [{ from: 166, to: 169, gap: true }],
  }),
} as const;

export const FIXTURE_TEXT: Record<string, string> = {};

const racer = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  kind: "kart",
  model: "dog",
  portrait: "dog-face",
  tint: "#c88a4a",
  tint2: "#ffffff",
  weight: 3,
  personality: "steady",
  skill: 0.7,
  kart: "body.std",
  wheels: "wheels.std",
  paint: "paint.red",
  flag: "flag.none",
  ...extra,
});

export function fixtureData(): { data: Record<string, unknown>; schemas: Record<string, string> } {
  const racers = racersFileSchema.parse({
    r1: racer("name.r1", { personality: "careful", skill: 0.6 }),
    r2: racer("name.r2", { personality: "bold", skill: 0.8 }),
    r3: racer("name.r3", { personality: "tricky", skill: 0.7, weight: 2 }),
    r4: racer("name.r4", { skill: 0.65, weight: 4 }),
    r5: racer("name.r5", { skill: 0.75 }),
    r6: racer("name.r6", { skill: 0.55 }),
    r7: racer("name.r7", { skill: 0.7 }),
    r8: racer("name.r8", { skill: 0.9 }),
    comet: racer("name.comet", { skill: 1, secret: true, kind: "runner" }),
  });
  const karts = kartsFileSchema.parse({
    "body.std": { name: "part.std", kind: "body", model: "kart", owned: true },
    "body.fast": {
      name: "part.fast",
      kind: "body",
      model: "kart",
      bonus: { speed: 1, handling: -1 },
      price: 30,
    },
    "body.prize": {
      name: "part.prize",
      kind: "body",
      model: "kart",
      bonus: { drift: 1 },
      reward: "ca",
    },
    "wheels.std": { name: "part.wstd", kind: "wheels", model: "wheel", owned: true },
    "paint.red": { name: "part.red", kind: "paint", color: "#ff4040", owned: true },
    "paint.blue": { name: "part.blue", kind: "paint", color: "#4040ff", price: 10 },
    "flag.none": { name: "part.none", kind: "flag", owned: true },
  });
  const cups = cupsFileSchema.parse({
    cups: {
      ca: { name: "cup.a", tracks: ["a", "c"], look: "cup-look" },
      cb: { name: "cup.b", tracks: ["b"], rival: "comet", look: "cup-look" },
    },
    order: ["ca", "cb"],
    classes: [
      {
        id: "breeze",
        name: "class.breeze",
        speed: 0.85,
        skill: [0.5, 0.75],
        catchUp: 0.05,
        mistakes: true,
      },
      {
        id: "zoom",
        name: "class.zoom",
        speed: 1,
        skill: [0.65, 0.9],
        catchUp: 0.04,
        mistakes: false,
      },
      {
        id: "blaze",
        name: "class.blaze",
        speed: 1.1,
        skill: [0.8, 1],
        catchUp: 0.03,
        mistakes: false,
      },
    ],
  });
  const items = itemsSchema.parse({
    odds: [
      { fromPlace: 1, weights: { berry: 5, bubble: 2 } },
      { fromPlace: 4, weights: { berry: 3, puff: 3, tailwind: 2, puddle: 2, bunch: 1 } },
    ],
    models: { puddle: "puddle", puff: "puff" },
    box: "box",
    acorn: "acorn",
  });
  const story = racingStorySchema.parse({
    sequences: { intro: [{ look: "dog-face", text: "story.intro" }] },
  });
  const envs = environmentsFileSchema.parse({
    env: {
      sky: ["#88ccff", "#ffffff"],
      sun: { dir: [0.4, -1, 0.3], color: "#fff4d6" },
      ambient: "#8899aa",
      fog: { color: "#cfe6ff", near: 150, far: 700 },
      ground: { color: "#66aa55" },
      scatter: { trees: [{ model: "tree" }] },
    },
  });
  const data: Record<string, unknown> = {
    "data/tracks/a.json": FIXTURE_TRACKS.a,
    "data/tracks/b.json": FIXTURE_TRACKS.b,
    "data/tracks/c.json": FIXTURE_TRACKS.c,
    "data/racers.json": racers,
    "data/karts.json": karts,
    "data/cups.json": cups,
    "data/items.json": items,
    "data/story.json": story,
    "data/environments.json": envs,
  };
  const schemas: Record<string, string> = {
    "data/tracks/a.json": "racing.track",
    "data/tracks/b.json": "racing.track",
    "data/tracks/c.json": "racing.track",
    "data/racers.json": "racing.racers",
    "data/karts.json": "racing.karts",
    "data/cups.json": "racing.cups",
    "data/items.json": "racing.items",
    "data/story.json": "racing.story",
    "data/environments.json": "environments",
  };
  return { data, schemas };
}

export function fixtureContext(over: Partial<RuntimeContext> = {}): RuntimeContext {
  const { data, schemas } = fixtureData();
  const definition: RacingDefinition = { family: "racing", intro: "intro" };
  return {
    definition,
    data,
    schemas,
    textKeys: new Set<string>(),
    save: null,
    seed: 1,
    assist: { invulnerable: false },
    maxSaveBytes: 4096,
    ...over,
  };
}
