/** A tiny valid game folder for tests of the loader, the checks and the hosts. */
import { type GameFolder, buildBundle } from "./build/bundle.ts";
import * as api from "./api.ts";
import { RUNTIMES } from "./host/runtimes.ts";

export const tinyFolder = (over: Partial<GameFolder> = {}): GameFolder => ({
  manifest: {
    format: "game/1",
    id: "tiny",
    title: "Tiny",
    description: "A tiny test game.",
    dimension: "2d",
    family: "custom",
    library: "1.0",
    entry: "src/main.ts",
    modules: [{ path: "src/main.ts" }],
    data: { "data/looks.json": { schema: "looks" } },
    assets: {},
    save: { maxBytes: 4096 },
    content: {
      scary: 0,
      violence: 0,
      jumpScares: 0,
      cartoonViolence: 0,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    },
  },
  text: { "game.title": "Tiny", "game.description": "A tiny test game.", "hud.hello": "Hello" },
  data: {
    "data/looks.json": {
      dot: {
        size: [0.5, 0.5],
        parts: [{ shapes: [{ t: "circle", x: 0, y: -0.5, r: 0.5, fill: "#ff0000" }] }],
      },
    },
  },
  sources: { "src/main.ts": 'const answer = 42;\nexport default { answer, key: "hud.hello" };\n' },
  ...over,
});

export async function tinyBundle(over: Partial<GameFolder> = {}) {
  const r = await buildBundle(tinyFolder(over));
  if (!r.bundle) throw new Error(`tiny bundle failed: ${r.errors.join("; ")}`);
  return r.bundle;
}

export { makeTestGlb } from "./package/glb-fixture.ts";

/**
 * Runs a built bundle's `game.js` in this process, the way the worker does but without SES:
 * for tests of packages written in this repo (the samples, the reference games). Never for code
 * a model wrote outside tests.
 */
export function instanceForTest(
  bundle: import("./package/schema.ts").Bundle,
  options: { readonly seed?: number; readonly gentle?: boolean; readonly save?: unknown } = {},
): (assist: boolean) => import("./core/runtime.ts").GameInstance {
  const modules = bundle.manifest.modules.map((m) => m.path);
  const table = new Function("forge", "console", `return (${bundle.code});`)(api, {}) as unknown;
  if (!Array.isArray(table) || table.length !== modules.length)
    throw new Error("game.js is not a module table");
  type ModuleFn = (require: (name: string) => unknown, exports: Record<string, unknown>) => void;
  const cache = new Map<string, Record<string, unknown>>();
  const load = (path: string): Record<string, unknown> => {
    const cached = cache.get(path);
    if (cached) return cached;
    const fn = table[modules.indexOf(path)] as ModuleFn | undefined;
    if (typeof fn !== "function") throw new Error(`no module ${path}`);
    const exports: Record<string, unknown> = {};
    cache.set(path, exports);
    fn((name) => {
      if (name === "forge:lib" || name.startsWith("forge:lib/")) return api;
      const parts = path.split("/").slice(0, -1);
      for (const seg of name.split("/")) {
        if (seg === "." || seg === "") continue;
        if (seg === "..") parts.pop();
        else parts.push(seg);
      }
      const target = parts.join("/");
      return load(modules.includes(target) ? target : `${target}.ts`);
    }, exports);
    return exports;
  };
  const definition = load(bundle.manifest.entry).default;
  const factory = RUNTIMES[bundle.manifest.family];
  if (!factory) throw new Error(`no runtime for ${bundle.manifest.family}`);
  const schemas = Object.fromEntries(
    Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
  );
  return (assist) =>
    factory({
      definition,
      data: bundle.data,
      schemas,
      textKeys: new Set(Object.keys(bundle.text)),
      textLengths: Object.fromEntries(
        Object.entries(bundle.text).map(([k, v]) => [k, [...v].length]),
      ),
      save: options.save ?? null,
      seed: options.seed ?? 1,
      assist: { invulnerable: assist },
      gentle: options.gentle === true,
      maxSaveBytes: bundle.manifest.save.maxBytes,
    });
}
