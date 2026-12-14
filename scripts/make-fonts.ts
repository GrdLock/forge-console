/**
 * Writes Forge's own fonts into assets/library/fonts (session 13d): Forge Pixel and Forge
 * Stencil, drawn for Forge as glyph data, so the library needs no font download. The same bytes
 * every run (a test checks the files match).
 * Run: node scripts/make-fonts.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pixelFont } from "./fonts/pixel.ts";
import { stencilFont } from "./fonts/stencil.ts";
import { buildTtf } from "./fonts/ttf.ts";

const OUT = join(import.meta.dirname, "../assets/library/fonts");

export const MADE_FONTS = {
  "ForgePixel.ttf": pixelFont,
  "ForgeStencil.ttf": stencilFont,
} as const;

if (import.meta.main) {
  for (const [file, make] of Object.entries(MADE_FONTS)) {
    const bytes = buildTtf(make());
    writeFileSync(join(OUT, file), bytes);
    console.log(`${file}: ${bytes.length} bytes`);
  }
}
