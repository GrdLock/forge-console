/**
 * Scores a benchmark run.
 *
 * - Core tier: how many of the 20 requests gave a playable game (the Phase 1 gate is 16),
 *   how many of their fit checks passed, what each game cost, and how long it took against
 *   the 30-second target.
 * - Stretch tier: for each request, the share of its advanced features the game has, counted
 *   only if the game is playable; the tier's score is the average, 0 to 100.
 */
import type { RequestResult } from "./run.ts";

/** Playable core games needed for Phase 1 (design.md, Step 2). */
export const GATE = 16;
/** Target seconds from request to playable game. */
export const TARGET_SECONDS = 30;

export interface TierScore {
  readonly requests: number;
  readonly playable: number;
  /** Playable share, 0 to 100. */
  readonly passRate: number;
  /** Core: share of fit checks passed by playable games. Stretch: the feature score. 0 to 100. */
  readonly score: number;
  readonly usd: number;
  /** Mean cost of one request, playable or not. */
  readonly usdPerGame: number;
  /** Total cost divided by playable games (null when none). */
  readonly usdPerPlayable: number | null;
  readonly medianSeconds: number;
  readonly p90Seconds: number;
  /** Playable games made within the 30 s target. */
  readonly underTarget: number;
  /** How many stopped at each stage, or failed the bot. */
  readonly failures: Readonly<Record<string, number>>;
}

export interface Summary {
  readonly core: TierScore | null;
  readonly stretch: TierScore | null;
  /** Whether the core tier meets the Phase 1 gate. */
  readonly gate: boolean | null;
}

const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/** Why a request didn't give a playable game: an AI error kind, or the bot's first finding. */
export function failureOf(r: RequestResult): string | null {
  if (r.playable) return null;
  if (r.error) return `${r.stage}: ${r.error.kind}`;
  return `bot: ${r.findings[0]?.kind ?? "unknown"}`;
}

export function scoreTier(results: readonly RequestResult[]): TierScore | null {
  if (results.length === 0) return null;
  const playable = results.filter((r) => r.playable);
  const usd = results.reduce((n, r) => n + r.cost.usd, 0);
  const share = (r: RequestResult) =>
    r.checks.length === 0 ? 1 : r.checks.filter((c) => c.passed).length / r.checks.length;
  const score =
    (results.reduce((n, r) => n + (r.playable ? share(r) : 0), 0) / results.length) * 100;
  const failures: Record<string, number> = {};
  for (const r of results) {
    const f = failureOf(r);
    if (f) failures[f] = (failures[f] ?? 0) + 1;
  }
  const seconds = results.map((r) => r.seconds);
  return {
    requests: results.length,
    playable: playable.length,
    passRate: round((playable.length / results.length) * 100),
    score: round(score),
    usd: round(usd, 4),
    usdPerGame: round(usd / results.length, 4),
    usdPerPlayable: playable.length ? round(usd / playable.length, 4) : null,
    medianSeconds: round(quantile(seconds, 0.5)),
    p90Seconds: round(quantile(seconds, 0.9)),
    underTarget: playable.filter((r) => r.seconds <= TARGET_SECONDS).length,
    failures,
  };
}

export function summarize(results: readonly RequestResult[]): Summary {
  const core = scoreTier(results.filter((r) => r.tier === "core"));
  const stretch = scoreTier(results.filter((r) => r.tier === "stretch"));
  // The gate only means something on a full core run.
  const gate = core && core.requests === 20 ? core.playable >= GATE : null;
  return { core, stretch, gate };
}
