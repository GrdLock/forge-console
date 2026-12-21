/**
 * Ollama on the home PC (session 19): find it, use a server that is already running or start one,
 * make the derived models the helper serves (a build's context set in the model, since Ollama's
 * OpenAI endpoint takes no context size), download models with progress, and unload a model when
 * a run ends. Ollama itself stays on 127.0.0.1: only the helper's own server faces the network.
 * The helper stops only a server it started.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import type { ServedModel } from "@forge/home-link";

export const OLLAMA_URL = "http://127.0.0.1:11434";
export const BUILD_CONTEXT = 32768;
/** The prefix of the models the helper makes and serves. */
export const DERIVED_PREFIX = "forge/";

export interface OllamaModel {
  readonly name: string;
  readonly size: number;
}

export interface ModelInfo {
  readonly capabilities: readonly string[];
  readonly info: Record<string, unknown>;
  readonly parameters: string;
}

export interface PullProgress {
  readonly status: string;
  readonly done?: number;
  readonly total?: number;
}

/** Ollama's cloud models run on Ollama's servers, not this PC: never listed, pulled or served. */
export const isCloudModel = (name: string): boolean =>
  /(^|[:-])cloud$/i.test(name) || name.includes(":cloud");

/** "qwen3.5:9b" → "forge/qwen3.5-9b". */
export const derivedName = (base: string): string =>
  `${DERIVED_PREFIX}${base.replace(/[:/]/g, "-")}`;

export interface OllamaApi {
  version(): Promise<string | null>;
  models(): Promise<OllamaModel[]>;
  show(name: string): Promise<ModelInfo | null>;
  loaded(): Promise<string[]>;
  pull(name: string, onProgress: (p: PullProgress) => void, signal?: AbortSignal): Promise<void>;
  remove(name: string): Promise<void>;
  /** Makes `forge/<base>` with the build's context, once. */
  derive(base: string, context?: number): Promise<string>;
  unload(name: string): Promise<void>;
}

type Fetch = typeof fetch;

export function ollamaApi(base = OLLAMA_URL, f: Fetch = fetch): OllamaApi {
  const call = async (path: string, init?: RequestInit & { timeoutMs?: number }) => {
    const signal = init?.signal ?? AbortSignal.timeout(init?.timeoutMs ?? 5000);
    return f(`${base}${path}`, { ...init, signal });
  };
  const post = (path: string, body: unknown, timeoutMs = 60000) =>
    call(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      timeoutMs,
    });
  return {
    async version() {
      try {
        const r = await call("/api/version", { timeoutMs: 1500 });
        if (!r.ok) return null;
        const j = (await r.json()) as { version?: unknown };
        return typeof j.version === "string" ? j.version : null;
      } catch {
        return null;
      }
    },
    async models() {
      const r = await call("/api/tags");
      const j = (await r.json()) as { models?: { name?: unknown; size?: unknown }[] };
      return (j.models ?? [])
        .filter(
          (m): m is { name: string; size: number } =>
            typeof m.name === "string" && typeof m.size === "number",
        )
        .filter((m) => !isCloudModel(m.name))
        .map((m) => ({ name: m.name, size: m.size }));
    },
    async show(name) {
      const r = await post("/api/show", { model: name }, 15000);
      if (!r.ok) return null;
      const j = (await r.json()) as {
        capabilities?: unknown;
        model_info?: unknown;
        parameters?: unknown;
      };
      return {
        capabilities: Array.isArray(j.capabilities)
          ? j.capabilities.filter((c) => typeof c === "string")
          : [],
        info:
          typeof j.model_info === "object" && j.model_info
            ? (j.model_info as Record<string, unknown>)
            : {},
        parameters: typeof j.parameters === "string" ? j.parameters : "",
      };
    },
    async loaded() {
      const r = await call("/api/ps");
      const j = (await r.json()) as { models?: { name?: unknown }[] };
      return (j.models ?? []).map((m) => m.name).filter((n): n is string => typeof n === "string");
    },
    async pull(name, onProgress, signal) {
      if (isCloudModel(name)) throw new Error("cloud models are not offered");
      const r = await f(`${base}/api/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: name, stream: true }),
        ...(signal ? { signal } : {}),
      });
      if (!r.ok || !r.body) throw new Error(`Ollama couldn't download ${name} (${r.status})`);
      const decoder = new TextDecoder();
      let rest = "";
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        rest += decoder.decode(chunk, { stream: true });
        const lines = rest.split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const p = JSON.parse(line) as {
            status?: string;
            completed?: number;
            total?: number;
            error?: string;
          };
          if (p.error) throw new Error(p.error);
          onProgress({
            status: p.status ?? "",
            ...(typeof p.completed === "number" ? { done: p.completed } : {}),
            ...(typeof p.total === "number" ? { total: p.total } : {}),
          });
        }
      }
    },
    async remove(name) {
      await call("/api/delete", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: name }),
      });
    },
    async derive(baseModel, context = BUILD_CONTEXT) {
      const name = derivedName(baseModel);
      const existing = await this.show(name);
      if (existing && new RegExp(`num_ctx\\s+${context}\\b`).test(existing.parameters)) return name;
      const r = await post(
        "/api/create",
        { model: name, from: baseModel, parameters: { num_ctx: context }, stream: false },
        120000,
      );
      if (!r.ok) throw new Error(`Ollama couldn't prepare ${baseModel} (${r.status})`);
      return name;
    },
    async unload(name) {
      await post("/api/generate", { model: name, keep_alive: 0 }, 30000).catch(() => undefined);
    },
  };
}

/** What a served model can do, from Ollama's own answer. */
export function servedModel(
  base: string,
  id: string,
  info: ModelInfo,
  context = BUILD_CONTEXT,
): ServedModel {
  return {
    id,
    base,
    vision: info.capabilities.includes("vision"),
    tools: info.capabilities.includes("tools"),
    thinking: info.capabilities.includes("thinking"),
    context,
  };
}

/** Where Ollama's program is, or null. */
export function findOllama(
  env: NodeJS.ProcessEnv = process.env,
  exists = existsSync,
): string | null {
  const exe = process.platform === "win32" ? "ollama.exe" : "ollama";
  const places = [
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "Programs", "Ollama", exe)] : []),
    ...(env.PATH ?? "")
      .split(process.platform === "win32" ? ";" : ":")
      .filter(Boolean)
      .map((d) => join(d, exe)),
    ...(process.platform === "win32" ? [] : ["/usr/local/bin/ollama", "/usr/bin/ollama"]),
  ];
  return places.find((p) => exists(p)) ?? null;
}

export interface Server {
  /** "reused": someone else's server was already up; "started": the helper's own child. */
  readonly how: "reused" | "started";
  readonly version: string;
  stop(): Promise<void>;
}

/**
 * A running Ollama server: the one already up (the tray app's, say), or one the helper starts.
 * Its child runs at below-normal priority. `stop` ends only a server the helper started.
 */
export async function ensureServer(options: {
  readonly api?: OllamaApi;
  readonly program?: string | null;
  readonly spawnServer?: (program: string, env: NodeJS.ProcessEnv) => ChildProcess;
  readonly waitMs?: number;
}): Promise<Server | null> {
  const api = options.api ?? ollamaApi();
  const up = await api.version();
  if (up) return { how: "reused", version: up, stop: async () => {} };
  const program = options.program === undefined ? findOllama() : options.program;
  if (!program) return null;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    OLLAMA_HOST: "127.0.0.1:11434",
    OLLAMA_NUM_PARALLEL: "1",
    OLLAMA_MAX_LOADED_MODELS: "1",
    OLLAMA_KEEP_ALIVE: "5m",
    OLLAMA_CONTEXT_LENGTH: String(BUILD_CONTEXT),
    OLLAMA_NO_CLOUD: "1",
  };
  const child = (options.spawnServer ?? defaultSpawn)(program, env);
  if (child.pid) gentle(child.pid);
  const deadline = Date.now() + (options.waitMs ?? 20000);
  while (Date.now() < deadline) {
    const v = await api.version();
    if (v)
      return {
        how: "started",
        version: v,
        stop: async () => {
          if (child.exitCode === null) child.kill();
        },
      };
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  if (child.exitCode === null) child.kill();
  return null;
}

const defaultSpawn = (program: string, env: NodeJS.ProcessEnv): ChildProcess =>
  spawn(program, ["serve"], { env, stdio: "ignore", windowsHide: true, detached: false });

/** Below-normal priority for a process the helper started. */
export function gentle(pid: number): void {
  try {
    os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    /* not ours to change, or gone */
  }
}
