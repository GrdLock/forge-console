/**
 * The package check for pictures (session 13d): every image a look, tile theme or background
 * uses is declared in `images.json`, every declared image is a manifest asset of kind `image`
 * that is a real PNG inside the limits (or pixel art as data), every frame named is in its
 * sheet, and no image asset rides along unused. A scene can only name looks, themes and
 * backgrounds, so this is where a picture is proved before anything decodes it.
 */
import type { ImageEntry, ImagesFile } from "../looks/images.ts";
import { IMAGE_LIMITS, decodePixels, frameCount, isPixelImage } from "../looks/images.ts";
import type { LooksFile } from "../looks/schema.ts";
import type { BackgroundsFile, TilesFile } from "../platformer/data.ts";
import { type PackageModelsFile, isGltfModel } from "../models/schema.ts";
import { GLB_LIMITS, type GlbFacts, checkGlb } from "./glb.ts";
import { base64Bytes, readPng } from "./png.ts";
import type { Manifest } from "./schema.ts";

const bySchema = (
  manifest: Manifest,
  data: Readonly<Record<string, unknown>>,
  schema: string,
): unknown[] =>
  Object.entries(manifest.data)
    .filter(([, d]) => d.schema === schema)
    .map(([path]) => data[path]);

/** Each image's size in pixels, from its PNG header or its rows; null when it has none. */
export function imageSizes(
  images: ImagesFile,
  assets: Readonly<Record<string, string>>,
): Map<string, { width: number; height: number } | null> {
  const out = new Map<string, { width: number; height: number } | null>();
  for (const [id, e] of Object.entries(images)) {
    if (isPixelImage(e)) {
      const d = decodePixels(e.pixels);
      out.set(id, { width: d.width, height: d.height });
      continue;
    }
    const b64 = assets[e.asset];
    const info = typeof b64 === "string" ? readPng(base64Bytes(b64)) : "missing";
    out.set(id, typeof info === "string" ? null : info);
  }
  return out;
}

export function artProblems(
  manifest: Manifest,
  data: Readonly<Record<string, unknown>>,
  assets: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  const imageFiles = bySchema(manifest, data, "images");
  if (imageFiles.length > 1) problems.push("a package has at most one images file");
  if (bySchema(manifest, data, "style2d").length > 1)
    problems.push("a package has at most one style file");
  const images = (imageFiles[0] ?? {}) as ImagesFile;

  // the image assets themselves
  const imageAssets = Object.entries(manifest.assets).filter(([, a]) => a.kind === "image");
  if (imageAssets.length > IMAGE_LIMITS.imageAssets) problems.push("too many image assets");
  let pixels = 0;
  for (const [id, a] of imageAssets) {
    const b64 = assets[id];
    if (typeof b64 !== "string") continue; // the hash check reports it
    if (a.bytes > IMAGE_LIMITS.pngBytes) problems.push(`image ${id} is over 4 MB`);
    const info = readPng(base64Bytes(b64));
    if (typeof info === "string") {
      problems.push(`image ${id} is ${info}`);
      continue;
    }
    if (info.width > IMAGE_LIMITS.side || info.height > IMAGE_LIMITS.side)
      problems.push(`image ${id} is over ${String(IMAGE_LIMITS.side)} pixels a side`);
    pixels += info.width * info.height;
  }
  if (pixels > IMAGE_LIMITS.pixels) problems.push("the images have too many pixels in all");

  // the declared images
  const used = new Set<string>();
  const sizes = imageSizes(images, assets);
  for (const [id, e] of Object.entries(images) as [string, ImageEntry][]) {
    if (isPixelImage(e)) continue;
    used.add(e.asset);
    const a = manifest.assets[e.asset];
    if (!a) problems.push(`image ${id} names a missing asset ${e.asset}`);
    else if (a.kind !== "image")
      problems.push(`image ${id} names ${e.asset}, which isn't an image`);
    const size = sizes.get(id);
    if (size && e.grid && (e.grid[0] > size.width || e.grid[1] > size.height))
      problems.push(`image ${id}'s frames are bigger than the image`);
    if (size && e.box && (e.box[0] + e.box[2] > size.width || e.box[1] + e.box[3] > size.height))
      problems.push(`image ${id}'s box reaches outside its asset`);
  }
  for (const [id] of imageAssets)
    if (!used.has(id)) problems.push(`image asset ${id} is not used by any image`);

  // what uses them
  const frames = (id: string): number => {
    const e = images[id];
    const size = sizes.get(id);
    return e && size ? frameCount(e, size) : 0;
  };
  const need = (where: string, id: string, list: readonly number[] = []): void => {
    if (!(id in images)) {
      problems.push(`${where} names an unknown image ${id}`);
      return;
    }
    const n = frames(id);
    if (n && list.some((f) => f >= n)) problems.push(`${where} names a frame ${id} doesn't have`);
  };
  for (const file of bySchema(manifest, data, "looks") as LooksFile[]) {
    for (const [lookId, look] of Object.entries(file ?? {})) {
      for (const part of look.parts ?? []) {
        const imgs = part.shapes.filter((s) => s.t === "image");
        const flip = Object.values(part.frames ?? {}).flatMap((f) => f?.list ?? []);
        for (const sh of imgs)
          need(`look ${lookId}`, sh.img, [...(sh.frame ? [sh.frame] : []), ...flip]);
        if (flip.length && !imgs.length) problems.push(`look ${lookId} has frames but no image`);
      }
    }
  }
  for (const file of bySchema(manifest, data, "tiles") as TilesFile[]) {
    for (const [themeId, theme] of Object.entries(file ?? {})) {
      for (const st of Object.values(theme.styles ?? {})) {
        for (const name of [st.texture, st.cap]) {
          if (!name) continue;
          need(`theme ${themeId}`, name);
          const e = images[name];
          if (e && !isPixelImage(e) && e.box)
            problems.push(`theme ${themeId}: ${name} repeats, so it can't be a box of a sheet`);
        }
        if (st.image) need(`theme ${themeId}`, st.image, st.frames ?? [0]);
      }
    }
  }
  for (const file of bySchema(manifest, data, "backgrounds") as BackgroundsFile[]) {
    for (const [bgId, bg] of Object.entries(file ?? {}))
      for (const l of bg.layers ?? []) if (l.image) need(`background ${bgId}`, l.image);
  }
  return problems;
}

/**
 * The package check for its own 3D models (session 13d, B1): every `gltf` entry in `models.json`
 * names a manifest asset of kind `model` that passes the GLB check, every clip it names is in the
 * file, the triangles of all of them stay under the limit, and no model asset rides along unused.
 */
export function modelProblems(
  manifest: Manifest,
  data: Readonly<Record<string, unknown>>,
  assets: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  const facts = new Map<string, GlbFacts>();
  let triangles = 0;
  for (const [id, a] of Object.entries(manifest.assets)) {
    if (a.kind !== "model") continue;
    const b64 = assets[id];
    if (typeof b64 !== "string") continue; // the asset check reports a missing one
    const got = checkGlb(base64Bytes(b64));
    if (typeof got === "string") problems.push(`model ${id} is ${got}`);
    else {
      facts.set(id, got);
      triangles += got.triangles;
    }
  }
  if (triangles > GLB_LIMITS.trianglesAll)
    problems.push(`the models have over ${String(GLB_LIMITS.trianglesAll)} triangles in all`);
  const used = new Set<string>();
  for (const file of bySchema(manifest, data, "models") as PackageModelsFile[]) {
    for (const [id, m] of Object.entries(file ?? {})) {
      if (!isGltfModel(m)) continue;
      used.add(m.gltf);
      const asset = manifest.assets[m.gltf];
      if (!asset) problems.push(`model ${id} names missing asset ${m.gltf}`);
      else if (asset.kind !== "model") problems.push(`model ${id}: asset ${m.gltf} isn't a model`);
      const f = facts.get(m.gltf);
      if (!f) continue;
      for (const clip of Object.values(m.animations ?? {}))
        if (!f.animations.includes(clip)) problems.push(`model ${id} has no clip ${clip}`);
    }
  }
  for (const [id, a] of Object.entries(manifest.assets))
    if (a.kind === "model" && !used.has(id)) problems.push(`model asset ${id} is not used`);
  return problems;
}
