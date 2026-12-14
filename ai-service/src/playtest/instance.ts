/**
 * Makes a running game from a bundle the way the console's worker does (game-lib's
 * `worker-core.ts`): `game.js` is evaluated in a compartment whose only globals are the library,
 * its modules may require only `forge:lib` and each other, and the family's runtime is made from
 * what the entry module exports. Unlike the worker, errors keep their text: they go back to the
 * model that wrote the game, never to a player.
 */
import type { Bundle, GameInstance, RuntimeFactory } from "@forge/game-lib";
import type { InstanceFor } from "./core.ts";

export interface SandboxParts {
  /** A fresh sandbox whose only globals are these (SES `new Compartment(globals)` in the child). */
  makeCompartment(globals: Record<string, unknown>): { evaluate(code: string): unknown };
  harden<T>(value: T): T;
  /** What `require("forge:lib")` gives. */
  readonly api: Record<string, unknown>;
  readonly runtimes: Readonly<Record<string, RuntimeFactory>>;
}

type ModuleFn = (require: (name: string) => unknown, exports: Record<string, unknown>) => void;

const isLib = (name: string): boolean => name === "forge:lib" || name.startsWith("forge:lib/");

function resolve(from: string, spec: string): string {
  const parts = from.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/** What the entry module exports as its default (the `define…` call's result). */
export function loadDefinition(bundle: Bundle, parts: SandboxParts): unknown {
  const compartment = parts.makeCompartment({
    forge: parts.harden(parts.api),
    console: parts.harden({}),
  });
  const modules = bundle.manifest.modules.map((m) => m.path);
  const table = compartment.evaluate(bundle.code);
  if (!Array.isArray(table) || table.length !== modules.length)
    throw new Error("game.js is not a module table");
  const cache = new Map<string, Record<string, unknown>>();
  const load = (path: string): Record<string, unknown> => {
    const cached = cache.get(path);
    if (cached) return cached;
    const index = modules.indexOf(path);
    const fn = table[index] as ModuleFn | undefined;
    if (index < 0 || typeof fn !== "function") throw new Error(`no module ${path}`);
    const exports: Record<string, unknown> = {};
    cache.set(path, exports);
    fn((name) => {
      if (typeof name !== "string") throw new Error("bad require");
      if (isLib(name)) return parts.api;
      if (name.startsWith("./") || name.startsWith("../")) {
        const target = resolve(path, name);
        return load(modules.includes(target) ? target : `${target}.ts`);
      }
      throw new Error(`${path} imports "${name}": only forge:lib and the game's own modules`);
    }, exports);
    return exports;
  };
  const entry = load(bundle.manifest.entry);
  if (entry.default === undefined)
    throw new Error(`${bundle.manifest.entry} has no default export`);
  return entry.default;
}

export function instanceMaker(
  bundle: Bundle,
  parts: SandboxParts,
  options: { readonly seed?: number; readonly gentle?: boolean } = {},
): InstanceFor {
  const definition = loadDefinition(bundle, parts);
  const factory = parts.runtimes[bundle.manifest.family];
  if (!factory) throw new Error(`the library has no runtime for "${bundle.manifest.family}"`);
  const schemas = Object.fromEntries(
    Object.entries(bundle.manifest.data).map(([p, d]) => [p, d.schema]),
  );
  const textLengths = Object.fromEntries(
    Object.entries(bundle.text).map(([k, v]) => [k, [...v].length]),
  );
  return (assist): GameInstance =>
    factory({
      definition,
      data: bundle.data,
      schemas,
      textKeys: new Set(Object.keys(bundle.text)),
      textLengths,
      save: null,
      seed: options.seed ?? 1,
      assist: { invulnerable: assist },
      gentle: options.gentle === true,
      maxSaveBytes: bundle.manifest.save.maxBytes,
    });
}
