/**
 * Builds a bundle from a game's folder contents (read by a script, since game-lib has no file
 * access): fills in the hashes, compiles `game.js` and returns the bundle plus anything the
 * checks found. Nothing is trusted: `checkPackage` runs on the result.
 */
import { type Bundle, type Manifest, manifestSchema } from "../package/schema.ts";
import { canonicalJson, sha256Hex } from "../package/hash.ts";
import { BUNDLE_FORMAT } from "../package/limits.ts";
import { checkPackage } from "../package/load.ts";
import { compileModules } from "./compile.ts";

export interface GameFolder {
  /** `forge-game.json` as written by hand: hashes and `code` may be left out. */
  readonly manifest: Record<string, unknown>;
  readonly text: Record<string, string>;
  /** Data files by path (`data/levels/1-1.json`), already parsed. */
  readonly data: Record<string, unknown>;
  /** The sources by path (`src/main.ts`). */
  readonly sources: Record<string, string>;
  /** Assets by id, base64. */
  readonly assets?: Record<string, string>;
}

export interface BuildResult {
  readonly bundle?: Bundle;
  readonly errors: readonly string[];
}

/**
 * The hand-written manifest lists `modules` as paths and `data` as `{ schema }`; this fills in
 * the hashes, so authors never write one.
 */
export async function buildBundle(folder: GameFolder): Promise<BuildResult> {
  const m = folder.manifest as {
    modules?: { path: string }[];
    data?: Record<string, { schema: string }>;
    assets?: Record<string, { kind: string }>;
  };
  const modulePaths = (m.modules ?? []).map((x) => x.path);
  const compiled = compileModules(modulePaths, folder.sources);
  if (compiled.errors.length) return { errors: compiled.errors };

  const modules = await Promise.all(
    modulePaths.map(async (path) => ({ path, sha256: await sha256Hex(folder.sources[path]!) })),
  );
  const data: Record<string, { schema: string; sha256: string }> = {};
  for (const [path, entry] of Object.entries(m.data ?? {})) {
    if (!(path in folder.data)) return { errors: [`missing data file ${path}`] };
    data[path] = {
      schema: entry.schema,
      sha256: await sha256Hex(canonicalJson(folder.data[path])),
    };
  }
  const assets: Record<string, { kind: string; bytes: number; sha256: string }> = {};
  for (const [id, entry] of Object.entries(m.assets ?? {})) {
    const b64 = folder.assets?.[id];
    if (b64 === undefined) return { errors: [`missing asset ${id}`] };
    assets[id] = {
      kind: entry.kind,
      bytes: Math.floor(b64.length * 0.75),
      sha256: await sha256Hex(b64),
    };
  }

  const manifest = {
    ...folder.manifest,
    modules,
    code: await sha256Hex(compiled.code),
    data,
    assets,
  };
  const parsed = manifestSchema.safeParse(manifest);
  if (!parsed.success) {
    return {
      errors: parsed.error.issues
        .slice(0, 5)
        .map((i) => `manifest.${i.path.join(".")}: ${i.message}`),
    };
  }
  const bundle: Bundle = {
    format: BUNDLE_FORMAT,
    manifest: parsed.data as Manifest,
    text: folder.text,
    data: folder.data,
    sources: folder.sources,
    code: compiled.code,
    assets: folder.assets ?? {},
  };
  const checked = await checkPackage(bundle);
  return checked.ok ? { bundle: checked.bundle, errors: [] } : { errors: checked.errors };
}
