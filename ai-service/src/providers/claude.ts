/**
 * Claude with an API key, through the official SDK. Our loop drives it (messages runner).
 * The stable instructions and the tool list are cached; thinking blocks are sent back
 * unchanged; a model refusal can fall back server-side to another Claude model.
 */
import Anthropic from "@anthropic-ai/sdk";
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  Provider,
  StopReason,
  ToolCall,
} from "./types.ts";
import { ProviderDownError, scrubSecrets } from "./types.ts";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

export interface ClaudeOptions {
  readonly apiKey: string;
  readonly model?: string;
  /** Thinking depth and spend. */
  readonly effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** For tests: a client stand-in. */
  readonly client?: Pick<Anthropic, "beta">;
}

type Beta = Anthropic.Beta.BetaMessageParam;
type BetaContent = Anthropic.Beta.BetaContentBlockParam;

function toParams(messages: readonly ChatMessage[]): Beta[] {
  return messages.map((m): Beta => {
    switch (m.role) {
      case "user":
        if (!m.images?.length) return { role: "user", content: m.text };
        return {
          role: "user",
          content: [
            ...m.images.map((data) => ({
              type: "image" as const,
              source: { type: "base64" as const, media_type: "image/png" as const, data },
            })),
            { type: "text" as const, text: m.text },
          ],
        };
      case "assistant":
        if (m.raw !== undefined) return { role: "assistant", content: m.raw as BetaContent[] };
        return {
          role: "assistant",
          content: [
            ...(m.text ? [{ type: "text" as const, text: m.text }] : []),
            ...m.toolCalls.map((c) => ({
              type: "tool_use" as const,
              id: c.id,
              name: c.name,
              input: c.input,
            })),
          ],
        };
      case "tool":
        return {
          role: "user",
          content: m.results.map((r) => ({
            type: "tool_result" as const,
            tool_use_id: r.id,
            content: r.images?.length
              ? [
                  { type: "text" as const, text: r.content },
                  ...r.images.map((data) => ({
                    type: "image" as const,
                    source: { type: "base64" as const, media_type: "image/png" as const, data },
                  })),
                ]
              : r.content,
            is_error: r.isError,
          })),
        };
    }
  });
}

const STOPS: Readonly<Record<string, StopReason>> = {
  tool_use: "tool",
  max_tokens: "max_tokens",
  refusal: "refusal",
};

/** Network trouble, outages, rate limits and key problems mean "try the fallback provider". */
function mapError(e: unknown): unknown {
  if (
    e instanceof Anthropic.APIConnectionError ||
    e instanceof Anthropic.AuthenticationError ||
    e instanceof Anthropic.PermissionDeniedError ||
    e instanceof Anthropic.RateLimitError ||
    e instanceof Anthropic.InternalServerError
  ) {
    return new ProviderDownError(`Claude is not available: ${scrubSecrets(e.message)}`);
  }
  if (e instanceof Anthropic.APIError && (e.status ?? 0) >= 500) {
    return new ProviderDownError(`Claude is not available: ${scrubSecrets(e.message)}`);
  }
  return e;
}

export function claudeProvider(options: ClaudeOptions): Provider {
  const model = options.model ?? DEFAULT_CLAUDE_MODEL;
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey });
  return {
    id: "claude",
    model,
    async chat(req: ChatRequest): Promise<ChatResponse> {
      const tools = req.tools.map((t, i) => ({
        name: t.name,
        description: t.description,
        input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
        eager_input_streaming: true,
        // One breakpoint after the last tool caches the whole (fixed) tool list.
        ...(i === req.tools.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
      }));
      const params = {
        model,
        max_tokens: 64000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default" as const,
        thinking: { type: "adaptive" as const },
        output_config: { effort: options.effort ?? "medium" },
        system: [
          {
            type: "text" as const,
            text: req.system.stable,
            cache_control: { type: "ephemeral" as const },
          },
          { type: "text" as const, text: req.system.extra },
        ],
        tools,
        messages: toParams(req.messages),
      };

      let message: Anthropic.Beta.BetaMessage | undefined;
      for (let attempt = 0; !message; attempt++) {
        try {
          const stream = client.beta.messages.stream(
            params as unknown as Anthropic.Beta.MessageCreateParamsStreaming,
            req.signal ? { signal: req.signal } : {},
          );
          message = await stream.finalMessage();
        } catch (e) {
          // A tool input that streamed as broken JSON: ask again (twice at most).
          if (!(e instanceof Anthropic.APIError) && e instanceof SyntaxError && attempt < 2)
            continue;
          throw mapError(e);
        }
      }

      const toolCalls: ToolCall[] = [];
      let text = "";
      for (const block of message.content) {
        if (block.type === "text") text += block.text;
        else if (block.type === "tool_use")
          toolCalls.push({ id: block.id, name: block.name, input: block.input });
      }
      const stop = STOPS[message.stop_reason ?? ""] ?? "end";
      const u = message.usage;
      return {
        text,
        // A refusal or a cut-off can leave a half-written tool call: never run those.
        toolCalls: stop === "refusal" || stop === "max_tokens" ? [] : toolCalls,
        stop,
        raw: message.content,
        usage: {
          inputTokens: u.input_tokens,
          outputTokens: u.output_tokens,
          cacheReadTokens: u.cache_read_input_tokens ?? 0,
          cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
        },
      };
    },
  };
}
