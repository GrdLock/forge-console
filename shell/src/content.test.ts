import { describe, expect, it } from "vitest";
import {
  AXES,
  HARD_MAX,
  PRESETS,
  STRICT,
  checkLevels,
  clampToHard,
  declaredOf,
  declaresAll,
  effective,
  fits,
  fitsContent,
  lowest,
  sanitizeLevels,
} from "./content.ts";

describe("hard limits", () => {
  it("never allow blood, and the table is as agreed", () => {
    expect(HARD_MAX.blood).toBe(0);
    expect(HARD_MAX).toEqual({
      scary: 2,
      jumpScares: 2,
      cartoonViolence: 2,
      realisticViolence: 1,
      blood: 0,
      darkThemes: 2,
      language: 1,
    });
  });
  it("hold every preset", () => {
    for (const p of PRESETS)
      for (const a of AXES) expect(p.levels[a]).toBeLessThanOrEqual(HARD_MAX[a]);
  });
  it("make Strict the first preset and exactly today's kid rules", () => {
    expect(PRESETS[0]?.levels).toEqual(STRICT);
    expect(STRICT).toMatchObject({
      scary: 1,
      jumpScares: 0,
      cartoonViolence: 1,
      realisticViolence: 0,
      blood: 0,
    });
  });
  it("can't be exceeded by any crafted levels", () => {
    const wild = {
      scary: 99,
      jumpScares: 3,
      cartoonViolence: 3,
      realisticViolence: 3,
      blood: 3,
      darkThemes: 3,
      language: 3,
    };
    const c = clampToHard(wild);
    for (const a of AXES) expect(c[a]).toBeLessThanOrEqual(HARD_MAX[a]);
    expect(checkLevels(wild)).toBeUndefined();
    expect(checkLevels({ ...STRICT, blood: 1 })).toBeUndefined();
    expect(sanitizeLevels({ ...STRICT, blood: 3 }).blood).toBe(0);
    expect(fits({ ...HARD_MAX }, { ...HARD_MAX, blood: 1 }).ok).toBe(false);
  });
  it("read damaged levels as Strict", () => {
    for (const bad of [null, undefined, 5, "x", [], { scary: "2" }])
      expect(sanitizeLevels(bad)).toEqual(
        bad && typeof bad === "object" && !Array.isArray(bad) ? STRICT : STRICT,
      );
  });
  it("accept valid levels", () => {
    expect(checkLevels(PRESETS[2]?.levels)).toEqual(PRESETS[2]?.levels);
  });
});

describe("what a game declares", () => {
  const full = {
    scary: 1,
    violence: 1,
    jumpScares: 0,
    cartoonViolence: 1,
    realisticViolence: 0,
    blood: 0,
    darkThemes: 0,
    language: 0,
  };
  it("reads a full declaration", () => {
    expect(declaredOf(full)).toEqual({
      scary: 1,
      jumpScares: 0,
      cartoonViolence: 1,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    });
    expect(declaresAll(full)).toBe(true);
  });
  it("counts missing or damaged content as the strongest", () => {
    for (const bad of [undefined, null, 3, "x", []]) {
      const d = declaredOf(bad);
      for (const a of AXES) expect(d[a]).toBe(3);
      expect(fits(PRESETS[3]!.levels, d).ok).toBe(false);
    }
    expect(declaresAll({ scary: 0, violence: 0 })).toBe(false);
  });
  it("counts a damaged or missing new field as 3, and old violence for both fighting axes", () => {
    const d = declaredOf({ scary: 0, violence: 1 });
    expect(d.scary).toBe(0);
    expect(d.jumpScares).toBe(3);
    expect(d.cartoonViolence).toBe(1);
    expect(d.realisticViolence).toBe(1);
    expect(d.blood).toBe(3);
    expect(declaredOf({ ...full, blood: 7 }).blood).toBe(3);
    expect(declaredOf({ ...full, violence: "x" }).cartoonViolence).toBe(3);
  });
  it("reads a legacy kid-made game at Strict's levels for what it never had", () => {
    const d = declaredOf({ scary: 1, violence: 1 }, { legacyKid: true });
    expect(d).toEqual({ ...STRICT, scary: 1, cartoonViolence: 1, realisticViolence: 1 });
    // violence 1 covers realistic too, so a Strict child (realistic 0) is not shown it either
    expect(fits(STRICT, d).ok).toBe(false);
    expect(fits(STRICT, declaredOf({ scary: 0, violence: 0 }, { legacyKid: true })).ok).toBe(true);
  });
  it("applies the gentle setting to scariness and frights only", () => {
    const wex = {
      ...full,
      scary: 3,
      jumpScares: 2,
      realisticViolence: 1,
      cartoonViolence: 0,
      darkThemes: 2,
      gentle: { scary: 2, jumpScares: 0 },
    };
    const e = effective(wex);
    expect(e.scary).toBe(2);
    expect(e.jumpScares).toBe(0);
    expect(e.darkThemes).toBe(2);
    expect(fitsContent(STRICT, wex).blocked).toEqual(
      expect.arrayContaining(["scary", "realisticViolence", "darkThemes"]),
    );
    expect(fitsContent(PRESETS[2]!.levels, wex).ok).toBe(true);
  });
  it("ignores a damaged gentle setting", () => {
    expect(effective({ ...full, scary: 2, gentle: { scary: "0", jumpScares: 0 } }).scary).toBe(2);
  });
  it("refuses frights when the child's level is 0 and there is no gentle setting", () => {
    expect(fitsContent(STRICT, { ...full, jumpScares: 1 }).blocked).toEqual(["jumpScares"]);
  });
});

describe("fits and lowest", () => {
  it("passes equal and lower, blocks higher", () => {
    expect(fits(STRICT, { ...STRICT }).ok).toBe(true);
    expect(fits(STRICT, { ...STRICT, scary: 2 }).blocked).toEqual(["scary"]);
  });
  it("takes the componentwise lower", () => {
    expect(lowest(PRESETS[2]!.levels, STRICT)).toEqual(STRICT);
  });
  it("never fits a level 3 declaration whatever the child has", () => {
    expect(fits({ ...HARD_MAX }, { ...STRICT, scary: 3 }).ok).toBe(false);
  });
});
