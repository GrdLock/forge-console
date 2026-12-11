/** Test helpers: a provider that replays scripted replies, and starter recipes. */
import { SAMPLES, TEMPLATES } from "@forge/game-kit";
import type { ChatRequest, ChatResponse, Provider, ToolCall } from "../providers/types.ts";

export const USAGE = {
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

export const call = (name: string, input: unknown, id = `call-${name}`): ToolCall => ({
  id,
  name,
  input,
});

export const reply = (toolCalls: ToolCall[], text = ""): ChatResponse => ({
  text,
  toolCalls,
  usage: USAGE,
  stop: toolCalls.length ? "tool" : "end",
});

/** Replays replies in order; each may depend on the request (e.g. the last tool result). */
export function scriptedProvider(
  replies: (ChatResponse | ((req: ChatRequest) => ChatResponse) | Error)[],
  model = "claude-opus-5-5",
): Provider & { requests: ChatRequest[] } {
  const requests: ChatRequest[] = [];
  return {
    id: "scripted",
    model,
    requests,
    async chat(req) {
      requests.push(
        structuredClone({ system: req.system, messages: req.messages, tools: req.tools }),
      );
      const next = replies.shift();
      if (!next) throw new Error("script ran out");
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next(req) : next;
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON edited freely
type Json = Record<string, any>;

export const catSample = () => structuredClone(SAMPLES["cat-cloud-jump"]) as Json;
export const platformer = () => structuredClone(TEMPLATES["platformer-3d"]) as Json;
