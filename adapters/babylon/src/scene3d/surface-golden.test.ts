/**
 * The twelve surfaces of the look baseline paint exactly as they did before session 13d added
 * new kinds, wear and moods: each kind's pixels are hashed for a seed and size, and the hashes
 * were recorded before the change (`tests/golden/surface-hashes.json`; FORGE_UPDATE_GOLDEN=1
 * records them again).
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { paintSurface } from "./texture-paint.ts";

const FILE = new URL("../../../../tests/golden/surface-hashes.json", import.meta.url);
/** The kinds that existed before session 13d. */
const OLD_KINDS = [
  "asphalt",
  "dirt",
  "grass",
  "sand",
  "snow",
  "rock",
  "wood",
  "brick",
  "metal",
  "painted",
  "fabric",
  "water",
] as const;

describe("the old surfaces paint as before", () => {
  it("has the same pixels for every old kind", () => {
    const now: Record<string, string> = {};
    for (const kind of OLD_KINDS)
      for (const size of [64, 128] as const) {
        const t = paintSurface(kind, size, { seed: 3 });
        const h = createHash("sha256").update(t.color);
        if (t.normal) h.update(t.normal);
        now[`${kind}@${String(size)}`] = h.digest("hex");
      }
    if (!existsSync(FILE) || process.env.FORGE_UPDATE_GOLDEN === "1")
      writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`);
    expect(now).toEqual(JSON.parse(readFileSync(FILE, "utf8")));
  });
});
