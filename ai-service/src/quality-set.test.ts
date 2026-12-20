import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { partialOf, peersOf } from "./make-suite.ts";
import { ACCEPT, JUDGE_STYLES, QUALITY_SUITE } from "./quality-set.ts";

describe("the quality tier's requests", () => {
  const by = (g: string) => QUALITY_SUITE.filter((e) => e.group === g);

  it("has the planned groups and 45 games", () => {
    expect(QUALITY_SUITE).toHaveLength(45);
    expect(by("style")).toHaveLength(12);
    expect(by("unstyled")).toHaveLength(8);
    expect(by("trap")).toHaveLength(5);
    expect(by("pair")).toHaveLength(12);
    expect(by("matrix")).toHaveLength(8);
  });

  it("has unique ids and every `after` names a game of the set", () => {
    const ids = QUALITY_SUITE.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of QUALITY_SUITE) if (e.after) expect(ids).toContain(e.after);
  });

  it("makes each pair's second game after its first, in the same mode", () => {
    for (const b of QUALITY_SUITE.filter((e) => e.id.endsWith("-b") && e.pair)) {
      const a = QUALITY_SUITE.find((e) => e.id === b.after)!;
      expect(a.pair).toBe(b.pair);
      expect(a.mode).toBe(b.mode);
    }
    expect(by("pair").filter((e) => e.after)).toHaveLength(6);
  });

  it("names a style to judge for every style request, and knows what the judge may say", () => {
    for (const e of by("style")) {
      expect(JUDGE_STYLES).toContain(e.asked);
      expect(ACCEPT[e.asked as (typeof JUDGE_STYLES)[number]]).toContain(e.asked);
    }
    // cartoon is asked for once, and only the cartoon request may be judged cartoon
    expect(by("style").filter((e) => e.asked === "cartoon")).toHaveLength(1);
  });

  it("builds on Standard or Deep only in the matrix and the horror trap", () => {
    const heavy = QUALITY_SUITE.filter((e) => e.profile);
    expect(heavy.every((e) => e.group === "matrix" || e.id === "tr-wexley")).toBe(true);
    expect(heavy.filter((e) => e.profile === "deep")).toHaveLength(3);
  });

  it("runs the unstyled set as designs only, with five adult and three kid", () => {
    expect(by("unstyled").every((e) => e.designOnly)).toBe(true);
    expect(by("unstyled").filter((e) => e.mode === "adult")).toHaveLength(5);
  });
});

describe("who a game is compared with", () => {
  const by = (id: string) => QUALITY_SUITE.find((e) => e.id === id)!;
  const ids = (id: string) => peersOf(by(id), QUALITY_SUITE).map((e) => e.id);

  it("leaves out a repeat of its own request (the matrix)", () => {
    expect(ids("mx-rally-deep")).not.toContain("st-rally");
    expect(ids("mx-rally-deep")).not.toContain("mx-rally-standard");
    expect(ids("mx-rally-deep")).toContain("st-gritty-racer");
  });

  it("keeps a pair's other game, though the words are the same", () => {
    expect(ids("pr-space-b")).toContain("pr-space-a");
    expect(ids("pr-space-b")).not.toContain("pr-space-b");
  });
});

describe("a cut-off attempt", () => {
  it("is read from the checkpoint, and a finished game is not", () => {
    const dir = mkdtempSync(join(tmpdir(), "partial-"));
    expect(partialOf(join(dir, "none"))).toBeNull();
    const cut = join(dir, "cut");
    mkdirSync(join(cut, "checkpoints"), { recursive: true });
    writeFileSync(
      join(cut, "checkpoints", "x.json"),
      JSON.stringify({ cost: { usd: 1.5, seconds: 120 } }),
    );
    expect(partialOf(cut)).toEqual({ usd: 1.5, minutes: 2, why: "cut off" });
    const done = join(dir, "done");
    mkdirSync(join(done, "game"), { recursive: true });
    writeFileSync(join(done, "game", "make-report.json"), "{}");
    expect(partialOf(done)).toBeNull();
    const failed = join(dir, "failed");
    mkdirSync(failed);
    writeFileSync(
      join(failed, "failed.json"),
      JSON.stringify({ kind: "over-budget", cost: { usd: 3, seconds: 60 } }),
    );
    expect(partialOf(failed)).toEqual({ usd: 3, minutes: 1, why: "over-budget" });
  });
});
