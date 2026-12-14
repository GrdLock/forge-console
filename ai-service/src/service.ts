/**
 * The AI service API (docs/architecture.md): plan, build and refine. Each request is screened
 * first, runs as a tool loop on the main provider (the fallback if the main one is down),
 * stays within its budget, and returns a recipe that passed every check, or a typed error.
 */
import { type Recipe, TEMPLATES } from "@forge/game-kit";
import { DEFAULT_BUDGETS } from "./budget.ts";
import type { KeySource } from "./keys.ts";
import type { RunRequest, RunResult, Runner } from "./loop/runner.ts";
import {
  type Plan,
  buildPrompt,
  planPrompt,
  refinePrompt,
  modeInstructions,
  stableInstructions,
} from "./prompts/index.ts";
import { type ProviderChoice, createRunner } from "./providers/index.ts";
import { ProviderDownError } from "./providers/types.ts";
import { type FilterDecision, screenText } from "./safety/filter.ts";
import { styleHint } from "./style.ts";
import { type ToolState, buildTools, newToolState, planTools, refineTools } from "./tools.ts";
import {
  AiError,
  type Budget,
  type Cost,
  type Mode,
  NO_COST,
  type ToolDef,
  addCost,
  normalizeMode,
} from "./types.ts";

export interface AiResult<T> {
  readonly result: T;
  readonly cost: Cost;
  /** Which provider and model did the work, e.g. "claude:claude-opus-5-5". */
  readonly provider: string;
  /** The safety filter's decision on the request. */
  readonly filter: FilterDecision;
  /** What happened in the tool loop, for the activity history and debugging. */
  readonly log: readonly string[];
}

export interface RefineResult {
  readonly recipe: Recipe;
}

export interface AiServiceConfig {
  readonly main: ProviderChoice;
  readonly fallback?: ProviderChoice;
  readonly keys: KeySource;
  /** Per-mode budget overrides. */
  readonly budgets?: Partial<Record<Mode, Budget>>;
  /** For tests: build runners some other way. */
  readonly createRunner?: (choice: ProviderChoice, keys: KeySource) => Runner;
}

export interface AiService {
  /** A short plain-words plan for a request. */
  plan(request: string, mode: Mode | undefined): Promise<AiResult<Plan>>;
  /** A checked recipe for an accepted plan. */
  build(plan: Plan, mode: Mode | undefined): Promise<AiResult<Recipe>>;
  /** A checked new version of a recipe after a change request. */
  refine(recipe: Recipe, request: string, mode: Mode | undefined): Promise<AiResult<RefineResult>>;
}

export function createAiService(config: AiServiceConfig): AiService {
  const make = config.createRunner ?? createRunner;
  const budgetFor = (mode: Mode): Budget => config.budgets?.[mode] ?? DEFAULT_BUDGETS[mode];

  /** Run on the main provider, moving to the fallback if the main one is down. */
  async function runTask(
    mode: Mode,
    prompt: string,
    tools: (state: ToolState) => ToolDef[],
    state: () => ToolState,
  ): Promise<{ run: RunResult; state: ToolState; provider: string; spent: Cost }> {
    const choices = [config.main, ...(config.fallback ? [config.fallback] : [])];
    let spent = NO_COST;
    const reasons: string[] = [];
    for (const choice of choices) {
      const s = state();
      let runner: Runner;
      try {
        runner = make(choice, config.keys);
        const request: RunRequest = {
          system: { stable: stableInstructions(), extra: modeInstructions(mode) },
          prompt,
          tools: tools(s),
          budget: budgetFor(mode),
        };
        const run = await runner.run(request);
        spent = addCost(spent, run.cost);
        return { run, state: s, provider: runner.label, spent };
      } catch (e) {
        if (!(e instanceof ProviderDownError)) throw e;
        reasons.push(e.message);
      }
    }
    throw new AiError("provider-down", reasons.join("; "), spent);
  }

  function screen(request: string, mode: Mode): FilterDecision {
    const decision = screenText(request, mode);
    if (!decision.allowed)
      throw new AiError(
        "blocked",
        `The request was stopped by the safety filter: ${decision.reasons.join(", ")}`,
      );
    return decision;
  }

  function failed(run: RunResult, state: ToolState, spent: Cost): never {
    if (run.end === "refused") throw new AiError("refused", "The AI declined this request.", spent);
    if (state.blocked)
      throw new AiError(
        "blocked",
        `The game's text was stopped by the safety filter: ${state.blocked.join("; ")}`,
        spent,
      );
    if (run.end === "over-budget")
      throw new AiError(
        "over-budget",
        `Stopped before finishing: ${run.detail ?? "budget used up"}`,
        spent,
      );
    throw new AiError(
      "invalid-after-retries",
      `No working game came out${run.detail ? ` (${run.detail})` : ""}.`,
      spent,
    );
  }

  return {
    async plan(request, rawMode) {
      const mode = normalizeMode(rawMode);
      const filter = screen(request, mode);
      const { run, state, provider, spent } = await runTask(
        mode,
        planPrompt(request),
        (s) => planTools(s, styleHint(request)),
        () => newToolState(),
      );
      if (run.end !== "done" || !state.plan) failed(run, state, spent);
      // The plan text is shown to the player too.
      const planText = screenText(
        `${state.plan.title}\n${state.plan.summary}\n${state.plan.styleNote ?? ""}`,
        mode,
      );
      if (!planText.allowed)
        throw new AiError(
          "blocked",
          `The plan was stopped by the safety filter: ${planText.reasons.join(", ")}`,
          spent,
        );
      return { result: state.plan, cost: spent, provider, filter, log: run.log };
    },

    async build(plan, rawMode) {
      const mode = normalizeMode(rawMode);
      const filter = screen(`${plan.title}\n${plan.summary}\n${plan.styleNote ?? ""}`, mode);
      const template = TEMPLATES[plan.template];
      if (!template)
        throw new AiError("invalid-after-retries", `Unknown template "${plan.template}".`);
      const { run, state, provider, spent } = await runTask(
        mode,
        buildPrompt(plan, template),
        (s) => buildTools(s, mode),
        () => newToolState(),
      );
      if (run.end !== "done" || !state.accepted) failed(run, state, spent);
      return { result: state.accepted, cost: spent, provider, filter, log: run.log };
    },

    async refine(recipe, request, rawMode) {
      const mode = normalizeMode(rawMode);
      const filter = screen(request, mode);
      const { run, state, provider, spent } = await runTask(
        mode,
        refinePrompt(request, recipe),
        (s) => refineTools(s, mode),
        () => newToolState(structuredClone(recipe)),
      );
      if (run.end !== "done" || !state.accepted) failed(run, state, spent);
      return { result: { recipe: state.accepted }, cost: spent, provider, filter, log: run.log };
    },
  };
}
