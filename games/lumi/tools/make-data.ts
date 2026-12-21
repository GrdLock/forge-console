/**
 * Writes the first draft of Lumi's data files (looks, levels, text, map, shop, story) into
 * `games/lumi/`. After that the JSON is the source: edit it by hand if you like. Running this
 * again overwrites those edits.
 *
 *   node games/lumi/tools/make-data.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUNDS, MAP, SHOP, STORY, TEXT, TILES, TUNING } from "./content.ts";
import { LEVELS, assemble } from "./levels.ts";
import { LOOKS } from "./looks.ts";
import { WORLDS } from "./worlds.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const write = (path: string, value: unknown) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};

const levelPaths: Record<string, { schema: string }> = {};
const rebuilt = new Map(WORLDS.map((l) => [l.id, l.data]));
for (const def of LEVELS) {
  const fresh = rebuilt.get(def.id);
  if (fresh) {
    write(`data/levels/${def.id}.json`, fresh);
    levelPaths[`data/levels/${def.id}.json`] = { schema: "platformer.level" };
    console.log(def.id, (fresh.layout as { width: number }).width, "(rebuilt)");
    continue;
  }
  const a = assemble(def);
  const signs: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...(def.signs ?? {}), "9": "sign.secret" })) {
    if (a.rows.some((r) => r.includes(k))) signs[k] = v;
  }
  const level: Record<string, unknown> = {
    title: def.title,
    theme: def.theme,
    background: def.background,
    music: def.music,
    ...(def.dark ? { dark: true } : {}),
    rows: a.rows,
    ...(Object.keys(signs).length ? { signs } : {}),
    deco: a.deco,
    ...(a.movers.length
      ? {
          movers: a.movers.map((m) => ({
            x: m.x,
            y: m.y,
            w: m.w,
            dx: m.dx,
            dy: m.dy,
            speed: m.speed,
          })),
        }
      : {}),
    ...(def.boss
      ? {
          boss: {
            look: def.boss.look,
            x: Math.round((a.arenaStart + a.width) / 2),
            y: 14,
            hearts: def.boss.hearts,
            left: a.arenaStart + 4,
            right: a.width - 4,
            name: def.boss.name,
          },
        }
      : {}),
    hint: "hint.generic",
  };
  if (a.width > 200) throw new Error(`${def.id} is ${a.width} wide (200 is the most)`);
  console.log(def.id, a.width);
  write(`data/levels/${def.id}.json`, level);
  levelPaths[`data/levels/${def.id}.json`] = { schema: "platformer.level" };
}

write("data/looks.json", LOOKS);
write("data/tiles.json", TILES);
write("data/backgrounds.json", BACKGROUNDS);
write("data/tuning.json", TUNING);
write("data/map.json", MAP);
write("data/shop.json", SHOP);
write("data/story.json", STORY);
write("text.json", TEXT);
write("forge-game.json", {
  format: "game/1",
  id: "lumi",
  title: TEXT["game.title"],
  description: TEXT["game.description"],
  dimension: "2d",
  family: "platformer",
  library: "1.1",
  entry: "src/main.ts",
  modules: [{ path: "src/main.ts" }],
  data: {
    "data/looks.json": { schema: "looks" },
    "data/tiles.json": { schema: "tiles" },
    "data/backgrounds.json": { schema: "backgrounds" },
    "data/tuning.json": { schema: "platformer.tuning" },
    "data/map.json": { schema: "platformer.world-map" },
    "data/shop.json": { schema: "platformer.shop" },
    "data/story.json": { schema: "platformer.story" },
    ...levelPaths,
  },
  assets: {},
  save: { maxBytes: 4096 },
  content: {
    scary: 0,
    violence: 0,
    jumpScares: 0,
    cartoonViolence: 0,
    realisticViolence: 0,
    blood: 0,
    darkThemes: 0,
    language: 0,
  },
});
console.log(`wrote ${LEVELS.length} levels`);
