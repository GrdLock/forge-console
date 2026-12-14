/**
 * The library's fonts (session 13d): nothing to download. DejaVu is the image's own copy, and
 * Forge Stencil and Forge Pixel are drawn for Forge by scripts/make-fonts.ts.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FONT_FILES } from "../adapters/pixi/src/fonts.ts";
import { MADE_FONTS } from "../scripts/make-fonts.ts";
import { buildTtf } from "../scripts/fonts/ttf.ts";

const DIR = join(import.meta.dirname, "../assets/library/fonts");

/** The tables of a TrueType file, and the characters its cmap maps. */
function readTtf(bytes: Uint8Array) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    tables.set(tag, { offset: v.getUint32(at + 8), length: v.getUint32(at + 12) });
  }
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  const chars = new Set<number>();
  const cmap = tables.get("cmap")!.offset;
  for (let i = 0; i < v.getUint16(cmap + 2); i++) {
    const sub = cmap + v.getUint32(cmap + 4 + i * 8 + 4);
    if (v.getUint16(sub) !== 4) continue;
    const segs = v.getUint16(sub + 6) / 2;
    for (let s = 0; s < segs; s++) {
      const end = v.getUint16(sub + 14 + s * 2);
      const start = v.getUint16(sub + 16 + segs * 2 + s * 2);
      for (let c = start; c <= end && c < 0xffff; c++) chars.add(c);
    }
  }
  return { tables, sum, chars };
}

const has = (chars: Set<number>, text: string) =>
  [...text].every((c) => chars.has(c.codePointAt(0)!));

describe("the library's fonts", () => {
  it("has every file the font set names, and nothing else but the licence", () => {
    const named = new Set(Object.values(FONT_FILES).flatMap((f) => f.faces.map((x) => x.file)));
    const files = readdirSync(DIR);
    expect([...named].filter((f) => !files.includes(f))).toEqual([]);
    expect(files.filter((f) => !named.has(f)).sort()).toEqual(["DejaVu-LICENSE.txt"]);
  });

  it("keeps the made fonts the same as their script draws them", () => {
    for (const [file, make] of Object.entries(MADE_FONTS)) {
      expect(Buffer.from(buildTtf(make())).equals(readFileSync(join(DIR, file))), file).toBe(true);
    }
  });

  it("has whole, well-formed files that cover the letters a game writes", () => {
    for (const file of readdirSync(DIR).filter((f) => f.endsWith(".ttf"))) {
      const { tables, sum, chars } = readTtf(readFileSync(join(DIR, file)));
      for (const t of ["cmap", "glyf", "head", "hhea", "hmtx", "loca", "maxp", "name", "post"])
        expect(tables.has(t), `${file} ${t}`).toBe(true);
      expect(sum, `${file} checksum`).toBe(0xb1b0afba);
      expect(has(chars, "ABCXYZabcxyz0123456789 .,:;!?'\"-()/+=&%’“”–—"), file).toBe(true);
    }
  });

  it("credits DejaVu and Forge's own fonts", () => {
    const licences = readFileSync(join(DIR, "../LICENSES.md"), "utf8");
    expect(licences).toMatch(/DejaVu/);
    expect(licences).toMatch(/Forge Stencil/);
    expect(licences).toMatch(/Forge Pixel/);
    expect(readFileSync(join(DIR, "DejaVu-LICENSE.txt"), "utf8")).toMatch(/Bitstream Vera/);
  });
});
