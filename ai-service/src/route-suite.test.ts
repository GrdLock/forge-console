/** The routing suite's own shape, and that the design step is told about every kind of game. */
import { describe, expect, it } from "vitest";
import { DESIGN_FAMILIES } from "./make/design.ts";
import { GENERAL_SUITE, firstPlays } from "./make-suite.ts";
import { FAMILY_RUBRIC, designInstructions } from "./prompts/make.ts";
import { ROUTE_SUITE, gateMet } from "./route-suite.ts";

describe("the routing suite", () => {
  it("has the ten measured requests word for word, and clear ones for every family", () => {
    const measured = ROUTE_SUITE.filter((e) => e.kind === "measured");
    expect(measured).toHaveLength(10);
    for (const e of measured)
      expect(GENERAL_SUITE.some((g) => g.request === e.request && g.mode === e.mode)).toBe(true);
    const clear = new Set(ROUTE_SUITE.filter((e) => e.kind === "clear").map((e) => e.want));
    expect([...clear].sort()).toEqual(DESIGN_FAMILIES.filter((f) => f !== "custom").sort());
    expect(new Set(ROUTE_SUITE.map((e) => e.id)).size).toBe(ROUTE_SUITE.length);
    // a kid's request can't be one only adults get
    expect(ROUTE_SUITE.filter((e) => e.mode === "kid" && e.want === "horror")).toEqual([]);
  });

  it("says why for every borderline answer, and they don't decide the gate", () => {
    for (const e of ROUTE_SUITE.filter((x) => x.kind === "borderline")) expect(e.why).toBeTruthy();
    expect(
      gateMet([
        { kind: "borderline", right: false },
        { kind: "clear", right: true },
      ]),
    ).toBe(true);
    expect(gateMet([{ kind: "measured", right: false }])).toBe(false);
  });

  it("every kind of game has its line in the design step's instructions", () => {
    const text = designInstructions();
    for (const f of DESIGN_FAMILIES) {
      expect(FAMILY_RUBRIC[f].length).toBeGreaterThan(20);
      expect(text).toContain(FAMILY_RUBRIC[f]);
    }
  });

  it("the first-play figures are the middle and the slowest of the games that got there", () => {
    const row = (firstPlaySeconds: number | null) => ({ firstPlaySeconds }) as never;
    expect(firstPlays([row(300), row(200), row(null), row(400), row(250)])).toEqual({
      median: 275,
      worst: 400,
    });
    expect(firstPlays([row(null)])).toBeNull();
  });
});
