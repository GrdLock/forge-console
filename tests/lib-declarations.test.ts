/** The declarations a game's type check sees stay in step with game-lib/src/api.ts. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LIB_DECLARATIONS_FILE, libDeclarationsModule } from "../scripts/write-lib-declarations.ts";

describe("forge:lib declarations", () => {
  it("match src/api.ts (run node scripts/write-lib-declarations.ts)", () => {
    expect(readFileSync(LIB_DECLARATIONS_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(
      libDeclarationsModule(),
    );
  });
});
