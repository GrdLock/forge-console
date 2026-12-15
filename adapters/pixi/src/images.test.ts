/**
 * The picture loader (session 13d, kid-mode test 6): a picture is decoded only from the bundle's
 * own bytes, never from a URL, and nothing is fetched. A picture that fails is reported and left
 * out, never thrown.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("pixi.js", () => {
  class Texture {
    source = { scaleMode: "linear", addressMode: "clamp-to-edge" };
    frame: { x: number; y: number; width: number; height: number };
    constructor(
      o: { source?: never; frame?: { x: number; y: number; width: number; height: number } } = {},
    ) {
      if (o.source) this.source = o.source;
      this.frame = o.frame ?? { x: 0, y: 0, width: 64, height: 32 };
    }
    static from(): Texture {
      return new Texture();
    }
  }
  class Rectangle {
    constructor(
      public x: number,
      public y: number,
      public width: number,
      public height: number,
    ) {}
  }
  return { Texture, Rectangle };
});

const { loadImages } = await import("./images.ts");
const { tinyBundle } = await import("@forge/game-lib/testing");

const PNG_B64 = Buffer.from("the bytes of a picture").toString("base64");

async function bundleWith(images: unknown, assets: Record<string, string>) {
  const b = await tinyBundle();
  return {
    ...b,
    manifest: {
      ...b.manifest,
      data: {
        ...b.manifest.data,
        "data/images.json": { schema: "images", sha256: "0".repeat(64) },
      },
    },
    data: { ...b.data, "data/images.json": images },
    assets,
  };
}

function fakeDecoder(fail = false) {
  const seen: Uint8Array[] = [];
  const canvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => undefined,
    }),
  });
  return {
    seen,
    decoder: {
      decode: (bytes: Uint8Array) => {
        seen.push(bytes);
        if (fail) return Promise.reject(new Error("broken"));
        return Promise.resolve({ width: 64, height: 32, source: {} as CanvasImageSource });
      },
      canvas: canvas as never,
    },
  };
}

describe("the picture loader", () => {
  it("decodes a shared sheet once, and cuts each picture's box from it", async () => {
    const b = await bundleWith(
      {
        hat: { asset: "sheet", box: [0, 0, 16, 16] },
        boot: { asset: "sheet", box: [16, 8, 10, 12] },
      },
      { sheet: PNG_B64 },
    );
    const { decoder, seen } = fakeDecoder();
    const bank = await loadImages(b as never, decoder);
    expect(seen).toHaveLength(1);
    expect(bank.frame("boot", 0)?.frame).toMatchObject({ x: 16, y: 8, width: 10, height: 12 });
    expect(bank.frame("hat", 0)?.source).toBe(bank.frame("boot", 0)?.source);
  });

  it("decodes the bundle's own bytes and cuts the grid into frames, fetching nothing", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const b = await bundleWith({ ship: { asset: "ship", grid: [32, 32] } }, { ship: PNG_B64 });
    const { decoder, seen } = fakeDecoder();
    const bank = await loadImages(b as never, decoder);
    expect(Buffer.from(seen[0]!).toString()).toBe("the bytes of a picture");
    expect(bank.frame("ship", 0)?.frame).toMatchObject({ x: 0, width: 32 });
    expect(bank.frame("ship", 1)?.frame).toMatchObject({ x: 32 });
    expect(bank.frame("ship", 2)).toBeUndefined();
    expect(bank.failures).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("builds pixel images from data without decoding anything", async () => {
    const b = await bundleWith(
      { key: { pixels: { palette: { k: "#000000" }, rows: ["k.", ".k"] }, smooth: false } },
      {},
    );
    const { decoder, seen } = fakeDecoder();
    const bank = await loadImages(b as never, decoder);
    expect(seen).toEqual([]);
    expect(bank.whole("key")?.source.scaleMode).toBe("nearest");
  });

  it("reports a picture that fails to decode and leaves it out", async () => {
    const b = await bundleWith({ ship: { asset: "ship" } }, { ship: PNG_B64 });
    const bank = await loadImages(b as never, fakeDecoder(true).decoder);
    expect(bank.frame("ship", 0)).toBeUndefined();
    expect(bank.failures[0]).toMatch(/image ship could not be drawn/);
  });

  it("gives an empty bank to a package without pictures", async () => {
    const bank = await loadImages((await tinyBundle()) as never, fakeDecoder().decoder);
    expect(bank.whole("anything")).toBeUndefined();
    expect(bank.failures).toEqual([]);
  });
});
