import { describe, expect, it } from "vitest";
import { MAX_SCRIPT_LENGTH, parseScript, ScriptSyntaxError, stringLiterals } from "./parse.ts";
import {
  fn,
  fromPlain,
  runScript,
  ScriptError,
  toPlain,
  type HostObject,
  type Value,
} from "./run.ts";

/** Run a script with a `log` function and a `vars` host object; returns what it logged and the vars. */
function run(src: string, steps = 10_000, start: Record<string, number> = {}) {
  const logged: unknown[] = [];
  const vars = new Map(Object.entries(start));
  const host: HostObject = {
    kind: "host",
    name: "vars",
    get: (k) => vars.get(k) ?? null,
    set: (k, v, at) => {
      if (typeof v !== "number") throw new ScriptError("vars hold numbers", at);
      vars.set(k, v);
    },
  };
  const globals = new Map<string, Value>([
    ["log", fn("log", (args) => (logged.push(...args.map(toPlain)), null))],
    ["vars", host],
    ["score", 7],
  ]);
  const budget = { steps };
  runScript(parseScript(src), globals, budget);
  return { logged, vars: Object.fromEntries(vars), stepsLeft: budget.steps };
}

describe("Forge Script syntax", () => {
  it("reports the line and column of a mistake", () => {
    try {
      parseScript("let a = 1;\nlet b = (2 + ;");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ScriptSyntaxError);
      expect((e as Error).message).toBe('line 2, column 14: unexpected ";"');
    }
  });

  it.each([
    ["function f() {}", '"function" isn\'t part of Forge Script'],
    ["let x = `hi`", "template strings"],
    ["new Thing()", '"new" isn\'t part of Forge Script'],
    ['let s = "open', "never closed"],
    ["if (x) { y()", "never closed"],
    ["return 5", "can't give back a value"],
    ["const a;", "a const needs a value"],
    ["1 = 2", "only a name or a field"],
    ["let a = " + "(".repeat(60) + "1" + ")".repeat(60), "nested too deeply"],
  ])("rejects %s", (src, message) => {
    expect(() => parseScript(src)).toThrow(message);
  });

  it("refuses scripts that are too long", () => {
    expect(() => parseScript("x;".repeat(MAX_SCRIPT_LENGTH))).toThrow("at most");
  });

  it("collects every text literal, so kid mode can check what a script might show", () => {
    const program = parseScript(`
      if (score > 3) say({ text: "Well done!" });
      else say("Keep going", 'still');
      let m = { a: ["deep text"] };`);
    expect(stringLiterals(program)).toEqual(["Well done!", "Keep going", "still", "deep text"]);
  });
});

describe("Forge Script runs", () => {
  it("does arithmetic, comparisons, logic and ternaries", () => {
    const { logged } = run(`
      log(1 + 2 * 3, (1 + 2) * 3, 7 % 3, 10 / 4, -score, !0);
      log(3 < 4, 3 >= 4, 1 == 1, 1 === 1, 1 != 2, "a" == "a", 1 == "1");
      log(0 || 5, 2 && 3, null || "x", score > 5 ? "big" : "small");`);
    expect(logged).toEqual([
      7,
      9,
      1,
      2.5,
      -7,
      true,
      true,
      false,
      true,
      true,
      true,
      true,
      false,
      5,
      3,
      "x",
      "big",
    ]);
  });

  it("runs loops, break, continue and nested blocks", () => {
    const { logged } = run(`
      let total = 0;
      for (let i = 0; i < 10; i++) { if (i % 2 == 0) continue; if (i > 7) break; total += i; }
      let n = 0;
      while (true) { n++; if (n >= 4) break; }
      log(total, n);`);
    expect(logged).toEqual([1 + 3 + 5 + 7, 4]);
  });

  it("reads and writes objects, lists and the game's vars", () => {
    const { logged, vars } = run(
      `
      let bag = { coins: 2, items: ["key"] };
      bag.coins += 3; bag.items[1] = "map"; bag["gems"] = 1;
      log(bag, bag.items.length, bag.nothing);
      vars.keys = vars.keys + 1; vars.doors++;`,
      10_000,
      { keys: 2, doors: 0 },
    );
    expect(logged).toEqual([{ coins: 5, items: ["key", "map"], gems: 1 }, 2, null]);
    expect(vars).toEqual({ keys: 3, doors: 1 });
  });

  it("stops at return", () => {
    expect(run(`log(1); if (score > 0) return; log(2);`).logged).toEqual([1]);
  });

  it("counts every step exactly and stops an endless loop", () => {
    // let(1) + num(1); expr stmt(1) + call(1) + ident(1) + ident arg(1) = 6
    expect(run("let a = 1; log(a);", 100).stepsLeft).toBe(94);
    expect(() => run("while (true) {}", 500)).toThrow("ran out of steps");
    expect(() => run("let a = []; for (let i = 0; ; i++) a[i] = i;", 1_000_000)).toThrow(
      "can't be set",
    );
  });

  it("is the same every time", () => {
    const src = "let x = 1; for (let i = 0; i < 20; i++) x = (x * 31 + i) % 1000; log(x);";
    expect(run(src)).toEqual(run(src));
  });

  it("keeps text from being built or joined", () => {
    expect(() => run(`log("a" + "b")`)).toThrow("text can't be joined");
    expect(() => run(`log("a" + 1)`)).toThrow("text can't be joined");
    expect(() => run(`log("a" * 2)`)).toThrow("works on numbers");
  });

  it("can't reach anything the game didn't hand it", () => {
    expect(() => run("log(globalThis)")).toThrow('"globalThis" isn\'t known here');
    expect(() => run("log(process)")).toThrow("isn't known here");
    expect(() => run("log(score.constructor)")).toThrow("has no field");
    expect(() => run("log(log.call)")).toThrow("has no fields");
    expect(
      () => run('let o = {}; log(o.__proto__, o["constructor"], o.toString)').logged,
    ).not.toThrow();
    expect(run('let o = {}; log(o.__proto__, o["constructor"], o.toString)').logged).toEqual([
      null,
      null,
      null,
    ]);
    expect(() => run("let o = {}; o.toString()")).toThrow("null can't be called");
  });

  it("keeps the game's own names read-only", () => {
    expect(() => run("score = 100")).toThrow("use addScore");
    expect(() => run("let score = 1")).toThrow("belongs to the game");
    expect(() => run("vars.keys = 'lots'")).toThrow("vars hold numbers");
    expect(() => run("const a = 1; a = 2")).toThrow("is a const");
    expect(() => run("b = 2")).toThrow("make it first with let");
  });

  it("scopes names to their block", () => {
    expect(() => run("if (true) { let inner = 1; } log(inner);")).toThrow("isn't known");
    expect(() => run("let a = 1; let a = 2;")).toThrow("already made");
  });

  it("turns plain data into script values and back", () => {
    const data = { a: 1, b: [true, null, "x"], c: { d: 2 } };
    expect(toPlain(fromPlain(data))).toEqual(data);
  });
});
