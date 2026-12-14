/** The AI's copy of the library guide stays in step with game-lib/GUIDE.md. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guideSection, guideTree } from "../ai-service/src/prompts/guide.ts";
import { GENERAL_SECTIONS } from "../ai-service/src/prompts/guide.ts";
import { FAMILY_ADAPTERS } from "../ai-service/src/make/families/index.ts";
import { AI_GUIDE_FILE, aiGuideModule } from "../scripts/write-ai-guide.ts";

describe("the AI's guide", () => {
  it("matches game-lib/GUIDE.md (run node scripts/write-ai-guide.ts)", () => {
    expect(readFileSync(AI_GUIDE_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(aiGuideModule());
  });

  it("has every section the prompts name", () => {
    for (const s of GENERAL_SECTIONS) expect(() => guideSection(s), s).not.toThrow();
    for (const f of Object.values(FAMILY_ADAPTERS)) {
      for (const s of f.guideSections) expect(() => guideSection(s), s).not.toThrow();
      for (const s of f.guideTrees) expect(() => guideTree(s), s).not.toThrow();
    }
  });
});
