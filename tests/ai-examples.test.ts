/** The reference fingerprints the variety check uses stay in step with the games. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FINGERPRINTS_FILE, fingerprintsJson } from "../scripts/write-ai-examples.ts";

describe("the variety check's reference fingerprints", () => {
  it("match the reference games (run node scripts/write-ai-examples.ts)", async () => {
    expect(readFileSync(FINGERPRINTS_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(
      await fingerprintsJson(),
    );
  }, 120000);

  it("stay small", () => {
    expect(readFileSync(FINGERPRINTS_FILE, "utf8").length).toBeLessThan(400_000);
  });
});
