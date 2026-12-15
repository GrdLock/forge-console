/**
 * Pictures in 2D packages (session 13d, A1 and A3): the package check proves every image before
 * anything decodes it, and the scene boundary still carries only names. Kid-mode rule 3: a
 * picture reaches the screen only from the package's own declared, hash-checked assets.
 */
import { deflateSync } from "node:zlib";
import { buildBundle, type GameFolder } from "@forge/game-lib/build";
import { tinyFolder } from "@forge/game-lib/testing";
import {
  checkLevelScene,
  checkFrameScene,
  decodePixels,
  imagesFileSchema,
  style2dSchema,
  type SceneVocabulary,
} from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import { readPng } from "../game-lib/src/package/png.ts";

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(b: Buffer): number {
  let c = -1;
  for (const v of b) c = CRC[(c ^ v) & 0xff]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(name: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const tagged = Buffer.concat([Buffer.from(name, "ascii"), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tagged));
  return Buffer.concat([len, tagged, crc]);
}
/** A small solid-colour RGBA PNG; `extra` chunks go before the image data. */
export function png(width: number, height: number, extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height, 0x80);
  for (let y = 0; y < height; y++) raw[y * (width * 4 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    ...extra,
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const LOOK_WITH_IMAGE = {
  size: [0.5, 1],
  parts: [{ shapes: [{ t: "image", img: "ship", frame: 1, x: -0.5, y: -1, w: 1, h: 1 }] }],
};

/** The tiny game with a picture: a 64x32 sheet cut into two 32x32 frames, used by a look. */
function withImage(
  over: {
    images?: unknown;
    looks?: unknown;
    assets?: Record<string, Buffer | string>;
    kinds?: Record<string, string>;
  } = {},
): GameFolder {
  const base = tinyFolder();
  const assets = over.assets ?? { ship: png(64, 32) };
  return {
    ...base,
    manifest: {
      ...base.manifest,
      data: {
        ...(base.manifest.data as Record<string, unknown>),
        "data/images.json": { schema: "images" },
      },
      assets: Object.fromEntries(
        Object.keys(assets).map((id) => [id, { kind: over.kinds?.[id] ?? "image" }]),
      ),
    },
    data: {
      ...base.data,
      "data/looks.json": over.looks ?? {
        ...(base.data["data/looks.json"] as object),
        ship: LOOK_WITH_IMAGE,
      },
      "data/images.json": over.images ?? { ship: { asset: "ship", grid: [32, 32] } },
    },
    assets: Object.fromEntries(
      Object.entries(assets).map(([k, v]) => [k, typeof v === "string" ? v : v.toString("base64")]),
    ),
  };
}
const errorsOf = async (f: GameFolder) => (await buildBundle(f)).errors.join("\n");

describe("PNG headers", () => {
  it("reads a PNG's size without decoding it", () => {
    expect(readPng(png(64, 32))).toEqual({ width: 64, height: 32 });
  });
  it("refuses what isn't a PNG, an animated PNG and a broken one", () => {
    expect(readPng(Buffer.from("GIF89a and then some more bytes here..."))).toBe("not a PNG");
    expect(readPng(png(4, 4, [chunk("acTL", Buffer.alloc(8))]))).toBe("an animated PNG");
    expect(readPng(png(4, 4).subarray(0, 50))).toBe("a broken PNG");
  });
});

describe("pixel images as data", () => {
  it("decodes rows into RGBA, clear where a row has a dot", () => {
    const d = decodePixels({ palette: { k: "#102030" }, rows: ["k.", ".k"] });
    expect([d.width, d.height]).toEqual([2, 2]);
    expect([...d.rgba.slice(0, 8)]).toEqual([16, 32, 48, 255, 0, 0, 0, 0]);
  });
  it("refuses rows of different lengths, letters not in the palette and too much", () => {
    const bad = (pixels: unknown) => !imagesFileSchema.safeParse({ a: { pixels } }).success;
    expect(bad({ palette: { k: "#000000" }, rows: ["kk", "k"] })).toBe(true);
    expect(bad({ palette: { k: "#000000" }, rows: ["kx"] })).toBe(true);
    expect(bad({ palette: { k: "#000000" }, rows: ["k".repeat(65)] })).toBe(true);
    const palette = Object.fromEntries("abcdefghijklmnopq".split("").map((c) => [c, "#000000"]));
    expect(bad({ palette, rows: ["a"] })).toBe(true);
  });
});

describe("the package check proves every picture", () => {
  it("passes a look that uses a declared image", async () => {
    expect(await errorsOf(withImage())).toBe("");
  });
  it("passes pixel art written as data", async () => {
    const f = withImage({
      images: {
        ship: { pixels: { palette: { k: "#000000" }, rows: ["k.", ".k"] }, smooth: false },
      },
      assets: {},
      looks: {
        ship: {
          ...LOOK_WITH_IMAGE,
          parts: [{ shapes: [{ ...LOOK_WITH_IMAGE.parts[0]!.shapes[0]!, frame: 0 }] }],
        },
      },
    });
    expect(await errorsOf(f)).toBe("");
  });
  it("refuses a look naming an unknown image, or a frame the sheet doesn't have", async () => {
    expect(await errorsOf(withImage({ images: { other: { asset: "ship" } } }))).toMatch(
      /unknown image ship/,
    );
    const far = {
      ...LOOK_WITH_IMAGE,
      parts: [{ shapes: [{ ...LOOK_WITH_IMAGE.parts[0]!.shapes[0]!, frame: 2 }] }],
    };
    expect(await errorsOf(withImage({ looks: { ship: far } }))).toMatch(/frame ship doesn't have/);
  });
  it("refuses an image naming a missing asset, or one that isn't an image", async () => {
    expect(await errorsOf(withImage({ images: { ship: { asset: "gone" } } }))).toMatch(
      /missing asset gone|not used/,
    );
    expect(await errorsOf(withImage({ kinds: { ship: "sound" } }))).toMatch(/isn't an image/);
  });
  it("takes a box of a shared sheet, and refuses one that reaches outside it", async () => {
    const still = {
      ...LOOK_WITH_IMAGE,
      parts: [{ shapes: [{ ...LOOK_WITH_IMAGE.parts[0]!.shapes[0]!, frame: 0 }] }],
    };
    const boxed = (box: number[], more = {}) =>
      errorsOf(
        withImage({ looks: { ship: still }, images: { ship: { asset: "ship", box, ...more } } }),
      );
    expect(await boxed([32, 0, 32, 32])).toBe("");
    expect(await boxed([40, 0, 32, 32])).toMatch(/box reaches outside/);
    expect(await boxed([0, 0, 32, 32], { repeat: true })).not.toBe("");
    expect(await boxed([0, 0, 32, 32], { grid: [16, 16] })).not.toBe("");
  });
  it("refuses a tile texture or cap that is unknown, or cut from a sheet (it has to repeat)", async () => {
    const themed = (style: object, images: object) => {
      const f = withImage({
        images: { ship: { asset: "ship", grid: [32, 32] }, ...images },
      });
      const data = { ...(f.manifest.data as object), "data/tiles.json": { schema: "tiles" } };
      const styles = { "1": { fill: "#805030", edge: "#402010", ...style } };
      return errorsOf({
        ...f,
        manifest: { ...f.manifest, data },
        data: { ...f.data, "data/tiles.json": { cave: { styles } } },
      });
    };
    const whole = { soil: { asset: "ship", repeat: true } };
    expect(await themed({ texture: "soil", cap: "soil" }, whole)).toBe("");
    expect(await themed({ cap: "gone" }, {})).toMatch(/unknown image gone/);
    const cut = { soil: { asset: "ship", box: [0, 0, 32, 32] } };
    expect(await themed({ texture: "soil" }, cut)).toMatch(/repeats, so it can't be a box/);
  });
  it("refuses an image asset nothing uses, so nothing rides along unseen", async () => {
    expect(await errorsOf(withImage({ assets: { ship: png(64, 32), spare: png(4, 4) } }))).toMatch(
      /spare is not used/,
    );
  });
  it("refuses bytes that aren't a PNG, an animated PNG and one over the size limit", async () => {
    expect(
      await errorsOf(
        withImage({ assets: { ship: Buffer.from("not a picture at all, just words") } }),
      ),
    ).toMatch(/not a PNG/);
    expect(
      await errorsOf(
        withImage({ assets: { ship: png(64, 32, [chunk("acTL", Buffer.alloc(8))]) } }),
      ),
    ).toMatch(/animated/);
    expect(
      await errorsOf(
        withImage({
          assets: { ship: png(2049, 1) },
          images: { ship: { asset: "ship" } },
          looks: {
            ship: {
              ...LOOK_WITH_IMAGE,
              parts: [{ shapes: [{ ...LOOK_WITH_IMAGE.parts[0]!.shapes[0]!, frame: 0 }] }],
            },
          },
        }),
      ),
    ).toMatch(/over 2048/);
  });
  it("refuses an asset of a kind the platform doesn't know", async () => {
    expect(await errorsOf(withImage({ kinds: { ship: "font" } }))).toMatch(/manifest/);
  });
});

describe("the style file", () => {
  it("is optional in every field and refuses fonts outside the built-in set", () => {
    expect(style2dSchema.safeParse({}).success).toBe(true);
    expect(style2dSchema.safeParse({ text: { title: { font: "stencil" } } }).success).toBe(true);
    expect(style2dSchema.safeParse({ text: { title: { font: "my-font.ttf" } } }).success).toBe(
      false,
    );
    expect(
      style2dSchema.safeParse({ tiles: { outline: 0, highlight: false, edges: "soft" } }).success,
    ).toBe(true);
    // effects: the old look or the period one, nothing else
    expect(style2dSchema.safeParse({ fx: "period" }).success).toBe(true);
    expect(style2dSchema.safeParse({ fx: "neon" }).success).toBe(false);
  });
});

const vocab: SceneVocabulary = {
  text: { "hud.hello": "Hello" },
  looks: new Set(["house"]),
  sounds: new Set(),
  music: new Set(),
  themes: new Set(["t"]),
  backgrounds: new Set(["b"]),
};
const level = (extra: object) => ({
  type: "level",
  width: 10,
  height: 5,
  tiles: new Array(50).fill(0),
  theme: "t",
  background: "b",
  music: null,
  dark: false,
  ...extra,
});

describe("the scene boundary: decals and text roles", () => {
  it("keeps a level without decals exactly as before", () => {
    const c = checkLevelScene(level({}), vocab);
    expect(c.faults).toEqual([]);
    expect(c.scene && "decals" in c.scene).toBe(false);
  });
  it("keeps known decals and drops an unknown look, bad numbers and an unknown layer", () => {
    const c = checkLevelScene(
      level({
        decals: [
          { look: "house", x: 2, y: 3, rot: 0.5, layer: "over" },
          { look: "picture-of-anything", x: 2, y: 3 },
          { look: "house", x: 99, y: 3 },
          { look: "house", x: 1, y: Number.NaN },
          { look: "house", x: 1, y: 1, layer: "sky" },
          { look: "house", x: 1, y: 1, url: "http://x" },
        ],
      }),
      vocab,
    );
    // the last one's stray field is left behind: only a decal's own fields reach the adapter
    expect(c.scene?.decals).toEqual([
      { look: "house", x: 2, y: 3, rot: 0.5, layer: "over" },
      { look: "house", x: 1, y: 1 },
    ]);
    expect(c.faults.length).toBe(4); // the url is dropped, not refused
  });
  it("drops decals over the cap and counts it", () => {
    const decals = Array.from({ length: 4001 }, () => ({ look: "house", x: 1, y: 1 }));
    const c = checkLevelScene(level({ decals }), vocab);
    expect(c.scene?.decals?.length).toBe(4000);
    expect(c.faults).toContain("too many decals");
  });
  it("drops an unknown text role (the text shows as body) and counts it", () => {
    const frame = {
      type: "frame",
      tick: 1,
      camera: { x: 0, y: 0, zoom: 1, shake: 0 },
      sprites: [],
      tileEdits: [],
      hud: [],
      effects: [
        { name: "flak", x: 1, y: 1 },
        { name: "chute", x: 1, y: 1 },
      ],
      sounds: [],
      overlay: { fade: 0, dim: 0 },
      texts: [
        { key: "hud.hello", x: 1, y: 1, space: "screen", anchor: "c", size: 20, role: "title" },
        { key: "hud.hello", x: 1, y: 1, space: "screen", anchor: "c", size: 20, role: "shout" },
      ],
    };
    const c = checkFrameScene(frame, vocab);
    expect(c.scene?.texts.map((t) => t.role)).toEqual(["title", undefined]);
    expect(c.scene?.effects.length).toBe(2);
    expect(c.faults).toEqual(["text with an unknown role"]);
  });
});
