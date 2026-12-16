/** Every calm medium keeps the colours it is given, dark ones too (session 15). */
import { describe, expect, it } from "vitest";
import { createPainter, fewerColours, render, rgb, type Medium } from "../index.ts";
import { toHsl } from "../core/color.ts";
import { reduce } from "./media.ts";

const plain = (colour: string, medium: Medium): [number, number, number] => {
  const { art, finish } = createPainter({ width: 40, height: 40, scale: 1, seed: 3 });
  art.shape(art.rect(-5, -5, 50, 50), { color: colour, form: "flat", line: false, lift: 0 });
  const p = render(finish().parts[0]!.canvas, { medium, seed: 3, line: 1, calm: 0.8, pixel: 1 });
  const sum = [0, 0, 0];
  for (let y = 15; y < 25; y++)
    for (let x = 15; x < 25; x++)
      for (let k = 0; k < 3; k++) sum[k]! += p.rgba[(y * p.w + x) * 4 + k]! / 100 / 255;
  return [sum[0]!, sum[1]!, sum[2]!];
};

describe("a medium and the colours of a game", () => {
  it.each(["flat", "cel", "papercut", "gouache", "pixel"] as const)(
    "%s keeps a night purple purple and dark",
    (medium) => {
      const [h, s, l] = toHsl(rgb("#2a2538"));
      const [h2, s2, l2] = toHsl(plain("#2a2538", medium));
      expect(Math.abs(h2 - h)).toBeLessThan(0.06);
      expect(s2).toBeGreaterThan(s * 0.6);
      expect(l2 - l).toBeLessThan(0.08);
    },
  );
  it("a pixel picture never uses two shades nobody can tell apart", () => {
    const shades = Array.from({ length: 60 }, (_, i): [number, number, number] => [
      0.4 + i * 0.002,
      0.3,
      0.2 + i * 0.001,
    ]);
    const got = reduce(shades, [], 22);
    expect(got.length).toBeGreaterThan(1);
    got.forEach((a, i) =>
      got.slice(i + 1).forEach((b) => {
        expect(Math.max(...a.map((x, k) => Math.abs(x - b[k]!)))).toBeGreaterThanOrEqual(8 / 255);
      }),
    );
  });
  it("saving a picture of few colours changes nothing in it", () => {
    const few = { w: 8, h: 8, rgba: new Uint8Array(256) };
    for (let i = 0; i < 64; i++)
      few.rgba.set(i % 8 < 4 ? [90, 60, 80, 255] : [93, 62, 83, 255], i * 4);
    expect(fewerColours(few).rgba).toEqual(few.rgba);
  });
  it("pixel art lays a calm colour flat, in few shades", () => {
    const { art, finish } = createPainter({ width: 80, height: 80, scale: 1, seed: 3 });
    const all = art.shape(art.rect(-5, -5, 90, 90), {
      color: { from: "#3a3550", to: "#c27a5a", at: [0, 0, 0, 80] },
      form: "flat",
      line: false,
      lift: 0,
    });
    art.airbrush(40, 40, 20, { color: "#ffffff", on: all, alpha: 0.4 });
    const p = render(finish().parts[0]!.canvas, {
      medium: "pixel",
      seed: 3,
      line: 1,
      calm: 0.8,
      pixel: 1,
    });
    const colours = new Set<string>();
    for (let y = 1; y < 79; y++)
      for (let x = 1; x < 79; x++)
        colours.add(p.rgba.subarray((y * p.w + x) * 4, (y * p.w + x) * 4 + 3).join());
    expect(colours.size).toBeLessThanOrEqual(12);
  });
});
