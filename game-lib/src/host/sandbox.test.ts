/* eslint-disable no-restricted-imports -- spawns Node to run the SES probe in its own process */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const probe = fileURLToPath(new URL("../testing/sandbox-probe.ts", import.meta.url));
const run = (): Record<string, { stopped: boolean; definition: Record<string, unknown> }> => {
  const out = execFileSync(process.execPath, [probe], { encoding: "utf8", timeout: 60000 });
  return JSON.parse(out.trim().split("\n").at(-1)!);
};

describe("game code in a real SES compartment (safety layers 2 and 3)", () => {
  const results = run();

  it("25. sees none of the worker's globals, and has no clock or randomness", () => {
    const g = results.globals!;
    expect(g.stopped).toBe(false);
    for (const name of [
      "fetch",
      "self",
      "postMessage",
      "importScripts",
      "navigator",
      "process",
      "XMLHttpRequest",
      "WebSocket",
      "indexedDB",
    ]) {
      expect(g.definition[name], name).toBe("undefined");
    }
    // No clock and no randomness: Date.now() and new Date() are unusable, Math.random() throws.
    expect(["true", "threw"]).toContain(g.definition.dateNow);
    expect(["true", "threw"]).toContain(g.definition.newDate);
    expect(g.definition.random).toBe("threw");
  });

  it("26. the Function and eval routes give the compartment's own global, not the worker's", () => {
    const f = results.functionEscape!;
    expect(f.stopped).toBe(false);
    // Each route either throws or lands in the compartment's own global, which has none of these.
    for (const [route, outcome] of Object.entries(f.definition)) {
      expect(["threw", "undefined"], route).toContain(outcome);
    }
  });

  it("27. require reaches only the library and the game's own modules", () => {
    const r = results.requires!.definition;
    for (const [name, outcome] of Object.entries(r)) expect(outcome, name).toBe("threw");
  });

  it("28. changing a built-in throws (lockdown)", () => {
    const p = results.prototypes!.definition;
    for (const [name, outcome] of Object.entries(p)) expect(outcome, name).toBe("threw");
  });
});
