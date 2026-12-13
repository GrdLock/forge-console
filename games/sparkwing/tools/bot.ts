/**
 * Checks Sparkwing and has the pilot fly stages, with and without the assist, printing each
 * stage's depth against its band: the loop for writing a stage.
 *
 *   node games/sparkwing/tools/bot.ts [stage ...] [--seed N] [--no-fair]
 */
import { resolve } from "node:path";
import { createShooterRuntime, defineShooter, playLevel, shooter } from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { readGameFolder } from "../../../scripts/game-folder.ts";

const args = process.argv.slice(2);
const seedAt = args.indexOf("--seed");
const seed = seedAt >= 0 ? Number(args[seedAt + 1]) : 1;
const fair = !args.includes("--no-fair");
const wanted = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--seed");

const r = await buildBundle(readGameFolder(resolve("games/sparkwing")));
if (!r.bundle) throw new Error(r.errors.join("\n"));
const b = r.bundle;
const definition = defineShooter({ craft: "sparkwing", intro: "intro", ending: "ending" });
const schemas = Object.fromEntries(Object.entries(b.manifest.data).map(([p, d]) => [p, d.schema]));
const problems = shooter.checkShooter({ definition, data: b.data, schemas, text: b.text });
console.log(problems.length ? `check:\n  ${problems.join("\n  ")}` : "check: ok");

const game = (assist: boolean) =>
  createShooterRuntime({
    definition,
    data: b.data,
    schemas,
    textKeys: new Set(Object.keys(b.text)),
    textLengths: Object.fromEntries(Object.entries(b.text).map(([k, v]) => [k, v.length])),
    save: null,
    seed,
    assist: { invulnerable: assist },
    maxSaveBytes: 4096,
  }).test;

const levels = game(true).levels();
for (const level of wanted.length ? wanted : levels.filter((l) => l !== "game")) {
  const g = game(true);
  const t0 = performance.now();
  const res = playLevel(g, level, {
    seed,
    assist: true,
    maxSeconds: level === "game" ? 2400 : 500,
  });
  const ms = performance.now() - t0;
  const d = g.depth?.();
  console.log(
    `\n${level}: ${res.won ? "won" : "NOT WON"} in ${res.seconds.toFixed(0)} s (${(ms / (res.seconds * 60)).toFixed(3)} ms a step, score ${g.facts?.().score})`,
  );
  for (const f of res.findings) console.log(`  finding: ${f.kind} ${f.detail}`);
  if (d) {
    console.log(`  ${JSON.stringify(d.measures)}`);
    for (const p of d.problems) console.log(`  flat: ${p}`);
  }
  if (fair && level !== "game") {
    const h = game(false);
    const nr = playLevel(h, level, { seed, assist: false, maxSeconds: 500 });
    const hd = h.depth?.();
    console.log(
      `  no assist: ${nr.won ? "won" : "LOST"} hits ${nr.hurt} lives lost ${hd?.measures.livesLost ?? "?"} bombs ${hd?.measures.bombs ?? "?"}${nr.won ? "" : ` at ${(h.status().progress * 100).toFixed(0)}%`} score ${h.facts?.().score}`,
    );
  }
}
