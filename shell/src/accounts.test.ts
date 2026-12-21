import { PROVIDER_IDS } from "@forge/ai-service";
import { memoryPlatform } from "@forge/platform";
import { describe, expect, it } from "vitest";
import { KEY_PROVIDERS, PROVIDERS } from "./protocol.ts";
import { data, testShell } from "./testing.ts";

const SECRET = "sk-test-0123456789abcdef";

describe("AI accounts", () => {
  it("lists the same providers as the AI service (the home PC is the route's, not an account)", () => {
    expect([...PROVIDERS]).toEqual(PROVIDER_IDS.filter((id) => id !== "home-pc"));
    for (const p of KEY_PROVIDERS) expect(PROVIDERS).toContain(p);
  });

  it("saves keys encrypted and never shows them", async () => {
    const t = await testShell();
    const view = data(await t.call("accounts.setKey", { provider: "openai", key: SECRET }));
    expect(view.providers.find((p) => p.id === "openai")).toMatchObject({ keySaved: true });
    expect(JSON.stringify(view)).not.toContain(SECRET);
    for (const store of Object.values(t.platform.stores))
      for (const value of store.data.values()) expect(value).not.toContain(SECRET);
    expect(JSON.stringify(data(await t.call("accounts.get")))).not.toContain(SECRET);
  });

  it("gives saved keys to the AI service after a restart", async () => {
    const t = await testShell();
    data(await t.call("accounts.setKey", { provider: "claude", key: SECRET }));
    let seen: string | undefined;
    await testShell({
      platform: t.platform,
      createAi: ({ keys }) => {
        seen = keys.anthropic();
        throw new Error("stop");
      },
    }).then((r) => r.call("make.plan", { request: "a game" }));
    expect(seen).toBe(SECRET);
  });

  it("loses the keys, without crashing, when the secret changes or data is damaged", async () => {
    const t = await testShell();
    data(await t.call("accounts.setKey", { provider: "xai", key: SECRET }));
    const other = memoryPlatform(new Uint8Array(32).fill(9));
    for (const [id, store] of Object.entries(t.platform.stores))
      for (const [k, v] of store.data) other.stores[id as "adult"].data.set(k, v);
    const wrongSecret = await testShell({ platform: other });
    expect(data(await wrongSecret.call("accounts.get")).providers.every((p) => !p.keySaved)).toBe(
      true,
    );

    t.platform.stores.adult.data.set("keys", "{{");
    const damaged = await testShell({ platform: t.platform });
    expect(data(await damaged.call("accounts.get")).providers.every((p) => !p.keySaved)).toBe(true);
  });

  it("removes a key", async () => {
    const t = await testShell();
    data(await t.call("accounts.setKey", { provider: "openai", key: SECRET }));
    const view = data(await t.call("accounts.clearKey", { provider: "openai" }));
    expect(view.providers.find((p) => p.id === "openai")?.keySaved).toBe(false);
  });

  it("scrubs a saved key out of AI errors", async () => {
    const t = await testShell({
      createAi: () => {
        const e = new Error(`bad request with ${SECRET} inside`);
        e.name = "AiError";
        Object.assign(e, { kind: "provider-down" });
        throw e;
      },
    });
    data(await t.call("accounts.setKey", { provider: "claude", key: SECRET }));
    const r = await t.call("make.plan", { request: "a game" });
    // createAi throws a plain Error before the AI call: still no detail leaks.
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it("validates input", async () => {
    const t = await testShell();
    expect(
      await t.call("accounts.setKey", { provider: "ollama" as never, key: "x" }),
    ).toMatchObject({ code: "invalid" });
    expect(await t.call("accounts.setKey", { provider: "claude", key: "has space" })).toMatchObject(
      { code: "invalid" },
    );
    expect(await t.call("accounts.setKey", { provider: "claude", key: "" })).toMatchObject({
      code: "invalid",
    });
    expect(
      await t.call("accounts.setChoice", { main: "nope" as never, fallback: null }),
    ).toMatchObject({ code: "invalid" });
    expect(await t.call("accounts.setOllamaHost", { host: "javascript:alert(1)" })).toMatchObject({
      code: "invalid",
    });
  });

  it("stores the main and fallback choice and the home PC host", async () => {
    const t = await testShell();
    data(await t.call("accounts.setChoice", { main: "claude", fallback: "ollama" }));
    data(await t.call("accounts.setOllamaHost", { host: "http://192.168.1.20:11434" }));
    const again = await testShell({ platform: t.platform });
    expect(data(await again.call("accounts.get"))).toMatchObject({
      main: "claude",
      fallback: "ollama",
      ollamaHost: "http://192.168.1.20:11434",
    });
  });

  it("is hidden from kid mode", async () => {
    const t = await testShell();
    data(await t.call("pin.set", { pin: "1234" }));
    data(await t.call("mode.enterKid"));
    for (const type of [
      "accounts.get",
      "accounts.setKey",
      "accounts.clearKey",
      "accounts.setChoice",
      "accounts.setOllamaHost",
    ]) {
      expect(
        await t.shell.handle({
          type,
          provider: "claude",
          key: SECRET,
          main: "claude",
          host: "http://x",
        }),
      ).toMatchObject({ code: "forbidden" });
    }
  });
});
