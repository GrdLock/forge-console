/**
 * The PixiJS adapter paints aerial tiles from its own table of codes (`A` in
 * `adapters/pixi/src/aerial.ts`, kept free of the library's runtime). It must match the shooter's
 * codes (`shooter.AERIAL`) exactly, or a stage would be painted with the wrong ground.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { shooter } from "@forge/game-lib";
import { describe, expect, it } from "vitest";

describe("the aerial painter's tile codes", () => {
  it("are the shooter's codes, name for name", () => {
    const src = readFileSync(resolve("adapters/pixi/src/aerial.ts"), "utf8");
    const block = /export const A = \{([\s\S]*?)\} as const;/.exec(src)?.[1];
    expect(block).toBeTruthy();
    const painted = Object.fromEntries(
      [...block!.matchAll(/([A-Z]+):\s*(\d+)/g)].map((m) => [m[1]!, Number(m[2])]),
    );
    expect(painted).toEqual({ ...shooter.AERIAL });
  });
});
