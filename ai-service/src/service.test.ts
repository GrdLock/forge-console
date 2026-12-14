import { describe, expect, it } from "vitest";
import { envKeys } from "./keys.ts";
import { messagesRunner } from "./loop/messages-runner.ts";
import type { Runner } from "./loop/runner.ts";
import type { ProviderChoice } from "./providers/index.ts";
import { ProviderDownError } from "./providers/types.ts";
import { createAiService } from "./service.ts";
import { call, catSample, reply, scriptedProvider } from "./testing/scripted.ts";
import { AiError } from "./types.ts";

const keys = envKeys({});

function serviceWith(runners: Partial<Record<ProviderChoice["id"], () => Runner>>) {
  const used: string[] = [];
  const service = createAiService({
    main: { id: "claude" },
    fallback: { id: "openai" },
    keys,
    createRunner: (choice) => {
      used.push(choice.id);
      const make = runners[choice.id];
      if (!make) throw new ProviderDownError(`${choice.id} is not set up`);
      return make();
    },
  });
  return { service, used };
}

const plan = {
  template: "platformer-3d",
  title: "Cat Cloud Jump",
  summary: "A cat hops on clouds. Want that?",
};

describe("AI service", () => {
  it("plans with propose_plan", async () => {
    const provider = scriptedProvider([reply([call("propose_plan", plan)])]);
    const { service } = serviceWith({ claude: () => messagesRunner(provider) });
    const result = await service.plan("Make a cat platformer", "kid");
    // the provider gave no style and the request suggests none: custom (session 13d)
    expect(result.result).toEqual({ ...plan, style: "custom" });
    expect(result.filter.allowed).toBe(true);
    expect(result.provider).toBe("scripted:claude-opus-5-5");
    expect(provider.requests[0]?.system.extra).toMatch(/kid mode/);
  });

  it("builds a checked recipe, starting from the template", async () => {
    const provider = scriptedProvider([reply([call("submit_recipe", { recipe: catSample() })])]);
    const { service } = serviceWith({ claude: () => messagesRunner(provider) });
    const result = await service.build(plan, "adult");
    expect(result.result.meta.title).toBe("Cat Cloud Jump");
    const first = provider.requests[0]?.messages[0];
    expect(first?.role === "user" && first.text).toMatch(/Start from the "platformer-3d" template/);
    expect(provider.requests[0]?.system.extra).toMatch(/for an adult/);
  });

  it("refines with JSON Patch", async () => {
    const provider = scriptedProvider([
      reply([
        call("patch_recipe", {
          ops: [{ op: "replace", path: "/player/controller/jumpHeight", value: 4 }],
        }),
      ]),
      (req) => {
        const last = req.messages.at(-1);
        expect(last?.role === "tool" && last.results[0]?.isError).toBe(false);
        const patched = catSample();
        patched.player.controller.jumpHeight = 4;
        return reply([call("submit_recipe", { recipe: patched })]);
      },
    ]);
    const { service } = serviceWith({ claude: () => messagesRunner(provider) });
    const start = catSample();
    const result = await service.refine(start as never, "make the jump higher", "kid");
    expect(result.result.recipe.player.controller).toMatchObject({ jumpHeight: 4 });
    expect(start.player.controller.jumpHeight).toBe(2.5);
  });

  it("blocks an unsuitable request in kid mode before any provider is called", async () => {
    const { service, used } = serviceWith({});
    await expect(service.plan("a game where you shoot people", "kid")).rejects.toMatchObject({
      kind: "blocked",
    });
    expect(used).toEqual([]);
  });

  it("an unknown mode is kid mode", async () => {
    const { service } = serviceWith({});
    await expect(service.plan("a game with guns", "grown-up" as never)).rejects.toMatchObject({
      kind: "blocked",
    });
  });

  it("moves to the fallback when the main provider is down", async () => {
    const down = scriptedProvider([new ProviderDownError("Claude is not available: 529")]);
    const ok = scriptedProvider([reply([call("propose_plan", plan)])], "gpt-test");
    const { service, used } = serviceWith({
      claude: () => messagesRunner(down),
      openai: () => messagesRunner(ok),
    });
    const result = await service.plan("Make a cat platformer", "kid");
    expect(used).toEqual(["claude", "openai"]);
    expect(result.provider).toBe("scripted:gpt-test");
  });

  it("reports provider-down when every provider is down", async () => {
    const { service } = serviceWith({});
    const error = await service.plan("Make a cat platformer", "kid").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiError);
    expect(error).toMatchObject({ kind: "provider-down" });
    expect((error as Error).message).toMatch(/claude is not set up; openai is not set up/);
  });

  it("does not fall back on a bad recipe: that is invalid-after-retries", async () => {
    const provider = scriptedProvider([
      reply([call("submit_recipe", { recipe: { formatVersion: 1 } })]),
      reply([], "I can't"),
    ]);
    const { service, used } = serviceWith({ claude: () => messagesRunner(provider) });
    await expect(service.build(plan, "kid")).rejects.toMatchObject({
      kind: "invalid-after-retries",
    });
    expect(used).toEqual(["claude"]);
  });

  it("kid text the filter stops comes back as blocked", async () => {
    const recipe = catSample();
    recipe.meta.title = "Blood Cats";
    const provider = scriptedProvider([reply([call("submit_recipe", { recipe })]), reply([])]);
    const { service } = serviceWith({ claude: () => messagesRunner(provider) });
    await expect(service.build(plan, "kid")).rejects.toMatchObject({ kind: "blocked" });
  });

  it("uses smaller budgets in kid mode", async () => {
    const budgets: number[] = [];
    const runner: Runner = {
      label: "spy",
      run: async (req) => {
        budgets.push(req.budget.maxTurns);
        req.tools[0]!.run(plan);
        return {
          end: "done",
          cost: {
            usd: 0,
            inputTokens: 0,
            outputTokens: 0,
            cachedInputTokens: 0,
            turns: 1,
            seconds: 0,
          },
          log: [],
        };
      },
    };
    const { service } = serviceWith({ claude: () => runner });
    await service.plan("cats", "kid");
    await service.plan("cats", "adult");
    expect(budgets[0]).toBeLessThan(budgets[1]!);
  });
});
