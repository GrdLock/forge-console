import { describe, expect, it } from "vitest";
import { conceptDistance, conceptPasses, overlap } from "./concept.ts";
import type { Design } from "./design.ts";

const design = (o: {
  title: string;
  hero: string;
  setting: string;
  style?: string;
  sigs?: string[];
  first?: string;
}): Design =>
  ({
    title: o.title,
    family: "shooter",
    world: { setting: o.setting, tone: "x" },
    cast: [{ id: "h", name: o.hero, role: "pilot", look: "x" }],
    style: { style: o.style ?? "pixel" },
    levels: (o.sigs ?? ["a", "b", "c", "d"]).map((s, i) => ({
      id: `l${i}`,
      name: i === 0 ? (o.first ?? "Start") : `Level ${s}`,
      signature: s,
    })),
  }) as unknown as Design;

describe("concept distance", () => {
  it("finds two near copies", () => {
    const a = design({
      title: "Starlance Drift",
      hero: "Mara Voss",
      setting: "a debris belt around a dead sun",
    });
    const b = design({
      title: "Starlance Run",
      hero: "Mara Voss",
      setting: "a debris belt around a dying sun",
    });
    const r = conceptDistance(a, b);
    expect(r.sharedTitle).toEqual(["starlance"]);
    expect(r.heroSame).toBe(true);
    expect(conceptPasses(r)).toBe(false);
    expect(r.findings.length).toBeGreaterThan(2);
  });

  it("lets two different games through", () => {
    const a = design({
      title: "Grey Tide",
      hero: "Cole Hart",
      setting: "the grey sea and a ruined coast",
      sigs: ["a", "b", "c", "d"],
    });
    const b = design({
      title: "Nova Hollow",
      hero: "Ixi",
      setting: "a neon nebula station",
      style: "neon",
      sigs: ["w", "x", "y", "z"],
      first: "Docking",
    });
    const r = conceptDistance(a, b);
    expect(conceptPasses(r)).toBe(true);
    expect(r.findings).toEqual([]);
  });

  it("flags the same style only when it may not match", () => {
    const a = design({ title: "One", hero: "Anna", setting: "sea" });
    const b = design({ title: "Two", hero: "Bert", setting: "sky" });
    expect(conceptDistance(a, b, true).findings.some((f) => f.startsWith("both"))).toBe(false);
    expect(conceptDistance(a, b, false).findings.some((f) => f.startsWith("both"))).toBe(true);
  });

  it("measures overlap against the smaller set", () => {
    expect(overlap(new Set(["a", "b"]), new Set(["a", "b", "c"]))).toBe(1);
    expect(overlap(new Set(), new Set(["a"]))).toBe(0);
  });
});
