/**
 * Writes Sparkwing's package into `games/sparkwing/`: data files, stages, text, the manifest and
 * the one-line entry module.
 *
 *   node games/sparkwing/tools/make-data.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BACKGROUNDS, TILES } from "./content.ts";
import { BOSSES, ENEMIES, HANGAR, PATTERNS, TUNING, WEAPONS } from "./game.ts";
import { canyon } from "./canyon.ts";
import { frost } from "./frost.ts";
import { gears } from "./gears.ts";
import { harbour } from "./harbour.ts";
import { marsh } from "./marsh.ts";
import { starlight } from "./starlight.ts";
import { tower } from "./tower.ts";
import { LOOKS } from "./looks.ts";
import { BONUS, STAGES, STORY, TEXT, WORLD } from "./text.ts";
import { IMAGES, STYLE, WW_BACKGROUNDS, WW_LOOKS, WW_TILES } from "./ww.ts";
import { TUNING_WW, remakeBosses, remakeEnemies, remakeLooks, remakeStage } from "./remake.ts";

const root = join(import.meta.dirname, "..");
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

/** The stages written so far, by id (the rest of the story is added as each is built). */
const BUILT: Record<string, () => Record<string, unknown>> = {
  harbour,
  canyon,
  marsh,
  frost,
  gears,
  tower,
  starlight,
};
const story = STAGES.filter((s) => BUILT[s]);
const bonus = BUILT[BONUS] ? BONUS : undefined;

// Sparkwing Squadron (session 13d): the painted look under the old look names (tools/remake.ts)
put("data/looks.json", "looks", remakeLooks({ ...LOOKS, ...WW_LOOKS }));
put("data/tiles.json", "tiles", { ...TILES, ...WW_TILES });
put("data/backgrounds.json", "backgrounds", { ...BACKGROUNDS, ...WW_BACKGROUNDS });
put("data/images.json", "images", IMAGES);
put("data/style.json", "style2d", STYLE);
put("data/world.json", "shooter.world", {
  ...WORLD,
  stages: story,
  ...(bonus ? { bonus } : { bonus: undefined }),
  map: Object.fromEntries(Object.entries(WORLD.map).filter(([k]) => BUILT[k])),
});
put("data/enemies.json", "shooter.enemies", remakeEnemies(ENEMIES));
put("data/patterns.json", "shooter.patterns", PATTERNS);
put("data/weapons.json", "shooter.weapons", WEAPONS);
put("data/bosses.json", "shooter.bosses", remakeBosses(BOSSES));
// while the game is being built, panels on a stage not written yet stand on the first one
const built = (id: string) => (BUILT[id] ? id : "harbour");
put("data/story.json", "shooter.story", {
  sequences: Object.fromEntries(
    Object.entries(STORY.sequences)
      .filter(([k]) => !k.startsWith("after-") || BUILT[k.slice(6)])
      .map(([k, panels]) => [k, panels.map((pn) => ({ ...pn, stage: built(pn.stage) }))]),
  ),
});
put("data/tuning.json", "shooter.tuning", { ...TUNING, ...TUNING_WW });
put("data/hangar.json", "shooter.hangar", {
  colours: HANGAR.colours.filter((c) => !("stage" in c.unlock) || BUILT[c.unlock.stage]),
});
for (const id of [...story, ...(bonus ? [bonus] : [])]) {
  const stage = remakeStage(id, BUILT[id]!());
  // the last stage of the story leads to the ending, not an "after" panel
  put(`data/stages/${id}.json`, "shooter.stage", stage);
}
write("text.json", TEXT);

const manifestFile = join(root, "forge-game.json");
const old = existsSync(manifestFile)
  ? (JSON.parse(readFileSync(manifestFile, "utf8")) as Record<string, unknown>)
  : {};
write("forge-game.json", {
  format: "game/1",
  id: "sparkwing",
  title: TEXT["game.title"],
  description: TEXT["game.description"],
  dimension: "2d",
  family: "shooter",
  library: "1.3",
  entry: "src/main.ts",
  modules: [{ path: "src/main.ts" }],
  data,
  // the painted pictures (tools/paint, `pnpm sparkwing:paint`)
  assets: Object.fromEntries(
    (existsSync(join(root, "assets")) ? readdirSync(join(root, "assets")) : [])
      .filter((f) => f.endsWith(".png"))
      .sort()
      .map((f) => [f.slice(0, -4), { kind: "image" }]),
  ),
  save: { maxBytes: 4096 },
  // realistic machines fight; nobody is shown hurt (crews bail out and row away)
  content: {
    scary: 0,
    violence: 2,
    jumpScares: 0,
    cartoonViolence: 2,
    realisticViolence: 1,
    blood: 0,
    darkThemes: 1,
    language: 0,
  },
  ...(old.madeIn ? { madeIn: old.madeIn } : {}),
});
mkdirSync(join(root, "src"), { recursive: true });
writeFileSync(
  join(root, "src/main.ts"),
  `import { defineShooter } from "forge:lib";\n\n// Sparkwing Squadron is almost all data: stages, enemies, bosses and words live in data/ and text.json.\nexport default defineShooter({ craft: "sparkwing", intro: "intro", ending: "ending" });\n`,
);
console.log(
  `wrote Sparkwing: ${story.length} stages${bonus ? " and the bonus" : ""}, ${Object.keys(TEXT).length} words`,
);
// the files are committed, and the repo's format check covers them: write them the way Prettier does
execFileSync(
  "npx",
  [
    "prettier",
    "--write",
    "games/sparkwing/data",
    "games/sparkwing/text.json",
    "games/sparkwing/forge-game.json",
    "games/sparkwing/tools/strips.json",
    "games/sparkwing/tools/paint/images.json",
    "games/sparkwing/tools/paint/sizes.json",
  ],
  {
    cwd: join(root, "../.."),
    stdio: "ignore",
    shell: process.platform === "win32",
  },
);
