import { describe, expect, it } from "vitest";
import { FONT_NAMES, style2dSchema } from "@forge/game-lib";
import { FONT_FAMILIES, textStyle } from "./text-style.ts";

/** The literal drawTexts used before session 13d. */
const OLD = (size: number) => ({
  fontFamily: "system-ui, 'Segoe UI', sans-serif",
  fontSize: size,
  fontWeight: "800",
  fill: "#ffffff",
  align: "center",
  stroke: { color: "#2b2140", width: Math.max(3, size / 7), join: "round" },
  lineHeight: size * 1.2,
  wordWrap: true,
  wordWrapWidth: 1100,
});

describe("text styles by role", () => {
  it("draws every text as before with no style file, whatever its role", () => {
    for (const role of [undefined, "title", "hud"] as const)
      expect(textStyle({ anchor: "c", ...(role ? { role } : {}) }, 30, 1100, null)).toEqual({
        style: OLD(30),
        caps: false,
        size: 30,
      });
  });

  it("draws a role the style file leaves out as before", () => {
    const style = style2dSchema.parse({ text: { title: { font: "stencil" } } });
    expect(textStyle({ anchor: "c", role: "hud" }, 30, 1100, style).style).toEqual(OLD(30));
  });

  it("uses the role's font, caps, spacing, size and shadow", () => {
    const style = style2dSchema.parse({
      text: {
        title: {
          font: "stencil",
          caps: true,
          spacing: 3,
          size: 1.5,
          outline: null,
          shadow: { color: "#000000", x: 2, y: 3 },
        },
      },
    });
    const t = textStyle({ anchor: "l", role: "title" }, 20, 900, style);
    expect(t.caps).toBe(true);
    expect(t.size).toBe(30);
    expect(t.style.fontFamily).toBe(FONT_FAMILIES.stencil);
    expect(t.style.letterSpacing).toBe(3);
    expect(t.style.stroke).toBeUndefined();
    expect(t.style.dropShadow).toBeTruthy();
  });

  it("has a family list ending in a generic family for every built-in font", () => {
    for (const f of FONT_NAMES) expect(FONT_FAMILIES[f]).toMatch(/(sans-serif|serif|monospace)$/);
  });
});
