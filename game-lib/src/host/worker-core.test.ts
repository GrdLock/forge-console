import { describe, expect, it } from "vitest";
import { compileModules } from "../build/compile.ts";
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import type { GameInstance, RuntimeFactory } from "../core/runtime.ts";
import { BUDGET, type WorkerEnv, createWorkerCore } from "./worker-core.ts";
import type { WorkerMessage } from "./messages.ts";

/** A fake clock the test moves by hand, and a runtime whose steps cost what the test says. */
function setup(
  stepCost: () => number,
  sources: Record<string, string> = {},
  levelOn: (n: number) => boolean = () => false,
) {
  let t = 0;
  const posted: WorkerMessage[] = [];
  const stepsRun: number[] = [];
  const stepPads: PadState[] = [];
  const runtime: RuntimeFactory = (ctx) =>
    ({
      step(pad: PadState) {
        stepPads.push(pad);
        stepsRun.push(1);
        t += stepCost();
        return {
          scenes: [
            ...(levelOn(stepsRun.length) ? [{ type: "level3d" } as never] : []),
            { type: "frame", tick: stepsRun.length } as never,
          ],
          ...(stepsRun.length === 1 ? { save: { n: 1 } } : {}),
        };
      },
      test: { levels: () => ["a"], definition: () => ctx.definition } as never,
    }) as GameInstance;
  const env: WorkerEnv = {
    post: (m) => posted.push(m),
    now: () => t,
    makeCompartment: (globals) => ({
      evaluate: (code) =>
        new Function(...Object.keys(globals), `return (${code});`)(...Object.values(globals)),
    }),
    harden: (v) => v,
    api: { marker: 1 },
    runtimes: { test: runtime },
  };
  const core = createWorkerCore(env);
  const files = { "src/main.ts": "exports.default = { ok: true };", ...sources };
  const order = Object.keys(files);
  const { code } = compileModules(order, files as Record<string, string>);
  const start = (over: Record<string, unknown> = {}) =>
    core.onMessage({
      type: "start",
      code,
      modules: order,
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
      ...over,
    });
  /** One page frame: 1/60 s passes in the real world, then the page sends its input. */
  const frame = (seq: number) => {
    t += 1000 / 60;
    core.onMessage({ type: "input", seq, pad: NO_BUTTONS });
  };
  return {
    core,
    posted,
    stepsRun,
    stepPads,
    start,
    frame,
    advance: (ms: number) => (t += ms),
    clock: () => t,
  };
}

describe("the worker core", () => {
  it("a press that comes and goes between two steps is still seen by the next one", () => {
    // a 120 Hz page sends an input every 1/120 s and the game steps every 1/60 s
    const s = setup(() => 0);
    s.start();
    const input = (pad: PadState, ms: number) => {
      s.advance(ms);
      s.core.onMessage({ type: "input", seq: 1, pad });
    };
    input(NO_BUTTONS, 1000 / 60);
    input(NO_BUTTONS, 1000 / 120);
    const before = s.stepPads.length;
    input({ ...NO_BUTTONS, b: true }, 1000 / 120); // a tap: down for one page frame only
    input(NO_BUTTONS, 1000 / 120);
    input(NO_BUTTONS, 1000 / 120);
    input(NO_BUTTONS, 1000 / 120);
    const seen = s.stepPads.slice(before).filter((p) => p.b);
    expect(seen).toHaveLength(1);
    // and a held button is not made longer than it was held
    input({ ...NO_BUTTONS, a: true }, 1000 / 60);
    input({ ...NO_BUTTONS, a: true }, 1000 / 60);
    input(NO_BUTTONS, 1000 / 60);
    input(NO_BUTTONS, 1000 / 60);
    expect(s.stepPads.filter((p) => p.a)).toHaveLength(2);
  });

  it("runs the game's code, says ready and posts frames", () => {
    const w = setup(() => 0.1);
    w.start();
    expect(w.posted[0]).toEqual({ type: "ready" });
    w.frame(1);
    expect(w.posted.some((m) => m.type === "frame")).toBe(true);
  });

  it("passes the entry module's default export to the runtime", () => {
    const w = setup(() => 0.1);
    w.start({ test: true });
    w.core.onMessage({ type: "test", id: 5, call: "definition", args: [] });
    expect(w.posted.at(-1)).toMatchObject({ type: "testResult", id: 5, value: { ok: true } });
  });

  it("27. require resolves the library and the game's modules, and nothing else", () => {
    const w = setup(() => 0, {
      "src/a.ts": `import { marker } from "forge:lib"; export const a = marker;`,
      "src/main.ts": `import { a } from "./a.ts"; exports_default(a);`,
    });
    // main uses a helper that isn't there: it must stop, not crash the page
    w.start();
    expect(w.posted.at(-1)).toMatchObject({ type: "stopped", reason: "error" });

    const ok = setup(() => 0, {
      "src/a.ts": `import { marker } from "forge:lib"; export const a = marker;`,
      "src/main.ts": `import { a } from "./a.ts"; export default { a };`,
    });
    ok.start({ test: true });
    ok.core.onMessage({ type: "test", id: 1, call: "definition", args: [] });
    expect(ok.posted.at(-1)).toMatchObject({ type: "testResult", value: { a: 1 } });

    for (const bad of ["fs", "node:fs", "https://x.test/y.js", "../../../x.ts", "forge:other"]) {
      const b = setup(() => 0, {
        "src/main.ts": `const m = require(${JSON.stringify(bad)}); export default {};`,
      });
      b.start();
      expect(b.posted.at(-1), bad).toMatchObject({ type: "stopped" });
    }
  });

  it("29. 30 overruns in a row stop the worker", () => {
    const w = setup(() => BUDGET.stepMs + 1);
    w.start();
    for (
      let i = 1;
      i <= BUDGET.overrunsInARow + 5 && !w.posted.some((m) => m.type === "stopped");
      i++
    )
      w.frame(i);
    expect(w.posted.at(-1)).toMatchObject({ type: "stopped", reason: "slow" });
    expect(w.stepsRun.length).toBe(BUDGET.overrunsInARow);
    // Once stopped, it never steps again.
    const n = w.stepsRun.length;
    w.frame(999);
    expect(w.stepsRun.length).toBe(n);
  });

  it("a slow step now and then does not stop it", () => {
    let i = 0;
    const w = setup(() => (i++ % 2 === 0 ? BUDGET.stepMs + 5 : 1));
    w.start();
    for (let n = 1; n <= 200; n++) w.frame(n);
    expect(w.posted.some((m) => m.type === "stopped")).toBe(false);
  });

  it("the step that builds a new world may take longer than an ordinary step, and is not an overrun", () => {
    // step 3 builds a level and costs 1.5 s (a slow CPU); the others cost 1 ms
    const s = setup(
      () => (s.stepsRun.length === 3 ? 1500 : 1),
      {},
      (n) => n === 3,
    );
    s.start();
    for (let i = 1; i <= 12; i++) s.frame(i);
    expect(s.posted.some((m) => m.type === "stopped")).toBe(false);
    const level = s.posted.find((m) => m.type === "level");
    expect(level).toMatchObject({ type: "level", ms: 1500 });
    // the time it took is not played back as catch-up, and is not in the step statistics
    expect(s.stepsRun.length).toBeLessThanOrEqual(13);
    const last = [...s.posted].reverse().find((m) => m.type === "frame");
    expect(last).toMatchObject({ stepMs: { max: 1 } });
  });

  it("a level build over its own limit stops the worker, and an ordinary slow step still does", () => {
    const build = setup(
      () => BUDGET.levelStepMs + 1,
      {},
      () => true,
    );
    build.start();
    build.frame(1);
    expect(build.posted.at(-1)).toMatchObject({ type: "stopped", reason: "slow" });
    const plain = setup(() => BUDGET.hardStopMs + 1);
    plain.start();
    plain.frame(1);
    expect(plain.posted.at(-1)).toMatchObject({
      type: "stopped",
      reason: "slow",
      ms: BUDGET.hardStopMs + 1,
    });
  });

  it("30. one step over 250 ms stops it at once", () => {
    const w = setup(() => BUDGET.hardStopMs + 1);
    w.start();
    w.frame(1);
    expect(w.posted.at(-1)).toMatchObject({ type: "stopped", reason: "slow" });
    expect(w.stepsRun.length).toBe(1);
  });

  it("a game that throws is stopped with no error text", () => {
    const w = setup(() => 0, {
      "src/main.ts": `throw new Error("Hello kids, here is some text");`,
    });
    w.start();
    const last = w.posted.at(-1);
    expect(last).toEqual({ type: "stopped", reason: "error" });
    expect(JSON.stringify(w.posted)).not.toContain("Hello kids");
  });

  it("35. ignores test messages unless the page asked for the test interface", () => {
    const w = setup(() => 0);
    w.start({ test: false });
    const before = w.posted.length;
    w.core.onMessage({ type: "test", id: 1, call: "levels", args: [] });
    expect(w.posted.length).toBe(before);
    const t = setup(() => 0);
    t.start({ test: true });
    t.core.onMessage({ type: "test", id: 1, call: "levels", args: [] });
    expect(t.posted.at(-1)).toMatchObject({ type: "testResult", value: ["a"] });
    t.core.onMessage({ type: "test", id: 2, call: "constructor", args: [] });
    expect(t.posted.at(-1)).toMatchObject({ type: "testResult", id: 2, error: expect.any(String) });
  });

  it("drops a save over the limit, passes one under it", () => {
    const w = setup(() => 0);
    w.start({ maxSaveBytes: 4096 });
    w.frame(1);
    expect(w.posted.some((m) => m.type === "save")).toBe(true);
    const small = setup(() => 0);
    small.start({ maxSaveBytes: 2 });
    small.frame(1);
    expect(small.posted.some((m) => m.type === "save")).toBe(false);
  });

  it("ignores messages of an unknown shape and does not step while paused", () => {
    const w = setup(() => 0);
    w.start();
    w.core.onMessage({ type: "nonsense" });
    w.core.onMessage(null);
    w.core.onMessage({ type: "input" });
    expect(w.stepsRun.length).toBe(0);
    w.core.onMessage({ type: "pause" });
    w.frame(1);
    expect(w.stepsRun.length).toBe(0);
    w.core.onMessage({ type: "resume" });
    w.frame(2);
    expect(w.stepsRun.length).toBe(1);
  });
});
