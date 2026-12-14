import { describe, expect, it } from "vitest";
import { envKeys } from "../keys.ts";
import type { Runner } from "../loop/runner.ts";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import type { ProviderChoice } from "../providers/index.ts";
import { ProviderDownError } from "../providers/types.ts";
import { testDesign } from "../testing/design.ts";
import { callTool } from "../tools.ts";
import { NO_COST } from "../types.ts";
import { createMaker, modelFor } from "./maker.ts";

describe("the maker", () => {
  it("picks the model per step from the profile, unless one is named", () => {
    expect(modelFor({ id: "claude-subscription" }, "opus")).toBe("opus");
    expect(modelFor({ id: "claude" }, "sonnet")).toBe("claude-sonnet-5-5");
    expect(modelFor({ id: "openai" }, "opus")).toBeUndefined();
    expect(modelFor({ id: "claude" }, "opus", "claude-haiku-5-5")).toBe("claude-haiku-5-5");
  });

  it("designs on the fallback when the main provider is down, with the model for the step", async () => {
    const used: ProviderChoice[] = [];
    const maker = createMaker({
      main: { id: "claude-subscription" },
      fallback: { id: "claude" },
      keys: envKeys({}),
      playtester: inProcessPlaytester(),
      createRunner: (choice): Runner => {
        used.push(choice);
        if (choice.id === "claude-subscription") throw new ProviderDownError("not signed in");
        return {
          label: `claude:${choice.model}`,
          async run(req) {
            const out = await callTool(req.tools, "propose_design", { design: testDesign() });
            return { end: out.done ? "done" : "stopped", cost: NO_COST, log: [] };
          },
        };
      },
    });
    const out = await maker.design("A pixel-art platformer about a knight", "adult", {
      profile: "quick",
    });
    expect(out.plan.title).toBe("Tower Knight");
    expect(out.provider).toBe("claude:claude-sonnet-5-5");
    expect(used.map((c) => c.id)).toEqual(["claude-subscription", "claude"]);
  });

  it("kid mode: the request is screened before any model sees it", async () => {
    let ran = false;
    const maker = createMaker({
      main: { id: "claude" },
      keys: envKeys({}),
      playtester: inProcessPlaytester(),
      createRunner: (): Runner => {
        ran = true;
        throw new Error("not reached");
      },
    });
    await expect(maker.design("a game where you shoot people with a rifle", "kid")).rejects.toThrow(
      /safety filter/,
    );
    expect(ran).toBe(false);
  });
});
