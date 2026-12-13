/**
 * Runs the pilot on a chapter and prints where it is every few seconds, to see why a chapter stalls.
 *
 *   node games/tansy/tools/debug.ts thimblewick [seconds]
 */
import { resolve } from "node:path";
import { createAdventureRuntime, defineAdventure } from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { readGameFolder } from "../../../scripts/game-folder.ts";

const [level = "thimblewick", secs = "200"] = process.argv.slice(2);
const r = await buildBundle(readGameFolder(resolve("games/tansy")));
if (!r.bundle) throw new Error(r.errors.join("\n"));
const b = r.bundle;
const g = createAdventureRuntime({
  definition: defineAdventure({ hero: "tansy", intro: "intro", ending: "ending" }),
  data: b.data,
  schemas: Object.fromEntries(Object.entries(b.manifest.data).map(([p, d]) => [p, d.schema])),
  textKeys: new Set(Object.keys(b.text)),
  textLengths: Object.fromEntries(Object.entries(b.text).map(([k, v]) => [k, v.length])),
  save: null,
  seed: 1,
  assist: { invulnerable: true },
  maxSaveBytes: 4096,
}).test;
g.start(level, { seed: 1, assist: { invulnerable: true } });
for (let i = 0; i < Number(secs) * 60; i++) {
  g.step(g.pilot());
  if (i % 300 === 0 && i > 14000)
    console.log(
      (i / 60).toFixed(0).padStart(4),
      JSON.stringify(g.facts()),
      g.status().progress.toFixed(3),
    );
  if (g.status().won) {
    console.log("won at", (i / 60).toFixed(1));
    break;
  }
}
