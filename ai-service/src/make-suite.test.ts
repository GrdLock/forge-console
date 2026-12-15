import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SUITE, reportMd, rowOf } from "./make-suite.ts";

const entry = SUITE.find((e) => e.id === "pixel-platformer")!;

describe("the make suite's report", () => {
  it("reads a made game's report into a row and a table", () => {
    const dir = mkdtempSync(join(tmpdir(), "suite-"));
    mkdirSync(join(dir, "knight"));
    writeFileSync(
      join(dir, "knight", "make-report.json"),
      JSON.stringify({
        design: {
          title: "Knight",
          family: "platformer",
          style: { style: "pixel" },
          levels: [1, 2, 3],
        },
        levels: [
          { level: "01-gate", won: true, seconds: 120, findings: [] },
          { level: "02-tower", won: true, seconds: 200, findings: [{ kind: "flat", detail: "x" }] },
        ],
        dropped: ["03-top"],
        warnings: ["one level left out"],
        steps: [{ step: "fix 1", ok: true, seconds: 50 }],
        cost: { usd: 3.5, turns: 80 },
        look: { matchesRequest: "partly", styleMatches: true },
      }),
    );
    const row = rowOf(entry, dir, 61);
    expect(row).toMatchObject({
      ok: true,
      levels: "2 of 3",
      fixRounds: 1,
      look: "partly, style shows",
    });
    expect(row.bot).toBe("gate won 120s; tower won 200s (flat)");
    const md = reportMd([row], { provider: "p", profile: "standard" });
    expect(md).toMatch(
      /\| pixel-platformer \| adult \| yes \| platformer \/ pixel \| Knight \| 2 of 3/,
    );
    expect(md).toMatch(/one level left out/);
  });

  it("says why a game wasn't made", () => {
    const dir = mkdtempSync(join(tmpdir(), "suite-"));
    writeFileSync(
      join(dir, "failed.json"),
      JSON.stringify({ kind: "invalid-after-retries", message: "nope", cost: { usd: 1 } }),
    );
    expect(rowOf(entry, dir, 5)).toMatchObject({
      ok: false,
      usd: 1,
      error: "invalid-after-retries: nope",
    });
  });

  it("makes space-b after space-a, for the variety check", () => {
    expect(SUITE.find((e) => e.id === "space-b")?.after).toBe("space-a");
  });
});
