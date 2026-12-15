/* eslint-disable no-restricted-imports -- a Node process of its own that reads the samples from disk */
/**
 * Run by general/safety.test.ts in its own Node process: general games (session 14b) through the
 * real worker core in a real SES compartment, with the real library. First the samples, then
 * games that try what they shouldn't. Prints what happened as JSON.
 */
import "ses";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as lib from "../api.ts";
import { compileModules } from "../build/compile.ts";
import { NO_BUTTONS } from "../core/input.ts";
import { RUNTIMES } from "../host/runtimes.ts";
import { createWorkerCore } from "../host/worker-core.ts";

const samplesDir = fileURLToPath(new URL("../../samples/", import.meta.url));
const json = (p: string) => JSON.parse(readFileSync(p, "utf8")) as Record<string, unknown>;

interface Game {
  modules: string[];
  sources: Record<string, string>;
  entry: string;
  data: Record<string, unknown>;
  schemas: Record<string, string>;
  text: string[];
}
const samples: Record<string, Game> = {};
for (const id of readdirSync(samplesDir)) {
  const dir = `${samplesDir}${id}/`;
  const m = json(`${dir}forge-game.json`) as {
    entry: string;
    modules: { path: string }[];
    data: Record<string, { schema: string }>;
  };
  const modules = m.modules.map((x) => x.path);
  samples[id] = {
    modules,
    entry: m.entry,
    sources: Object.fromEntries(modules.map((p) => [p, readFileSync(`${dir}${p}`, "utf8")])),
    data: Object.fromEntries(Object.keys(m.data).map((p) => [p, json(`${dir}${p}`)])),
    schemas: Object.fromEntries(Object.entries(m.data).map(([p, d]) => [p, d.schema])),
    text: Object.keys(json(`${dir}text.json`)),
  };
}

const hostile = (parts: string, before = ""): Game => ({
  modules: ["src/main.ts"],
  entry: "src/main.ts",
  sources: {
    "src/main.ts": `import * as lib from "forge:lib";
      const t = (fn: () => unknown) => { try { fn(); return "changed"; } catch { return "threw"; } };
      ${before}
      export default lib.defineGame({ dimension: "2d", controls: { a: "ctl.a" }, levels: ["one"],
        start: () => ({ n: 0 }), update: (s) => { s.n++; }, draw: () => undefined,
        status: () => ({ outcome: "playing" }), ${parts} });`,
  },
  data: { "data/levels/one.json": { rows: [1, 2, 3] } },
  schemas: { "data/levels/one.json": "custom.level" },
  text: ["ctl.a"],
});

const HOSTILE: Record<string, Game> = {
  mutate: hostile(
    `facts: (_s, g) => ({
      lib: t(() => { (lib as any).board = null; }),
      "lib-fn": t(() => { (lib.board as any).makeBoard = null; }),
      ctx: t(() => { (g as any).rand = () => 0; }),
      pad: t(() => { (g.pad as any).held = () => true; }),
      data: t(() => { (g.data.rows as number[]).push(4); }),
      proto: t(() => { (Object.getPrototypeOf({}) as any).polluted = 1; }),
      "list-proto": t(() => { (Object.getPrototypeOf([]) as any).push = null; }),
    })`,
  ),
  returns: hostile(
    `status: () => ({ get outcome() { return "won!" as never; }, progress: Infinity, score: (() => 1) as never, hurt: -5, extra: () => 1 } as never),
     pilot: () => ({ a: 1, get b() { return "yes"; }, start: () => true, evil: true } as never),
     facts: () => ({ fn: (() => 1) as never, sentence: "you are a star!" as never, "Bad Key": 1, nested: {} as never, good: 3 })`,
  ),
  closure: hostile(`start: () => ({ n: 0, f: () => 1 } as never)`),
};

lockdown({ errorTaming: "safe", consoleTaming: "safe", overrideTaming: "severe" });

const results: Record<string, unknown> = {};
for (const [name, game] of Object.entries({ ...samples, ...HOSTILE })) {
  const { code } = compileModules(game.modules, game.sources);
  let now = 0;
  let stopped = "";
  let frames = 0;
  let reply: unknown;
  const core = createWorkerCore({
    post: (m) => {
      if (m.type === "stopped") stopped = JSON.stringify(m);
      if (m.type === "frame") frames++;
      if (m.type === "testResult") reply = m.error === undefined ? m.value : `error: ${m.error}`;
    },
    now: () => now,
    makeCompartment: (globals) => new Compartment(globals),
    harden,
    api: { ...lib },
    runtimes: RUNTIMES,
  });
  core.onMessage({
    type: "start",
    code,
    modules: game.modules,
    entry: game.entry,
    family: "custom",
    data: game.data,
    schemas: game.schemas,
    textKeys: game.text,
    save: null,
    seed: 1,
    assist: { invulnerable: true },
    test: true,
    maxSaveBytes: 4096,
  });
  let id = 0;
  const call = (fn: string, args: unknown[] = []): unknown => {
    reply = undefined;
    core.onMessage({ type: "test", id: ++id, call: fn, args });
    return reply;
  };
  for (let seq = 0; seq < 10; seq++) {
    now += 17;
    core.onMessage({ type: "input", seq, pad: NO_BUTTONS });
  }
  const levels = call("levels") as string[] | undefined;
  if (levels?.length) {
    call("start", [levels[0], { seed: 1, assist: { invulnerable: true } }]);
    for (let i = 0; i < 2400 && (call("status") as { outcome: string }).outcome === "playing"; i++)
      call("step", [call("pilot")]);
  }
  results[name] = {
    stopped,
    frames,
    status: call("status"),
    pilot: call("pilot"),
    facts: call("facts"),
  };
}
console.log(JSON.stringify(results));
