/**
 * A package's pictures for 2D games (`images.json`, schema `images`; session 13d). An image is
 * either a PNG asset from the package's `assets/` folder (declared in the manifest as kind
 * `image`) or small pixel art written as data (a palette and rows of letters). Looks, tile themes,
 * background layers and level decals use an image by its id; a scene never carries an image, its
 * bytes or an address. Everything here is engine-neutral and runs in Node, the page and the worker.
 */
import { z } from "zod";

const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const IMAGE_LIMITS = {
  /** Widest or tallest PNG, in pixels. */
  side: 2048,
  /** Pixels decoded across all of a package's images (64 MB of RGBA). */
  pixels: 16_000_000,
  pngBytes: 4 * 1024 * 1024,
  imageAssets: 256,
  entries: 512,
  /** Pixel art written as data: the widest and tallest. */
  pixelSide: 64,
  palette: 16,
} as const;

/** Pixels per tile at 1280x720 (40 is native size) and how it is scaled. */
const drawing = {
  scale: z.number().min(1).max(400).default(40),
  /** false: nearest-neighbour scaling, for pixel art. */
  smooth: z.boolean().default(true),
  /** A seamless texture, for fills in world space. */
  repeat: z.boolean().default(false),
};

const assetImageSchema = z
  .object({
    /** A manifest asset of kind `image`. */
    asset: id,
    /** Frame size in pixels: the image is cut into frames left to right, then top to bottom. */
    grid: z
      .tuple([
        z.number().int().min(1).max(IMAGE_LIMITS.side),
        z.number().int().min(1).max(IMAGE_LIMITS.side),
      ])
      .optional(),
    /** Only this part of the asset, `x, y, w, h` in pixels: many small pictures share one sheet. */
    box: z
      .tuple([
        z.number().int().min(0).max(IMAGE_LIMITS.side),
        z.number().int().min(0).max(IMAGE_LIMITS.side),
        z.number().int().min(1).max(IMAGE_LIMITS.side),
        z.number().int().min(1).max(IMAGE_LIMITS.side),
      ])
      .optional(),
    ...drawing,
  })
  .strict()
  .refine((e) => !e.box || (!e.grid && !e.repeat), {
    message: "a box is one still picture: no grid and no repeat with it",
  });

const PALETTE_KEY = /^[a-zA-Z0-9]$/;
const pixelImageSchema = z
  .object({
    pixels: z
      .object({
        /** Up to 16 letters, each a colour; `.` in a row is clear. */
        palette: z.record(z.string().regex(PALETTE_KEY), hex),
        rows: z
          .array(z.string().min(1).max(IMAGE_LIMITS.pixelSide))
          .min(1)
          .max(IMAGE_LIMITS.pixelSide),
      })
      .strict()
      .refine((p) => Object.keys(p.palette).length <= IMAGE_LIMITS.palette, {
        message: `at most ${String(IMAGE_LIMITS.palette)} palette colours`,
      })
      .refine((p) => p.rows.every((r) => r.length === p.rows[0]!.length), {
        message: "every row is as long as the first",
      })
      .refine((p) => p.rows.every((r) => [...r].every((c) => c === "." || c in p.palette)), {
        message: "a row uses a letter that isn't in the palette",
      }),
    ...drawing,
  })
  .strict();

export const imageSchema = z.union([assetImageSchema, pixelImageSchema]);
export type ImageEntry = z.infer<typeof imageSchema>;
export type AssetImage = z.infer<typeof assetImageSchema>;
export type PixelImage = z.infer<typeof pixelImageSchema>;

export const imagesFileSchema = z
  .record(id, imageSchema)
  .refine((f) => Object.keys(f).length <= IMAGE_LIMITS.entries, {
    message: `at most ${String(IMAGE_LIMITS.entries)} images`,
  });
export type ImagesFile = z.infer<typeof imagesFileSchema>;

export const isPixelImage = (e: ImageEntry): e is PixelImage => "pixels" in e;

/** Pixel art as RGBA, row by row (clear where a row has `.`). */
export function decodePixels(p: PixelImage["pixels"]): {
  width: number;
  height: number;
  rgba: Uint8Array;
} {
  const height = p.rows.length;
  const width = p.rows[0]!.length;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = p.rows[y]!;
    for (let x = 0; x < width; x++) {
      const c = p.palette[row[x]!];
      if (!c) continue;
      const i = (y * width + x) * 4;
      rgba[i] = parseInt(c.slice(1, 3), 16);
      rgba[i + 1] = parseInt(c.slice(3, 5), 16);
      rgba[i + 2] = parseInt(c.slice(5, 7), 16);
      rgba[i + 3] = 255;
    }
  }
  return { width, height, rgba };
}

/** How many frames an image has: its grid's cells, or one. */
export function frameCount(entry: ImageEntry, size: { width: number; height: number }): number {
  if (isPixelImage(entry) || !entry.grid) return 1;
  return Math.floor(size.width / entry.grid[0]) * Math.floor(size.height / entry.grid[1]);
}
