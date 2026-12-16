/** A world's brush (session 15): every medium covers every kind, tiles, and looks like itself. */
import { describe, expect, it } from "vitest";
import { BRUSHES } from "../../../../game-lib/src/world3d/look.ts";
import { SURFACE_KINDS } from "./lib.ts";
import { paintSurface } from "./texture-paint.ts";

const n = 64;
const red = (c: Uint8Array) => Array.from({ length: n * n }, (_, i) => c[i * 4]!);
const spread = (v: readonly number[]) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return { m, s: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) };
};

describe("a world's brush", () => {
  it.each(BRUSHES)("%s keeps every kind light enough to take its colour, and seamless", (brush) => {
    for (const kind of SURFACE_KINDS) {
      const v = red(paintSurface(kind, n, { brush }).color);
      const { m } = spread(v);
      expect(m, kind).toBeGreaterThan(140);
      const step = (a: number, b: number) => Math.abs(v[a]! - v[b]!);
      let inside = 0;
      let seam = 0;
      for (let y = 0; y < n; y++) {
        seam += step(y * n, y * n + n - 1);
        // the mean over every column, since pixels and strokes have edges of their own
        for (let x = 0; x < n - 1; x++) inside += step(y * n + x, y * n + x + 1) / (n - 1);
      }
      expect(seam, kind).toBeLessThan(inside * 8 + n * 12);
    }
  });

  it("paints the same pixels each time, and differs from the plain surface", () => {
    const plain = paintSurface("asphalt", n).color;
    for (const brush of BRUSHES) {
      const a = paintSurface("asphalt", n, { brush });
      expect(a.color).toEqual(paintSurface("asphalt", n, { brush }).color);
      expect(a.color).not.toEqual(plain);
    }
  });
});
