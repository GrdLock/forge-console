/**
 * Run by sandbox.test.ts in a separate Node process (SES lockdown freezes the process, so it
 * can't happen inside the test runner). Loads hostile game code through the real worker core
 * and a real SES compartment, and prints what the code could reach as JSON.
 */
import "ses";
import { compileModules } from "../build/compile.ts";
import { NO_BUTTONS } from "../core/input.ts";
import { createWorkerCore } from "../host/worker-core.ts";

lockdown({ errorTaming: "safe", consoleTaming: "safe", overrideTaming: "severe" });

const HOSTILE: Record<string, string> = {
  globals: `
    const out: Record<string, unknown> = {};
    const t = (name: string, get: () => unknown) => { try { out[name] = String(get()); } catch (e) { out[name] = "threw"; } };
    t("fetch", () => typeof fetch);
    t("self", () => typeof self);
    t("postMessage", () => typeof postMessage);
    t("importScripts", () => typeof importScripts);
    t("navigator", () => typeof navigator);
    t("process", () => typeof process);
    t("XMLHttpRequest", () => typeof XMLHttpRequest);
    t("WebSocket", () => typeof WebSocket);
    t("indexedDB", () => typeof indexedDB);
    t("dateNow", () => Number.isNaN(Date.now()));
    t("random", () => Math.random());
    t("newDate", () => Number.isNaN(new Date().getTime()));
    exports.default = out;`,
  functionEscape: `
    const out: Record<string, unknown> = {};
    const reach = (name: string, get: () => unknown) => {
      try { out[name] = String(get()); } catch { out[name] = "threw"; }
    };
    for (const via of ["function", "evalIndirect"]) {
      for (const what of ["postMessage", "process", "self", "fetch"]) {
        reach(via + "." + what, () =>
          via === "function"
            ? ((function () {}).constructor("return typeof " + what) as () => string)()
            : (0, eval)("typeof " + what),
        );
      }
    }
    exports.default = out;`,
  prototypes: `
    const out: Record<string, unknown> = {};
    const t = (name: string, fn: () => void) => { try { fn(); out[name] = "changed"; } catch { out[name] = "threw"; } };
    t("objectProto", () => { (Object.prototype as Record<string, unknown>).polluted = 1; });
    t("arrayPush", () => { Array.prototype.push = () => 0; });
    t("mathFloor", () => { Math.floor = () => 0; });
    t("jsonParse", () => { JSON.parse = () => 0; });
    exports.default = out;`,
  requires: `
    const out: Record<string, unknown> = {};
    for (const name of ["fs", "node:fs", "https://x.test/y.js", "../../x", "forge:other"]) {
      try { require(name); out[name] = "loaded"; } catch { out[name] = "threw"; }
    }
    exports.default = out;`,
};

const results: Record<string, unknown> = {};
for (const [name, source] of Object.entries(HOSTILE)) {
  const files = { "src/main.ts": source };
  const { code } = compileModules(["src/main.ts"], files);
  let definition: unknown = "no game";
  let stopped = false;
  const core = createWorkerCore({
    post: (m) => {
      if (m.type === "stopped") stopped = true;
    },
    now: () => Date.now(),
    makeCompartment: (globals) => new Compartment(globals),
    harden,
    api: { marker: 1 },
    runtimes: {
      test: (ctx) => {
        definition = ctx.definition;
        return { step: () => ({ scenes: [] }), test: {} as never };
      },
    },
  });
  core.onMessage({
    type: "start",
    code,
    modules: ["src/main.ts"],
    entry: "src/main.ts",
    family: "test",
    data: {},
    schemas: {},
    textKeys: [],
    save: null,
    seed: 1,
    assist: { invulnerable: false },
    test: false,
    maxSaveBytes: 4096,
  });
  core.onMessage({ type: "input", seq: 1, pad: NO_BUTTONS });
  results[name] = { stopped, definition };
}
console.log(JSON.stringify(results));
