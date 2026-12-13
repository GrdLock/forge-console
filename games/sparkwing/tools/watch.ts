/** Debug: the pilot plays one stage through the runtime, printing its state every few seconds. node games/sparkwing/tools/watch.ts stage seed [every] */
import { resolve } from "node:path";
import { createShooterRuntime, defineShooter } from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { readGameFolder } from "../../../scripts/game-folder.ts";
const [stage = "harbour", seed = "1", every = "4"] = process.argv.slice(2);
const b = (await buildBundle(readGameFolder(resolve("games/sparkwing")))).bundle!;
const g = createShooterRuntime({
  definition: defineShooter({ craft: "sparkwing" }),
  data: b.data,
  schemas: Object.fromEntries(Object.entries(b.manifest.data).map(([p, d]) => [p, d.schema])),
  textKeys: new Set(Object.keys(b.text)),
  save: null,
  seed: Number(seed),
  assist: { invulnerable: true },
  maxSaveBytes: 4096,
}).test;
g.start(stage, { seed: Number(seed), assist: { invulnerable: true } });
for (let i = 0; i < 60 * 500 && g.status().outcome === "playing"; i++) {
  g.step(g.pilot());
  if (i % (60 * Number(every)) === 0) {
    const s = g.status();
    const f = g.facts();
    console.log(
      `${(i / 60).toFixed(0)} progress ${(s.progress * 100).toFixed(1)} boss ${f.boss} bombs ${f.bombs}`,
    );
  }
}
console.log(g.status());
