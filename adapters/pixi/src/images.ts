/**
 * A package's pictures (session 13d, A1). Each image the package declares is decoded once from
 * the bundle's own bytes (already hash-checked by the package check): base64 to a `Blob` to
 * `createImageBitmap`. Nothing is fetched and no URL is made, so the page's CSP is unchanged.
 * Pixel images are built from their palette rows on a small canvas. Frames of a grid become
 * sub-textures. A picture that fails to decode is left out and reported; the look falls back to
 * its vector parts.
 */
import { Rectangle, Texture } from "pixi.js";
import {
  type Bundle,
  type ImageEntry,
  type ImagesFile,
  decodePixels,
  imagesFileSchema,
  isPixelImage,
} from "@forge/game-lib";

export interface ImageBank {
  /** The texture of one frame, or undefined when the image or frame isn't there. */
  frame(img: string, frame: number): Texture | undefined;
  /** The whole image (for a seamless fill or a background). */
  whole(img: string): Texture | undefined;
  /** The entry, for its scale, smoothing and repeat. */
  entry(img: string): ImageEntry | undefined;
  /** A frame in plain white (for the hit flash) or black (for shadows), baked once. */
  silhouette(img: string, frame: number, color: "#ffffff" | "#000000"): Texture | undefined;
  /** Images that failed to decode, with why: the page reports them as faults. */
  readonly failures: readonly string[];
}

/** What the loader needs from the page, so a test can give a fake `createImageBitmap`. */
export interface ImageDecoder {
  decode(bytes: Uint8Array): Promise<{ width: number; height: number; source: CanvasImageSource }>;
  canvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas;
}

export const browserDecoder: ImageDecoder = {
  async decode(bytes) {
    const blob = new Blob([bytes as BlobPart], { type: "image/png" });
    // WebGL can't premultiply an ImageBitmap on upload, so the bitmap comes premultiplied (see
    // the texture's alphaMode below): soft edges and see-through clouds then blend as painted
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "premultiply" });
    return { width: bitmap.width, height: bitmap.height, source: bitmap };
  },
  canvas(width, height) {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    return c;
  },
};

function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const EMPTY: ImageBank = {
  frame: () => undefined,
  whole: () => undefined,
  entry: () => undefined,
  silhouette: () => undefined,
  failures: [],
};

/** Decodes every image the package declares. A package without `images.json` gets an empty bank. */
export async function loadImages(
  bundle: Bundle,
  decoder: ImageDecoder = browserDecoder,
): Promise<ImageBank> {
  const path = Object.entries(bundle.manifest.data).find(([, d]) => d.schema === "images")?.[0];
  if (!path) return EMPTY;
  // already proved by the package check; parsing again fills in the defaults
  const parsed = imagesFileSchema.safeParse(bundle.data[path] ?? {});
  if (!parsed.success) return { ...EMPTY, failures: ["images.json could not be read"] };
  const file: ImagesFile = parsed.data;
  const wholes = new Map<string, Texture>();
  const frames = new Map<string, Texture[]>();
  const sources = new Map<string, { source: CanvasImageSource; w: number; h: number }>();
  const failures: string[] = [];
  /** Sheets are decoded and uploaded once, however many images are cut from them. */
  const sheets = new Map<
    string,
    { tex: Texture; source: CanvasImageSource; w: number; h: number }
  >();

  for (const [id, entry] of Object.entries(file)) {
    try {
      let source: CanvasImageSource;
      let width: number;
      let height: number;
      if (isPixelImage(entry)) {
        const d = decodePixels(entry.pixels);
        const c = decoder.canvas(d.width, d.height);
        const g = c.getContext("2d") as CanvasRenderingContext2D;
        const data = g.createImageData(d.width, d.height);
        data.data.set(d.rgba);
        g.putImageData(data, 0, 0);
        source = c as CanvasImageSource;
        width = d.width;
        height = d.height;
      } else {
        const b64 = bundle.assets[entry.asset];
        if (b64 === undefined) throw new Error("its asset is missing");
        if (entry.box) {
          const key = `${entry.asset}/${String(entry.smooth)}`;
          let sheet = sheets.get(key);
          if (!sheet) {
            const d = await decoder.decode(base64Bytes(b64));
            const tex = Texture.from(d.source as never);
            tex.source.alphaMode = "premultiplied-alpha";
            tex.source.scaleMode = entry.smooth ? "linear" : "nearest";
            sheet = { tex, source: d.source, w: d.width, h: d.height };
            sheets.set(key, sheet);
          }
          const cut = new Texture({ source: sheet.tex.source, frame: new Rectangle(...entry.box) });
          sources.set(id, { source: sheet.source, w: sheet.w, h: sheet.h });
          frames.set(id, [cut]);
          continue;
        }
        const decoded = await decoder.decode(base64Bytes(b64));
        source = decoded.source;
        width = decoded.width;
        height = decoded.height;
      }
      const smooth = entry.smooth;
      const tex = Texture.from(source as never);
      if (!isPixelImage(entry)) tex.source.alphaMode = "premultiplied-alpha";
      tex.source.scaleMode = smooth ? "linear" : "nearest";
      if (entry.repeat) tex.source.addressMode = "repeat";
      wholes.set(id, tex);
      sources.set(id, { source, w: width, h: height });
      const grid = isPixelImage(entry) ? undefined : entry.grid;
      if (grid) {
        const cols = Math.floor(width / grid[0]);
        const rows = Math.floor(height / grid[1]);
        const list: Texture[] = [];
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++)
            list.push(
              new Texture({
                source: tex.source,
                frame: new Rectangle(c * grid[0], r * grid[1], grid[0], grid[1]),
              }),
            );
        frames.set(id, list);
      } else frames.set(id, [tex]);
    } catch (e) {
      failures.push(`image ${id} could not be drawn (${e instanceof Error ? e.message : "?"})`);
    }
  }

  const silhouettes = new Map<string, Texture>();
  return {
    frame: (img, f) => frames.get(img)?.[f],
    whole: (img) => wholes.get(img),
    entry: (img) => file[img],
    failures,
    silhouette(img, f, color) {
      const key = `${img}/${f}/${color}`;
      const got = silhouettes.get(key);
      if (got) return got;
      const tex = frames.get(img)?.[f];
      const src = sources.get(img);
      if (!tex || !src) return undefined;
      const { x, y, width, height } = tex.frame;
      const c = decoder.canvas(width, height);
      const g = c.getContext("2d") as CanvasRenderingContext2D;
      g.drawImage(src.source, x, y, width, height, 0, 0, width, height);
      // keep the shape, lose the colours
      g.globalCompositeOperation = "source-in";
      g.fillStyle = color;
      g.fillRect(0, 0, width, height);
      const out = Texture.from(c as never);
      out.source.scaleMode = tex.source.scaleMode;
      silhouettes.set(key, out);
      return out;
    },
  };
}
