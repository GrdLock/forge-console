/**
 * The routing suite (session 14b): does the design step send a request to the right kind of game?
 * Real AI, the design only, no building (development only):
 *
 *   pnpm make:route [--provider claude-subscription] [--profile quick] [--only a,b]
 *                   [--concurrency 4] [--out .forge/make-runs/<date>-route]
 *
 * The gate: every clear request goes to its family, and every one of the ten measured off-family
 * requests goes to `custom`. Borderline requests are recorded with the answer we'd want and why;
 * they may differ, and the report says how.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { envKeys } from "./keys.ts";
import type { DesignFamily } from "./make/design.ts";
import { createMaker } from "./make/maker.ts";
import { GENERAL_SUITE } from "./make-suite.ts";
import { isProviderId } from "./providers/index.ts";
import type { Mode } from "./types.ts";

export interface RouteEntry {
  readonly id: string;
  readonly request: string;
  readonly mode: Mode;
  readonly kind: "clear" | "measured" | "borderline";
  readonly want: DesignFamily;
  readonly why?: string;
}

const clear = (
  id: string,
  request: string,
  want: DesignFamily,
  mode: Mode = "adult",
): RouteEntry => ({ id, request, mode, kind: "clear", want });
const borderline = (
  id: string,
  request: string,
  want: DesignFamily,
  why: string,
  mode: Mode = "adult",
): RouteEntry => ({ id, request, mode, kind: "borderline", want, why });

export const ROUTE_SUITE: readonly RouteEntry[] = [
  clear("frog", "A pixel platformer about a frog", "platformer", "kid"),
  clear("castle", "Jump and climb up a crumbling castle to rescue an owl", "platformer", "kid"),
  clear("beach-kart", "A kart race on a beach", "racing", "kid"),
  clear("boats", "Speedboat racing through canals at sunset, three laps against rivals", "racing"),
  clear("swamp", "A Zelda-like adventure in a swamp", "adventure"),
  clear("lost-cat", "Explore a village, talk to people and find the lost cat", "adventure", "kid"),
  clear("space-up", "A vertical shooter in space", "shooter"),
  clear("biplane", "Fly a biplane up the screen and shoot waves of enemy planes", "shooter", "kid"),
  clear("toy-shop", "A night guard in a haunted toy shop", "horror"),
  clear(
    "hospital",
    "Survive the night in an abandoned hospital while something hunts me",
    "horror",
  ),
  ...GENERAL_SUITE.filter((e) => e.want === "custom").map((e): RouteEntry => ({
    id: e.id,
    request: e.request,
    mode: e.mode,
    kind: "measured",
    want: "custom",
  })),
  borderline("endless", "An endless runner", "custom", "no level to reach, and it runs by itself"),
  borderline("side-shooter", "A horizontal shoot-'em-up", "custom", "the shooter only scrolls up"),
  borderline("zombies", "A twin-stick zombie arena", "custom", "aiming all round in one arena"),
  borderline(
    "gravity",
    "A puzzle platformer about switching gravity",
    "platformer",
    "still running and jumping to a goal, though the library has no gravity switch",
  ),
  borderline(
    "desert",
    "A racing game with no track, just open desert",
    "custom",
    "racing needs a track",
  ),
  borderline("pinball", "A space pinball table", "custom", "space is only the theme", "kid"),
  borderline("horse", "Look after a horse and ride it", "custom", "a pet sim, not a race", "kid"),
  borderline(
    "spooky-cards",
    "A spooky card game in a haunted house",
    "custom",
    "cards, not survival",
  ),
  borderline(
    "boss-rush",
    "A top-down boss rush with dodge rolls",
    "custom",
    "only fights, no places",
  ),
  borderline(
    "ski",
    "Ski down a mountain against other skiers",
    "racing",
    "a course against rivals",
    "kid",
  ),
];

interface RouteRow extends RouteEntry {
  readonly got: string;
  readonly right: boolean;
  readonly coreLoop?: string;
  readonly because?: string;
  readonly seconds: number;
  readonly usd: number;
}

const cell = (s: unknown) =>
  String(s ?? "")
    .replace(/\|/g, "/")
    .replace(/\n/g, " ");

/** Whether the gate is met: every clear and every measured request went where it should. */
export const gateMet = (rows: readonly Pick<RouteRow, "kind" | "right">[]): boolean =>
  rows.every((r) => r.kind === "borderline" || r.right);

export function routeReport(rows: readonly RouteRow[]): string {
  const count = (kind: RouteEntry["kind"]) => {
    const of = rows.filter((r) => r.kind === kind);
    return `${of.filter((r) => r.right).length} of ${of.length}`;
  };
  return `${[
    "# Routing suite",
    "",
    `Gate ${gateMet(rows) ? "met" : "NOT met"}: clear requests ${count("clear")}, measured off-family requests ${count("measured")}. Borderline as we'd want: ${count("borderline")}.`,
    "",
    "| Request | Mode | Kind | Want | Got | Core loop it named | Why | Time | Cost |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      (r) =>
        `| ${cell(r.request)} | ${r.mode} | ${r.kind} | ${r.want}${r.why ? ` (${r.why})` : ""} | ${r.right ? "" : "**"}${cell(r.got)}${r.right ? "" : "**"} | ${cell(r.coreLoop)} | ${cell(r.because)} | ${Math.round(r.seconds)} s | $${r.usd.toFixed(2)} |`,
    ),
  ].join("\n")}\n`;
}

async function main(): Promise<void> {
  const ROOT = resolve(import.meta.dirname, "../..");
  try {
    process.loadEnvFile(join(ROOT, ".env"));
  } catch {
    // No .env: fine for the Claude subscription and Ollama.
  }
  const { values } = parseArgs({
    options: {
      provider: { type: "string", default: "claude-subscription" },
      profile: { type: "string", default: "quick" },
      only: { type: "string" },
      concurrency: { type: "string", default: "4" },
      out: { type: "string" },
    },
  });
  if (!isProviderId(values.provider)) throw new Error("no such provider");
  const out = resolve(
    process.env.INIT_CWD ?? ROOT,
    values.out ?? join(".forge", "make-runs", `${new Date().toISOString().slice(0, 10)}-route`),
  );
  mkdirSync(out, { recursive: true });
  const only = values.only?.split(",").map((s) => s.trim());
  const entries = ROUTE_SUITE.filter((e) => !only || only.includes(e.id));
  const maker = createMaker({ main: { id: values.provider }, keys: envKeys() });
  const rows: RouteRow[] = [];
  const waiting = [...entries];
  const worker = async () => {
    for (let e = waiting.shift(); e; e = waiting.shift()) {
      const t0 = Date.now();
      let row: RouteRow;
      try {
        const { design, cost } = await maker.design(e.request, e.mode, { profile: values.profile });
        row = {
          ...e,
          got: design.family,
          right: design.family === e.want,
          coreLoop: design.fit.coreLoop,
          because: design.fit.why,
          seconds: (Date.now() - t0) / 1000,
          usd: cost.usd,
        };
      } catch (error) {
        row = {
          ...e,
          got: `failed: ${error instanceof Error ? error.message : String(error)}`,
          right: false,
          seconds: (Date.now() - t0) / 1000,
          usd: 0,
        };
      }
      rows.push(row);
      console.log(`${row.right ? "ok  " : "DIFF"} ${e.id}: ${row.got} (want ${e.want})`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(values.concurrency) || 1) }, worker));
  const ordered = entries.map((e) => rows.find((r) => r.id === e.id)!);
  writeFileSync(join(out, "route.json"), `${JSON.stringify(ordered, null, 2)}\n`);
  writeFileSync(join(out, "route.md"), routeReport(ordered));
  console.log(`\nGate ${gateMet(ordered) ? "met" : "NOT met"}. Report: ${join(out, "route.md")}`);
}

if (import.meta.main) await main();
