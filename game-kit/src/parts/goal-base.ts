/** What goals share: an optional time limit that loses the game. */
import { z } from "zod";
import type { Outcome } from "../runtime/commands.ts";

export const timeLimitField = z
  .number()
  .min(5)
  .max(3600)
  .optional()
  .describe("Lose when this many seconds pass without winning");

/** Won, lost to the time limit, or still running. Winning in the last frame still wins. */
export function withTimeLimit(
  won: boolean,
  timeLimit: number | undefined,
  elapsed: number,
): Outcome {
  if (won) return "won";
  if (timeLimit !== undefined && elapsed >= timeLimit) return "lost";
  return "running";
}

/** Seconds left before a time limit runs out, or null when there is none. */
export const timeLimitLeft = (timeLimit: number | undefined, elapsed: number): number | null =>
  timeLimit === undefined ? null : Math.max(0, timeLimit - elapsed);
