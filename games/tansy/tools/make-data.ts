/**
 * Writes Tansy's data files (areas, items, enemies, text, manifest...) into `games/tansy/`.
 *
 *   node games/tansy/tools/make-data.ts
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BACKGROUNDS,
  ENEMIES,
  ITEMS,
  NPCS,
  QUESTS,
  SHOP,
  STORY,
  TILES,
  TUNING,
} from "./content.ts";
import { build, type AreaSpec } from "./dsl.ts";
import { DIALOGUE, TEXT } from "./text.ts";
import { AREAS, CHAPTERS, BONUS } from "./areas.ts";
import { LOOKS } from "./looks.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const write = (path: string, value: unknown) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};

const data: Record<string, { schema: string }> = {};
const put = (path: string, schema: string, value: unknown) => {
  write(path, value);
  data[path] = { schema };
};

put("data/looks.json", "looks", LOOKS);
put("data/tiles.json", "tiles", TILES);
put("data/backgrounds.json", "backgrounds", BACKGROUNDS);
put("data/tuning.json", "adventure.tuning", TUNING);
put("data/items.json", "adventure.items", ITEMS);
put("data/enemies.json", "adventure.enemies", ENEMIES);
put("data/npcs.json", "adventure.npcs", NPCS);
put("data/dialogue.json", "adventure.dialogue", DIALOGUE);
put("data/quests.json", "adventure.quests", QUESTS);
put("data/shop.json", "adventure.shop", SHOP);
put("data/story.json", "adventure.story", STORY);
put("data/world.json", "adventure.world", {
  start: { area: CHAPTERS[0], entry: "home" },
  items: ["roll"],
  chapters: CHAPTERS,
  ...(BONUS ? { bonus: BONUS } : {}),
  corners: 16,
  goal: "quest.map",
});
for (const spec of AREAS as AreaSpec[])
  put(`data/areas/${spec.id}.json`, "adventure.area", build(spec));

write("text.json", TEXT);
const manifestFile = join(root, "forge-game.json");
const old = existsSync(manifestFile)
  ? (JSON.parse(readFileSync(manifestFile, "utf8")) as Record<string, unknown>)
  : {};
write("forge-game.json", {
  format: "game/1",
  id: "tansy",
  title: TEXT["game.title"],
  description: TEXT["game.description"],
  dimension: "2d",
  family: "adventure",
  library: "1.2",
  entry: "src/main.ts",
  modules: [{ path: "src/main.ts" }],
  data,
  assets: {},
  save: { maxBytes: 4096 },
  content: {
    scary: 0,
    violence: 1,
    jumpScares: 0,
    cartoonViolence: 1,
    realisticViolence: 0,
    blood: 0,
    darkThemes: 0,
    language: 0,
  },
  ...(old.madeIn ? { madeIn: old.madeIn } : {}),
});
mkdirSync(join(root, "src"), { recursive: true });
writeFileSync(
  join(root, "src/main.ts"),
  `import { defineAdventure } from "forge:lib";\n\n// Tansy and the Windborne Map is almost all data: areas, items, enemies and words live in data/ and text.json.\nexport default defineAdventure({ hero: "tansy", intro: "intro", ending: "ending" });\n`,
);
console.log(`wrote ${AREAS.length} areas, ${Object.keys(TEXT).length} words`);
// the files are committed, and the repo's format check covers them: write them the way Prettier does
execFileSync(
  "npx",
  [
    "prettier",
    "--write",
    "games/tansy/data",
    "games/tansy/text.json",
    "games/tansy/forge-game.json",
  ],
  {
    cwd: join(root, "../.."),
    stdio: "ignore",
    shell: true,
  },
);
