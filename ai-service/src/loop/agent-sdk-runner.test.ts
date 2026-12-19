/** The Claude subscription runner, with the Agent SDK replaced by a fake. */
import { describe, expect, it } from "vitest";
import { buildTools, newToolState } from "../tools.ts";
import { catSample } from "../testing/scripted.ts";
import { ProviderDownError } from "../providers/types.ts";
import { agentSdkRunner, seenPlus } from "./agent-sdk-runner.ts";
import { NO_COST } from "../types.ts";

const BUDGET = { maxUsd: 1, maxSeconds: 60, maxTurns: 6 };

type Handler = (
  args: unknown,
  extra: unknown,
) => Promise<{ content: { text: string }[]; isError?: boolean }>;

function fakeSdk(script: (tools: Map<string, Handler>) => Promise<unknown[]>) {
  let tools = new Map<string, Handler>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON edited freely
  let seenOptions: any;
  return {
    get options() {
      return seenOptions;
    },
    createServer: ((config: { tools: { name: string; handler: Handler }[] }) => {
      tools = new Map(config.tools.map((t) => [t.name, t.handler]));
      return { type: "sdk", name: "forge" };
    }) as never,
    query: ((params: { options: unknown }) => {
      seenOptions = params.options;
      return (async function* () {
        for (const m of await script(tools)) yield m;
      })();
    }) as never,
  };
}

const result = (subtype: string, extra: object = {}) => ({
  type: "result",
  subtype,
  total_cost_usd: 0.12,
  num_turns: 3,
  // The main loop's last turn only; modelUsage is what counts.
  usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 1 },
  modelUsage: {
    main: {
      inputTokens: 60,
      outputTokens: 40,
      cacheReadInputTokens: 800,
      cacheCreationInputTokens: 0,
    },
    side: {
      inputTokens: 40,
      outputTokens: 10,
      cacheReadInputTokens: 100,
      cacheCreationInputTokens: 0,
    },
  },
  ...extra,
});

describe("Agent SDK runner (Claude subscription)", () => {
  it("serves our tools only, with built-ins, settings and saved sessions off", async () => {
    const state = newToolState();
    const sdk = fakeSdk(async (tools) => {
      const bad = await tools.get("submit_recipe")!({ recipe: { formatVersion: 1 } }, {});
      expect(bad.isError).toBe(true);
      const ok = await tools.get("submit_recipe")!({ recipe: catSample() }, {});
      expect(ok.content[0]?.text).toMatch(/^Accepted/);
      return [result("success")];
    });
    const runner = agentSdkRunner({ query: sdk.query, createServer: sdk.createServer });
    const res = await runner.run({
      system: { stable: "S", extra: "K" },
      prompt: "make it",
      tools: buildTools(state, "kid"),
      budget: BUDGET,
    });
    expect(res.end).toBe("done");
    expect(res.log).toEqual(["submit_recipe: failed", "submit_recipe: done"]);
    expect(res.cost).toMatchObject({
      usd: 0.12,
      turns: 3,
      inputTokens: 1000,
      cachedInputTokens: 900,
    });
    expect(state.accepted?.meta.title).toBe("Cat Cloud Jump");

    const o = sdk.options;
    expect(o.tools).toEqual([]);
    expect(o.allowedTools).toEqual([
      "mcp__forge__get_template",
      "mcp__forge__check_recipe",
      "mcp__forge__submit_recipe",
    ]);
    expect(o.settingSources).toEqual([]);
    expect(o.strictMcpConfig).toBe(true);
    expect(o.skills).toEqual([]);
    expect(o.persistSession).toBe(false);
    expect(o.permissionMode).toBe("dontAsk");
    expect(o.maxTurns).toBe(6);
    expect(o.maxBudgetUsd).toBe(1);
    expect(o.systemPrompt).toBe("S\n\nK");
    expect(o.env.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("runs no tool after one that ended the task, as the API runner stops there", async () => {
    const state = newToolState();
    const sdk = fakeSdk(async (tools) => {
      const ok = await tools.get("submit_recipe")!({ recipe: catSample() }, {});
      expect(ok.content[0]?.text).toMatch(/^Accepted/);
      const after = await tools.get("check_recipe")!({ recipe: catSample() }, {});
      expect(after).toMatchObject({ isError: true });
      expect(after.content[0]?.text).toMatch(/This task is over/);
      return [result("success")];
    });
    const res = await agentSdkRunner({ query: sdk.query, createServer: sdk.createServer }).run({
      system: { stable: "S", extra: "K" },
      prompt: "make it",
      tools: buildTools(state, "kid"),
      budget: BUDGET,
    });
    expect(res.end).toBe("done");
    expect(res.log).toEqual(["submit_recipe: done"]);
  });

  it("reports budget limits", async () => {
    const sdk = fakeSdk(async () => [result("error_max_budget_usd")]);
    const res = await agentSdkRunner({ query: sdk.query, createServer: sdk.createServer }).run({
      system: { stable: "S", extra: "K" },
      prompt: "x",
      tools: buildTools(newToolState(), "kid"),
      budget: BUDGET,
    });
    expect(res).toMatchObject({ end: "over-budget", detail: "spent the $1 budget" });
  });

  it("the SDK throwing after a max-turns result is the step's budget, with its cost kept", async () => {
    const sdk = fakeSdk(async () => []);
    const query = (() =>
      (async function* () {
        yield result("error_max_turns");
        throw new Error(
          "Claude Code returned an error result: Reached maximum number of turns (6)",
        );
      })()) as never;
    const res = await agentSdkRunner({ query, createServer: sdk.createServer }).run({
      system: { stable: "S", extra: "K" },
      prompt: "x",
      tools: buildTools(newToolState(), "kid"),
      budget: BUDGET,
    });
    expect(res).toMatchObject({ end: "over-budget", detail: "used all 6 turns" });
    expect(res.cost.usd).toBe(0.12);
  });

  it("a failing SDK (not signed in) is provider-down", async () => {
    const sdk = fakeSdk(async () => {
      throw new Error("Not logged in");
    });
    await expect(
      agentSdkRunner({ query: sdk.query, createServer: sdk.createServer }).run({
        system: { stable: "S", extra: "K" },
        prompt: "x",
        tools: buildTools(newToolState(), "kid"),
        budget: BUDGET,
      }),
    ).rejects.toBeInstanceOf(ProviderDownError);
  });

  it("sends pictures as one streamed user message, before the text", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures: loose JSON
    let prompt: any;
    const query = ((params: { prompt: unknown }) => {
      prompt = params.prompt;
      return (async function* () {
        yield result("success");
      })();
    }) as never;
    const sdk = fakeSdk(async () => []);
    await agentSdkRunner({ query, createServer: sdk.createServer }).run({
      system: { stable: "S", extra: "E" },
      prompt: "look at these",
      images: ["AAAA"],
      tools: [],
      budget: BUDGET,
    });
    const messages = [];
    for await (const m of prompt) messages.push(m);
    expect(messages).toHaveLength(1);
    expect(messages[0].message.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
      { type: "text", text: "look at these" },
    ]);
  });
});

describe("usage counted as the run goes", () => {
  it("prices each reply once, so a run stopped by the clock still reports its cost", () => {
    const usage = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 10000 };
    let seen = { cost: NO_COST, ids: new Set<string>() };
    seen = seenPlus(seen, { id: "m1", model: "claude-sonnet-5-5", usage });
    seen = seenPlus(seen, { id: "m1", model: "claude-sonnet-5-5", usage }); // same reply, next block
    seen = seenPlus(seen, { id: "m2", model: "claude-sonnet-5-5", usage });
    expect(seen.cost.turns).toBe(2);
    expect(seen.cost.outputTokens).toBe(1000);
    expect(seen.cost.cachedInputTokens).toBe(20000);
    expect(seen.cost.usd).toBeCloseTo(2 * ((1000 * 2 + 500 * 10 + 10000 * 0.1) / 1e6));
  });
});
