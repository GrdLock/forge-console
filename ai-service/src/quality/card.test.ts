import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fingerprint } from "../make/variety.ts";
import { cardOf, loadGames, passes, printsFor, profileSummaries } from "./card.ts";
import { ACCEPT } from "../quality-set.ts";
import { stylePasses, unaskedCartoon } from "./judges.ts";
import { JUDGE_STYLES } from "../quality-set.ts";

const print = (id: string, text: string[]): Fingerprint => ({
  id,
  family: "shooter",
  text,
  levels: {},
  signatures: [],
  entries: [],
});

const report = (
  id: string,
  o: { text?: string[]; won?: boolean; usd?: number; first?: number } = {},
) => ({
  design: { title: id, family: "shooter", style: { style: "pixel", note: "" }, levels: [1, 2, 3] },
  levels: [1, 2, 3].map((n) => ({
    level: `0${n}-x`,
    won: o.won ?? true,
    seconds: 100,
    findings: [],
  })),
  dropped: [],
  warnings: [],
  steps: [
    {
      step: "level 1",
      ok: true,
      seconds: 30,
      cost: {
        usd: o.usd ?? 1,
        inputTokens: 1000,
        outputTokens: 100,
        cachedInputTokens: 500,
        turns: 3,
        seconds: 30,
      },
      provider: "claude-subscription:sonnet",
    },
  ],
  cost: { usd: o.usd ?? 1 },
  fingerprint: print(id, o.text ?? [id]),
  look: null,
  firstPlaySeconds: o.first ?? 200,
  totalSeconds: 600,
});

function makeRun(
  games: Record<string, ReturnType<typeof report>>,
  rows: Record<string, object> = {},
) {
  const root = mkdtempSync(join(tmpdir(), "q-"));
  for (const [id, r] of Object.entries(games)) {
    mkdirSync(join(root, id, `g-${id}`), { recursive: true });
    writeFileSync(join(root, id, `g-${id}`, "make-report.json"), JSON.stringify(r));
    if (rows[id]) writeFileSync(join(root, `${id}.row.json`), JSON.stringify(rows[id]));
  }
  return root;
}

describe("the scorecard", () => {
  it("loads games by the folder they were made in, with their request and profile from the row", () => {
    const root = makeRun(
      { a: report("a") },
      { a: { request: "A space shooter", mode: "adult", profile: "quick" } },
    );
    const [g] = loadGames(root, []);
    expect(g).toMatchObject({
      id: "a",
      request: "A space shooter",
      profile: "quick",
      mode: "adult",
    });
  });

  it("works out gates: levels won, kid-safe, first play on Quick only", () => {
    const root = makeRun(
      { a: report("a"), b: report("b", { won: false }) },
      {
        a: { request: "x", mode: "kid", profile: "quick" },
        b: { request: "y", mode: "adult", profile: "standard" },
      },
    );
    const [a, b] = loadGames(root, []).map((g) => cardOf(g, []));
    expect(a!.gates).toMatchObject({ g1: true, g2: true, g4: false, g6: true });
    expect(b!.gates).toMatchObject({ g2: false, g6: null });
    expect(passes(a!.gates)).toBe(false); // a kid game with no look check
    expect(passes(b!.gates)).toBe(false);
  });

  it("compares with other games except a repeat of its own request, but compares a pair", () => {
    const text = ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9", "t10", "t11", "t12", "t13"];
    const root = makeRun(
      { a: report("a", { text }), b: report("b", { text }), c: report("c", { text }) },
      {
        a: { request: "same", mode: "adult", profile: "quick" },
        b: { request: "same", mode: "adult", profile: "standard" },
        c: { request: "other", mode: "adult", profile: "quick" },
      },
    );
    const games = loadGames(root, []);
    const [a, b, c] = games;
    expect(printsFor(a!, [], games).map((p) => p.id)).toEqual(["c"]);
    expect(printsFor(c!, [], games).map((p) => p.id)).toEqual(["a", "b"]);
    expect(cardOf(c!, printsFor(c!, [], games)).varietyAgainst).toEqual(["a", "b"]);
    expect(b).toBeDefined();
  });

  it("summarises a profile: median cost, first play, tokens", () => {
    const root = makeRun(
      {
        a: report("a", { usd: 1 }),
        b: report("b", { usd: 3, first: 400 }),
        c: report("c", { usd: 2 }),
      },
      {
        a: { request: "1", mode: "adult", profile: "quick" },
        b: { request: "2", mode: "adult", profile: "quick" },
        c: { request: "3", mode: "adult", profile: "quick" },
      },
    );
    const cards = loadGames(root, []).map((g) => cardOf(g, []));
    const [p] = profileSummaries(cards);
    expect(p).toMatchObject({ profile: "quick", games: 3 });
    expect(p!.usd.median).toBe(2);
    expect(p!.firstPlay).toBe(200);
    expect(p!.tokens.input).toBe(1000);
  });
});

describe("the style judge's pass rule", () => {
  const choice = (first: string, second: string, confidence: number) =>
    ({ first, second, confidence, why: "" }) as never;
  it("takes the first choice, or the second when the judge was unsure", () => {
    expect(stylePasses(choice("pixel", "cartoon", 0.9), ACCEPT.pixel)).toBe(true);
    expect(stylePasses(choice("cartoon", "pixel", 0.5), ACCEPT.pixel)).toBe(true);
    expect(stylePasses(choice("cartoon", "pixel", 0.9), ACCEPT.pixel)).toBe(false);
    expect(stylePasses(choice("dark", "pixel", 0.9), ACCEPT.gritty)).toBe(true);
  });
});

describe("cartoon is never accepted unasked", () => {
  const pick = (first: string) => ({ first, second: "other", confidence: 0.9, why: "" }) as never;
  it("accepts a cartoon pick only for a request for cartoon or low-poly", () => {
    for (const style of JUDGE_STYLES) {
      const ok = stylePasses(pick("cartoon"), ACCEPT[style]);
      expect(ok).toBe(style === "cartoon" || style === "lowpoly" || style === "other");
    }
  });

  it("counts a cartoon pick as unasked for every other request, or none", () => {
    for (const asked of ["realistic", "gritty", "pixel", "painterly", "ink", "neon", "dark", null])
      expect(unaskedCartoon(asked, [pick("cartoon")])).toBe(true);
    for (const asked of ["cartoon", "lowpoly"])
      expect(unaskedCartoon(asked, [pick("cartoon")])).toBe(false);
    expect(unaskedCartoon("pixel", [pick("pixel")])).toBe(false);
  });
});
