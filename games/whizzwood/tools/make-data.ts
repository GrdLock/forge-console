/**
 * Writes the data files of Whizzwood Rally (`games/whizzwood/`): models, environments, looks,
 * tracks, racers, kart parts, cups, items, story, text and the manifest. After that the JSON is
 * the source; running this again overwrites hand edits.
 *
 *   node games/whizzwood/tools/make-data.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CUPS, ITEMS, KARTS, RACERS, STORY, TEXT, TUNING } from "./content.ts";
import { ENVIRONMENTS } from "./environments.ts";
import { LOOKS } from "./looks.ts";
import { MODELS } from "./models.ts";
import { TRACKS } from "./tracks.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const write = (path: string, value: unknown) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};

/** The long tracks run two laps; the short ones three. */
const LAPS: Record<string, number> = { caves: 2, cliffs: 2, snow: 2, town: 2, summit: 2 };

const data: Record<string, { schema: string }> = {};
const file = (path: string, schema: string, value: unknown) => {
  write(path, value);
  data[path] = { schema };
};
file("data/models.json", "models", MODELS);
file("data/environments.json", "environments", ENVIRONMENTS);
file("data/looks.json", "looks", LOOKS);
for (const [id, track] of Object.entries(TRACKS)) {
  file(`data/tracks/${id}.json`, "racing.track", { ...track, laps: LAPS[id] ?? 3 });
}
file("data/racers.json", "racing.racers", RACERS);
file("data/karts.json", "racing.karts", KARTS);
file("data/cups.json", "racing.cups", CUPS);
file("data/items.json", "racing.items", ITEMS);
file("data/tuning.json", "racing.tuning", TUNING);
file("data/story.json", "racing.story", STORY);
write("text.json", TEXT);
write("forge-game.json", {
  format: "game/1",
  id: "whizzwood",
  title: TEXT["game.title"],
  description: TEXT["game.description"],
  dimension: "3d",
  family: "racing",
  library: "1.2",
  entry: "src/main.ts",
  modules: [{ path: "src/main.ts" }],
  data,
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
console.log(`wrote ${Object.keys(TRACKS).length} tracks`);
