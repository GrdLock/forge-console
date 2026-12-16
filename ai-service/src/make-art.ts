/**
 * Repaints a finished made game in its own style (session 15): the same game, new pictures.
 *
 *   pnpm make:art <game.forge.json> [--medium ink] [--out dir] [--full] [--artists 4] [--model opus]
 *
 * With `--artists N` an AI draws the N most important things itself (Claude sign-in).
 *
 * Writes `<id>.forge.json` into the out folder (default `.forge/repainted/`); the old game stays.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { MEDIA, type Medium } from "@forge/art-kit";
import type { Bundle, LooksFile, Model, PackageModelsFile } from "@forge/game-lib";
import { type GameFolder, buildBundle } from "@forge/game-lib/build";
import { FULL_ART, QUICK_ART, planPictures } from "./art/dress.ts";
import type { Painted } from "./art/core.ts";
import { painterPool } from "./art/runner.ts";
import { brushWorld, dressModels, modelsPath, seeable } from "./art/sculpt.ts";
import { pictureStore } from "./art/store.ts";
import { type StyleSheet, sheetOf, wordsOf } from "./art/style.ts";
import { agentSdkRunner } from "./loop/agent-sdk-runner.ts";
import { modelsToSculpt, sculptSubject } from "./make/sculptors.ts";
import { placesOf } from "./art/places.ts";
import {
  type Subject,
  placeSubjects,
  drawSubject,
  drawWithViews,
  groundOf,
  subjectsOf,
} from "./make/painters.ts";
import { familyOf } from "./make/pipeline.ts";
import { lookMark, studioFor } from "./make/studio.ts";
import { type Design, dimensionOf } from "./make/design.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: ".forge/repainted" },
    medium: { type: "string" },
    full: { type: "boolean", default: false },
    artists: { type: "string", default: "0" },
    /** Places painted whole, in a game that stays on one screen. */
    places: { type: "string", default: "2" },
    redraws: { type: "string", default: "1" },
    model: { type: "string", default: "opus" },
  },
});
if (!positionals.length) throw new Error("say which game: pnpm make:art <game.forge.json>");
if (values.medium && ![...MEDIA, "lowpoly"].includes(values.medium))
  throw new Error(`--medium is one of ${MEDIA.join(", ")}`);
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const store = pictureStore(resolve(".forge/art-cache"));
const pool = painterPool();

/** A 3D game: the AI's own models of its cast (and what they ride in), over the plain ones. */
async function sculpted(design: Design, folder: GameFolder, id: string, most: number) {
  const studio = studioFor(
    { painter: pool, store },
    {
      design,
      family: familyOf(design),
      mode: "adult",
      profile: "quick",
      ...(values.medium ? { medium: values.medium as Medium | "lowpoly" } : {}),
    },
  );
  const { medium, make } = studio.models!;
  const models = folder.data[modelsPath(folder) ?? ""] as PackageModelsFile;
  const keep = join(out, id, "drawings");
  mkdirSync(keep, { recursive: true });
  const made = new Map<string, Painted>();
  const left = modelsToSculpt(design, models, most);
  const order = left.map((s) => s.id);
  const worker = async () => {
    for (let s = left.shift(); s; s = left.shift()) {
      const model = models[s.id] as Model;
      const file = join(keep, `${s.id}-${medium}-${lookMark(model)}.js`);
      const t0 = Date.now();
      let usd = 0;
      const source = existsSync(file)
        ? readFileSync(file, "utf8")
        : await sculptSubject(s, model, {
            studio: studio.models!,
            sheet: studio.sheet,
            design,
            redraws: Number(values.redraws),
            kid: false,
            run: async (request) => {
              const r = await agentSdkRunner({ model: values.model }).run({
                ...request,
                effort: "medium",
                budget: { maxUsd: 2, maxSeconds: 480, maxTurns: 12 },
              });
              usd = r.cost.usd;
            },
          });
      const p = source ? await make(model, s.id, source) : undefined;
      const how = p?.error ?? (p ? `${p.model!.triangles} triangles` : "kept plain");
      console.log(
        `  ${s.id}: ${how}, ${((Date.now() - t0) / 1000).toFixed(0)} s, $${usd.toFixed(2)}`,
      );
      if (!source || !p || p.error) continue;
      writeFileSync(file, source);
      writeFileSync(join(keep, `${s.id}-${medium}.png`), p.png!);
      made.set(s.id, p);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const sorted = new Map([...made].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])));
  return {
    medium,
    ...dressModels(seeable(brushWorld(folder, medium), design.family), sorted, {
      bytes: 9e6,
      triangles: 130_000,
    }),
  };
}

/** The AI's own drawings, kept beside the result so a second run doesn't pay for them again. */
async function drawings(
  design: Design,
  sheet: StyleSheet,
  folder: GameFolder,
  most: number,
): Promise<Map<string, string>> {
  const got = new Map<string, string>();
  const path = Object.entries(folder.manifest.data as Record<string, { schema: string }>).find(
    ([, d]) => d.schema === "looks",
  )?.[0];
  if (!most || !path) return got;
  const places = placesOf(
    design.family,
    folder.sources,
    Object.entries(folder.manifest.data as Record<string, { schema: string }>).map(
      ([p, { schema }]) => ({ schema, value: folder.data[p] }),
    ),
  );
  const looks = { ...(folder.data[path] as LooksFile), ...places };
  const studio = studioFor(
    { painter: pool, store },
    {
      design,
      family: familyOf(design),
      mode: "adult",
      profile: "quick",
      medium: sheet.medium,
    },
  );
  const keep = join(out, folder.manifest.id as string, "drawings");
  mkdirSync(keep, { recursive: true });
  await Promise.all(
    [
      ...subjectsOf(design, looks, most),
      ...placeSubjects(design, places, Number(values.places)),
    ].map((subject) => {
      const draw = async (s: Subject, like?: string): Promise<string | undefined> => {
        const look = looks[s.id]!;
        const file = join(keep, `${s.id}-${sheet.medium}-${lookMark(look)}.js`);
        if (existsSync(file)) {
          got.set(s.id, readFileSync(file, "utf8"));
          return got.get(s.id);
        }
        const t0 = Date.now();
        let usd = 0;
        const source = await drawSubject(s, look, {
          studio,
          design,
          redraws: Number(values.redraws),
          ground: groundOf(Object.values(folder.data), sheet),
          kid: false,
          ...(like ? { like } : {}),
          run: async (request) => {
            const r = await agentSdkRunner({ model: values.model }).run({
              ...request,
              effort: "medium",
              budget: { maxUsd: 2, maxSeconds: 480, maxTurns: 12 },
            });
            usd = r.cost.usd;
          },
        });
        console.log(
          `  ${s.id}: ${source ? "drawn" : "kept plain"}, ${Math.round((Date.now() - t0) / 1000)} s, $${usd.toFixed(2)}`,
        );
        if (!source) return undefined;
        writeFileSync(file, source);
        got.set(s.id, source);
        return source;
      };
      return drawWithViews(subject, (id) => got.get(id), draw);
    }),
  );
  return got;
}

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
  if (dimensionOf(design) === "3d") {
    const on = await sculpted(design, folder, id, Number(values.artists));
    const built = await buildBundle(on.folder);
    if (!built.bundle) {
      console.log(`${id}: ${built.errors.join("; ")}`);
      continue;
    }
    const text = JSON.stringify(built.bundle);
    writeFileSync(join(out, `${id}.forge.json`), text);
    mkdirSync(join(out, id), { recursive: true });
    writeFileSync(join(out, id, "make-report.json"), readFileSync(report));
    const mb = (text.length / 1e6).toFixed(1);
    console.log(
      `${id}: ${on.medium}, ${on.used} models in, ${mb} MB${on.left.length ? `; left out: ${on.left.join(", ")}` : ""}`,
    );
    continue;
  }
  const painters = await drawings(design, sheet, folder, Number(values.artists));
  const plan = planPictures(folder, {
    painters,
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
