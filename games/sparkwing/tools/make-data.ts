/**
 * Writes Sparkwing's data files into `games/sparkwing/`.
 *
 *   node games/sparkwing/tools/make-data.ts
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BACKGROUNDS, TILES } from "./content.ts";
import { LOOKS } from "./looks.ts";

const root = join(import.meta.dirname, "..");
const write = (path: string, value: unknown) => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};

write("data/looks.json", LOOKS);
write("data/tiles.json", TILES);
write("data/backgrounds.json", BACKGROUNDS);
console.log("wrote Sparkwing's data");
// the files are committed, and the repo's format check covers them: write them the way Prettier does
execFileSync(
  "npx",
  ["prettier", "--write", "games/sparkwing/data", "games/sparkwing/tools/strips.json"],
  {
    cwd: join(root, "../.."),
    stdio: "ignore",
    shell: process.platform === "win32",
  },
);
