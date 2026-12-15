/**
 * Repaints a finished made game in its own style (session 15): the same game, new pictures.
 *
 *   pnpm make:art <game.forge.json> [--medium ink] [--out dir] [--full]
 *
 * Writes `<id>.forge.json` into the out folder (default `.forge/repainted/`); the old game stays.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { MEDIA, type Medium } from "@forge/art-kit";
import type { Bundle } from "@forge/game-lib";
import { type GameFolder, buildBundle } from "@forge/game-lib/build";
import { FULL_ART, QUICK_ART, planPictures } from "./art/dress.ts";
import { painterPool } from "./art/runner.ts";
import { pictureStore } from "./art/store.ts";
import { sheetOf, wordsOf } from "./art/style.ts";
import type { Design } from "./make/design.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: ".forge/repainted" },
    medium: { type: "string" },
    full: { type: "boolean", default: false },
  },
});
if (!positionals.length) throw new Error("say which game: pnpm make:art <game.forge.json>");
if (values.medium && !(MEDIA as readonly string[]).includes(values.medium))
  throw new Error(`--medium is one of ${MEDIA.join(", ")}`);
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const store = pictureStore(resolve(".forge/art-cache"));
const pool = painterPool();

for (const name of positionals) {
  const file = resolve(process.env.INIT_CWD ?? ".", name);
  const bundle = JSON.parse(readFileSync(file, "utf8")) as Bundle;
  const { id, family } = bundle.manifest;
  const report = join(dirname(file), id, "make-report.json");
  if (!existsSync(report)) {
    console.log(`${id}: no make-report.json beside it, so its style isn't known`);
    continue;
  }
  const { design } = JSON.parse(readFileSync(report, "utf8")) as { design: Design };
  const sheet = {
    ...sheetOf(design),
    ...(values.medium ? { medium: values.medium as Medium } : {}),
  };
  const folder: GameFolder = {
    manifest: { ...bundle.manifest },
    text: bundle.text,
    data: bundle.data,
    sources: bundle.sources,
    assets: bundle.assets,
  } as GameFolder;
  const plan = planPictures(folder, {
    sheet,
    family,
    limits: values.full ? FULL_ART : QUICK_ART,
    words: wordsOf(design),
    first: design.cast.map((c) => c.id),
  });
  const t0 = Date.now();
  const todo = plan.jobs.filter((j) => !store.get(j.key));
  const failed: string[] = [];
  const done = await pool.paint(todo.map((j) => j.job));
  for (const p of done)
    if (p.error) failed.push(`${todo.find((j) => j.key === p.id)?.use ?? p.id}: ${p.error}`);
    else store.set(p.id, p);
  const dressed = plan.dress(folder, (k) => store.get(k));
  const built = await buildBundle(dressed.folder);
  if (!built.bundle) {
    console.log(`${id}: ${built.errors.join("; ")}`);
    continue;
  }
  const text = JSON.stringify(built.bundle);
  writeFileSync(join(out, `${id}.forge.json`), text);
  mkdirSync(join(out, id), { recursive: true });
  writeFileSync(join(out, id, "make-report.json"), readFileSync(report));
  console.log(
    `${id}: ${sheet.medium}, ${dressed.used} of ${plan.jobs.length} pictures in, ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(text.length / 1e6).toFixed(1)} MB` +
      (dressed.left.length ? `; left out for size: ${dressed.left.join(", ")}` : "") +
      (failed.length ? `; failed: ${failed.slice(0, 5).join("; ")}` : ""),
  );
}
process.exit(0);
