import { describe, expect, it } from "vitest";
import {
  type OverlayContent,
  MINIMAP,
  buildMinimap,
  overlayHash,
  wrapLines,
} from "./overlay-layout.ts";
import { makeRoad } from "./testing/world.ts";

const content = (over: Partial<OverlayContent> = {}): OverlayContent => ({
  texts: [{ text: "1/8", x: 100, y: 50, size: 60, anchor: "l", space: "screen" }],
  hud: [{ look: "acorn", x: 80, y: 130 }],
  markers: [{ road: 0, s: 10, lat: 0, color: "#ff0000", player: true }],
  minimap: true,
  fade: 0,
  dim: 0,
  ...over,
});

describe("overlayHash", () => {
  it("is the same for the same content and changes with anything that is drawn", () => {
    const a = overlayHash(content(), 0);
    expect(overlayHash(content(), 0)).toBe(a);
    expect(overlayHash(content({ fade: 0.5 }), 0)).not.toBe(a);
    expect(overlayHash(content({ dim: 0.4 }), 0)).not.toBe(a);
    expect(overlayHash(content({ minimap: false }), 0)).not.toBe(a);
    expect(
      overlayHash(
        content({ markers: [{ road: 0, s: 12, lat: 0, color: "#ff0000", player: true }] }),
        0,
      ),
    ).not.toBe(a);
    expect(
      overlayHash(
        content({
          texts: [{ text: "2/8", x: 100, y: 50, size: 60, anchor: "l", space: "screen" }],
        }),
        0,
      ),
    ).not.toBe(a);
    expect(overlayHash(content(), 1)).not.toBe(a);
  });
});

describe("wrapLines", () => {
  const measure = (s: string) => s.length * 10;
  it("wraps at the width, on words, and keeps explicit breaks", () => {
    expect(wrapLines("one two three four", 100, measure)).toEqual(["one two", "three four"]);
    expect(wrapLines("a\nb", 100, measure)).toEqual(["a", "b"]);
    expect(wrapLines("supercalifragilistic", 50, measure)).toEqual(["supercalifragilistic"]);
  });
});

describe("minimap", () => {
  const roads = [makeRoad({ n: 120, radius: 50 })];
  const map = buildMinimap(roads);

  it("fits the roads in its box with north up", () => {
    const pts = map.roads[0]!.points;
    for (let i = 0; i < pts.length; i += 2) {
      expect(pts[i]!).toBeGreaterThanOrEqual(MINIMAP.x);
      expect(pts[i]!).toBeLessThanOrEqual(MINIMAP.x + MINIMAP.w);
      expect(pts[i + 1]!).toBeGreaterThanOrEqual(MINIMAP.y);
      expect(pts[i + 1]!).toBeLessThanOrEqual(MINIMAP.y + MINIMAP.h);
    }
    // the sample at +z (a quarter round) is higher up the screen than the one at -z
    const north = map.place(0, 30 * 2, 0)!;
    const south = map.place(0, 90 * 2, 0)!;
    expect(north[1]).toBeLessThan(south[1]);
  });

  it("places a racer by metres along the road, wrapping on a closed road", () => {
    const a = map.place(0, 0, 0)!;
    const b = map.place(0, 240, 0)!;
    expect(b[0]).toBeCloseTo(a[0], 3);
    expect(b[1]).toBeCloseTo(a[1], 3);
    expect(map.place(5, 0, 0)).toBeNull();
  });

  it("has nothing for no roads", () => {
    const empty = buildMinimap([]);
    expect(empty.roads).toEqual([]);
    expect(empty.place(0, 0, 0)).toBeNull();
  });
});
