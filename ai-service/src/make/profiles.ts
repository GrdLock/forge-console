/**
 * Build profiles (session 14; the open decision in docs/game-quality-plan.md): how many levels,
 * which model does each step, how many fix rounds and screenshots, and each step's budget. The
 * adult's monthly cap and the Settings screen come in session 17; cost per profile in session 16.
 */
import type { Budget, Mode } from "../types.ts";

export const PROFILE_IDS = ["quick", "standard", "deep"] as const;
/** The profiles an adult picks from; `local` is the route's (session 19), never offered. */
export type PickedProfileId = (typeof PROFILE_IDS)[number];
export type ProfileId = PickedProfileId | "local";

/** The steps of a build, each with its own model and budget. */
export type Step =
  | "questions"
  | "design"
  | "foundation"
  /** The rules and the first level (session 14b), side by side with `art`. */
  | "core"
  | "art"
  /** The AI's own drawings of the hero and the cast (session 15). */
  | "paint"
  | "level"
  | "fix"
  | "look";

/** How much a model thinks before it answers; left out, the provider's own default. */
export type Effort = "low" | "medium" | "high";

export interface Profile {
  readonly id: ProfileId;
  readonly levels: readonly [number, number];
  /** Model per step for the Claude routes (subscription aliases, or API ids by the same names). */
  readonly models: Readonly<Record<Step, "opus" | "sonnet" | "haiku">>;
  readonly efforts?: Partial<Readonly<Record<Step, Effort>>>;
  /** Steps that write at once instead of thinking first. Their tools check the work anyway. */
  readonly noThinking?: readonly Step[];
  /** Level tasks run side by side (a family whose levels link to each other runs one at a time). */
  readonly parallel: number;
  /** The model used after a failed attempt. */
  readonly stronger: "opus" | "sonnet";
  readonly fixRounds: number;
  /** Submits a level task gets before it is tried once more on the stronger model. */
  readonly levelAttempts: number;
  readonly shots: number;
  readonly flatBlocks: boolean;
  /** Level submits in which a `flat` finding still refuses the level (after that it is a warning). */
  readonly flatSubmits: number;
  /** The bot's time limit per level, in game seconds. */
  readonly levelSeconds: number;
  readonly budgets: Readonly<Record<Step, Budget>>;
  /** The whole job's time cap, in seconds (checked between steps, never mid-step). */
  readonly maxJobSeconds: number;
}

const budgets = (scale: number): Record<Step, Budget> => ({
  questions: { maxUsd: 0.5, maxSeconds: 120, maxTurns: 4 },
  design: { maxUsd: 2, maxSeconds: 420, maxTurns: 8 },
  foundation: { maxUsd: 8 * scale, maxSeconds: 1500 * scale, maxTurns: Math.round(60 * scale) },
  core: { maxUsd: 8 * scale, maxSeconds: 1200 * scale, maxTurns: Math.round(50 * scale) },
  art: { maxUsd: 5 * scale, maxSeconds: 700 * scale, maxTurns: Math.round(24 * scale) },
  paint: { maxUsd: 1.5 * scale, maxSeconds: 320 * scale, maxTurns: 10 },
  // 900 s an attempt and two attempts: a level that never works costs at most half an hour
  level: { maxUsd: 6 * scale, maxSeconds: 900 * scale, maxTurns: Math.round(70 * scale) },
  fix: { maxUsd: 4 * scale, maxSeconds: 900 * scale, maxTurns: Math.round(40 * scale) },
  look: { maxUsd: 1, maxSeconds: 300, maxTurns: 3 },
});

export const PROFILES: Readonly<Record<ProfileId, Profile>> = {
  quick: {
    id: "quick",
    levels: [3, 4],
    models: {
      questions: "sonnet",
      design: "sonnet",
      foundation: "sonnet",
      core: "sonnet",
      art: "sonnet",
      paint: "opus",
      level: "sonnet",
      fix: "sonnet",
      look: "sonnet",
    },
    // first play in about five minutes: think less, try sooner
    efforts: {
      questions: "low",
      design: "low",
      core: "low",
      art: "low",
      paint: "medium",
      level: "low",
      look: "low",
    },
    noThinking: ["core"],
    parallel: 3,
    stronger: "opus",
    fixRounds: 1,
    levelAttempts: 3,
    shots: 3,
    flatBlocks: false,
    flatSubmits: 2,
    levelSeconds: 240,
    budgets: budgets(0.75),
    maxJobSeconds: 40 * 60,
  },
  standard: {
    id: "standard",
    levels: [5, 6],
    models: {
      questions: "sonnet",
      design: "opus",
      foundation: "opus",
      core: "opus",
      art: "opus",
      paint: "opus",
      level: "sonnet",
      fix: "opus",
      look: "opus",
    },
    parallel: 3,
    stronger: "opus",
    fixRounds: 2,
    levelAttempts: 3,
    shots: 5,
    flatBlocks: false,
    flatSubmits: 4,
    levelSeconds: 240,
    budgets: budgets(1),
    maxJobSeconds: 90 * 60,
  },
  deep: {
    id: "deep",
    levels: [7, 8],
    models: {
      questions: "opus",
      design: "opus",
      foundation: "opus",
      core: "opus",
      art: "opus",
      paint: "opus",
      level: "opus",
      fix: "opus",
      look: "opus",
    },
    parallel: 2,
    stronger: "opus",
    fixRounds: 3,
    levelAttempts: 4,
    shots: 6,
    flatBlocks: true,
    flatSubmits: 99,
    levelSeconds: 240,
    budgets: budgets(1.5),
    maxJobSeconds: 180 * 60,
  },
  /**
   * The home PC's model (session 19): the route picks it, whatever was asked. One model does every
   * step (the aliases don't matter, the helper serves one), one level at a time, more tries on the
   * same model instead of a stronger one, no painting, and time instead of money as the limit.
   */
  local: {
    id: "local",
    levels: [2, 3],
    models: {
      questions: "sonnet",
      design: "sonnet",
      foundation: "sonnet",
      core: "sonnet",
      art: "sonnet",
      paint: "sonnet",
      level: "sonnet",
      fix: "sonnet",
      look: "sonnet",
    },
    // a small model thinks at length before every call (30 s to 2 minutes a turn on a 3080, and
    // the design came out no better for it); it thinks only where a failure has to be understood
    noThinking: ["questions", "design", "foundation", "core", "art", "level", "look"],
    parallel: 1,
    stronger: "sonnet",
    fixRounds: 2,
    levelAttempts: 5,
    shots: 2,
    flatBlocks: false,
    flatSubmits: 2,
    levelSeconds: 240,
    budgets: Object.fromEntries(
      Object.entries(budgets(0.75)).map(([k, b]) => [
        k,
        {
          ...b,
          maxUsd: 1000,
          maxSeconds: b.maxSeconds * 4,
          // a small model often needs a few tries to get the design's shape right
          maxTurns: k === "design" ? 20 : Math.round(b.maxTurns * 1.5),
        },
      ]),
    ) as Record<Step, Budget>,
    maxJobSeconds: 3 * 60 * 60,
  },
};

/** What a build uses when nobody chose (session 14b): first play soon, then the rest. */
export const DEFAULT_PROFILE: PickedProfileId = "quick";

export const isProfileId = (v: unknown): v is PickedProfileId =>
  (PROFILE_IDS as readonly unknown[]).includes(v);

/** Kid mode can't go past Standard (the adult's profile is the ceiling, session 17). */
export function profileFor(id: unknown, mode: Mode): Profile {
  if (id === "local") return PROFILES.local;
  const wanted = isProfileId(id) ? id : DEFAULT_PROFILE;
  if (mode === "kid" && wanted === "deep") return PROFILES.standard;
  return PROFILES[wanted];
}

/** Claude model ids for the API route, by alias. */
export const CLAUDE_IDS: Readonly<Record<"opus" | "sonnet" | "haiku", string>> = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};
