/** Debug: where the enemies of a kind are over a run.  node games/sparkwing/tools/trace.ts stage kind [from] [to] */
import { resolve } from "node:path";
import { buildBundle } from "@forge/game-lib/build";
import { shooter } from "@forge/game-lib";
import { StageSim } from "../../../game-lib/src/shooter/stage.ts";
import { createPilot } from "../../../game-lib/src/shooter/pilot.ts";
import { readGameFolder } from "../../../scripts/game-folder.ts";
const [stage = "harbour", kind = "bargegun", from = "0", to = "300"] = process.argv.slice(2);
const r = await buildBundle(readGameFolder(resolve("games/sparkwing")));
const b = r.bundle!;
const schemas = Object.fromEntries(Object.entries(b.manifest.data).map(([p, d]) => [p, d.schema]));
const cat = shooter.loadCatalog({ data: b.data, schemas });
const sim = new StageSim(cat, cat.stages.get(stage)!, {
  seed: Number(process.env.SEED ?? 1),
  invulnerable: true,
  helper: false,
  carry: { ...cat.stages.get(stage)!.spec.start, lives: 3, score: 0 },
});
const pilot = createPilot(sim);
let calmT = 0;
for (let i = 0; i < Number(to) * 60 && sim.phase !== "clear"; i++) {
  sim.step(pilot.intent());
  if (process.env.CALM) {
    calmT =
      sim.bullets.n === 0
        ? calmT + 1 / 60
        : (calmT >= 4 && console.log(`calm ${(i / 60 - calmT).toFixed(1)}..${(i / 60).toFixed(1)}`),
          0);
  }
  if (i % 120 === 0 && i / 60 >= Number(from)) {
    const es = sim.enemies
      .filter((e) => !e.gone && e.kind === kind)
      .map((e) => `${e.x.toFixed(1)},${e.y.toFixed(1)}`);
    if (process.env.DUMP && sim.bullets.n) {
      const b = sim.bullets;
      const at = (k: number) =>
        `${b.x[k]!.toFixed(1)},${b.y[k]!.toFixed(1)} v${b.vx[k]!.toFixed(2)},${b.vy[k]!.toFixed(2)} m${b.mode[k]} h${b.hold[k]!.toFixed(1)} s${b.speed[k]!.toFixed(1)} a${b.age[k]!.toFixed(1)}`;
      console.log([0, 1, 2].map(at).join("  "));
    }
    console.log(
      (i / 60).toFixed(0),
      "top",
      sim.terrain.top.toFixed(1),
      "bullets",
      sim.bullets.n,
      sim.phase,
      sim.boss
        ? `${sim.boss.mode} ${sim.boss.share.toFixed(2)} used ${JSON.stringify(sim.boss.used)}`
        : "",
      kind,
      es.join(" "),
    );
  }
}
