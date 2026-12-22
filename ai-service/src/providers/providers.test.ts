/** Provider adapters against canned responses: no network. */
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { describe, expect, it } from "vitest";
import { envKeys } from "../keys.ts";
import { claudeProvider } from "./claude.ts";
import { createRunner } from "./index.ts";
import { ollamaBaseUrl, openAiCompatibleProvider } from "./openai-compatible.ts";
import { type ChatRequest, ProviderDownError, scrubSecrets } from "./types.ts";

const request: ChatRequest = {
  system: { stable: "STABLE", extra: "KID" },
  messages: [
    { role: "user", text: "make a game" },
    {
      role: "assistant",
      text: "",
      toolCalls: [{ id: "t1", name: "check_recipe", input: { recipe: {} } }],
    },
    { role: "tool", results: [{ id: "t1", content: "bad", isError: true }] },
  ],
  tools: [{ name: "check_recipe", description: "check", inputSchema: { type: "object" } }],
};

describe("Claude provider", () => {
  function fakeClient(message: unknown, seen: unknown[]) {
    return {
      beta: {
        messages: {
          stream: (params: unknown) => {
            seen.push(params);
            return { finalMessage: async () => message };
          },
        },
      },
    } as never;
  }

  it("caches the stable prompt and tools, and reads tool calls and usage", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON edited freely
    const seen: any[] = [];
    const provider = claudeProvider({
      apiKey: "x",
      client: fakeClient(
        {
          content: [
            { type: "thinking", thinking: "", signature: "s" },
            { type: "tool_use", id: "t2", name: "submit_recipe", input: { recipe: { a: 1 } } },
          ],
          stop_reason: "tool_use",
          usage: {
            input_tokens: 10,
            output_tokens: 20,
            cache_read_input_tokens: 3000,
            cache_creation_input_tokens: 0,
          },
        },
        seen,
      ),
    });
    const res = await provider.chat(request);
    expect(res.toolCalls).toEqual([
      { id: "t2", name: "submit_recipe", input: { recipe: { a: 1 } } },
    ]);
    expect(res.stop).toBe("tool");
    expect(res.usage).toEqual({
      inputTokens: 10,
      outputTokens: 20,
      cacheReadTokens: 3000,
      cacheWriteTokens: 0,
    });
    expect(res.raw).toHaveLength(2); // thinking kept to send back

    const p = seen[0];
    expect(p.model).toBe("claude-opus-5-5");
    expect(p.system[0]).toEqual({
      type: "text",
      text: "STABLE",
      cache_control: { type: "ephemeral" },
    });
    expect(p.system[1]).toEqual({ type: "text", text: "KID" });
    expect(p.tools.at(-1).cache_control).toEqual({ type: "ephemeral" });
    expect(p.thinking).toEqual({ type: "adaptive" });
    expect(p.messages[2].content[0]).toMatchObject({
      type: "tool_result",
      tool_use_id: "t1",
      is_error: true,
    });
  });

  it("never runs tools from a refused or cut-off turn", async () => {
    const provider = claudeProvider({
      apiKey: "x",
      client: fakeClient(
        {
          content: [{ type: "tool_use", id: "t", name: "submit_recipe", input: {} }],
          stop_reason: "refusal",
          usage: { input_tokens: 1, output_tokens: 1 },
        },
        [],
      ),
    });
    const res = await provider.chat(request);
    expect(res).toMatchObject({ stop: "refusal", toolCalls: [] });
  });

  it("maps outages and key problems to ProviderDownError, without the key", async () => {
    const client = {
      beta: {
        messages: {
          stream: () => {
            throw new Anthropic.AuthenticationError(
              401,
              undefined,
              "invalid x-api-key sk-ant-abcdefghijklmnop",
              new Headers(),
            );
          },
        },
      },
    } as never;
    const err = await claudeProvider({ apiKey: "x", client })
      .chat(request)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderDownError);
    expect((err as Error).message).not.toMatch(/abcdefghijklmnop/);
  });
});

describe("OpenAI-compatible provider", () => {
  function fakeClient(completion: unknown, seen: unknown[]) {
    return {
      chat: { completions: { create: async (params: unknown) => (seen.push(params), completion) } },
    } as never;
  }

  it("sends function tools and reads tool calls", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON edited freely
    const seen: any[] = [];
    const provider = openAiCompatibleProvider({
      id: "xai",
      apiKey: "x",
      model: "grok-test",
      client: fakeClient(
        {
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "c1",
                    type: "function",
                    function: { name: "submit_recipe", arguments: '{"recipe":{"a":1}}' },
                  },
                  {
                    id: "c2",
                    type: "function",
                    function: { name: "check_recipe", arguments: "{oops" },
                  },
                ],
              },
            },
          ],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 7,
            prompt_tokens_details: { cached_tokens: 60 },
          },
        },
        seen,
      ),
    });
    const res = await provider.chat(request);
    expect(res.toolCalls).toEqual([
      { id: "c1", name: "submit_recipe", input: { recipe: { a: 1 } } },
      { id: "c2", name: "check_recipe", input: { INVALID_JSON: "{oops" } },
    ]);
    expect(res.usage).toEqual({
      inputTokens: 40,
      outputTokens: 7,
      cacheReadTokens: 60,
      cacheWriteTokens: 0,
    });
    const p = seen[0];
    expect(p.messages[0]).toEqual({ role: "system", content: "STABLE\n\nKID" });
    expect(p.messages[3]).toEqual({ role: "tool", tool_call_id: "t1", content: "ERROR: bad" });
    expect(p.tools[0]).toMatchObject({ type: "function", function: { name: "check_recipe" } });
  });

  it("maps 5xx and connection errors to ProviderDownError", async () => {
    const client = {
      chat: {
        completions: {
          create: async () => {
            throw new OpenAI.APIConnectionError({ message: "connect ECONNREFUSED" });
          },
        },
      },
    } as never;
    const err = await openAiCompatibleProvider({ id: "ollama", apiKey: "o", model: "m", client })
      .chat(request)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderDownError);
  });

  it("builds the Ollama URL", () => {
    expect(ollamaBaseUrl("http://pc:11434/")).toBe("http://pc:11434/v1");
  });
});

describe("provider setup", () => {
  it("a missing key means the provider is down (so the fallback runs)", () => {
    for (const id of ["claude", "openai", "xai", "ollama"] as const)
      expect(() => createRunner({ id }, envKeys({}))).toThrow(ProviderDownError);
  });

  it("builds runners when keys are there", () => {
    const keys = envKeys({
      ANTHROPIC_API_KEY: "a",
      OPENAI_API_KEY: "b",
      XAI_API_KEY: "c",
      OLLAMA_HOST: "http://pc:11434",
    });
    expect(createRunner({ id: "claude" }, keys).label).toBe("claude:claude-opus-5-5");
    expect(createRunner({ id: "xai", model: "grok-x" }, keys).label).toBe("xai:grok-x");
    expect(createRunner({ id: "claude-subscription" }, keys).label).toBe(
      "claude-subscription:default",
    );
  });

  it("scrubs keys and tokens", () => {
    expect(scrubSecrets("key sk-ant-api03-abcdefghijkl and Bearer abc.def")).toBe(
      "key [redacted] and Bearer [redacted]",
    );
  });
});

describe("pictures in a prompt (the look check)", () => {
  const withImage: ChatRequest = {
    system: { stable: "S", extra: "E" },
    messages: [{ role: "user", text: "look", images: ["AAAA"] }],
    tools: [],
  };
  const usage = { input_tokens: 1, output_tokens: 1 };

  it("Claude gets image blocks before the text", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON
    const seen: any[] = [];
    const client = {
      beta: {
        messages: {
          stream: (params: unknown) => {
            seen.push(params);
            return {
              finalMessage: async () => ({ content: [], stop_reason: "end_turn", usage }),
            };
          },
        },
      },
    } as never;
    await claudeProvider({ apiKey: "x", client }).chat(withImage);
    expect(seen[0].messages[0].content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
      { type: "text", text: "look" },
    ]);
  });

  it("OpenAI-compatible providers get image_url parts", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON
    const seen: any[] = [];
    const client = {
      chat: {
        completions: {
          create: async (params: unknown) => (
            seen.push(params),
            {
              choices: [{ finish_reason: "stop", message: { content: "ok" } }],
              usage: { prompt_tokens: 1, completion_tokens: 1 },
            }
          ),
        },
      },
    } as never;
    await openAiCompatibleProvider({ id: "openai", apiKey: "x", model: "m", client }).chat(
      withImage,
    );
    expect(seen[0].messages[1].content).toEqual([
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
      { type: "text", text: "look" },
    ]);
  });
});

describe("thinking off for a local model (session 19)", () => {
  it("asks Ollama and the home PC for no thinking, and never sends the setting to a cloud", async () => {
    const seen: Record<string, unknown>[] = [];
    const client = {
      chat: {
        completions: {
          create: async (params: Record<string, unknown>) => (
            seen.push(params),
            {
              choices: [{ finish_reason: "stop", message: { content: "ok" } }],
              usage: { prompt_tokens: 1, completion_tokens: 1 },
            }
          ),
        },
      },
    } as never;
    const req = {
      system: { stable: "s", extra: "" },
      messages: [{ role: "user" as const, text: "hi" }],
      tools: [],
    };
    for (const id of ["home-pc", "ollama", "openai", "xai"] as const)
      await openAiCompatibleProvider({ id, apiKey: "x", model: "m", client }).chat({
        ...req,
        think: false,
      });
    await openAiCompatibleProvider({ id: "home-pc", apiKey: "x", model: "m", client }).chat(req);
    expect(seen.map((p) => p.max_tokens)).toEqual([8192, 8192, undefined, undefined, 8192]);
    expect(seen.map((p) => p.reasoning_effort)).toEqual([
      "none",
      "none",
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("a local model's unreadable tool call (session 19)", () => {
  const xmlSlip = () =>
    new OpenAI.APIError(
      500,
      { message: "XML syntax error on line 8: element <function> closed by </parameter>" },
      "XML syntax error on line 8: element <function> closed by </parameter>",
      new Headers(),
    );
  const req = { system: { stable: "s", extra: "" }, messages: [], tools: [] };

  it("is asked again, not taken for the home PC being down", async () => {
    let calls = 0;
    const client = {
      chat: {
        completions: {
          create: async () => {
            if (++calls < 3) throw xmlSlip();
            return {
              choices: [{ finish_reason: "stop", message: { content: "ok" } }],
              usage: { prompt_tokens: 1, completion_tokens: 1 },
            };
          },
        },
      },
    } as never;
    const out = await openAiCompatibleProvider({
      id: "home-pc",
      apiKey: "x",
      model: "m",
      client,
    }).chat(req);
    expect(calls).toBe(3);
    expect(out.text).toBe("ok");
  });

  it("still unreadable, comes back as a cut-off reply so the loop asks for the tools again", async () => {
    const client = {
      chat: {
        completions: {
          create: async () => {
            throw xmlSlip();
          },
        },
      },
    } as never;
    const out = await openAiCompatibleProvider({
      id: "home-pc",
      apiKey: "x",
      model: "m",
      client,
    }).chat(req);
    expect(out).toMatchObject({ stop: "max_tokens", toolCalls: [] });
  });

  it("a reply Ollama cut off for repeating is asked again too", async () => {
    let calls = 0;
    const client = {
      chat: {
        completions: {
          create: async () => {
            if (++calls < 2)
              throw new OpenAI.APIError(
                500,
                { message: "prediction aborted, token repeat limit reached" },
                "prediction aborted, token repeat limit reached",
                new Headers(),
              );
            return {
              choices: [{ finish_reason: "stop", message: { content: "ok" } }],
              usage: { prompt_tokens: 1, completion_tokens: 1 },
            };
          },
        },
      },
    } as never;
    const out = await openAiCompatibleProvider({
      id: "home-pc",
      apiKey: "x",
      model: "m",
      client,
    }).chat(req);
    expect(calls).toBe(2);
    expect(out.text).toBe("ok");
  });

  it("from a cloud provider is still an outage", async () => {
    const client = {
      chat: {
        completions: {
          create: async () => {
            throw xmlSlip();
          },
        },
      },
    } as never;
    await expect(
      openAiCompatibleProvider({ id: "openai", apiKey: "x", model: "m", client }).chat(req),
    ).rejects.toBeInstanceOf(ProviderDownError);
  });
});

describe("an empty reply from a local model", () => {
  it("goes back to Ollama with empty text, never null", async () => {
    const { toParams } = await import("./openai-compatible.ts");
    const messages = [
      { role: "user" as const, text: "go" },
      { role: "assistant" as const, text: "", toolCalls: [] },
      { role: "user" as const, text: "use the tools" },
    ];
    expect(toParams("s", messages, true)[2]).toMatchObject({ role: "assistant", content: "" });
    expect(toParams("s", messages)[2]).toMatchObject({ role: "assistant", content: null });
  });
});
