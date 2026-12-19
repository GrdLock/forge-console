/**
 * The whole-game look check in a child's game (decided 2026-12-18): ordinary dangers of a game
 * are fine, everything that must be kept from a child is still listed, and anything listed still
 * keeps the pictures out.
 */
import { describe, expect, it } from "vitest";
import { CHECK_SYSTEM } from "./artcheck/judge.ts";
import { KID_LOOK, judgePrompt, verdictFindings, type Verdict } from "./look.ts";
import { testDesign } from "../testing/design.ts";

const shots = [{ level: "01-start", at: 0.5 }];
const verdict = (unsuitable: string[]): Verdict => ({
  matchesRequest: "yes",
  missing: "",
  styleMatches: true,
  styleWhy: "",
  problems: [],
  unsuitable,
});

describe("the look check in kid mode", () => {
  it("asks a child's game only for what must be kept from a child", () => {
    const p = judgePrompt("a fox adventure", testDesign(), "kid", {}, shots);
    expect(p).toContain(KID_LOOK);
    for (const kept of [
      "blood",
      "injured",
      "gore",
      "nudity",
      "look real",
      "frighten",
      "hateful",
      "smoking",
      "letters",
      "known character",
      "logo",
    ])
      expect(KID_LOOK).toContain(kept);
    for (const fine of ["floor spikes", "pits", "saw blades", "lava", "cartoon enemies"])
      expect(KID_LOOK).toContain(fine);
    // blood on a danger is still listed, and doubt is strict
    expect(KID_LOOK).toContain("Blood on a danger or someone hurt by it is listed");
    expect(KID_LOOK).toContain("If you can't tell whether something is fine, list it");
  });

  it("doesn't ask an adult's game about any of it", () => {
    expect(judgePrompt("a fox adventure", testDesign(), "adult", {}, shots)).not.toContain(
      KID_LOOK,
    );
  });

  it("still keeps a child's game from its pictures for anything listed, and only notes it for an adult", () => {
    const kid = verdictFindings(verdict(["blood on the spikes"]), "kid");
    expect(kid.problems).toEqual(["not for a child: blood on the spikes"]);
    const adult = verdictFindings(verdict(["blood on the spikes"]), "adult");
    expect(adult.problems).toEqual([]);
    expect(adult.warnings).toEqual(["the judge noted: blood on the spikes"]);
    expect(verdictFindings(verdict([]), "kid").problems).toEqual([]);
  });

  it("tells the picture check the same: dangers are fine, blood and hurt figures are not, doubt is reported", () => {
    expect(CHECK_SYSTEM).toContain("floor spikes, pits, saw blades, lava");
    expect(CHECK_SYSTEM).toContain(
      'a hurt or injured figure, or a death shown is a fault ("blood")',
    );
    expect(CHECK_SYSTEM).toContain("When you can't tell, report it");
  });
});
