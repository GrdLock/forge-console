import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { helperBaseUrl, pair, pinnedFetch, status } from "@forge/home-link";
import { type HelperApp, createHelperApp, lanAddresses } from "./app.ts";
import type { OllamaApi } from "./llm/ollama.ts";
import type { HelperView } from "./protocol.ts";
import { fileStore } from "./server/store.ts";

const apps: HelperApp[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.stop();
});

function fakeApi(): OllamaApi & { unloaded: string[]; pulled: string[] } {
  const models = ["qwen3.5:9b"];
  const unloaded: string[] = [];
  const pulled: string[] = [];
  return {
    unloaded,
    pulled,
    version: async () => "0.40.24",
    models: async () => models.map((name) => ({ name, size: 1 })),
    show: async () => ({
      capabilities: ["completion", "tools", "vision"],
      info: {},
      parameters: "num_ctx 32768",
    }),
    loaded: async () => [],
    pull: async (name, onProgress) => {
      pulled.push(name);
      onProgress({ status: "downloading", done: 1, total: 2 });
      models.push(name);
    },
    remove: async () => {},
    derive: async (base) => `forge/${base.replace(/[:/]/g, "-")}`,
    unload: async (name) => void unloaded.push(name),
  };
}

async function start(extra: Partial<Parameters<typeof createHelperApp>[0]> = {}) {
  const dir = mkdtempSync(join(os.tmpdir(), "forge-home-"));
  const api = fakeApi();
  const app = createHelperApp({
    ...extra,
    store: fileStore(join(dir, "helper.json")),
    api,
    ensure: async () => ({ how: "reused", version: "0.40.24", stop: async () => {} }),
    host: "127.0.0.1",
    port: 0,
    udpPort: 0,
    rounds: 1000,
  });
  apps.push(app);
  await app.start();
  return { app, api, dir };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
};

describe("Forge Home's core", () => {
  it("serves the chosen model with a build's context, and pairs a handheld", async () => {
    const { app, api } = await start();
    expect(app.view().state).toBe("no-model");
    expect(await app.handle({ type: "model.choose", tag: "gemma4:12b" })).toEqual({ ok: true });
    await until(() => app.view().state === "ready");
    expect(api.pulled).toEqual(["gemma4:12b"]);
    expect(app.view().model.served).toMatchObject({
      id: "forge/gemma4-12b",
      base: "gemma4:12b",
      vision: true,
    });
    const code = (await app.handle({ type: "pair.open" })) as { data: string };
    const p = await pair({ host: "127.0.0.1", port: app.port(), code: code.data, rounds: 1000 });
    expect((await status(p)).model?.id).toBe("forge/gemma4-12b");
    const v = app.view();
    expect(v.devices).toHaveLength(1);
    expect(JSON.stringify(v)).not.toContain(p.token);
  });

  it("offers no cloud model and nothing outside the catalog", async () => {
    const { app } = await start();
    expect(await app.handle({ type: "model.choose", tag: "kimi-k3.1-pro:cloud" })).toMatchObject({
      ok: false,
    });
    expect(await app.handle({ type: "model.choose", tag: "something:else" })).toMatchObject({
      ok: false,
    });
  });

  it("removes a handheld, and unloads the model when it stops", async () => {
    const { app, api } = await start();
    await app.handle({ type: "model.choose", tag: "qwen3.5:9b" });
    await until(() => app.view().state === "ready");
    const code = (await app.handle({ type: "pair.open" })) as { data: string };
    const p = await pair({ host: "127.0.0.1", port: app.port(), code: code.data, rounds: 1000 });
    const id = (app.view() as HelperView).devices[0]!.id;
    await app.handle({ type: "device.remove", id });
    await expect(status(p)).rejects.toMatchObject({ kind: "refused" });
    await app.stop();
    expect(api.unloaded).toContain("forge/qwen3.5-9b");
  });

  it("unloads the model after a while with no request, and not while one runs", async () => {
    let release = () => {};
    const fetchOllama = (async () => {
      await new Promise<void>((r) => (release = r));
      return new Response(JSON.stringify({ choices: [{ message: { content: "hi" } }] }));
    }) as unknown as typeof fetch;
    const { app, api } = await start({ idleUnloadMs: 60, fetchOllama });
    await app.handle({ type: "model.choose", tag: "qwen3.5:9b" });
    await until(() => app.view().state === "ready");
    const code = (await app.handle({ type: "pair.open" })) as { data: string };
    const p = await pair({ host: "127.0.0.1", port: app.port(), code: code.data, rounds: 1000 });
    const asking = pinnedFetch(p, { maxBytes: 1 << 20, timeoutMs: 10000 })(
      `${helperBaseUrl(p)}/chat/completions`,
      {
        method: "POST",
        body: JSON.stringify({ model: "default", messages: [{ role: "user", content: "hi" }] }),
      },
    );
    await until(() => app.view().activity.busy);
    await new Promise((r) => setTimeout(r, 150));
    expect(api.unloaded).toEqual([]); // busy: kept
    release();
    expect((await asking).status).toBe(200);
    await until(() => api.unloaded.length > 0);
    expect(api.unloaded).toEqual(["forge/qwen3.5-9b"]);
  });

  it("lists only addresses a handheld could reach", () => {
    const nets = {
      Ethernet: [{ address: "192.168.1.107", family: "IPv4", internal: false }],
      "vEthernet (WSL)": [{ address: "172.18.32.1", family: "IPv4", internal: false }],
      "Loopback Pseudo-Interface 1": [{ address: "127.0.0.1", family: "IPv4", internal: true }],
      "Wi-Fi": [{ address: "169.254.3.4", family: "IPv4", internal: false }],
    } as unknown as ReturnType<typeof os.networkInterfaces>;
    expect(lanAddresses(nets)).toEqual(["192.168.1.107"]);
  });
});

describe("Forge Home's look", () => {
  const ui = (f: string) => readFileSync(new URL(`../ui/${f}`, import.meta.url), "utf8");
  it("uses the launcher's own theme (tokens, library fonts), nothing from the web", () => {
    expect(ui("helper.css")).toContain('@import "../../shell/ui/theme.css"');
    for (const f of ["index.html", "helper.css", "main.ts"])
      expect(ui(f), f).not.toMatch(/https?:\/\/(?!localhost)/);
    expect(ui("index.html")).toContain("assets/brand/forge-logo.svg");
  });
  it("sets outside text as text, never as HTML", () => {
    expect(ui("main.ts")).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML/);
  });
});
