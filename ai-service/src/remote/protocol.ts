/**
 * The AI service when it runs in its own process: what the shell sends it and what comes back.
 * Plain JSON, checked on arrival. Keys travel only towards the service, never back.
 */
import type { Cost } from "../types.ts";

/** Provider choice and keys as plain data (what a guard or the shell's key store hands over). */
export interface AiAccessData {
  readonly main: string;
  readonly fallback?: string | null;
  readonly keys: {
    readonly anthropic?: string;
    readonly openai?: string;
    readonly xai?: string;
    readonly ollamaHost?: string;
    /** The paired home PC with its token (session 19): only ever towards the service. */
    readonly home?: unknown;
    /** Claude Code's credential file (session 23): only ever towards the service. */
    readonly claudeSignIn?: string;
  };
  /** Which tiers an adult allows (session 19); left out, all are on. */
  readonly route?: {
    readonly cloud?: boolean;
    /** Experimental: an adult's games may be made on the home PC. Never a kid's. */
    readonly homeBuilds?: boolean;
  };
  /** An adult allowed kids' drawings to be sent to the provider. Anything but true is no. */
  readonly kidDrawings?: boolean;
  /**
   * Kid mode: the active child's content levels and an age band (never a name), fresh with every
   * message. Missing or damaged means Strict.
   */
  readonly kidLevels?: { readonly levels: Record<string, number>; readonly band: string };
}

export type AiRequest =
  | { readonly op: "plan"; readonly request: string }
  | { readonly op: "build"; readonly plan: unknown }
  | { readonly op: "refine"; readonly recipe: unknown; readonly request: string }
  /** Is the service there, and can it reach the network at all? */
  | { readonly op: "status" };

export type AiResponse =
  | { readonly ok: true; readonly result: unknown }
  | {
      readonly ok: false;
      /** An `AiError` kind, or absent for anything unexpected. */
      readonly kind?: string;
      readonly message: string;
      readonly cost?: Cost;
    };

export interface AiStatus {
  readonly online: boolean;
}

/**
 * One message to the service and whatever came back (the client checks it). The transport adds
 * nothing: on a socket the service knows the caller from the socket; a parent process that is
 * trusted to say the mode and hand over keys puts them in `extra`.
 */
export type AiSend = (message: Record<string, unknown>) => Promise<unknown>;
