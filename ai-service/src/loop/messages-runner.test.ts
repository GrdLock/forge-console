import { describe, expect, it } from "vitest";
import { buildTools, newToolState } from "../tools.ts";
import { call, catSample, reply, scriptedProvider } from "../testing/scripted.ts";
import { messagesRunner } from "./messages-runner.ts";

const BUDGET = { maxUsd: 1, maxSeconds: 60, maxTurns: 6 };
const SYSTEM = { stable: "stable", extra: "kid" };

describe("messages runner", () => {
  it("fixes a validation error and stops when the recipe is accepted", async () => {
    const broken = { ...catSample(), player: { ...catSample().player, health: 99 } };
    const provider = scriptedProvider([
      reply([call("submit_recipe", { recipe: broken })]),
      (req) => {
        const last = req.messages.at(-1);
        expect(last?.role === "tool" && last.results[0]?.isError).toBe(true);
        expect(last?.role === "tool" && last.results[0]?.content).toMatch(/player.health/);
        return reply([call("submit_recipe", { recipe: catSample() })]);
      },
    ]);
    const state = newToolState();
    const result = await messagesRunner(provider).run({
      system: SYSTEM,
      prompt: "make it",
      tools: buildTools(state, "kid"),
      budget: BUDGET,
    });
    expect(result.end).toBe("done");
    expect(result.log).toEqual(["submit_recipe: failed", "submit_recipe: done"]);
    expect(state.accepted?.meta.title).toBe("Cat Cloud Jump");
    expect(state.failedSubmits).toBe(1);
    expect(result.cost.turns).toBe(2);
    // 2 turns × (1000 in × $4 + 500 out × $20) per million
    expect(result.cost.usd).toBeCloseTo(0.028);
    expect(provider.requests[0]?.tools.map((t) => t.name)).toEqual([
      "get_template",
      "check_recipe",
      "submit_recipe",
    ]);
  });

  it("bad tool arguments come back as an error, not a crash", async () => {
    const provider = scriptedProvider([
      reply([call("submit_recipe", { recipe: "not an object" }), call("no_such_tool", {})]),
      (req) => {
        const last = req.messages.at(-1);
        if (last?.role !== "tool") throw new Error("expected tool results");
        expect(last.results.map((r) => r.isError)).toEqual([true, true]);
        return reply([], "giving up");
      },
    ]);
    const result = await messagesRunner(provider).run({
      system: SYSTEM,
      prompt: "x",
      tools: buildTools(newToolState(), "kid"),
      budget: BUDGET,
    });
    expect(result.end).toBe("stopped");
  });

  it("stops at the turn budget", async () => {
    const provider = scriptedProvider(
      Array.from({ length: 10 }, () => reply([call("get_template", { name: "platformer-3d" })])),
    );
    const result = await messagesRunner(provider).run({
      system: SYSTEM,
      prompt: "x",
      tools: buildTools(newToolState(), "kid"),
      budget: { ...BUDGET, maxTurns: 3 },
    });
    expect(result).toMatchObject({ end: "over-budget", detail: "used all 3 turns" });
    expect(result.cost.turns).toBe(3);
  });

  it("stops at the money budget", async () => {
    const provider = scriptedProvider(
      Array.from({ length: 10 }, () => reply([call("get_template", { name: "platformer-3d" })])),
    );
    const result = await messagesRunner(provider).run({
      system: SYSTEM,
      prompt: "x",
      tools: buildTools(newToolState(), "kid"),
      budget: { ...BUDGET, maxUsd: 0.03 },
    });
    expect(result.end).toBe("over-budget");
    expect(result.cost.turns).toBe(3);
  });

  it("stops at the time budget", async () => {
    let t = 0;
    const provider = scriptedProvider(
      Array.from({ length: 10 }, () => () => {
        t += 40_000;
        return reply([call("get_template", { name: "platformer-3d" })]);
      }),
    );
    const result = await messagesRunner(provider, { now: () => t }).run({
      system: SYSTEM,
      prompt: "x",
      tools: buildTools(newToolState(), "kid"),
      budget: BUDGET,
    });
    expect(result).toMatchObject({ end: "over-budget", detail: "ran for 60 seconds" });
  });

  it("a refusal ends the run without running its tools", async () => {
    const provider = scriptedProvider([
      {
        ...reply([call("submit_recipe", { recipe: catSample() })]),
        stop: "refusal",
        toolCalls: [],
      },
    ]);
    const state = newToolState();
    const result = await messagesRunner(provider).run({
      system: SYSTEM,
      prompt: "x",
      tools: buildTools(state, "kid"),
      budget: BUDGET,
    });
    expect(result.end).toBe("refused");
    expect(state.accepted).toBeUndefined();
  });

  it("kid-mode text in a recipe is screened", async () => {
    const recipe = catSample();
    recipe.meta.title = "Shoot people";
    const provider = scriptedProvider([reply([call("submit_recipe", { recipe })]), reply([])]);
    const state = newToolState();
    await messagesRunner(provider).run({
      system: SYSTEM,
      prompt: "x",
      tools: buildTools(state, "kid"),
      budget: BUDGET,
    });
    expect(state.accepted).toBeUndefined();
    expect(state.blocked).toEqual(["meta.title: real-world weapons or violence"]);
  });
});
