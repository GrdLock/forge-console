import { describe, expect, it } from "vitest";
import REFERENCES from "../examples/fingerprints.json" with { type: "json" };
import { assemble } from "./assemble.ts";
import { platformer } from "./families/platformer.ts";
import { testDesign } from "../testing/design.ts";
import { platformerDraft } from "../testing/platformer-draft.ts";
import { type Fingerprint, fingerprint, tileWindows, varietyFindings } from "./variety.ts";

const refs = REFERENCES as Fingerprint[];

describe("the variety check", () => {
  it("the reference games are not copies of each other", () => {
    for (const r of refs) expect(varietyFindings(r, refs), r.id).toEqual([]);
  });

  it("a game is a copy of itself, words, layouts, arc and looks", () => {
    const lumi = refs.find((r) => r.id === "lumi")!;
    const found = varietyFindings({ ...lumi, id: "made" }, [lumi]).map((f) => f.detail);
    expect(found.some((d) => /phrases/.test(d))).toBe(true);
    expect(found.some((d) => /repeats 100% of a level layout/.test(d))).toBe(true);
    expect(found.some((d) => /signatures in the same order/.test(d))).toBe(true);
    expect(found.some((d) => /identical/.test(d))).toBe(true);
  });

  it("a renamed copy is still caught by its layouts", () => {
    const lumi = refs.find((r) => r.id === "lumi")!;
    const renamed = { ...lumi, id: "made", text: [], entries: [], signatures: [] };
    expect(varietyFindings(renamed, [lumi]).some((f) => /level layout/.test(f.detail))).toBe(true);
  });

  it("a game of its own passes against every reference", async () => {
    const built = await assemble(platformerDraft(3, "adult"), testDesign(), platformer);
    const print = fingerprint(built.bundle!);
    expect(print.signatures).toHaveLength(3);
    expect(varietyFindings(print, refs)).toEqual([]);
  });

  it("windows of open air or one wall don't count", () => {
    expect(tileWindows(Array(8).fill(" ".repeat(10)))).toEqual([]);
    expect(tileWindows(Array(8).fill("#".repeat(4) + " ".repeat(6)))).toEqual([]);
  });

  it("a fingerprint has no words in it", () => {
    for (const r of refs) expect(JSON.stringify(r.text)).not.toMatch(/[a-z]{3,} [a-z]{3,}/);
  });
});
