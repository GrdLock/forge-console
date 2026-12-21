import { describe, expect, it } from "vitest";
import { FAMILY_ADAPTERS } from "../make/families/index.ts";
import { buildInstructions } from "./make.ts";

/** About four characters a token: close enough to hold a budget for a 32k context. */
const tokens = (s: string) => Math.round(s.length / 4);

describe("the local profile's prompt diet (session 19)", () => {
  it("is smaller than the full prompt for every family with its own guide", () => {
    for (const f of Object.values(FAMILY_ADAPTERS)) {
      if (f.ownCode) continue;
      expect(tokens(buildInstructions(f, "code", true))).toBeLessThan(
        tokens(buildInstructions(f, "code")) - 1500,
      );
    }
  });

  it("keeps the platformer, the first family offered locally, under 12,000 tokens", () => {
    expect(tokens(buildInstructions(FAMILY_ADAPTERS.platformer!, "code", true))).toBeLessThan(
      12000,
    );
  });

  it("still carries the rules a kid's game depends on", () => {
    for (const f of Object.values(FAMILY_ADAPTERS)) {
      const lean = buildInstructions(f, "code", true);
      expect(lean).toContain("What may reach the screen");
      expect(lean).toContain("`text.json`");
    }
  });

  it("leaves out pictures, which the local route doesn't paint", () => {
    const lean = buildInstructions(FAMILY_ADAPTERS.platformer!, "code", true);
    expect(lean).not.toMatch(/^### images$/m);
    expect(lean).not.toMatch(/^## Pictures/m);
  });
});
