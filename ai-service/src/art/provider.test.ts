/** Files from outside (session 15, M9): what is let in, and as what. */
import { deflateSync } from "node:zlib";
import { blank, encodePng } from "@forge/art-kit";
import { describe, expect, it } from "vitest";
import { dragonDrawing } from "../testing/drawings.ts";
import { testDesign } from "../testing/design.ts";
import { paperFigure } from "./drawn.ts";
import { readPicture } from "./png.ts";
import { fakeProvider, providerFor, takeModel, takePicture } from "./provider.ts";
import { sheetOf } from "./style.ts";

const deflate = (d: Uint8Array) => new Uint8Array(deflateSync(d));
/** A red ball on a nearly plain ground. */
function ball(): Uint8Array {
  const p = blank(400, 300, "#e8e4da");
  for (let y = 0; y < 300; y++)
    for (let x = 0; x < 400; x++) {
      const i = (y * 400 + x) * 4;
      if ((x - 200) ** 2 + (y - 150) ** 2 < 90 ** 2) p.rgba.set([210, 40 + (x % 9), 50, 255], i);
      else p.rgba[i]! -= (x + y) % 5;
    }
  return encodePng(p, deflate);
}
/** The same PNG with words hidden in it. */
function withText(png: Uint8Array): Uint8Array {
  const words = Buffer.from("tEXtComment\0made for Sam", "latin1");
  const chunk = Buffer.alloc(words.length + 8);
  chunk.writeUInt32BE(words.length - 4, 0);
  words.copy(chunk, 4);
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)]);
}

describe("a picture from a provider", () => {
  it("is cut out, made the size asked for and written again with nothing else in it", () => {
    const file = withText(ball());
    expect(Buffer.from(file).includes("Sam")).toBe(true);
    const got = takePicture(file, { size: [100, 100], transparent: true });
    if (typeof got === "string") throw new Error(got);
    expect([got.w, got.h]).toEqual([100, 100]);
    expect(Buffer.from(got.png).includes("Sam")).toBe(false);
    const p = readPicture(got.png);
    expect(p.rgba[3]).toBe(0);
    expect(p.rgba[(50 * 100 + 50) * 4 + 3]).toBe(255);
  });

  it("takes only the colours of a palette when there is one", () => {
    const got = takePicture(ball(), {
      size: [200, 200],
      transparent: false,
      palette: ["#cc3333", "#ffffff"],
    });
    if (typeof got === "string") throw new Error(got);
    const { rgba } = readPicture(got.png);
    const seen = new Set<string>();
    for (let i = 0; i < rgba.length; i += 4) seen.add([...rgba.subarray(i, i + 3)].join());
    expect([...seen].sort()).toEqual(["204,51,51", "255,255,255"]);
  });

  it("is refused when it isn't a sound picture of a sane size", () => {
    const o = { size: [100, 100], transparent: false } as const;
    const good = ball();
    const header = (at: number, v: number) => {
      const b = good.slice();
      new DataView(b.buffer).setUint32(at, v);
      return b;
    };
    const bomb = encodePng(blank(400, 300), () => deflate(new Uint8Array(60_000_000)));
    for (const bad of [
      new Uint8Array(40),
      good.slice(0, 900),
      header(16, 9000),
      header(16, 2000),
      bomb,
      new TextEncoder().encode("<svg onload='x()'>".padEnd(64)),
    ])
      expect(takePicture(bad, o)).toBeTypeOf("string");
    expect(takePicture(encodePng(blank(50, 50), deflate), { ...o, transparent: true })).toBeTypeOf(
      "string",
    );
  });
});

describe("a model from a provider", () => {
  it("is checked as a package's own", () => {
    const { glb } = paperFigure(dragonDrawing()).model!;
    expect(takeModel(glb)).toEqual({ glb });
    expect(takeModel(glb.slice(0, 500))).toBeTypeOf("string");
    expect(takeModel(new Uint8Array(3 * 1024 * 1024))).toBeTypeOf("string");
  });
});

describe("a provider", () => {
  it("is never there for a child", () => {
    const p = fakeProvider({ picture: ball() });
    expect(providerFor("adult", p)).toBe(p);
    expect(providerFor("kid", p)).toBeUndefined();
    expect(providerFor("adult", undefined)).toBeUndefined();
  });

  it("says what it can do, what it costs and who it is", async () => {
    const p = fakeProvider({ picture: ball() });
    const sheet = sheetOf(testDesign());
    const got = await p.image({ prompt: "a ball", sheet, size: [64, 64], transparent: true });
    expect(got).toMatchObject({ provider: "fake", cost: { usd: 0.04 } });
    expect(typeof takePicture(got.bytes, { size: [64, 64], transparent: true })).toBe("object");
    await expect(p.model({ prompt: "a ball", sheet, triangles: 5000 })).rejects.toThrow();
    expect(p.asked).toHaveLength(2);
  });
});
