/**
 * A runner runs one task as a tool loop: the model calls tools until one says the task is
 * done, or the budget runs out. The messages runner drives any chat provider itself; the Agent
 * SDK runner lets Claude Code drive the loop (Claude subscription sign-in).
 */
import type { Budget, Cost, ToolDef } from "../types.ts";

export interface RunRequest {
  readonly system: { readonly stable: string; readonly extra: string };
  readonly prompt: string;
  /** Pictures sent with the prompt (the look check's screenshots), PNG as base64. */
  readonly images?: readonly string[];
  readonly tools: readonly ToolDef[];
  readonly budget: Budget;
  readonly signal?: AbortSignal;
  /** How hard the model thinks (providers that have no such setting ignore it). */
  readonly effort?: "low" | "medium" | "high";
  /** `false`: start writing at once, with no thinking first (where the provider can turn it off). */
  readonly think?: boolean;
  /** Told of every piece of a reply as it arrives (thinking, text, a tool call), for a trace. */
  readonly onPiece?: (kind: string, chars: number) => void;
}

export type RunEnd =
  /** A tool said the task is done. */
  | "done"
  /** The model stopped without finishing. */
  | "stopped"
  | "over-budget"
  | "refused";

export interface RunResult {
  readonly end: RunEnd;
  readonly cost: Cost;
  /** Short human-readable log of the loop (tool names and outcomes), never keys. */
  readonly log: readonly string[];
  /** Why it ended, when it wasn't done. */
  readonly detail?: string;
}

export interface Runner {
  /** Which provider and model ran it, e.g. "claude:claude-opus-5-5". */
  readonly label: string;
  run(request: RunRequest): Promise<RunResult>;
}
