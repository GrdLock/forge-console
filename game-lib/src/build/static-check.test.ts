import { describe, expect, it } from "vitest";
import { compileModules } from "./compile.ts";
import { BANNED_NAMES, staticCheck } from "./static-check.ts";

const src = (code: string, keys: string[] = ["hud.hello"]) =>
  staticCheck({ "src/main.ts": code }, { textKeys: new Set(keys), mode: "source" });
const rules = (code: string) => src(code).map((f) => f.rule);

describe("the static code check (safety layer 5)", () => {
  it("passes ordinary game code", () => {
    expect(
      src(
        `import { defineGame } from "forge:lib";\nimport { x } from "./other.ts";\nconst k = "hud.hello";\nexport default defineGame({ x, k, n: [1, 2].map((v) => v * 2) });`,
      ),
    ).toEqual([]);
  });

  it("18. refuses each banned name as an identifier, a property and a computed string", () => {
    for (const name of BANNED_NAMES) {
      if (name === "arguments") continue; // not a valid binding in strict code
      const asIdentifier = src(`const a = ${name};`);
      const asProperty = src(`const a = {}; const b = a.${name};`);
      const asString = src(`const a = {}; const b = a["${name}"];`);
      expect(asIdentifier.length, `${name} as an identifier`).toBeGreaterThan(0);
      expect(asProperty.length, `${name} as a property`).toBeGreaterThan(0);
      expect(asString.length, `${name} as a string`).toBeGreaterThan(0);
    }
    expect(src("function f() { return arguments; }").length).toBeGreaterThan(0);
    expect(rules("with (a) { b; }")).toContain("banned");
    expect(rules("debugger;")).toContain("banned");
    // The classic ways out.
    expect(src(`const f = (() => 1).constructor("return this")();`).length).toBeGreaterThan(0);
    expect(src(`[].constructor.constructor("x")();`).length).toBeGreaterThan(0);
    expect(src(`const x = this.__proto__;`).length).toBeGreaterThan(0);
  });

  it("19. refuses dynamic import() and import.meta", () => {
    expect(rules(`const m = import("forge:lib");`)).toContain("import");
    expect(rules(`const u = import.meta.url;`)).toContain("import");
  });

  it("20. refuses imports from anywhere but forge:lib and the game's own modules", () => {
    for (const spec of [
      "pixi.js",
      "node:fs",
      "../../../shell/src/x.ts",
      "https://evil.test/x.js",
      "@forge/game-lib",
      "fs",
      "/etc/passwd",
      "forge:other",
    ]) {
      expect(rules(`import "${spec}";`), spec).toContain("import");
    }
    expect(rules(`export * from "node:fs";`)).toContain("import");
    expect(rules(`import x = require("fs");`)).toContain("import");
    expect(rules(`const a = require("fs");`)).toContain("import");
    expect(src(`import "forge:lib/racing";`)).toEqual([]);
  });

  it("21. refuses template literals, tagged or not", () => {
    expect(rules("const a = `hello`;")).toContain("template");
    expect(rules("const a = `v ${1}`;")).toContain("template");
    expect(rules("const a = String.raw`x`;")).toContain("template");
  });

  it("22. refuses a string that is not a text key or a short id", () => {
    expect(rules(`const a = "Hello";`)).toContain("string");
    expect(rules(`const a = "a b";`)).toContain("string");
    expect(rules(`const a = "${"a".repeat(41)}";`)).toContain("string");
    expect(src(`const a = "${"a".repeat(40)}";`)).toEqual([]);
    // A long text key is fine because it is a key.
    const longKey = "level.1-1.sign.first-steps.jump-over-the-gap-it-is-fun";
    expect(src(`const a = "${longKey}";`, [longKey])).toEqual([]);
    expect(rules(`const o = { "Not Ok": 1 };`)).toContain("string");
  });

  it("22b. allows a #rrggbb colour and nothing longer or shorter", () => {
    expect(src(`const c = "#ffd75e";`)).toEqual([]);
    expect(rules(`const c = "#ffd75";`)).toContain("string");
    expect(rules(`const c = "#ffd75e0";`)).toContain("string");
    expect(rules(`const c = "#fun stuff";`)).toContain("string");
  });

  it("22c. allows an empty string, and not a blank one", () => {
    expect(src(`const c = "";`)).toEqual([]);
    expect(rules(`const c = " ";`)).toContain("string");
  });

  it("23. refuses regular expression literals", () => {
    expect(rules("const r = /Hello/;")).toContain("regex");
  });

  it("refuses code that doesn't parse, and require with a computed name in compiled code", () => {
    expect(rules("const = ;")).toContain("syntax");
    const compiled = (code: string) =>
      staticCheck({ "game.js": code }, { textKeys: new Set(), mode: "compiled" });
    expect(compiled('const a = require("forge:lib");')).toEqual([]);
    expect(compiled("const a = require(name);").length).toBeGreaterThan(0);
    expect(compiled('const a = require("fs");').length).toBeGreaterThan(0);
  });

  it("compiled output of ordinary code passes the compiled check", () => {
    const sources = {
      "src/main.ts": `import { defineGame } from "forge:lib";\nimport { a } from "./a.ts";\nexport default defineGame({ a, name: "hud.hello" });`,
      "src/a.ts": `export const a: number = 1;\nexport class K { constructor(public n: number) {} }`,
    };
    const { code, errors } = compileModules(["src/main.ts", "src/a.ts"], sources);
    expect(errors).toEqual([]);
    expect(
      staticCheck({ "game.js": code }, { textKeys: new Set(["hud.hello"]), mode: "compiled" }),
    ).toEqual([]);
  });
});
