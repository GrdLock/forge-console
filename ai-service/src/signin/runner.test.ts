/** A run with a sign-in that has ended, or no network: the fallback takes over (session 23). */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { NOT_SIGNED_IN, SIGN_IN_ENDED, agentSdkRunner } from "../loop/agent-sdk-runner.ts";
import { ProviderDownError } from "../providers/types.ts";
import type { ClaudeLogin } from "./holder.ts";

const request = {
  system: { stable: "s", extra: "" },
  prompt: "p",
  tools: [{ name: "t", description: "d", input: { a: z.string() }, run: async () => ({}) }],
  budget: { maxUsd: 1, maxSeconds: 30, maxTurns: 3 },
} as never;

/** What the CLI was seen to send when it can't use the provider: an error marked "success". */
const failing = (error: string) =>
  (() =>
    (async function* () {
      yield { type: "assistant", error, message: { content: [{ type: "text", text: "x" }] } };
      yield {
        type: "result",
        subtype: "success",
        is_error: true,
        total_cost_usd: 0,
        num_turns: 1,
        modelUsage: {},
      };
      throw new Error("Claude Code returned an error result: Not logged in");
    })()) as never;

const createServer = (() => ({})) as never;

function login() {
  const seen: { env?: unknown; released: (boolean | undefined)[] } = { released: [] };
  const it: ClaudeLogin = {
    open: async () => ({
      configDir: "/sign-in",
      release: async (ended) => void seen.released.push(ended),
    }),
  };
  return { seen, it };
}

describe("a run that Claude can't take", () => {
  it("is provider down when the sign-in ended, and marks it ended", async () => {
    const l = login();
    const runner = agentSdkRunner({
      login: l.it,
      query: failing("authentication_failed"),
      createServer,
    });
    const error = await runner.run(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProviderDownError);
    expect((error as Error).message).toBe(SIGN_IN_ENDED);
    expect(l.seen.released).toEqual([true]);
  });

  it("is provider down, sign-in kept, when Claude can't be reached", async () => {
    const l = login();
    const runner = agentSdkRunner({ login: l.it, query: failing("server_error"), createServer });
    await expect(runner.run(request)).rejects.toBeInstanceOf(ProviderDownError);
    expect(l.seen.released).toEqual([false]);
  });

  it("is provider down, without starting, when nobody is signed in", async () => {
    let started = false;
    const runner = agentSdkRunner({
      login: { open: async () => null },
      query: (() => void (started = true)) as never,
      createServer,
    });
    await expect(runner.run(request)).rejects.toThrow(NOT_SIGNED_IN);
    expect(started).toBe(false);
  });

  it("gives the program the sign-in folder and no key", async () => {
    let env: Record<string, string | undefined> = {};
    const runner = agentSdkRunner({
      login: login().it,
      createServer,
      query: ((a: { options: { env: typeof env } }) => {
        env = a.options.env;
        return (async function* () {})();
      }) as never,
    });
    await runner.run(request);
    expect(env.CLAUDE_CONFIG_DIR).toBe("/sign-in");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
  });
});
