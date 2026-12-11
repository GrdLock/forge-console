/** Default budgets per mode and the price table used to turn token usage into dollars. */
import type { Budget, Mode } from "./types.ts";

/** Kid mode gets smaller budgets: simpler games, and a cap the adult didn't have to set. */
export const DEFAULT_BUDGETS: Readonly<Record<Mode, Budget>> = {
  kid: { maxUsd: 0.75, maxSeconds: 180, maxTurns: 12 },
  adult: { maxUsd: 2, maxSeconds: 300, maxTurns: 20 },
};

/** Dollars per million tokens. Unknown models (local Ollama ones) cost nothing. */
export interface Price {
  readonly input: number;
  readonly output: number;
  /** Reading cached input. */
  readonly cachedInput: number;
  /** Writing input to the cache (Claude charges a little extra). */
  readonly cacheWrite?: number;
}

/** Checked 2026-12-10; update when providers change prices. */
export const PRICES: Readonly<Record<string, Price>> = {
  "claude-opus-5-5": { input: 4, output: 20, cachedInput: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cachedInput: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cachedInput: 0.01, cacheWrite: 0.125 },
};

export interface Usage {
  /** Input tokens at the full price (not read from or written to the cache). */
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

export function priceOf(model: string, usage: Usage, prices = PRICES): number {
  const p = prices[model];
  if (!p) return 0;
  const m = 1_000_000;
  return (
    (usage.inputTokens * p.input +
      usage.outputTokens * p.output +
      usage.cacheReadTokens * p.cachedInput +
      usage.cacheWriteTokens * (p.cacheWrite ?? p.input)) /
    m
  );
}
