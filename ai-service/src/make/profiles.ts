/**
 * Build profiles (session 14; the open decision in docs/game-quality-plan.md): how many levels,
 * which model does each step, how many fix rounds and screenshots, and each step's budget. The
 * adult's monthly cap and the Settings screen come in session 17; cost per profile in session 16.
 */
import type { Budget, Mode } from "../types.ts";

export const PROFILE_IDS = ["quick", "standard", "deep"] as const;
export type ProfileId = (typeof PROFILE_IDS)[number];

/** The steps of a build, each with its own model and budget. */
export type Step = "questions" | "design" | "foundation" | "level" | "fix" | "look";

export interface Profile {
  readonly id: ProfileId;
  readonly levels: readonly [number, number];
  /** Model per step for the Claude routes (subscription aliases, or API ids by the same names). */
  readonly models: Readonly<Record<Step, "opus" | "sonnet" | "haiku">>;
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
  // 900 s an attempt and two attempts: a level that never works costs at most half an hour
  level: { maxUsd: 6 * scale, maxSeconds: 900 * scale, maxTurns: Math.round(50 * scale) },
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
      level: "sonnet",
      fix: "sonnet",
      look: "sonnet",
    },
    stronger: "sonnet",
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
      level: "sonnet",
      fix: "opus",
      look: "opus",
    },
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
      level: "opus",
      fix: "opus",
      look: "opus",
    },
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
};

export const isProfileId = (v: unknown): v is ProfileId =>
  (PROFILE_IDS as readonly unknown[]).includes(v);

/** Kid mode can't go past Standard (the adult's profile is the ceiling, session 17). */
export function profileFor(id: unknown, mode: Mode): Profile {
  const wanted = isProfileId(id) ? id : "standard";
  if (mode === "kid" && wanted === "deep") return PROFILES.standard;
  return PROFILES[wanted];
}

/** Claude model ids for the API route, by alias. */
export const CLAUDE_IDS: Readonly<Record<"opus" | "sonnet" | "haiku", string>> = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
};
