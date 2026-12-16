import { describe, expect, it } from "vitest";
import { DRAWING_SIDE as N, checkDrawing, unpackDrawing } from "@forge/game-lib/drawing";
import { PALETTE, Pad } from "./pad.ts";

/** A ring with a gap in it, `gap` pixels wide. */
function ring(pad: Pad, gap: number): void {
  const [r, pts] = [100, [] as number[][]];
  for (let a = gap / r / 2 + 0.06; a <= Math.PI * 2 - gap / r / 2 - 0.06; a += 0.02)
    pts.push([256 + Math.cos(a) * r, 256 + Math.sin(a) * r]);
  pad.mark();
  for (let i = 1; i < pts.length; i++)
    pad.stroke(pts[i - 1]![0]!, pts[i - 1]![1]!, pts[i]![0]!, pts[i]![1]!, 6, 1);
}

describe("the drawing pad", () => {
  it("keeps what was drawn, exactly", () => {
    const pad = new Pad();
    ring(pad, 0);
    const d = pad.drawing();
    expect(checkDrawing(d)).toEqual(d);
    expect(unpackDrawing(d)).toEqual(pad.pixels);
    expect(new Pad(d).pixels).toEqual(pad.pixels);
  });

  it("colours in a shape whose line has a small gap, and never the page behind it", () => {
    for (const gap of [0, 12]) {
      const pad = new Pad();
      ring(pad, gap);
      expect(pad.fill(256, 256, 4)).toBe(true);
      const filled = pad.pixels.reduce((n, p) => n + (p === 4 ? 1 : 0), 0);
      expect(filled).toBeGreaterThan(94 * 94 * 3.14 * 0.95);
      expect(filled).toBeLessThan(94 * 94 * 3.14 * 1.06);
      expect(pad.fill(5, 5, 4)).toBe(false);
    }
    const open = new Pad();
    ring(open, 90);
    expect(open.fill(256, 256, 4)).toBe(false);
  });

  it("draws on both sides at once, and takes it back", () => {
    const pad = new Pad();
    pad.mirror = true;
    pad.mark();
    pad.stroke(100, 200, 120, 200, 4, 2);
    expect(pad.pixels[200 * N + 110]).toBe(2);
    expect(pad.pixels[200 * N + N - 110]).toBe(2);
    pad.undo();
    expect(pad.pixels.every((p) => p === 0)).toBe(true);
    expect(pad.canUndo).toBe(false);
  });

  it("takes new colours up to its limit, then those nobody used", () => {
    const pad = new Pad();
    expect(pad.colour(PALETTE[2])).toBe(3);
    for (let i = 0; i < 40; i++) pad.colour(`#0000${(16 + i).toString(16)}`);
    expect(checkDrawing({ ...pad.drawing() })).toBeUndefined(); // nothing on it yet
    expect(pad.colours.length).toBeLessThanOrEqual(24);
  });
});
