/**
 * Builds every game package under `games/` into a bundle in `.forge/games-built/<id>.forge.json`.
 *
 *   node scripts/games-build.ts [games/lumi ...]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildBundle } from "@forge/game-lib/build";
import { findGameFolders, readGameFolder } from "./game-folder.ts";

const folders = process.argv.slice(2);
const todo = folders.length ? folders : findGameFolders(resolve("games"));
const outDir = resolve(".forge/games-built");
mkdirSync(outDir, { recursive: true });
let failed = false;
for (const dir of todo) {
  const result = await buildBundle(readGameFolder(resolve(dir)));
  if (!result.bundle) {
    failed = true;
    console.error(`${dir}: not built`);
    for (const e of result.errors) console.error(`  ${e}`);
    continue;
  }
  const file = `${outDir}/${result.bundle.manifest.id}.forge.json`;
  writeFileSync(file, JSON.stringify(result.bundle));
  const kb = Math.round(JSON.stringify(result.bundle).length / 1024);
  console.log(`${dir}: built ${result.bundle.manifest.id} (${kb} KB) -> ${file}`);
}
process.exit(failed ? 1 : 0);
