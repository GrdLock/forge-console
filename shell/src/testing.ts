/** Test and dev helpers: a shell on an in-memory platform with a fake AI service. */
import type { AiService } from "@forge/ai-service";
import type { RomCatalog, RomEntry } from "@forge/emulator";
import { type Recipe, SAMPLES, validateRecipe } from "@forge/game-kit";
import { type MemoryPlatform, memoryPlatform } from "@forge/platform";
import type { DataOf, RequestOf, RequestType, Response } from "./protocol.ts";
import { type Shell, type ShellOptions, createShell } from "./shell.ts";

export function sampleRecipe(name = "cat-cloud-jump"): Recipe {
  const v = validateRecipe(SAMPLES[name]);
  if (!v.ok) throw new Error(`sample ${name} is invalid`);
  return v.recipe;
}

export interface FakeAiCalls {
  plan: string[];
  build: string[];
  refine: string[];
  modes: unknown[];
}

/** A canned AI service. `failWith` makes every call throw an AiError-shaped error. */
export function fakeAi(opts: { failWith?: { kind: string; message: string } } = {}) {
  const calls: FakeAiCalls = { plan: [], build: [], refine: [], modes: [] };
  const maybeFail = () => {
    if (opts.failWith) {
      const e = new Error(opts.failWith.message);
      e.name = "AiError";
      Object.assign(e, { kind: opts.failWith.kind });
      throw e;
    }
  };
  const meta = {
    cost: { usd: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, turns: 1, seconds: 0 },
    provider: "fake:model",
    filter: { allowed: true, reasons: [] },
    log: [],
  };
  const service = {
    async plan(request: string, mode: unknown) {
      calls.plan.push(request);
      calls.modes.push(mode);
      maybeFail();
      return {
        ...meta,
        result: { template: "platformer-3d", title: "Cat Cloud Jump", summary: "A cat jumps." },
      };
    },
    async build(plan: { title: string }, mode: unknown) {
      calls.build.push(plan.title);
      calls.modes.push(mode);
      maybeFail();
      return { ...meta, result: sampleRecipe() };
    },
    async refine(_recipe: Recipe, request: string, mode: unknown) {
      calls.refine.push(request);
      calls.modes.push(mode);
      maybeFail();
      const next = structuredClone(sampleRecipe());
      next.meta.title = `${next.meta.title} v${calls.refine.length + 1}`;
      return { ...meta, result: { recipe: next } };
    },
  } as unknown as AiService;
  return { service, calls };
}

/** An in-memory ROM catalog. Entries are made from "system/File Name.ext" ids. */
export function fakeRoms(ids: readonly string[], unplayable: readonly string[] = []) {
  const roms: RomEntry[] = ids.map((id) => {
    const [system = "snes", ...rest] = id.split("/");
    const file = rest.join("/");
    return {
      id,
      title: file.replace(/\.[^.]+$/, ""),
      system,
      systemName: system.toUpperCase(),
      path: `/roms/${id}`,
      playable: !unplayable.includes(id),
    };
  });
  const catalog: RomCatalog & { remove(id: string): void } = {
    list: async () => roms,
    get: async (id) => roms.find((r) => r.id === id),
    remove(id) {
      const i = roms.findIndex((r) => r.id === id);
      if (i >= 0) roms.splice(i, 1);
    },
  };
  return catalog;
}

export interface TestShell {
  readonly shell: Shell;
  readonly platform: MemoryPlatform;
  readonly calls: FakeAiCalls;
  /** Typed request helper. */
  call<T extends RequestType>(
    type: T,
    fields?: Omit<RequestOf<T>, "type">,
  ): Promise<Response<DataOf<T>>>;
}

export async function testShell(
  opts: {
    platform?: MemoryPlatform;
    ai?: ReturnType<typeof fakeAi>;
    createAi?: ShellOptions["createAi"];
    retro?: RomCatalog;
  } = {},
): Promise<TestShell> {
  const platform = opts.platform ?? memoryPlatform(new Uint8Array(32).fill(7));
  const ai = opts.ai ?? fakeAi();
  const shell = await createShell({
    platform,
    createAi: opts.createAi ?? (() => ai.service),
    ...(opts.retro ? { retro: opts.retro } : {}),
    pinIterations: 2,
  });
  return {
    shell,
    platform,
    calls: ai.calls,
    call: async (type, fields) =>
      (await shell.handle({ type, ...fields })) as Response<DataOf<typeof type>>,
  };
}

/** Unwrap a successful response (fails the test with the error otherwise). */
export function data<T>(r: Response<T>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.message}`);
  return r.data;
}
