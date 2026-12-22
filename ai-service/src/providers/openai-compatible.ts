/**
 * One adapter for every provider with an OpenAI-style chat completions API and function
 * calling: OpenAI itself, xAI (Grok) and Ollama on a home PC. Only the base URL, key and
 * model differ.
 */
import OpenAI from "openai";
import type { ChatMessage, ChatRequest, ChatResponse, Provider, StopReason } from "./types.ts";
import { ProviderDownError, scrubSecrets } from "./types.ts";
import { INVALID_JSON, lenientJson } from "./lenient-json.ts";

export interface OpenAiCompatibleOptions {
  readonly id: "openai" | "xai" | "ollama" | "home-pc";
  readonly apiKey: string;
  readonly model: string;
  readonly baseURL?: string;
  /** For tests: a client stand-in. */
  readonly client?: Pick<OpenAI, "chat">;
  /** The model's context in tokens, when it is small enough to keep track of (a local model). */
  readonly context?: number;
}

/** The longest reply a local model may write in one turn, thinking included (a big level is about 3k). */
export const LOCAL_MAX_OUTPUT = 8192;

export const XAI_BASE_URL = "https://api.x.ai/v1";
export const ollamaBaseUrl = (host: string): string => `${host.replace(/\/+$/, "")}/v1`;

type Param = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export function toParams(
  system: string,
  messages: readonly ChatMessage[],
  /** Ollama refuses an assistant turn whose content is null ("invalid message content type"). */
  local = false,
): Param[] {
  const out: Param[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user")
      out.push({
        role: "user",
        content: m.images?.length
          ? [
              ...m.images.map((data) => ({
                type: "image_url" as const,
                image_url: { url: `data:image/png;base64,${data}` },
              })),
              { type: "text" as const, text: m.text },
            ]
          : m.text,
      });
    else if (m.role === "assistant")
      out.push({
        role: "assistant",
        content: m.text || (local ? "" : null),
        ...(m.toolCalls.length
          ? {
              tool_calls: m.toolCalls.map((c) => ({
                id: c.id,
                type: "function" as const,
                function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) },
              })),
            }
          : {}),
      });
    else {
      for (const r of m.results)
        out.push({
          role: "tool",
          tool_call_id: r.id,
          content: r.isError ? `ERROR: ${r.content}` : r.content,
        });
      // a tool's answer is text only here, so its pictures follow as a message
      const images = m.results.flatMap((r) => r.images ?? []);
      if (images.length)
        out.push({
          role: "user",
          content: [
            ...images.map((data) => ({
              type: "image_url" as const,
              image_url: { url: `data:image/png;base64,${data}` },
            })),
            { type: "text" as const, text: "The pictures the tool made." },
          ],
        });
    }
  }
  return out;
}

function mapError(id: string, e: unknown): unknown {
  if (e instanceof OpenAI.APIConnectionError)
    return new ProviderDownError(`${id} is not reachable: ${scrubSecrets(e.message)}`);
  if (e instanceof OpenAI.APIError) {
    const status = e.status ?? 0;
    if (status === 401 || status === 403 || status === 429 || status >= 500)
      return new ProviderDownError(
        `${id} is not available (${status}): ${scrubSecrets(e.message)}`,
      );
  }
  return e;
}

/** How many times a local model is asked again when its tool call can't be read. */
const LOCAL_BAD_REPLY_TRIES = 3;

/** Ollama's 500 for a tool call it could not parse, or a reply it cut off for repeating (not an outage). */
function unreadableToolCall(e: unknown): boolean {
  return (
    e instanceof OpenAI.APIError &&
    e.status === 500 &&
    /XML syntax error|tool call|parse|unexpected end of JSON|invalid character|repeat limit|prediction aborted/i.test(
      e.message,
    )
  );
}

const STOPS: Readonly<Record<string, StopReason>> = {
  tool_calls: "tool",
  length: "max_tokens",
  content_filter: "refusal",
};

export function openAiCompatibleProvider(options: OpenAiCompatibleOptions): Provider {
  const client =
    options.client ??
    new OpenAI({
      apiKey: options.apiKey,
      ...(options.baseURL ? { baseURL: options.baseURL } : {}),
    });
  return {
    id: options.id,
    model: options.model,
    // what a request may hold: the context less the longest reply and a margin for the template
    ...(options.context ? { contextTokens: options.context - LOCAL_MAX_OUTPUT - 1024 } : {}),
    async chat(req: ChatRequest): Promise<ChatResponse> {
      const local = options.id === "ollama" || options.id === "home-pc";
      const ask = () =>
        client.chat.completions.create(
          {
            model: options.model,
            messages: toParams(`${req.system.stable}\n\n${req.system.extra}`, req.messages, local),
            tools: req.tools.map((t) => ({
              type: "function" as const,
              function: { name: t.name, description: t.description, parameters: t.inputSchema },
            })),
            tool_choice: "auto",
            // a local model left to itself can repeat until its whole context is full (tens of
            // minutes on a home PC); a cut reply is sent back with "continue with the tools"
            ...(options.id === "ollama" || options.id === "home-pc"
              ? { max_tokens: LOCAL_MAX_OUTPUT }
              : {}),
            // Ollama (and the home PC's helper in front of it) turns a thinking model's thinking
            // off with "none"; a small local model can spend a minute thinking before each call
            ...(req.think === false && (options.id === "ollama" || options.id === "home-pc")
              ? { reasoning_effort: "none" as OpenAI.ReasoningEffort }
              : {}),
          },
          req.signal ? { signal: req.signal } : {},
        );
      let completion: OpenAI.Chat.Completions.ChatCompletion | undefined;
      for (let attempt = 1; !completion; attempt++) {
        try {
          completion = await ask();
        } catch (e) {
          // Ollama answers 500 when it can't read the tool call the model wrote (a small model's
          // XML slips); the model was not down, its reply was bad, and a new reply usually reads
          if (local && unreadableToolCall(e)) {
            if (attempt < LOCAL_BAD_REPLY_TRIES) continue;
            // still unreadable: the loop answers a cut-off reply with "use the tools to continue"
            return {
              text: "",
              toolCalls: [],
              stop: "max_tokens",
              usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
            };
          }
          throw mapError(options.id, e);
        }
      }
      const choice = completion.choices[0];
      const msg = choice?.message;
      const toolCalls = (msg?.tool_calls ?? []).flatMap((c) => {
        if (c.type !== "function") return [];
        const read = lenientJson(c.function.arguments);
        const input = read.ok ? read.value : { [INVALID_JSON]: c.function.arguments };
        return [{ id: c.id, name: c.function.name, input }];
      });
      const u = completion.usage;
      const cached = u?.prompt_tokens_details?.cached_tokens ?? 0;
      const stop = STOPS[choice?.finish_reason ?? ""] ?? (toolCalls.length ? "tool" : "end");
      return {
        text: msg?.content ?? "",
        toolCalls: stop === "max_tokens" ? [] : toolCalls,
        stop,
        usage: {
          inputTokens: (u?.prompt_tokens ?? 0) - cached,
          outputTokens: u?.completion_tokens ?? 0,
          cacheReadTokens: cached,
          cacheWriteTokens: 0,
        },
      };
    },
  };
}
