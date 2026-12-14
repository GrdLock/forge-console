import { FONT_NAMES, type Style2d } from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import {
  FONT_FAMILIES,
  FONT_FILES,
  type FontFaceLike,
  type FontHost,
  fontsOf,
  loadFonts,
} from "./fonts.ts";

function fakeHost(failing: string[] = []) {
  const added: string[] = [];
  const host: FontHost = {
    create: (family, source, weight) =>
      ({
        family,
        load: () =>
          failing.some((f) => source.includes(f))
            ? Promise.reject(new Error("bad font"))
            : Promise.resolve(),
        source,
        weight,
      }) as FontFaceLike,
    add: (face) => added.push(`${face.family} ${(face as unknown as { source: string }).source}`),
  };
  return { host, added };
}

describe("the built-in fonts", () => {
  it("names a library file for every font but today's rounded one", () => {
    for (const f of FONT_NAMES) {
      if (f === "rounded") continue;
      expect(FONT_FILES[f].faces.length, f).toBeGreaterThan(0);
      expect(FONT_FAMILIES[f].startsWith(`'${FONT_FILES[f].family}'`), f).toBe(true);
    }
    expect(FONT_FAMILIES.rounded).toBe("system-ui, 'Segoe UI', sans-serif");
  });

  it("loads the style's fonts and the ones that fill their gaps, and nothing else", () => {
    const style = {
      text: { title: { font: "stencil" }, hud: { font: "pixel" }, body: { font: "rounded" } },
    } as unknown as Style2d;
    expect(fontsOf(style).sort()).toEqual(["condensed", "mono", "pixel", "stencil"]);
    expect(fontsOf(null)).toEqual([]);
  });

  it("loads from the library and reports a file that fails", async () => {
    const { host, added } = fakeHost(["ForgePixel"]);
    const problems = await loadFonts(["stencil", "pixel"], "/library", host);
    expect(added).toEqual(["Forge Stencil url(/library/fonts/ForgeStencil.ttf)"]);
    expect(problems).toEqual(["the font ForgePixel.ttf did not load"]);
  });
});
