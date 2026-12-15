import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  MATERIALS,
  MEDIA,
  blank,
  createPainter,
  encodePng,
  render,
  texture,
  trim,
  type Art,
  type Medium,
  type Picture,
} from "../art-kit/src/index.ts";

const deflate = (d: Uint8Array) => deflateSync(d);
/** A small creature with fur, a patch, a drawn line and a light. */
function creature(art: Art) {
  const body = art.shape(
    art.blob([
      [10, 40],
      [30, 22],
      [50, 30],
      [52, 50],
      [30, 56],
    ]),
    {
      color: "#c8561e",
      material: "fur",
    },
  );
  art.fur(body, { color: "#c8561e", tip: "#e8a050", length: 4, density: 20 });
  art.patch(art.ellipse(32, 50, 12, 5), { color: "#efe2cc", on: body });
  const head = art.shape(
    art.limb([
      [46, 30, 9],
      [56, 26, 5],
    ]),
    { color: "#8a8f96", material: "metal" },
  );
  art.stroke(
    [
      [46, 34],
      [54, 33],
    ],
    { color: "#201820", width: 1, on: head },
  );
  art.glow(52, 25, 4, { color: "#ffd060", amount: 2 });
}
function draw(medium: Medium, f: (art: Art) => void = creature, seed = 3): Picture {
  const { art, finish } = createPainter({ width: 64, height: 64, scale: 2, seed });
  f(art);
  return render(finish().parts[0]!.canvas, { medium, seed, line: 1.5, pixel: 4 });
}
const digest = (p: Picture) => createHash("sha256").update(p.rgba).digest("hex");

describe("the painting kit", () => {
  it("paints the same pixels every time, in another process too", () => {
    const here = MEDIA.map((m) => digest(draw(m)));
    expect(MEDIA.map((m) => digest(draw(m)))).toEqual(here);
    expect(digest(draw("ink", creature, 4))).not.toBe(digest(draw("ink")));
    const url = new URL("../art-kit/src/index.ts", import.meta.url).href;
    const there = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { createHash } from "node:crypto"; import { createPainter, render } from ${JSON.stringify(url)};
const f = ${creature.toString()};
const { art, finish } = createPainter({ width: 64, height: 64, scale: 2, seed: 3 }); f(art);
const p = render(finish().parts[0].canvas, { medium: "gouache", seed: 3, line: 1.5 });
console.log(createHash("sha256").update(p.rgba).digest("hex"));`,
      ],
      { encoding: "utf8" },
    ).trim();
    expect(there).toBe(here[MEDIA.indexOf("gouache")]);
  }, 30000);

  it("every medium fills the drawing, and no two look alike", () => {
    const all = MEDIA.map((m) => draw(m));
    for (const [i, p] of all.entries()) {
      let solid = 0;
      for (let k = 3; k < p.rgba.length; k += 4) if (p.rgba[k]! > 200) solid++;
      expect(solid, MEDIA[i]).toBeGreaterThan(p.w * p.h * 0.12);
      for (let j = 0; j < i; j++) {
        const q = all[j]!;
        let d = 0;
        let n = 0;
        for (let k = 0; k < p.rgba.length; k += 4) {
          if (!p.rgba[k + 3] || !q.rgba[k + 3]) continue;
          for (let c = 0; c < 3; c++) d += Math.abs(p.rgba[k + c]! - q.rgba[k + c]!);
          n += 3;
        }
        expect(d / n, `${MEDIA[i]} and ${MEDIA[j]}`).toBeGreaterThan(2.5);
      }
    }
  }, 30000);

  it("parts come out apart, with their pivots", () => {
    const { art, finish } = createPainter({ width: 40, height: 40, scale: 2, seed: 1 });
    art.part("arm", { pivot: [10, 12], z: 5 }, () => {
      art.shape(
        art.limb([
          [10, 12, 2],
          [20, 20, 2],
        ]),
        { color: "#808080" },
      );
    });
    art.shape(art.ellipse(20, 20, 8, 8), { color: "#404040" });
    const { parts } = finish();
    expect(parts.map((p) => p.name)).toEqual(["main", "arm"]);
    expect(parts[1]!.pivot).toEqual([10, 12]);
  });

  it("stops a drawing that is too big or not a drawing", () => {
    const paint = (f: (art: Art) => void) => () => {
      const { art, finish } = createPainter({ width: 100, height: 100, scale: 8, seed: 1 });
      f(art);
      finish();
    };
    expect(paint(() => undefined)).toThrow(/nothing was drawn/);
    expect(
      paint((art) => {
        for (;;) art.patch(art.rect(0, 0, 4, 4), { color: "#ffffff" });
      }),
    ).toThrow(/too many/);
    expect(paint((art) => art.shape(art.rect(0, 0, 9, NaN), { color: "#ffffff" }))).toThrow(
      /numbers/,
    );
    expect(paint((art) => art.shape(art.rect(0, 0, 9, 9), { color: "red" }))).toThrow(/no colour/);
    expect(paint((art) => art.path("hello"))).toThrow();
    expect(() => createPainter({ width: 9999, height: 1, scale: 1, seed: 1 })).toThrow(/pixels/);
  });

  it("has no way to draw text", () => {
    const { art } = createPainter({ width: 10, height: 10, scale: 1, seed: 1 });
    expect(Object.keys(art).filter((k) => /text|font|letter|image|load|url/i.test(k))).toEqual([]);
  });

  it("material textures repeat without a seam when asked", () => {
    for (const m of MATERIALS) {
      if (["fur", "cloth", "wood", "bark", "metal", "water", "skin"].includes(m)) continue;
      for (const y of [3.3, 17.9]) {
        const [a] = texture(m, 0.01, y, 5, 48);
        const [b] = texture(m, 48.01, y, 5, 48);
        expect(Math.abs(a - b), m).toBeLessThan(0.02);
      }
    }
  });
});

describe("pictures", () => {
  it("a PNG holds the pixels and nothing else, and clear pixels carry no colour", () => {
    const p = blank(5, 3);
    p.rgba.set([200, 10, 30, 255], 0);
    p.rgba.set([99, 98, 97, 0], 4);
    const png = encodePng(p, deflate);
    const types: string[] = [];
    let data = new Uint8Array(0);
    const v = new DataView(png.buffer);
    for (let at = 8; at < png.length; at += 12 + v.getUint32(at)) {
      const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
      types.push(type);
      if (type === "PLTE") data = png.slice(at + 8, at + 8 + v.getUint32(at));
    }
    expect(types).toEqual(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
    expect([...data]).not.toContain(98);
    const full = encodePng(draw("realistic"), deflate);
    expect(full[25]).toBe(6);
    expect(inflateSync(full.subarray(8 + 25 + 8)).length).toBe((128 * 4 + 1) * 128);
  });

  it("trims the clear border and says where it was", () => {
    const p = blank(20, 20);
    p.rgba.set([1, 2, 3, 255], (7 * 20 + 9) * 4);
    const t = trim(p, 1);
    expect([t.x, t.y, t.picture.w, t.picture.h]).toEqual([8, 6, 3, 3]);
  });
});
