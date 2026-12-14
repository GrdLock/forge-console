import { describe, expect, it } from "vitest";
import { SURFACE_KINDS } from "./lib.ts";
import { KIND_SPECS, TEXTURE_SIZES, kindId, kindOfId, paintSurface } from "./texture-paint.ts";

const mean = (a: Uint8Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i += 4) s += a[i]!;
  return s / (a.length / 4) / 255;
};
const spread = (a: Uint8Array): number => {
  const m = mean(a) * 255;
  let s = 0;
  for (let i = 0; i < a.length; i += 4) s += (a[i]! - m) ** 2;
  return Math.sqrt(s / (a.length / 4));
};

describe("the surface painters", () => {
  it("paint the same pixels for the same kind, size and seed, and others for another seed", () => {
    for (const kind of SURFACE_KINDS) {
      const a = paintSurface(kind, 64, { seed: 3 });
      const b = paintSurface(kind, 64, { seed: 3 });
      expect(Buffer.from(a.color).equals(Buffer.from(b.color))).toBe(true);
      expect(Buffer.from(a.normal!).equals(Buffer.from(b.normal!))).toBe(true);
      const c = paintSurface(kind, 64, { seed: 4 });
      expect(Buffer.from(a.color).equals(Buffer.from(c.color))).toBe(false);
    }
  });

  it("keep to the sizes the tiers use, and refuse any other", () => {
    for (const size of TEXTURE_SIZES) {
      const t = paintSurface("grass", size);
      expect(t.size).toBe(size);
      expect(t.color.length).toBe(size * size * 4);
      expect(t.normal?.length).toBe(size * size * 4);
    }
    expect(() => paintSurface("grass", 100)).toThrow();
    expect(() => paintSurface("grass", 4096)).toThrow();
    expect(Math.max(...TEXTURE_SIZES)).toBeLessThanOrEqual(512);
  });

  it("make a near-white grain that a tint can colour, with something to see in it", () => {
    for (const kind of SURFACE_KINDS) {
      const t = paintSurface(kind, 128);
      const m = mean(t.color);
      expect(m, kind).toBeGreaterThan(0.6);
      expect(m, kind).toBeLessThan(0.97);
      expect(spread(t.color), kind).toBeGreaterThan(2);
      expect(t.color[3]).toBe(255);
    }
  });

  it("bake a normal map that points up where the surface is flat and leans where it is not", () => {
    for (const kind of SURFACE_KINDS) {
      const t = paintSurface(kind, 128);
      let leaning = 0;
      let inward = 0;
      for (let i = 0; i < t.normal!.length; i += 4) {
        if (t.normal![i + 2]! <= 127) inward++; // never pointing into the surface
        if (Math.abs(t.normal![i]! - 128) > 6 || Math.abs(t.normal![i + 1]! - 128) > 6) leaning++;
      }
      expect(inward, kind).toBe(0);
      expect(leaning, kind).toBeGreaterThan(50);
    }
  });

  it("leave out the normal map when bumps are off", () => {
    expect(paintSurface("brick", 64, { bump: false }).normal).toBeNull();
  });

  it("tile without a seam: the grain at one edge continues across to the other", () => {
    // the difference across the wrap is no larger than the difference between neighbours inside
    for (const kind of ["asphalt", "grass", "dirt", "rock", "snow", "sand"] as const) {
      const t = paintSurface(kind, 128);
      const n = t.size;
      let inside = 0;
      let across = 0;
      for (let y = 0; y < n; y++) {
        inside += Math.abs(t.color[(y * n + 64) * 4]! - t.color[(y * n + 65) * 4]!);
        across += Math.abs(t.color[(y * n + 127) * 4]! - t.color[y * n * 4]!);
      }
      expect(across, kind).toBeLessThan(inside * 1.6 + n);
    }
  });

  it("have a spec for every kind, and ids that go round", () => {
    for (const kind of SURFACE_KINDS) {
      expect(KIND_SPECS[kind].tile).toBeGreaterThan(0);
      expect(kindOfId(kindId(kind))).toBe(kind);
    }
    expect(kindOfId(0)).toBeNull();
    expect(kindOfId(99)).toBeNull();
  });

  it("paint every kind at the Medium size in a small time", () => {
    const t0 = performance.now();
    for (const kind of SURFACE_KINDS) paintSurface(kind, 256);
    // a loose bound for slow machines; the load budget is measured by games:fps
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
