/**
 * A finished package with some of its files changed (session 15): new data and new assets go in,
 * assets nothing names any more go out, and the whole is hashed and checked again. Its code and
 * its words can't be changed this way.
 */
import { canonicalJson, sha256Hex } from "./hash.ts";
import { type PackageCheck, checkPackage } from "./load.ts";
import type { Bundle } from "./schema.ts";
import type { ImagesFile } from "../looks/images.ts";
import type { LooksFile } from "../looks/schema.ts";
import type { PackageModelsFile } from "../models/schema.ts";

export interface Amendment {
  /** Data files by path, each with its schema. */
  readonly data: Readonly<Record<string, { readonly schema: string; readonly value: unknown }>>;
  readonly assets: Readonly<
    Record<string, { readonly kind: "image" | "model"; readonly data: string }>
  >;
  readonly library?: string;
}

export async function amendPackage(bundle: Bundle, a: Amendment): Promise<PackageCheck> {
  const data: Record<string, unknown> = { ...bundle.data };
  const files: Record<string, { schema: string; sha256: string }> = { ...bundle.manifest.data };
  for (const [path, f] of Object.entries(a.data)) {
    data[path] = f.value;
    files[path] = { schema: f.schema, sha256: await sha256Hex(canonicalJson(f.value)) };
  }
  const assets: Record<string, string> = { ...bundle.assets };
  const kinds = { ...bundle.manifest.assets };
  for (const [id, f] of Object.entries(a.assets)) {
    assets[id] = f.data;
    kinds[id] = {
      kind: f.kind,
      bytes: Math.floor(f.data.length * 0.75),
      sha256: await sha256Hex(f.data),
    };
  }
  const named = JSON.stringify(data);
  for (const id of Object.keys(assets))
    if (!named.includes(JSON.stringify(id)) && kinds[id]?.kind !== "sound" && !(id in a.assets)) {
      delete assets[id];
      delete kinds[id];
    }
  const [x, y] = [bundle.manifest.library, a.library ?? "0.0"].map((v) => v.split(".").map(Number));
  const newer = y![0]! > x![0]! || (y![0] === x![0] && y![1]! > x![1]!);
  return checkPackage({
    ...bundle,
    manifest: {
      ...bundle.manifest,
      ...(newer ? { library: a.library } : {}),
      data: files,
      assets: kinds,
    },
    data,
    assets,
  });
}

/** New looks or models for a game's hero, and the files they need. */
export interface HeroPatch {
  readonly looks?: LooksFile;
  readonly images?: ImagesFile;
  readonly models?: PackageModelsFile;
  readonly assets: Readonly<
    Record<string, { readonly kind: "image" | "model"; readonly data: string }>
  >;
}

const fileOf = (bundle: Bundle, schema: string): string | undefined =>
  Object.entries(bundle.manifest.data).find(([, d]) => d.schema === schema)?.[0];

/** The looks or models file of a game, whichever it has for its cast. */
export const heroFile = <T>(bundle: Bundle, schema: "looks" | "models"): T | undefined => {
  const path = fileOf(bundle, schema);
  return path === undefined ? undefined : (bundle.data[path] as T);
};

/** A game with another hero in it, checked in full. Only looks or models it already had change. */
export async function putHero(bundle: Bundle, patch: HeroPatch): Promise<PackageCheck> {
  const data: Record<string, { schema: string; value: unknown }> = {};
  for (const schema of ["looks", "models"] as const) {
    const path = fileOf(bundle, schema);
    const add = patch[schema];
    if (!add) continue;
    const was = path === undefined ? {} : (bundle.data[path] as Record<string, unknown>);
    if (path === undefined || Object.keys(add).some((id) => !(id in was)))
      return { ok: false, errors: ["the game has no such hero"] };
    data[path] = { schema, value: { ...was, ...add } };
  }
  if (patch.images) {
    const path = fileOf(bundle, "images") ?? "data/images.json";
    const was = (bundle.data[path] ?? {}) as ImagesFile;
    data[path] = { schema: "images", value: { ...was, ...patch.images } };
  }
  return amendPackage(bundle, { data, assets: patch.assets, library: "1.6" });
}
