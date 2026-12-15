/** The reference fingerprints the variety check uses stay in step with the games. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EXCERPTS_FILE,
  FINGERPRINTS_FILE,
  SLOTS_FILE,
  excerptsJson,
  fingerprintsJson,
  slotsJson,
} from "../scripts/write-ai-examples.ts";

describe("the variety check's reference fingerprints", () => {
  it("match the reference games (run node scripts/write-ai-examples.ts)", async () => {
    expect(readFileSync(FINGERPRINTS_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(
      await fingerprintsJson(),
    );
  }, 120000);

  it("and the excerpts match too, each piece under its cap", async () => {
    const text = readFileSync(EXCERPTS_FILE, "utf8").replace(/\r\n/g, "\n");
    expect(text).toBe(await excerptsJson());
    const all = Object.values(JSON.parse(text) as Record<string, { json: string }[]>).flat();
    for (const e of all) expect(e.json.length).toBeLessThanOrEqual(2000);
  }, 120000);

  it("and the runtime text's value slots", async () => {
    expect(readFileSync(SLOTS_FILE, "utf8").replace(/\r\n/g, "\n")).toBe(await slotsJson());
  }, 120000);

  it("stay small", () => {
    expect(readFileSync(FINGERPRINTS_FILE, "utf8").length).toBeLessThan(400_000);
  });
});
