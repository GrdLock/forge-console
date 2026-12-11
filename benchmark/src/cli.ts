/**
 * Run the benchmark (development only, on the PC):
 *
 *   pnpm benchmark [--provider claude-subscription] [--model haiku] [--tier core|stretch|all]
 *                  [--only id,id] [--concurrency 2]
 *   pnpm benchmark --compare
 *
 * Writes benchmark/results/<run>.json and .md (gitignored) and each game to
 * .forge/benchmark/<run>/, where `pnpm play` lists it. Keys come from .env. Nothing secret is
 * printed.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PROVIDER_IDS, createAiService, envKeys, isProviderId } from "@forge/ai-service";
import { RECIPE_FORMAT_VERSION } from "@forge/game-kit";
import { type RunInfo, type SavedRun, compareRuns, toMarkdown } from "./report.ts";
import { REQUESTS } from "./requests.ts";
import { runBenchmark } from "./run.ts";
import { summarize } from "./score.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const RESULTS_DIR = join(ROOT, "benchmark", "results");
const GAMES_DIR = join(ROOT, ".forge", "benchmark");

function savedRuns(): SavedRun[] {
  let files: string[];
  try {
    files = readdirSync(RESULTS_DIR).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  return files.map((f) => JSON.parse(readFileSync(join(RESULTS_DIR, f), "utf8")) as SavedRun);
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(join(ROOT, ".env"));
  } catch {
    // No .env: fine for the Claude subscription and Ollama.
  }
  const { values } = parseArgs({
    options: {
      provider: { type: "string", default: "claude-subscription" },
      model: { type: "string" },
      tier: { type: "string", default: "all" },
      only: { type: "string" },
      concurrency: { type: "string", default: "2" },
      compare: { type: "boolean", default: false },
    },
  });
  if (values.compare) {
    const runs = savedRuns();
    console.log(runs.length ? compareRuns(runs) : "No saved runs in benchmark/results yet.");
    return;
  }
  if (!isProviderId(values.provider))
    throw new Error(`--provider must be one of ${PROVIDER_IDS.join(", ")}`);
  const only = values.only?.split(",").map((s) => s.trim());
  const requests = REQUESTS.filter(
    (r) => (values.tier === "all" || r.tier === values.tier) && (!only || only.includes(r.id)),
  );
  if (requests.length === 0) throw new Error("No requests match --tier and --only.");

  const model = values.model ?? "default";
  const stamp = new Date().toISOString().slice(0, 16).replace(/:/g, "");
  const info: RunInfo = {
    id: `${stamp}-${values.provider}-${model}`.replace(/[^A-Za-z0-9.-]/g, "-"),
    date: new Date().toISOString(),
    provider: values.provider,
    model,
    formatVersion: RECIPE_FORMAT_VERSION,
  };
  const service = createAiService({
    main: values.model ? { id: values.provider, model: values.model } : { id: values.provider },
    keys: envKeys(),
  });
  console.log(`Benchmark ${info.id}: ${requests.length} requests`);

  const gamesDir = join(GAMES_DIR, info.id);
  mkdirSync(gamesDir, { recursive: true });
  let done = 0;
  const results = await runBenchmark({
    service,
    requests,
    concurrency: Number(values.concurrency) || 2,
    onResult(r) {
      done++;
      const state = r.playable
        ? "playable"
        : r.error
          ? `${r.stage} ${r.error.kind}`
          : `bot: ${r.findings.map((f) => f.kind).join(", ")}`;
      console.log(
        `[${done}/${requests.length}] ${r.id}: ${state} ($${r.cost.usd.toFixed(3)}, ${r.seconds.toFixed(0)} s)`,
      );
      if (r.recipe)
        writeFileSync(join(gamesDir, `${r.id}.json`), `${JSON.stringify(r.recipe, null, 2)}\n`);
    },
  });

  const run: SavedRun = { info, summary: summarize(results), results };
  mkdirSync(RESULTS_DIR, { recursive: true });
  writeFileSync(join(RESULTS_DIR, `${info.id}.json`), `${JSON.stringify(run, null, 2)}\n`);
  const md = toMarkdown(run);
  writeFileSync(join(RESULTS_DIR, `${info.id}.md`), md);
  console.log(`\n${md}\nSaved benchmark/results/${info.id}.{json,md}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
