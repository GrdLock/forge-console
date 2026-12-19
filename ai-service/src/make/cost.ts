/**
 * Cost of a made game from what its report keeps (session 16): per step and per model, in tokens,
 * the SDK's own dollar figure, and an estimate at API prices worked out from the tokens.
 *
 * A step's `inputTokens` counts everything read (cached reads and cache writes included) and
 * `cachedInputTokens` the cached reads, so the uncached part is the difference. Writes to the
 * cache are not kept apart, so the estimate is a range: all of the uncached part at the plain
 * input price (low), or at the cache-write price (high).
 */
import { PRICES, type Price } from "../budget.ts";

export interface StepCost {
  readonly usd: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly turns: number;
  readonly seconds: number;
}

export interface StepLike {
  readonly step: string;
  readonly ok?: boolean;
  readonly seconds: number;
  readonly cost: StepCost;
  /** `claude-subscription:opus`, `claude:sonnet`... */
  readonly provider?: string;
}

export interface Tally {
  usd: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  turns: number;
  seconds: number;
  apiLow: number;
  apiHigh: number;
}

export const emptyTally = (): Tally => ({
  usd: 0,
  inputTokens: 0,
  outputTokens: 0,
  cachedInputTokens: 0,
  turns: 0,
  seconds: 0,
  apiLow: 0,
  apiHigh: 0,
});

/** The model alias a provider string names (`claude-subscription:opus` is `opus`). */
export function modelOf(provider: string | undefined): string {
  const tail = (provider ?? "").split(":").pop() ?? "";
  return tail || "unknown";
}

const ALIAS_IDS: Readonly<Record<string, string>> = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};

/** Dollars for a step's tokens at API prices: [low, high]. Unknown models cost nothing. */
export function apiEstimate(
  model: string,
  c: Pick<StepCost, "inputTokens" | "outputTokens" | "cachedInputTokens">,
  prices: Readonly<Record<string, Price>> = PRICES,
): [number, number] {
  const p = prices[ALIAS_IDS[model] ?? model];
  if (!p) return [0, 0];
  const m = 1_000_000;
  const uncached = Math.max(0, c.inputTokens - c.cachedInputTokens);
  const fixed = (c.outputTokens * p.output + c.cachedInputTokens * p.cachedInput) / m;
  return [fixed + (uncached * p.input) / m, fixed + (uncached * (p.cacheWrite ?? p.input)) / m];
}

const add = (t: Tally, s: StepLike, prices?: Readonly<Record<string, Price>>): Tally => {
  const [lo, hi] = apiEstimate(modelOf(s.provider), s.cost, prices);
  t.usd += s.cost.usd;
  t.inputTokens += s.cost.inputTokens;
  t.outputTokens += s.cost.outputTokens;
  t.cachedInputTokens += s.cost.cachedInputTokens;
  t.turns += s.cost.turns;
  t.seconds += s.seconds;
  t.apiLow += lo;
  t.apiHigh += hi;
  return t;
};

/** The step's kind: `level 3` and `fix 2` count as `level` and `fix`. */
export const kindOf = (step: string): string => step.replace(/[\s-]*\d+.*$/, "").trim() || step;

export interface GameCost {
  readonly total: Tally;
  readonly byStep: Readonly<Record<string, Tally>>;
  readonly byModel: Readonly<Record<string, Tally>>;
}

export function gameCost(
  steps: readonly StepLike[],
  prices?: Readonly<Record<string, Price>>,
): GameCost {
  const total = emptyTally();
  const byStep: Record<string, Tally> = {};
  const byModel: Record<string, Tally> = {};
  for (const s of steps) {
    add(total, s, prices);
    add((byStep[kindOf(s.step)] ??= emptyTally()), s, prices);
    add((byModel[modelOf(s.provider)] ??= emptyTally()), s, prices);
  }
  return { total, byStep, byModel };
}

export const median = (values: readonly number[]): number => {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
};

/** The value below which `p` (0 to 1) of the values fall (nearest rank). */
export const percentile = (values: readonly number[], p: number): number => {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))]!;
};
