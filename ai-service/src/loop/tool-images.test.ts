/** Pictures a tool makes reach the model in every runner (session 15). */
import { describe, expect, it } from "vitest";
import { claudeProvider } from "../providers/claude.ts";
import { openAiCompatibleProvider } from "../providers/openai-compatible.ts";
import type { ChatRequest } from "../providers/types.ts";
import { call, reply, scriptedProvider } from "../testing/scripted.ts";
import type { ToolDef } from "../types.ts";
import { agentSdkRunner } from "./agent-sdk-runner.ts";
import { messagesRunner } from "./messages-runner.ts";

const paint: ToolDef = {
  name: "paint",
  description: "",
  input: {},
  run: () => ({ content: "Picture 1.", images: ["AAAA"] }),
};
const request = {
  system: { stable: "S", extra: "E" },
  prompt: "draw",
  tools: [paint],
  budget: { maxUsd: 1, maxSeconds: 60, maxTurns: 4 },
};
const shown: ChatRequest = {
  system: { stable: "S", extra: "E" },
  messages: [
    { role: "user", text: "draw" },
    { role: "assistant", text: "", toolCalls: [{ id: "1", name: "paint", input: {} }] } as never,
    {
      role: "tool",
      results: [{ id: "1", content: "Picture 1.", isError: false, images: ["AAAA"] }],
    },
  ],
  tools: [],
};

describe("pictures from a tool", () => {
  it("the messages runner hands them to the provider", async () => {
    const provider = scriptedProvider([
      reply([call("paint", {})]),
      (req) => {
        const last = req.messages.at(-1);
        expect(last?.role === "tool" && last.results[0]?.images).toEqual(["AAAA"]);
        return reply([], "done");
      },
    ]);
    await messagesRunner(provider).run(request);
    expect(provider.requests).toHaveLength(2);
  });

  it("the Agent SDK runner answers with an image block", async () => {
    type Handler = (a: unknown, b: unknown) => Promise<{ content: unknown[] }>;
    let handler: Handler | undefined;
    let got: unknown[] = [];
    await agentSdkRunner({
      createServer: ((c: { tools: { handler: Handler }[] }) => {
        handler = c.tools[0]!.handler;
        return {};
      }) as never,
      query: (() =>
        (async function* () {
          got = (await handler!({}, {})).content;
          yield { type: "result", subtype: "success", total_cost_usd: 0, num_turns: 1, usage: {} };
        })()) as never,
    }).run(request);
    expect(got).toEqual([
      { type: "text", text: "Picture 1." },
      { type: "image", data: "AAAA", mimeType: "image/png" },
    ]);
  });

  it("Claude gets them in the tool result, OpenAI-compatible providers as the next message", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON
    const seen: any[] = [];
    const stream = (p: unknown) => (
      seen.push(p),
      {
        finalMessage: async () => ({
          content: [],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
      }
    );
    await claudeProvider({ apiKey: "x", client: { beta: { messages: { stream } } } as never }).chat(
      shown,
    );
    expect(JSON.stringify(seen[0].messages.at(-1))).toContain(
      '"source":{"type":"base64","media_type":"image/png","data":"AAAA"}',
    );
    const create = async (p: unknown) => (
      seen.push(p),
      { choices: [{ finish_reason: "stop", message: { content: "ok" } }], usage: {} }
    );
    await openAiCompatibleProvider({
      id: "openai",
      apiKey: "x",
      model: "m",
      client: { chat: { completions: { create } } } as never,
    }).chat(shown);
    expect(seen[1].messages.at(-2)).toMatchObject({ role: "tool", content: "Picture 1." });
    expect(seen[1].messages.at(-1).content[0]).toEqual({
      type: "image_url",
      image_url: { url: "data:image/png;base64,AAAA" },
    });
  });
});
