/**
 * Runs benchmark requests through the AI service the way the device does: plan, build, then
 * the auto-test bot. Each result says how far it got, what it cost and whether the game is
 * playable and fits the request.
 */
import { AiError, type AiService, type Cost, NO_COST, type Plan, addCost } from "@forge/ai-service";
import { type BotReport, type Finding, type Recipe, autoTest } from "@forge/game-kit";
import type { Json } from "./checks.ts";
import type { BenchmarkRequest, Tier } from "./requests.ts";

export type Stage = "plan" | "build" | "test" | "done";

export interface RequestResult {
  readonly id: string;
  readonly tier: Tier;
  readonly mode: "kid" | "adult";
  readonly request: string;
  /** The last stage reached: "done" means built and tested (playable or not). */
  readonly stage: Stage;
  /** Why plan or build stopped. */
  readonly error: { readonly kind: string; readonly message: string } | null;
  readonly plan: Plan | null;
  /** Built, and the bot found nothing wrong. */
  readonly playable: boolean;
  readonly findings: readonly Finding[];
  readonly notes: readonly string[];
  readonly checks: readonly { readonly name: string; readonly passed: boolean }[];
  /** Plan and build together. */
  readonly cost: Cost;
  /** Wall-clock seconds from request to tested game. */
  readonly seconds: number;
  readonly provider: string | null;
  readonly recipe: Recipe | null;
}

export interface RunOptions {
  readonly service: AiService;
  readonly requests: readonly BenchmarkRequest[];
  /** Requests run at the same time. Default 2. */
  readonly concurrency?: number;
  /** The bot; replaceable in tests. */
  readonly test?: (recipe: Recipe) => BotReport;
  /** Seconds since some fixed point; replaceable in tests. */
  readonly clock?: () => number;
  /** Called as each request finishes, in finishing order. */
  readonly onResult?: (result: RequestResult) => void;
}

const wallClock = () => performance.now() / 1000;

/** Run every request; results come back in request order. */
export async function runBenchmark(options: RunOptions): Promise<RequestResult[]> {
  const queue = options.requests.map((r, i) => ({ r, i }));
  const results: RequestResult[] = new Array(queue.length);
  const workers = Array.from({ length: Math.max(1, options.concurrency ?? 2) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const result = await runOne(next.r, options);
      results[next.i] = result;
      options.onResult?.(result);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function runOne(req: BenchmarkRequest, options: RunOptions): Promise<RequestResult> {
  const clock = options.clock ?? wallClock;
  const test = options.test ?? ((recipe: Recipe) => autoTest(recipe));
  const started = clock();
  let cost: Cost = NO_COST;
  let provider: string | null = null;
  let plan: Plan | null = null;
  let stage: Stage = "plan";
  const base = { id: req.id, tier: req.tier, mode: req.mode, request: req.request };

  try {
    const planned = await options.service.plan(req.request, req.mode);
    cost = addCost(cost, planned.cost);
    provider = planned.provider;
    plan = planned.result;
    stage = "build";
    const built = await options.service.build(plan, req.mode);
    cost = addCost(cost, built.cost);
    provider = built.provider;
    stage = "test";
    const report = test(built.result);
    const json = built.result as unknown as Json;
    return {
      ...base,
      stage: "done",
      error: null,
      plan,
      playable: report.ok,
      findings: report.findings,
      notes: report.notes,
      checks: req.checks.map((c) => ({ name: c.name, passed: safeTest(() => c.test(json)) })),
      cost,
      seconds: clock() - started,
      provider,
      recipe: built.result,
    };
  } catch (e) {
    const error =
      e instanceof AiError
        ? { kind: e.kind, message: e.message }
        : { kind: "error", message: e instanceof Error ? e.message : String(e) };
    if (e instanceof AiError) cost = addCost(cost, e.cost);
    return {
      ...base,
      stage,
      error,
      plan,
      playable: false,
      findings: [],
      notes: [],
      checks: req.checks.map((c) => ({ name: c.name, passed: false })),
      cost,
      seconds: clock() - started,
      provider,
      recipe: null,
    };
  }
}

const safeTest = (test: () => boolean): boolean => {
  try {
    return test();
  } catch {
    return false;
  }
};
