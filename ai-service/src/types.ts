/** Shared types for the AI service: modes, tools, budgets, costs and typed errors. */
import type { z } from "zod";

/** Adult or kid. Always comes from the shell, never from the request text. */
export type Mode = "adult" | "kid";

/** Anything that isn't exactly "adult" is treated as kid mode (the stricter default). */
export const normalizeMode = (mode: unknown): Mode => (mode === "adult" ? "adult" : "kid");

/** What one tool call hands back to the model. */
export interface ToolOutcome {
  readonly content: string;
  /** Pictures for the model to look at, PNG as base64 (an artist seeing its own work). */
  readonly images?: readonly string[];
  readonly isError?: boolean;
  /** The task is finished: the loop stops after this call. */
  readonly done?: boolean;
}

/** A tool the model can call. Inputs are a Zod object shape, checked before `run`. */
export interface ToolDef {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodRawShape;
  run(args: Record<string, unknown>): ToolOutcome | Promise<ToolOutcome>;
}

/** Limits for one request. The loop stops, unfinished, when any is reached. */
export interface Budget {
  readonly maxUsd: number;
  readonly maxSeconds: number;
  readonly maxTurns: number;
}

export interface Cost {
  readonly usd: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly turns: number;
  readonly seconds: number;
}

export const NO_COST: Cost = {
  usd: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  turns: 0,
  seconds: 0,
};

export const addCost = (a: Cost, b: Cost): Cost => ({
  usd: a.usd + b.usd,
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
  turns: a.turns + b.turns,
  seconds: a.seconds + b.seconds,
});

export type AiErrorKind =
  /** The safety filter stopped the request or the game's text. */
  | "blocked"
  /** No provider could be reached (network, outage, bad key). */
  | "provider-down"
  /** The model never produced a recipe that passed the checks. */
  | "invalid-after-retries"
  /** The cost, time or turn budget ran out. */
  | "over-budget"
  /** The model declined the request. */
  | "refused";

export class AiError extends Error {
  readonly kind: AiErrorKind;
  readonly cost: Cost;
  constructor(kind: AiErrorKind, message: string, cost: Cost = NO_COST) {
    super(message);
    this.name = "AiError";
    this.kind = kind;
    this.cost = cost;
  }
}
