import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import { InstallError, expectedHash, installOllama } from "./install.ts";
import { derivedName, ensureServer, isCloudModel, ollamaApi, servedModel } from "./ollama.ts";

/** A fake Ollama HTTP API. */
function fakeOllama(state: {
  up: boolean;
  models: string[];
  created: unknown[];
  params: Record<string, string>;
  unloaded: string[];
}) {
  const f = (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (!state.up) throw new TypeError("fetch failed");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
    switch (path) {
      case "/api/version":
        return json({ version: "0.40.24" });
      case "/api/tags":
        return json({ models: state.models.map((name) => ({ name, size: 1000 })) });
      case "/api/show":
        if (!state.models.includes(body.model)) return json({ error: "not found" }, 404);
        return json({
          capabilities: ["completion", "tools", "vision"],
          model_info: {},
          parameters: state.params[body.model] ?? "",
        });
      case "/api/create":
        state.created.push(body);
        state.models.push(body.model);
        state.params[body.model] = `num_ctx                        ${body.parameters.num_ctx}`;
        return json({ status: "success" });
      case "/api/generate":
        state.unloaded.push(`${body.model}:${body.keep_alive}`);
        return json({ done: true });
      case "/api/pull": {
        const lines = [
          { status: "pulling manifest" },
          { status: "downloading", completed: 50, total: 100 },
          { status: "success" },
        ];
        return new Response(lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
      }
    }
    return json({}, 404);
  }) as typeof fetch;
  return f;
}

const fresh = () => ({
  up: true,
  models: ["qwen3.5:9b", "glm-5.3-flash:cloud"],
  created: [] as unknown[],
  params: {} as Record<string, string>,
  unloaded: [] as string[],
});

describe("Ollama", () => {
  it("never lists a cloud model", async () => {
    const api = ollamaApi("http://x", fakeOllama(fresh()));
    expect((await api.models()).map((m) => m.name)).toEqual(["qwen3.5:9b"]);
    expect(isCloudModel("kimi-k3.1-pro:cloud")).toBe(true);
    expect(isCloudModel("qwen3.5:9b")).toBe(false);
    await expect(api.pull("glm-5.3-flash:cloud", () => {})).rejects.toThrow(/cloud/);
  });

  it("makes the derived model once, with the build's context", async () => {
    const s = fresh();
    const api = ollamaApi("http://x", fakeOllama(s));
    expect(await api.derive("qwen3.5:9b")).toBe("forge/qwen3.5-9b");
    expect(await api.derive("qwen3.5:9b")).toBe("forge/qwen3.5-9b");
    expect(s.created).toEqual([
      {
        model: "forge/qwen3.5-9b",
        from: "qwen3.5:9b",
        parameters: { num_ctx: 32768 },
        stream: false,
      },
    ]);
    expect(derivedName("gemma4:12b")).toBe("forge/gemma4-12b");
    const info = (await api.show("forge/qwen3.5-9b"))!;
    expect(servedModel("qwen3.5:9b", "forge/qwen3.5-9b", info)).toMatchObject({
      vision: true,
      tools: true,
      context: 32768,
    });
  });

  it("downloads with progress and unloads with keep_alive 0", async () => {
    const s = fresh();
    const api = ollamaApi("http://x", fakeOllama(s));
    const seen: unknown[] = [];
    await api.pull("qwen3.5:4b", (p) => seen.push(p));
    expect(seen).toContainEqual({ status: "downloading", done: 50, total: 100 });
    await api.unload("forge/qwen3.5-9b");
    expect(s.unloaded).toEqual(["forge/qwen3.5-9b:0"]);
  });

  it("reuses a running server and never stops it", async () => {
    let spawned = 0;
    const server = await ensureServer({
      api: ollamaApi("http://x", fakeOllama(fresh())),
      program: "ollama.exe",
      spawnServer: () => {
        spawned++;
        return new EventEmitter() as unknown as ChildProcess;
      },
    });
    expect(server?.how).toBe("reused");
    expect(spawned).toBe(0);
    await server!.stop();
  });

  it("starts its own when none answers, with the helper's settings, and stops only that", async () => {
    const s = { ...fresh(), up: false };
    let env: NodeJS.ProcessEnv = {};
    let killed = 0;
    const child = Object.assign(new EventEmitter(), {
      exitCode: null,
      pid: undefined,
      kill: () => {
        killed++;
        return true;
      },
    }) as unknown as ChildProcess;
    const server = await ensureServer({
      api: ollamaApi("http://x", fakeOllama(s)),
      program: "ollama.exe",
      spawnServer: (_p, e) => {
        env = e;
        setTimeout(() => (s.up = true), 50);
        return child;
      },
      waitMs: 3000,
    });
    expect(server?.how).toBe("started");
    expect(env).toMatchObject({
      OLLAMA_HOST: "127.0.0.1:11434",
      OLLAMA_NO_CLOUD: "1",
      OLLAMA_NUM_PARALLEL: "1",
    });
    await server!.stop();
    expect(killed).toBe(1);
  });

  it("says so when Ollama isn't installed", async () => {
    const s = { ...fresh(), up: false };
    expect(
      await ensureServer({ api: ollamaApi("http://x", fakeOllama(s)), program: null }),
    ).toBeNull();
  });
});

describe("installing Ollama", () => {
  const installer = new TextEncoder().encode("pretend installer");
  const hash = createHash("sha256").update(installer).digest("hex");
  const deps = (over: Partial<Parameters<typeof installOllama>[0]> = {}) => {
    const ran: string[] = [];
    return {
      ran,
      deps: {
        fetchBytes: async (url: string) =>
          url.endsWith("sha256sum.txt")
            ? new TextEncoder().encode(
                `${hash}  ./OllamaSetup.exe\n${"0".repeat(64)}  ollama-linux.tgz\n`,
              )
            : installer,
        save: async () => "C:\\tmp\\OllamaSetup.exe",
        signature: async () => ({ status: "Valid", signer: "CN=Ollama Inc., O=Ollama Inc." }),
        run: async (p: string) => {
          ran.push(p);
          return 0;
        },
        ...over,
      },
    };
  };

  it("runs the installer only after the checksum and the signature check out", async () => {
    const d = deps();
    await installOllama(d.deps);
    expect(d.ran).toEqual(["C:\\tmp\\OllamaSetup.exe"]);
  });

  it("refuses a changed file or a wrong signer", async () => {
    const bad = deps({
      fetchBytes: async (u: string) =>
        u.endsWith(".txt")
          ? new TextEncoder().encode(`${hash}  OllamaSetup.exe`)
          : new TextEncoder().encode("tampered"),
    });
    await expect(installOllama(bad.deps)).rejects.toBeInstanceOf(InstallError);
    expect(bad.ran).toEqual([]);
    const unsigned = deps({ signature: async () => ({ status: "NotSigned", signer: "" }) });
    await expect(installOllama(unsigned.deps)).rejects.toThrow(/signed/);
    const other = deps({ signature: async () => ({ status: "Valid", signer: "CN=Someone Else" }) });
    await expect(installOllama(other.deps)).rejects.toThrow(/signed/);
    expect([...unsigned.ran, ...other.ran]).toEqual([]);
    expect(expectedHash("nothing here")).toBeNull();
  });
});
