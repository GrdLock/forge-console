import { describe, expect, it } from "vitest";
import REFERENCES from "../examples/fingerprints.json" with { type: "json" };
import { assemble } from "./assemble.ts";
import { platformer } from "./families/platformer.ts";
import { testDesign } from "../testing/design.ts";
import { platformerDraft } from "../testing/platformer-draft.ts";
import { type Fingerprint, fingerprint, tileWindows, varietyFindings } from "./variety.ts";
import { buildTools } from "./tools.ts";
import { designTools } from "./design-tools.ts";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import { callTool } from "../tools.ts";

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

  it("a style.json is not fingerprinted: two pixel games share one by design", async () => {
    const built = await assemble(platformerDraft(3, "adult"), testDesign(), platformer);
    const bundle = built.bundle!;
    const withStyle = {
      ...bundle,
      manifest: {
        ...bundle.manifest,
        data: { ...bundle.manifest.data, "data/style.json": { schema: "style2d" } },
      },
      data: { ...bundle.data, "data/style.json": { outline: 1, highlight: false, pixel: 4 } },
    } as unknown as typeof bundle;
    expect(fingerprint(withStyle).entries).toEqual(fingerprint(bundle).entries);
  });

  it("windows of open air or one wall don't count", () => {
    expect(tileWindows(Array(8).fill(" ".repeat(10)))).toEqual([]);
    expect(tileWindows(Array(8).fill("#".repeat(4) + " ".repeat(6)))).toEqual([]);
  });

  it("a fingerprint has no words in it", () => {
    for (const r of refs) expect(JSON.stringify(r.text)).not.toMatch(/[a-z]{3,} [a-z]{3,}/);
  });
  it("get_example gives a neutral piece with a warning, and is not a design tool", async () => {
    const tools = buildTools({
      draft: platformerDraft(1, "adult"),
      design: testDesign(),
      family: platformer,
      mode: "adult",
      playtester: inProcessPlaytester(),
      writable: () => true,
      flatBlocks: false,
      levelSeconds: 20,
      flatSubmits: 0,
      reports: new Map(),
    });
    const out = (await callTool(tools, "get_example", { system: "level-piece" })) as {
      content: string;
    };
    expect(out.content).toMatch(/don't reuse its layout/);
    expect(out.content).not.toMatch(/lumi|lantern/i);
    const none = await callTool(tools, "get_example", { system: "nope" });
    expect(none.isError).toBe(true);
    const design = designTools(
      {},
      { mode: "adult", families: [], signatures: () => [], levelRange: [3, 4] },
    );
    expect(design.map((t) => t.name)).not.toContain("get_example");
  });
});
