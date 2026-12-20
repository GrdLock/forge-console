/**
 * Make a game package from the command line (development only; the shell runs jobs itself):
 *
 *   pnpm make "A pixel-art platformer about a knight in a tower"
 *             [--provider claude-subscription] [--fallback claude] [--mode kid|adult]
 *             [--profile quick|standard|deep] [--model <id>] [--answers "a|b|c"] [--no-questions]
 *             [--resume <checkpoint.json>] [--no-look] [--out <dir>] [--compare <dir,dir>]
 *
 * Asks its questions (answered from --answers, at the terminal, or with each first option),
 * designs, shows the plan, then builds. The package folder lands in .forge/games/<id>/ with its
 * bundle (<id>.forge.json) and a report beside it; a checkpoint is kept in .forge/make/ after every
 * step, and --resume picks a stopped build up from it. Keys come from .env; nothing secret is
 * printed.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { envKeys } from "./keys.ts";
import type { MakeEvent } from "./make/events.ts";
import type { Fingerprint } from "./make/variety.ts";
import { type MadeBefore, madeBeforeFromUnknown } from "./make/before.ts";
import type { Snapshotter } from "./make/look.ts";
import { pathToFileURL } from "node:url";
import { checkDrawing } from "@forge/game-lib";
import type { Hero } from "./make/hero.ts";
import { painterPool } from "./art/runner.ts";
import { pictureStore } from "./art/store.ts";
import { createMaker } from "./make/maker.ts";
import { DEFAULT_PROFILE } from "./make/profiles.ts";
import type { BuildCheckpoint, BuildResult } from "./make/pipeline.ts";
import {
  PROVIDER_IDS,
  type ProviderChoice,
  createRunner,
  isProviderId,
} from "./providers/index.ts";
import { startTrace, traced } from "./trace.ts";
import { AiError, type Cost, normalizeMode } from "./types.ts";

const ROOT = resolve(import.meta.dirname, "../..");
export const PACKAGES_DIR = join(ROOT, ".forge", "games");
const CHECKPOINTS_DIR = join(ROOT, ".forge", "make");

const money = (c: Cost) =>
  `$${c.usd.toFixed(2)}, ${c.turns} turns, ${Math.round(c.seconds)} s, ${c.inputTokens} in (${c.cachedInputTokens} cached) / ${c.outputTokens} out`;

function choice(id: string | undefined): ProviderChoice | undefined {
  if (id === undefined) return undefined;
  if (!isProviderId(id)) throw new Error(`--provider must be one of ${PROVIDER_IDS.join(", ")}`);
  return { id };
}

function eventLine(e: MakeEvent): string | null {
  switch (e.kind) {
    case "foundation":
      return "building the foundation (everything but the levels)";
    case "level":
      return `building level ${e.n} of ${e.of}: ${e.name}`;
    case "level-ready":
      return `level ${e.n} works`;
    case "level-dropped":
      return `level ${e.n} dropped`;
    case "first-level-playable":
      return "the first level is playable";
    case "preview":
      return `preview: ${e.levels} of ${e.of} levels${e.ok ? "" : " (a grown-up has to look first)"}`;
    case "code":
      return "changing the code for a level that needs it";
    case "checking":
      return `checking the whole game (${e.what})`;
    case "fixing":
      return `fix round ${e.round}`;
    case "resumed":
      return "resumed from the checkpoint";
    case "ready":
      return "ready";
    default:
      return null;
  }
}

/** Writes the package as a folder a person can read and `pnpm games:build` style tools can load. */
export function writePackage(
  result: {
    readonly bundle: BuildResult["bundle"];
    readonly sources: BuildResult["sources"];
    readonly report?: Pick<BuildResult["report"], "design">;
  },
  dir: string,
): void {
  const draftLike = result.bundle;
  mkdirSync(dir, { recursive: true });
  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  };
  const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
  const manifest = Object.fromEntries(
    Object.entries(draftLike.manifest).filter(([k]) => k !== "code" && k !== "hashes"),
  );
  write("forge-game.json", json(manifest));
  write("text.json", json(draftLike.text));
  for (const [path, value] of Object.entries(draftLike.data)) write(path, json(value));
  for (const [path, source] of Object.entries(result.sources)) write(path, source);
  if (result.report) write("design.json", json(result.report.design));
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(join(ROOT, ".env"));
  } catch {
    // No .env: fine for the Claude subscription and Ollama.
  }
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      provider: { type: "string", default: "claude-subscription" },
      fallback: { type: "string" },
      model: { type: "string" },
      mode: { type: "string", default: "kid" },
      profile: { type: "string", default: DEFAULT_PROFILE },
      answers: { type: "string" },
      "no-questions": { type: "boolean", default: false },
      resume: { type: "string" },
      "no-look": { type: "boolean", default: false },
      /** Keeps the vector looks (no painted pictures). */
      "no-art": { type: "boolean", default: false },
      /** A drawing (the JSON the launcher keeps) that is the hero, "drawn" as it is or to "match". */
      hero: { type: "string" },
      "hero-how": { type: "string", default: "drawn" },
      /** Where the package goes (default .forge/games); the suite gives each game its own. */
      out: { type: "string" },
      /** More folders of made games for the variety check, comma separated. */
      compare: { type: "string" },
    },
  });
  if (values.out) {
    outOfRun = resolve(process.env.INIT_CWD ?? process.cwd(), values.out);
    mkdirSync(outOfRun, { recursive: true });
  }
  const request = positionals.join(" ").trim();
  if (!request && !values.resume) {
    console.error(
      'Usage: pnpm make "A pixel-art platformer about a knight" [--mode kid|adult] [--profile quick|standard|deep]',
    );
    process.exitCode = 2;
    return;
  }
  const main = choice(values.provider)!;
  const fallback = choice(values.fallback);
  // the look check's pictures: Playwright on the dev pages (a dev script, loaded only here)
  const snapshotter = values["no-look"]
    ? undefined
    : (
        (await import(pathToFileURL(join(ROOT, "scripts", "shots", "snapshotter.ts")).href)) as {
          playwrightSnapshotter(): Snapshotter;
        }
      ).playwrightSnapshotter();
  const started = Date.now();
  // what every task did, tool call by tool call
  const traceDir = outOfRun ?? CHECKPOINTS_DIR;
  mkdirSync(traceDir, { recursive: true });
  const traceFile = join(traceDir, "trace.log");
  startTrace(traceFile);
  const maker = createMaker({
    main,
    createRunner: (c, keys) => traced(createRunner(c, keys), traceFile, started),
    ...(snapshotter ? { snapshotter } : {}),
    artist: values["no-art"]
      ? false
      : { painter: painterPool(), store: pictureStore(join(ROOT, ".forge", "art-cache")) },
    ...(fallback ? { fallback } : {}),
    keys: envKeys(),
    ...(values.model ? { model: values.model } : {}),
  });
  // the clock a player feels: from the request to the first level they can play, without the time
  // they spend answering questions
  let asking = 0;
  const minutes = (ms: number) =>
    `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}`;
  let firstPlay: number | undefined;
  const onEvent = (e: MakeEvent) => {
    if (e.kind === "first-level-playable" && firstPlay === undefined) {
      firstPlay = Date.now() - started - asking;
      console.log(`  first play at ${minutes(firstPlay)}`);
    }
    const line = eventLine(e);
    if (line) console.log(`  [${new Date(e.at).toLocaleTimeString()}] ${line} (${money(e.cost)})`);
  };

  let checkpoint: BuildCheckpoint | undefined;
  if (values.resume)
    // pnpm runs this from ai-service/; the path is from where the command was typed
    checkpoint = JSON.parse(
      readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), values.resume), "utf8"),
    ) as BuildCheckpoint;
  const mode = checkpoint?.mode ?? normalizeMode(values.mode);
  const profile = checkpoint?.profile ?? values.profile;
  console.log(
    `Mode: ${mode}. Profile: ${profile}. Provider: ${main.id}${fallback ? ` (fallback ${fallback.id})` : ""}`,
  );

  let hero: Hero | undefined;
  if (values.hero) {
    const file = resolve(process.env.INIT_CWD ?? process.cwd(), values.hero);
    const drawing = checkDrawing(JSON.parse(readFileSync(file, "utf8")));
    if (!drawing) throw new Error(`${values.hero} is not a drawing`);
    const seen = await maker.drawing(drawing, mode);
    if (seen.fault) throw new Error(`the drawing was stopped: ${seen.fault}`);
    console.log(`Hero: ${seen.what ?? "the drawing"} (${money(seen.cost)})`);
    hero = {
      drawing,
      how: values["hero-how"] === "match" ? "match" : "drawn",
      secret: false,
      ...(seen.what ? { what: seen.what } : {}),
      ...(seen.joints ? { joints: seen.joints } : {}),
    };
  }

  let design = checkpoint?.design;
  if (!design) {
    const answers: { question: string; answer: string }[] = [];
    if (!values["no-questions"]) {
      const asked = await maker.questions(request, mode, profile);
      const thinking = Date.now();
      const given = values.answers?.split("|").map((a) => a.trim()) ?? [];
      const tty = process.stdin.isTTY && given.length === 0;
      const rl = tty ? createInterface({ input: process.stdin, output: process.stdout }) : null;
      for (const [i, q] of asked.questions.entries()) {
        let answer = given[i];
        if (!answer && rl) {
          const typed = await rl.question(
            `${q.question} ${q.options.map((o, n) => `[${n + 1}] ${o}`).join("  ")} > `,
          );
          answer = q.options[Number(typed) - 1] ?? (typed.trim() || q.options[0]!);
        }
        answer ??= q.options[0]!;
        console.log(`  ${q.question} ${answer}`);
        answers.push({ question: q.question, answer });
      }
      rl?.close();
      if (tty) asking = Date.now() - thinking;
      if (asked.questions.length === 0) console.log("  (no questions: the request is clear)");
    }
    const wish = hero?.what ? `${request}\n\nI drew the hero myself: ${hero.what}.` : request;
    // the games made here before, in this mode, so a second game is not a copy of the first
    const before = [
      PACKAGES_DIR,
      ...(values.compare
        ?.split(",")
        .map((d) => resolve(process.env.INIT_CWD ?? process.cwd(), d.trim())) ?? []),
    ].flatMap((f) => beforeIn(f, mode));
    const designed = await maker.design(wish, mode, { answers, profile, madeBefore: before });
    design = designed.design;
    console.log(`\nPlan (${designed.provider}, ${money(designed.cost)}):`);
    console.log(`  ${designed.plan.title}: ${designed.plan.summary}`);
    console.log(`  style: ${designed.plan.style}; ${design.family} (${design.fit.why})`);
    for (const l of design.levels)
      console.log(`  - ${l.name} (challenge ${l.challenge}, ${l.signature}): ${l.twist}`);
  }

  const here = process.env.INIT_CWD ?? process.cwd();
  const outDir = values.out ? resolve(here, values.out) : PACKAGES_DIR;
  const cpDir = values.out ? join(outDir, "checkpoints") : CHECKPOINTS_DIR;
  const cpFile = join(cpDir, `${design.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`);
  mkdirSync(cpDir, { recursive: true });
  console.log(`\nBuilding (checkpoint ${cpFile})`);
  // the variety check compares the new game with every game made here before
  const others: Fingerprint[] = [];
  const folders = [
    PACKAGES_DIR,
    ...(values.compare?.split(",").map((d) => resolve(here, d.trim())) ?? []),
  ];
  for (const folder of folders) others.push(...printsIn(folder));
  const result = await maker.build(design, mode, {
    profile,
    others,
    ...(request ? { request } : {}),
    ...(checkpoint ? { checkpoint } : {}),
    ...(hero ? { hero } : {}),
    onEvent,
    // a device's guard keeps these; here they are only said
    onChecked: async (s) => console.log(`  art check passed ${s.assets.length} files`),
    onPreview: (p) => {
      const dir = join(outDir, p.bundle.manifest.id, "preview");
      rmSync(dir, { recursive: true, force: true });
      writePackage({ bundle: p.bundle, sources: p.bundle.sources }, dir);
    },
    onCheckpoint: (cp) => writeFileSync(cpFile, JSON.stringify(cp)),
  });

  const id = result.bundle.manifest.id;
  const dir = join(outDir, id);
  writePackage(result, dir);
  writeFileSync(join(outDir, `${id}.forge.json`), JSON.stringify(result.bundle));
  writeFileSync(
    join(dir, "make-report.json"),
    `${JSON.stringify({ ...result.report, mode, firstPlaySeconds: firstPlay === undefined ? null : Math.round(firstPlay / 1000), totalSeconds: Math.round((Date.now() - started - asking) / 1000), steps: result.report.steps.map((s) => ({ ...s, log: undefined })) }, null, 2)}\n`,
  );
  console.log(
    `\nFirst play at ${firstPlay === undefined ? "never" : minutes(firstPlay)}, finished at ${minutes(Date.now() - started - asking)}`,
  );
  console.log(`Made "${result.bundle.manifest.title}" (${money(result.report.cost)})`);
  for (const l of result.report.levels)
    console.log(
      `  ${l.level}: ${l.won ? `won in ${l.seconds} s` : "not won"}${l.findings.length ? `; ${l.findings.map((f) => f.kind).join(", ")}` : ""}`,
    );
  if (result.report.dropped.length) console.log(`  dropped: ${result.report.dropped.join(", ")}`);
  for (const w of result.report.warnings) console.log(`  warning: ${w}`);
  const look = result.report.look;
  console.log(
    look
      ? `  look: ${look.matchesRequest}, style ${look.styleMatches ? "shows" : `doesn't show (${look.styleWhy})`}`
      : "  look: not checked",
  );
  for (const s of result.report.steps) {
    console.log(`  step ${s.step}: ${s.ok ? "ok" : "failed"}, ${s.seconds} s, ${s.provider}`);
    if (!s.ok && s.detail) console.log(`    ${s.detail.split("\n").slice(0, 8).join("\n    ")}`);
  }
  result.pictures.forEach((png, i) => {
    mkdirSync(join(dir, "shots"), { recursive: true });
    writeFileSync(join(dir, "shots", `look-${i + 1}.png`), Buffer.from(png, "base64"));
  });
  console.log(`\nSaved ${dir}`);
}

/** What the games made in a folder (of this mode) leave for the next design. */
function beforeIn(folder: string, mode: string, depth = 2): MadeBefore[] {
  if (!existsSync(folder)) return [];
  const out: MadeBefore[] = [];
  for (const name of readdirSync(folder, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const report = join(folder, name.name, "make-report.json");
    if (existsSync(report)) {
      const r = JSON.parse(readFileSync(report, "utf8")) as { design?: unknown; mode?: string };
      // a report with no mode is an adult game (they were all made so before the mode was kept)
      if ((r.mode ?? "adult") !== mode) continue;
      const b = madeBeforeFromUnknown(r.design);
      if (b) out.push(b);
    } else if (depth > 1) out.push(...beforeIn(join(folder, name.name), mode, depth - 1));
  }
  return out;
}

/** Fingerprints of the games made in a folder (each `<id>/make-report.json`, a folder deep or two). */
function printsIn(folder: string, depth = 2): Fingerprint[] {
  if (!existsSync(folder)) return [];
  const out: Fingerprint[] = [];
  for (const name of readdirSync(folder, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const report = join(folder, name.name, "make-report.json");
    if (existsSync(report)) {
      const print = (JSON.parse(readFileSync(report, "utf8")) as { fingerprint?: Fingerprint })
        .fingerprint;
      if (print) out.push(print);
    } else if (depth > 1) out.push(...printsIn(join(folder, name.name), depth - 1));
  }
  return out;
}

/** The --out folder of this run, where a failure is written down for the suite. */
let outOfRun: string | undefined;

main().catch((e: unknown) => {
  if (outOfRun)
    writeFileSync(
      join(outOfRun, "failed.json"),
      `${JSON.stringify({ kind: e instanceof AiError ? e.kind : "error", message: e instanceof Error ? e.message : String(e), cost: e instanceof AiError ? e.cost : null }, null, 2)}\n`,
    );
  if (e instanceof AiError) console.error(`\n${e.kind}: ${e.message}\nCost: ${money(e.cost)}`);
  else console.error(e instanceof Error ? (e.stack ?? e.message) : e);
  process.exitCode = 1;
});
