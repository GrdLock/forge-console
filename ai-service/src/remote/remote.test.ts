import { SAMPLES, validateRecipe } from "@forge/game-kit";
import { describe, expect, it } from "vitest";
import type { AiService, AiServiceConfig } from "../service.ts";
import { AiError, NO_COST } from "../types.ts";
import { remoteAi, remoteAiStatus } from "./client.ts";
import { type AiChild, aiProcess } from "./host.ts";
import type { AiSend } from "./protocol.ts";
import { type AiResolver, fixedResolver, serveAi, trustedResolver } from "./server.ts";

const KEY = "sk-test-0123456789abcdef";
const OTHER_KEY = "sk-attacker-9999";
const ACCESS = { main: "claude", fallback: "openai", keys: { anthropic: KEY, openai: "sk-o-77" } };
const PLAN = { template: "platformer-3d", title: "Cat Cloud Jump", summary: "A cat jumps." };
const COST = { ...NO_COST, usd: 0.25, turns: 3 };

function sample() {
  const checked = validateRecipe(SAMPLES["cat-cloud-jump"]);
  if (!checked.ok) throw new Error("sample is invalid");
  return checked.recipe;
}

/** A service that records what it was asked and in which mode, and what it was built with. */
function recorder(fail?: () => Error) {
  const modes: unknown[] = [];
  const configs: AiServiceConfig[] = [];
  const asked: string[] = [];
  const meta = {
    cost: COST,
    provider: "fake:model",
    filter: { allowed: true, reasons: [] },
    log: [],
  };
  const service: AiService = {
    async plan(request, mode) {
      asked.push(`plan:${request}`);
      modes.push(mode);
      if (fail) throw fail();
      return { ...meta, result: PLAN };
    },
    async build(plan, mode) {
      asked.push(`build:${plan.title}`);
      modes.push(mode);
      if (fail) throw fail();
      return { ...meta, result: sample() };
    },
    async refine(_recipe, request, mode) {
      asked.push(`refine:${request}`);
      modes.push(mode);
      if (fail) throw fail();
      return { ...meta, result: { recipe: sample() } };
    },
  };
  const create = (config: AiServiceConfig) => {
    configs.push(config);
    return service;
  };
  return { modes, configs, asked, create };
}

/** Client and server joined the way a socket joins them: JSON and nothing else. */
const wire = (resolve: AiResolver, seen: string[] = []): AiSend => {
  const server = serveAi(resolve);
  return async (message) => {
    const answer = JSON.stringify(await server(JSON.parse(JSON.stringify(message))));
    seen.push(answer);
    return JSON.parse(answer) as unknown;
  };
};

describe("the AI service behind a socket (the OS image)", () => {
  const kidSocket = (r: ReturnType<typeof recorder>, seen?: string[]) =>
    wire(
      fixedResolver("kid", async () => ACCESS, r.create),
      seen,
    );

  it("plans, builds and refines like the service itself", async () => {
    const r = recorder();
    const ai = remoteAi(kidSocket(r));
    expect((await ai.plan("a cat game", "kid")).result).toEqual(PLAN);
    const built = await ai.build(PLAN, "kid");
    expect(built.result).toEqual(sample());
    expect(built.cost).toEqual(COST);
    expect((await ai.refine(sample(), "make it faster", "kid")).result.recipe).toEqual(sample());
    expect(r.asked).toEqual(["plan:a cat game", "build:Cat Cloud Jump", "refine:make it faster"]);
  });

  it("runs in the socket's mode, whatever the message says", async () => {
    const r = recorder();
    const send = kidSocket(r);
    await remoteAi(send).plan("a cat game", "adult");
    await remoteAi(send, () => ({ mode: "adult", role: "adult", asAdult: true })).build(
      PLAN,
      "adult",
    );
    await send({ op: "refine", recipe: sample(), request: "x", mode: "adult" });
    expect(r.modes).toEqual(["kid", "kid", "kid"]);
  });

  it("uses the guard's providers and keys, never ones a caller sends", async () => {
    const r = recorder();
    const ai = remoteAi(kidSocket(r), () => ({
      access: { main: "xai", keys: { xai: OTHER_KEY, anthropic: OTHER_KEY } },
    }));
    await ai.plan("a cat game", "kid");
    const config = r.configs.at(-1)!;
    expect(config.main).toEqual({ id: "claude" });
    expect(config.fallback).toEqual({ id: "openai" });
    expect(config.keys.anthropic()).toBe(KEY);
    expect(config.keys.xai()).toBeUndefined();
  });

  it("asks the guard again for every request, so a changed key takes effect", async () => {
    const r = recorder();
    let access: unknown = ACCESS;
    const ai = remoteAi(wire(fixedResolver("adult", async () => access, r.create)));
    await ai.plan("one", "adult");
    access = { main: "openai", keys: { openai: "sk-new" } };
    await ai.plan("two", "adult");
    expect(r.configs.map((c) => c.main.id)).toEqual(["claude", "openai"]);
    expect(r.configs[1]!.keys.anthropic()).toBeUndefined();
  });

  it("never sends a key back, in an answer or in an error", async () => {
    const seen: string[] = [];
    const ok = recorder();
    const ai = remoteAi(kidSocket(ok, seen));
    await ai.plan("a cat game", "kid");
    await ai.build(PLAN, "kid");

    const failing = recorder(
      () => new AiError("provider-down", `401 for key ${KEY} and sk-o-77`, COST),
    );
    await expect(remoteAi(kidSocket(failing, seen)).plan("x", "kid")).rejects.toMatchObject({
      name: "AiError",
      kind: "provider-down",
      message: "401 for key [key] and [key]",
      cost: COST,
    });
    const crashing = recorder(() => new TypeError(`cannot read ${KEY}`));
    await expect(remoteAi(kidSocket(crashing, seen)).plan("x", "kid")).rejects.toThrow(
      "The AI service had a problem.",
    );
    for (const answer of seen) {
      expect(answer).not.toContain(KEY);
      expect(answer).not.toContain("sk-o-77");
    }
  });

  it("keeps the kind of every AI error", async () => {
    for (const kind of [
      "blocked",
      "provider-down",
      "invalid-after-retries",
      "over-budget",
      "refused",
    ] as const) {
      const r = recorder(() => new AiError(kind, `it was ${kind}`));
      await expect(remoteAi(kidSocket(r)).plan("x", "kid")).rejects.toMatchObject({
        name: "AiError",
        kind,
        message: `it was ${kind}`,
      });
    }
  });

  it("is a provider outage when the guard can't be asked or names no usable provider", async () => {
    const r = recorder();
    const broken: (() => Promise<unknown>)[] = [
      async () => {
        throw new Error(`socket error near ${KEY}`);
      },
      async () => undefined,
      async () => ({ main: "skynet", keys: {} }),
      async () => ({ keys: { anthropic: KEY } }),
      async () => "claude",
    ];
    for (const access of broken) {
      const ai = remoteAi(wire(fixedResolver("kid", access, r.create)));
      const failed = await ai.plan("x", "kid").catch((e: unknown) => e);
      expect(failed).toMatchObject({ name: "AiError", kind: "provider-down" });
      expect(String((failed as Error).message)).not.toContain(KEY);
    }
    expect(r.asked).toEqual([]);
  });

  it("refuses what is not a request without calling the service", async () => {
    const r = recorder();
    const server = serveAi(fixedResolver("kid", async () => ACCESS, r.create));
    for (const message of [
      undefined,
      null,
      "plan",
      [],
      {},
      { op: "delete" },
      { op: "plan" },
      { op: "plan", request: 5 },
      { op: "plan", request: "x".repeat(4001) },
      { op: "build", plan: "a plan" },
      { op: "build", plan: { title: "x" } },
      { op: "refine", recipe: { not: "a recipe" }, request: "x" },
      { op: "refine", recipe: sample() },
    ])
      expect(await server(message)).toEqual({ ok: false, message: "Not a valid request." });
    expect(r.asked).toEqual([]);
  });
});

describe("the AI service as a child of the app (PC hosts)", () => {
  it("takes the mode and the keys from its parent, shell main", async () => {
    const r = recorder();
    const ai = remoteAi(wire(trustedResolver(r.create)), () => ({ access: ACCESS }));
    await ai.plan("a cat game", "adult");
    await ai.plan("a cat game", "kid");
    expect(r.modes).toEqual(["adult", "kid"]);
    expect(r.configs[0]!.keys.anthropic()).toBe(KEY);
  });

  it("is kid mode whenever the mode is missing or unknown", async () => {
    const r = recorder();
    const send = wire(trustedResolver(r.create));
    for (const mode of [undefined, null, "Adult", "grown-up", 1, {}])
      await send({ op: "plan", request: "x", access: ACCESS, mode });
    expect(r.modes).toEqual(["kid", "kid", "kid", "kid", "kid", "kid"]);
  });

  it("has no provider when the parent passed none", async () => {
    const r = recorder();
    await expect(
      remoteAi(wire(trustedResolver(r.create))).plan("x", "adult"),
    ).rejects.toMatchObject({
      kind: "provider-down",
    });
  });
});

describe("the client", () => {
  it("treats a missing service or a strange answer as a provider outage", async () => {
    const answers: (() => Promise<unknown>)[] = [
      async () => {
        throw new Error("no such socket");
      },
      async () => undefined,
      async () => "ok",
      async () => ({ ok: true }),
      async () => ({ ok: true, result: "a string" }),
      async () => ({ ok: "yes", result: {} }),
    ];
    for (const send of answers)
      await expect(remoteAi(send).plan("x", "kid")).rejects.toMatchObject({
        name: "AiError",
        kind: "provider-down",
      });
  });

  it("reports the network only when the service clearly says it has one", async () => {
    const r = recorder();
    const on = serveAi(trustedResolver(r.create), { status: () => ({ online: true }) });
    const off = serveAi(trustedResolver(r.create), { status: () => ({ online: false }) });
    expect(await remoteAiStatus(async (m) => on(m))).toEqual({ online: true });
    expect(await remoteAiStatus(async (m) => off(m))).toEqual({ online: false });
    expect(await remoteAiStatus(async () => ({ ok: true, result: { online: "yes" } }))).toEqual({
      online: false,
    });
    expect(
      await remoteAiStatus(async () => {
        throw new Error("gone");
      }),
    ).toEqual({ online: false });
  });
});

describe("the child process host", () => {
  function fakeChild() {
    const listeners: { message: ((m: unknown) => void)[]; exit: (() => void)[] } = {
      message: [],
      exit: [],
    };
    const posted: { id: number; message: unknown }[] = [];
    let killed = false;
    const child: AiChild = {
      postMessage: (m) => void posted.push(m as { id: number; message: unknown }),
      on(event: "message" | "exit", listener: never) {
        (listeners[event] as unknown[]).push(listener);
        return child;
      },
      kill: () => (killed = true),
    };
    return {
      child,
      posted,
      answer: (id: number, response: unknown) =>
        listeners.message.forEach((l) => l({ id, response })),
      exit: () => listeners.exit.forEach((l) => l()),
      killed: () => killed,
    };
  }

  it("starts the child on the first call and matches answers to calls", async () => {
    const children: ReturnType<typeof fakeChild>[] = [];
    const host = aiProcess(() => {
      const c = fakeChild();
      children.push(c);
      return c.child;
    });
    expect(children.length).toBe(0);
    const first = host.send({ op: "plan", request: "one" });
    const second = host.send({ op: "plan", request: "two" });
    expect(children.length).toBe(1);
    const [a, b] = children[0]!.posted;
    children[0]!.answer(b!.id, "second answer");
    children[0]!.answer(a!.id, "first answer");
    children[0]!.answer(999, "nobody asked");
    expect(await first).toBe("first answer");
    expect(await second).toBe("second answer");
  });

  it("fails the waiting calls when the child dies, and starts a new one next time", async () => {
    const children: ReturnType<typeof fakeChild>[] = [];
    const host = aiProcess(() => {
      const c = fakeChild();
      children.push(c);
      return c.child;
    });
    const lost = host.send({ op: "plan", request: "one" });
    children[0]!.exit();
    await expect(lost).rejects.toThrow("The AI service stopped.");
    // Through the client that is an ordinary outage, not a crash of the shell.
    const ai = remoteAi(host.send);
    const next = ai.plan("two", "kid");
    expect(children.length).toBe(2);
    children[1]!.exit();
    await expect(next).rejects.toMatchObject({ name: "AiError", kind: "provider-down" });

    void host.send({ op: "status" }).catch(() => undefined);
    host.stop();
    expect(children[2]!.killed()).toBe(true);
  });
});
