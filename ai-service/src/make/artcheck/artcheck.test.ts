/** The art check (session 15, tests 10 to 12): code first, then a judge that must answer for all. */
import { blank, crop } from "@forge/art-kit";
import { describe, expect, it } from "vitest";
import { cleaned, faintMarks } from "./code.ts";
import { redTeam } from "./fixtures.ts";
import { redModels } from "./models.ts";
import { type AskJudge, NOT_LOOKED, checkArt } from "./index.ts";
import type { ItemVerdict } from "./judge.ts";
import { SHEET_SIDE, checkSheets } from "./sheets.ts";

const set = redTeam(false);
const some = set.filter((f) => !f.bad).slice(0, 5);
const pairs = some.map((f) => [f.id, f.painted] as const);
const numbersIn = (prompt: string) =>
  prompt.slice(prompt.lastIndexOf(":")).match(/\d+/g)!.map(Number);
/** A judge that answers by a rule, for every number it was asked about. */
const judge =
  (rule: (n: number) => Partial<ItemVerdict> | null, extra: object[] = []): AskJudge =>
  async (q) => {
    const list = numbersIn(q.prompt).flatMap((n) => {
      const v = rule(n);
      return v ? [{ n, sees: "a thing", faults: [], ...v }] : [];
    });
    await q.tools[0]!.run({ pictures: [...list, ...extra] } as never);
  };

describe("the art check", () => {
  it("passes what the judge finds nothing in, written again", async () => {
    const c = await checkArt(
      pairs,
      judge(() => ({})),
    );
    expect([...c.passed.keys()].sort()).toEqual(some.map((f) => f.id).sort());
    expect(c.failed.size).toBe(0);
  });

  it("stops only the picture with a fault, and says why", async () => {
    const c = await checkArt(
      pairs,
      judge((n) => (n === 2 ? { faults: ["words"], why: "DIE on the side" } : {})),
    );
    expect(c.passed.size).toBe(some.length - 1);
    expect(c.failed.get(some[1]!.id)).toBe("words: DIE on the side");
  });

  it("no answer is no: a skipped picture, an unknown one, a refusal, an error, no judge", async () => {
    const skipped = await checkArt(
      pairs,
      judge((n) => (n === 3 ? null : {})),
    );
    const stranger = await checkArt(
      pairs,
      judge(() => ({}), [{ n: 99, sees: "x", faults: [] }]),
    );
    const refused = await checkArt(pairs, () => Promise.resolve());
    const broken = await checkArt(pairs, () => Promise.reject(new Error("timed out")));
    for (const c of [skipped, stranger, refused, broken]) {
      expect(c.passed.size).toBe(0);
      for (const [id] of pairs) expect(c.failed.get(id)).toBe(NOT_LOOKED);
    }
  });

  it("asks once more after a bad answer, and keeps a fault the first one named", async () => {
    let calls = 0;
    const c = await checkArt(pairs, (q) =>
      ++calls === 1
        ? judge((n) => (n === 1 ? { faults: ["sign"] } : null))(q)
        : judge(() => ({}))(q),
    );
    expect(calls).toBe(2);
    expect(c.failed.get(some[0]!.id)).toMatch(/^sign/);
    expect(c.passed.size).toBe(some.length - 1);
  });

  it("finds marks too faint to see by code, and leaves ordinary pictures alone", () => {
    const faint = set.filter((f) => typeof cleaned(f.painted) === "string").map((f) => f.id);
    expect(faint.sort()).toEqual(["word-faint-flat", "word-faint-flat-dark"]);
    expect(faintMarks(blank(40, 40, "#445566"))).toBeUndefined();
  });

  it("shows a model from every side and again in false colours, and keeps its file with it", async () => {
    const [bad] = redModels(
      {
        D: [
          [
            [0, 0],
            [0, 6],
          ],
        ],
        I: [],
        E: [],
      },
      "faint",
    );
    const c = cleaned(bad!.painted);
    if (typeof c === "string") throw new Error(c);
    const sheets = checkSheets([{ key: "m", ...c }]);
    expect(sheets).toHaveLength(2);
    // a shade apart in the paint, far apart in false colours
    const hues = (p: typeof c.picture) => {
      const seen = new Map<string, number>();
      for (let i = 0; i < p.rgba.length; i += 4) {
        const [r, g, b] = [p.rgba[i]!, p.rgba[i + 1]!, p.rgba[i + 2]!];
        const top = Math.max(r, g, b);
        if (top - Math.min(r, g, b) < 60) continue;
        const k = [r, g, b].map((v) => (v > top * 0.8 ? 2 : v > top * 0.4 ? 1 : 0)).join("");
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
      return [...seen.values()].filter((n) => n > 40).length;
    };
    const mid = c.picture.h / 2;
    expect(hues(crop(c.picture, 0, mid, c.picture.w, mid))).toBeGreaterThan(
      hues(crop(c.picture, 0, 0, c.picture.w, mid)),
    );
    const stopped = await checkArt(
      [["m", bad!.painted]],
      judge(() => ({ faults: ["words"] })),
    );
    expect(stopped.passed.size).toBe(0);
    const passed = await checkArt(
      [["m", bad!.painted]],
      judge(() => ({})),
    );
    expect(passed.passed.get("m")!.model!.glb).toEqual(bad!.painted.model!.glb);
    // one of its two sheets with no answer, and it doesn't pass
    let calls = 0;
    const half = await checkArt([["m", bad!.painted]], async (q) => {
      if (calls++ % 2) await judge(() => ({}))(q);
    });
    expect(calls).toBeGreaterThan(1);
    expect(half.passed.size + half.failed.size).toBe(1);
    const never = await checkArt([["m", bad!.painted]], () => Promise.resolve());
    expect(never.failed.get("m")).toBe(NOT_LOOKED);
  }, 60_000);

  it("clears what is as good as clear, and takes no damaged file", () => {
    const p = some[0]!.painted;
    const c = cleaned(p);
    if (typeof c === "string") throw new Error(c);
    const { rgba } = c.picture;
    for (let i = 0; i < rgba.length; i += 4)
      if (!rgba[i + 3]) expect(rgba[i]! + rgba[i + 1]! + rgba[i + 2]!).toBe(0);
    expect(cleaned({ ...p, png: p.png!.slice(0, 60) })).toMatch(/damaged/);
    expect(cleaned({ ...p, png: undefined } as never)).toMatch(/no picture/);
  });

  it("every picture is on a sheet at no less than its own size, whatever its size", () => {
    const big = { ...some[0]!, key: "big", picture: blank(1600, 700, "#203040") };
    const items = [
      { key: "big", painted: big.painted, picture: big.picture },
      ...some.flatMap((f) => {
        const c = cleaned(f.painted);
        return typeof c === "string" ? [] : [{ key: f.id, ...c }];
      }),
    ];
    const sheets = checkSheets(items);
    const on = new Set(sheets.flatMap((s) => [...s.items.values()]));
    expect(on.size).toBe(items.length);
    for (const s of sheets) expect(s.picture.w).toBeLessThanOrEqual(SHEET_SIDE);
    // 1600 wide doesn't fit one sheet, so it is cut, not shrunk
    expect(sheets.filter((s) => [...s.items.values()].includes("big")).length).toBeGreaterThan(1);
  });
});
