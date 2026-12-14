/**
 * Writes Wexley Hall's data files, text and manifest: `node games/wexley/tools/make-data.ts`.
 * The game is generated, as the other reference games are, so the rooms, nights and words stay
 * in one place and the files never drift from each other.
 */
import { readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { format, resolveConfig } from "prettier";
import { CAMERAS, FIXTURES, POINTS, ROOMS, carve } from "./building.ts";
import { TEXT } from "./text.ts";
import { FURNITURE } from "./dressing.ts";
import { NIGHTS } from "./nights.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Writes a data file in Prettier's own format, so the repo's format check passes as generated. */
const write = async (path: string, value: unknown): Promise<void> => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  const options = { ...(await resolveConfig(file)), filepath: file };
  writeFileSync(file, await format(JSON.stringify(value), options));
};

const building = {
  floors: [
    {
      id: "ground",
      level: 0,
      rows: carve(),
      zones: ROOMS.map((r) => ({
        id: r.id,
        name: `room.${r.id}`,
        rect: r.rect,
        floor: r.floor,
        wall: r.wall,
        ...(r.dado ? { dado: r.dado } : {}),
        ceiling: r.ceiling,
        height: r.height,
        ...(r.floorTint ? { floorTint: r.floorTint } : {}),
        ...(r.wallTint ? { wallTint: r.wallTint } : {}),
        ...(r.light ? { light: r.light } : {}),
        ...(r.ambience ? { ambience: r.ambience } : {}),
        ...(r.safe ? { safe: true } : {}),
      })),
    },
  ],
  stairs: [],
  fixtures: FIXTURES,
  cameras: CAMERAS,
  furniture: FURNITURE,
  props: [
    // the other exhibits, asleep for now, in the entrance hall and the wax hall
    { model: "warden", at: [21.2, 14.2], yaw: -135 },
    { model: "diver", at: [12.8, 21.5], yaw: 90 },
    { model: "troupe-a", at: [13, 8], yaw: 90, h: 0.3 },
    { model: "troupe-b", at: [20, 8], yaw: -90, h: 0.3 },
    { model: "troupe-c", at: [20, 3], yaw: -90, h: 0.3 },
    { model: "moth", at: [13, 3], yaw: 90, h: 1.2, scale: 0.6 },
  ],
  doors: [
    { id: "lodge-left", at: [6, 18] },
    { id: "lodge-right", at: [11, 18] },
    { id: "front", at: [17, 25], locked: true },
    { id: "store", at: [26, 21] },
  ],
  points: POINTS,
  lodge: {
    seat: POINTS["lodge-seat"],
    facing: -90,
    left: "lodge-left",
    right: "lodge-right",
    leftWait: POINTS["left-wait"],
    rightWait: POINTS["right-wait"],
  },
  environment: "hall",
};

const threats = {
  lamplighter: {
    name: "threat.lamplighter",
    card: "card.lamplighter",
    rule: "rule.lamplighter",
    model: "lamplighter",
    height: 2.1,
    speed: { patrol: 1.1, chase: 2.7 },
    hear: 0.6,
    seeLit: 14,
    seeDark: 6,
    fov: 200,
    traits: { statue: true },
    lose: 8,
    reach: 0.95,
    loop: "wax-creak",
    alert: "breath",
    walk: "walk",
  },
};

const environments = {
  hall: {
    sky: ["#050506", "#0a0a0c"],
    sun: { dir: [0.2, -1, 0.3], color: "#4a5060", intensity: 0.05 },
    ambient: "#2e2b30",
    fog: { color: "#050506", near: 6, far: 34 },
    ground: { color: "#202020" },
    weather: "none",
    clouds: 0,
    scatter: {},
    look: {
      mood: "gloom",
      exposure: 1.15,
      contrast: 1.15,
      vignette: 0.6,
      glow: 1.1,
      lights: 4,
      wear: 0.55,
      saturation: 0.72,
      grain: 1.1,
    },
  },
};

const models: Record<string, unknown> = {};
const SIZES: Record<string, [number, number, number]> = {
  lamplighter: [0.45, 2.1, 0.45],
  diver: [0.5, 1.95, 0.5],
  moth: [1.2, 0.6, 0.8],
  "troupe-a": [0.3, 1.2, 0.25],
  "troupe-b": [0.3, 1.2, 0.25],
  "troupe-c": [0.3, 1.2, 0.25],
  warden: [0.45, 2.0, 0.4],
};
const ROLES = ["idle", "walk", "run", "reach", "scare", "crawl", "hang", "fly"] as const;
const clipsOf: Record<string, readonly string[]> = {
  lamplighter: ["idle", "walk", "run", "reach", "scare"],
  diver: ["idle", "walk", "run", "reach", "scare"],
  warden: ["idle", "walk", "run", "reach", "scare"],
  moth: ["idle", "fly", "hang", "scare"],
  "troupe-a": ["idle", "walk", "run", "reach", "scare", "crawl", "hang"],
  "troupe-b": ["idle", "walk", "run", "reach", "scare", "crawl", "hang"],
  "troupe-c": ["idle", "walk", "run", "reach", "scare", "crawl", "hang"],
};
for (const [id, size] of Object.entries(SIZES)) {
  const animations: Record<string, string> = {};
  for (const role of ROLES) if (clipsOf[id]!.includes(role)) animations[role] = role;
  models[id] = { gltf: id, size, shadow: size[0] + 0.15, animations };
}

const story = {
  sequences: {
    intro: ["story.intro.1", "story.intro.2", "story.intro.3", "story.intro.4"],
    ending: ["story.ending.1", "story.ending.2"],
  },
  nights: NIGHTS.map((n) => n.id),
  credits: ["credits.1", "credits.2", "credits.3", "credits.4"],
  title: { from: [17, 23.2], h: 1.7, to: [17, 12], th: 2.6 },
};

const tuning = {
  walk: 2.8,
  sneak: 1.4,
  run: 4.8,
  turn: 150,
  stamina: 5,
  battery: 420,
  eye: 1.62,
  noise: { walk: 5, sneak: 1.2, run: 14, water: 12, door: 8 },
  drain: { base: 0.0025, shutter: 0.0042, hatch: 0.003, monitor: 0.002 },
};

await write("data/building.json", building);
await write("data/threats.json", threats);
await write("data/environments.json", environments);
await write("data/models.json", models);
await write("data/story.json", story);
await write("data/tuning.json", tuning);
for (const n of NIGHTS) await write(`data/nights/${n.id}.json`, n.data);
await write("text.json", TEXT);

const assetFiles = readdirSync(join(root, "assets"));
const assets: Record<string, { kind: string }> = {};
for (const f of assetFiles.sort()) {
  const id = f.replace(/\.[^.]+$/, "");
  assets[id] = {
    kind: f.endsWith(".glb")
      ? "model"
      : f.startsWith("amb-") || f.startsWith("music-")
        ? "music"
        : "sound",
  };
}

const data: Record<string, { schema: string }> = {
  "data/models.json": { schema: "models" },
  "data/environments.json": { schema: "environments" },
  "data/building.json": { schema: "horror.building" },
  "data/threats.json": { schema: "horror.threats" },
  "data/story.json": { schema: "horror.story" },
  "data/tuning.json": { schema: "horror.tuning" },
};
for (const n of NIGHTS) data[`data/nights/${n.id}.json`] = { schema: "horror.night" };

await write("forge-game.json", {
  format: "game/1",
  id: "wexley",
  title: TEXT["game.title"],
  description: TEXT["game.description"],
  dimension: "3d",
  family: "horror",
  library: "1.4",
  entry: "src/main.ts",
  modules: [{ path: "src/main.ts" }],
  data,
  assets,
  save: { maxBytes: 4096 },
  content: { scary: 3, violence: 1, jumpScares: 2, gentle: { scary: 2, jumpScares: 0 } },
});
console.log(`wexley: ${NIGHTS.length} night(s), ${Object.keys(assets).length} assets`);
