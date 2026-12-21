/**
 * One interface for every chat provider that takes tools (Claude API, OpenAI, xAI, Ollama).
 * Messages are neutral; each provider converts them. An assistant turn keeps the provider's
 * own form in `raw` so it can be sent back unchanged (Claude needs its thinking blocks).
 */
import type { Usage } from "../budget.ts";

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

export interface ToolResult {
  readonly id: string;
  readonly content: string;
  readonly isError: boolean;
  /** PNG pictures as base64, shown with the result. */
  readonly images?: readonly string[];
}

export type ChatMessage =
  | {
      readonly role: "user";
      readonly text: string;
      /** PNG pictures as base64, sent before the text. */
      readonly images?: readonly string[];
    }
  | {
      readonly role: "assistant";
      readonly text: string;
      readonly toolCalls: readonly ToolCall[];
      /** The provider's own message, sent back as is by the same provider. */
      readonly raw?: unknown;
    }
  | { readonly role: "tool"; readonly results: readonly ToolResult[] };

export interface ChatTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface ChatRequest {
  /** Instructions. `stable` is the same on every request (cacheable); `extra` follows it. */
  readonly system: { readonly stable: string; readonly extra: string };
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly ChatTool[];
  readonly signal?: AbortSignal;
  /** false: answer without thinking first, where the provider can be told (session 19). */
  readonly think?: boolean;
}

export type StopReason = "tool" | "end" | "max_tokens" | "refusal";

export interface ChatResponse {
  readonly text: string;
  readonly toolCalls: readonly ToolCall[];
  readonly usage: Usage;
  readonly stop: StopReason;
  readonly raw?: unknown;
}

export interface Provider {
  /** e.g. "claude", "openai", "xai", "ollama". */
  readonly id: string;
  readonly model: string;
  /** How many tokens a request may hold (a local model's small context); none: no limit kept. */
  readonly contextTokens?: number;
  chat(request: ChatRequest): Promise<ChatResponse>;
}

/**
 * The provider can't be used right now (network, outage, bad or missing key, rate limit).
 * The service moves to the fallback provider on this, never on a bad recipe.
 */
export class ProviderDownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderDownError";
  }
}

/** Remove anything that looks like a key or token from text before it is shown or logged. */
export const scrubSecrets = (text: string): string =>
  text
    .replace(/\b(sk|xai|key|tok|pk)[-_][A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]");
