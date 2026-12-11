/**
 * Make a game from the command line (development only; the shell calls the service itself):
 *
 *   pnpm make "Make a cat platformer" [--provider claude-subscription] [--fallback claude]
 *             [--mode kid|adult] [--model <id>]
 *
 * Plans, builds and writes the recipe to .forge/games/<slug>.json, where `pnpm play` finds it.
 * Keys come from .env. Nothing secret is printed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { envKeys } from "./keys.ts";
import { PROVIDER_IDS, type ProviderChoice, isProviderId } from "./providers/index.ts";
import { createAiService } from "./service.ts";
import { AiError, type Cost, normalizeMode } from "./types.ts";

const ROOT = resolve(import.meta.dirname, "../..");
export const GAMES_DIR = join(ROOT, ".forge", "games");

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "game";

const money = (c: Cost) =>
  `$${c.usd.toFixed(3)}, ${c.turns} turns, ${c.seconds.toFixed(0)} s, ${c.inputTokens} in (${c.cachedInputTokens} cached) / ${c.outputTokens} out tokens`;

function choice(id: string | undefined, model: string | undefined): ProviderChoice | undefined {
  if (id === undefined) return undefined;
  if (!isProviderId(id)) throw new Error(`--provider must be one of ${PROVIDER_IDS.join(", ")}`);
  return model ? { id, model } : { id };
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
    },
  });
  const request = positionals.join(" ").trim();
  if (!request) {
    console.error('Usage: pnpm make "Make a cat platformer" [--provider id] [--mode kid|adult]');
    process.exitCode = 2;
    return;
  }
  const mode = normalizeMode(values.mode);
  const main = choice(values.provider, values.model)!;
  const fallback = choice(values.fallback, undefined);
  const service = createAiService({ main, ...(fallback ? { fallback } : {}), keys: envKeys() });

  console.log(`Mode: ${mode}. Provider: ${main.id}${fallback ? ` (fallback ${fallback.id})` : ""}`);
  const plan = await service.plan(request, mode);
  console.log(`\nPlan (${plan.provider}, ${money(plan.cost)}):`);
  console.log(`  ${plan.result.title} [${plan.result.template}]`);
  console.log(`  ${plan.result.summary}`);

  const built = await service.build(plan.result, mode);
  console.log(`\nBuilt (${built.provider}, ${money(built.cost)}):`);
  console.log(`  ${built.log.join(" → ")}`);

  mkdirSync(GAMES_DIR, { recursive: true });
  const file = join(GAMES_DIR, `${slug(built.result.meta.title)}.json`);
  writeFileSync(file, `${JSON.stringify(built.result, null, 2)}\n`);
  console.log(`\nSaved ${file}\nPlay it: pnpm play, then pick "made: ${built.result.meta.title}".`);
}

main().catch((e: unknown) => {
  if (e instanceof AiError)
    console.error(`\n${e.kind}: ${e.message}\nCost so far: ${money(e.cost)}`);
  else console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
