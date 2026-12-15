/**
 * Checks a game bundle before it is stored or played: shape, limits, hashes, data schemas,
 * text and code. Run by the shell when a package is stored and again when it is played, by the
 * build script, and by the AI service on every package it makes.
 */
import { type Bundle, type Manifest, TEXT_KEY, manifestSchema } from "./schema.ts";
import { DATA_SCHEMAS } from "./data-schemas.ts";
import { artProblems, modelProblems } from "./art.ts";
import { canonicalJson, sha256Hex, utf8Bytes } from "./hash.ts";
import { BUNDLE_FORMAT, LIBRARY_VERSION, PACKAGE_LIMITS } from "./limits.ts";
import { textButtonProblems } from "../text/table.ts";

export type PackageCheck =
  | { readonly ok: true; readonly bundle: Bundle; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly errors: readonly string[] };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const bytesOf = utf8Bytes;

/** A data string must be an id, a text key or a colour; ASCII map rows are checked by their schema. */
/**
 * A string in a data file may be an id, a name, a colour or a short code, never a sentence: no
 * spaces or punctuation. (Data can't reach the screen anyway, text is only ever shown by key.)
 */
const DATA_STRING = /^[A-Za-z0-9$#][A-Za-z0-9._:$#-]{0,63}$/;
const EXEMPT_DATA_KEYS = new Set(["rows"]);

/** Every string in a value that isn't allowed to be there (not an id, key or colour). */
export function stringsThatCouldBeText(value: unknown, key = ""): string[] {
  if (typeof value === "string") {
    // "" is "none" in a game's own tables, and shows nothing
    return value === "" || DATA_STRING.test(value) || EXEMPT_DATA_KEYS.has(key) ? [] : [value];
  }
  if (Array.isArray(value)) return value.flatMap((v) => stringsThatCouldBeText(v, key));
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(DATA_STRING.test(k) ? [] : [k]),
      ...stringsThatCouldBeText(v, k),
    ]);
  }
  return [];
}

/** Every string a player can see: for the kid-mode filter. */
export function collectPackageText(bundle: Bundle): string[] {
  return [bundle.manifest.title, bundle.manifest.description, ...Object.values(bundle.text)];
}

export async function checkPackage(raw: unknown): Promise<PackageCheck> {
  const errors: string[] = [];
  const err = (m: string) => errors.push(m);
  if (!isRecord(raw) || raw.format !== BUNDLE_FORMAT) {
    return { ok: false, errors: ["not a Forge game bundle"] };
  }
  const bundleBytes = bytesOf(JSON.stringify(raw));
  if (bundleBytes > PACKAGE_LIMITS.bundleBytes) return { ok: false, errors: ["bundle too big"] };

  // 1. Shape: the manifest, and the plain-data parts.
  const parsed = manifestSchema.safeParse(raw.manifest);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues
        .slice(0, 5)
        .map((i) => `manifest.${i.path.join(".")}: ${i.message}`),
    };
  }
  const manifest: Manifest = parsed.data;
  const { text, data, sources, code, assets } = raw as Record<string, unknown>;
  if (!isRecord(text) || !Object.values(text).every((v) => typeof v === "string")) {
    return { ok: false, errors: ["text.json must map keys to strings"] };
  }
  if (!isRecord(data) || !isRecord(sources) || typeof code !== "string" || !isRecord(assets)) {
    return { ok: false, errors: ["bundle is missing data, sources, code or assets"] };
  }
  if (!Object.values(sources).every((v) => typeof v === "string")) {
    return { ok: false, errors: ["sources must be text"] };
  }
  if (!Object.values(assets).every((v) => typeof v === "string")) {
    return { ok: false, errors: ["assets must be base64 text"] };
  }

  // Library version.
  const [major, minor] = manifest.library.split(".").map(Number);
  if (
    major! > LIBRARY_VERSION.major ||
    (major === LIBRARY_VERSION.major && minor! > LIBRARY_VERSION.minor)
  ) {
    err(
      `written for library ${manifest.library}, this is ${LIBRARY_VERSION.major}.${LIBRARY_VERSION.minor}`,
    );
  }

  // 2. Limits.
  const textKeys = Object.keys(text);
  if (textKeys.length > PACKAGE_LIMITS.textKeys) err("too many text keys");
  if (bytesOf(JSON.stringify(text)) > PACKAGE_LIMITS.textBytes) err("text.json is too big");
  for (const k of textKeys)
    if (!TEXT_KEY.test(k)) err(`text key "${k.slice(0, 20)}" is not a valid key`);
  for (const problem of textButtonProblems(text as Record<string, string>)) err(problem);
  if (bytesOf(code) > PACKAGE_LIMITS.codeBytes) err("game.js is too big");
  const sourceBytes = (Object.values(sources) as string[]).reduce(
    (n: number, s) => n + bytesOf(s),
    0,
  );
  if (sourceBytes > PACKAGE_LIMITS.codeBytes) err("the code modules are too big");
  let assetBytes = 0;
  for (const [id, b64] of Object.entries(assets)) {
    assetBytes += (b64 as string).length * 0.75;
    if (!manifest.assets[id]) err(`asset ${id} is not in the manifest`);
  }
  if (assetBytes > PACKAGE_LIMITS.assetBytes) err("assets are too big");
  for (const [path, value] of Object.entries(data)) {
    if (bytesOf(JSON.stringify(value)) > PACKAGE_LIMITS.dataFileBytes) err(`${path} is too big`);
  }

  // 3. Hashes: every file the manifest lists is there and unchanged.
  for (const m of manifest.modules) {
    const src = sources[m.path];
    if (typeof src !== "string") err(`missing module ${m.path}`);
    else if ((await sha256Hex(src)) !== m.sha256) err(`module ${m.path} was changed`);
  }
  if ((await sha256Hex(code)) !== manifest.code) err("game.js was changed");
  for (const [path, entry] of Object.entries(manifest.data)) {
    if (!(path in data)) {
      err(`missing data file ${path}`);
      continue;
    }
    if ((await sha256Hex(canonicalJson(data[path]))) !== entry.sha256)
      err(`data file ${path} was changed`);
    // 4. Data: the library schema for it.
    const schema = DATA_SCHEMAS[entry.schema];
    if (!schema) {
      err(`${path}: unknown schema ${entry.schema}`);
      continue;
    }
    const r = schema.safeParse(data[path]);
    if (!r.success) {
      const i = r.error.issues[0];
      err(`${path}: ${i ? `${i.path.join(".")}: ${i.message}` : "invalid"}`);
    }
  }
  for (const path of Object.keys(data))
    if (!manifest.data[path]) err(`data file ${path} is not in the manifest`);
  for (const [id, a] of Object.entries(manifest.assets)) {
    const b64 = assets[id];
    if (typeof b64 !== "string") err(`missing asset ${id}`);
    else if ((await sha256Hex(b64)) !== a.sha256) err(`asset ${id} was changed`);
  }

  // 4b. Pictures: every image used is declared, every declared image is a real one in its limits
  // (only once the data files have passed their schemas, which the cross-check relies on)
  if (errors.length === 0)
    for (const p of artProblems(manifest, data, assets as Record<string, string>)) err(p);
  for (const p of modelProblems(manifest, data, assets as Record<string, string>)) err(p);

  // 5. Text: the manifest's words are the table's, and nothing else in the data can be shown.
  if (text["game.title"] !== manifest.title)
    err("manifest title differs from text.json game.title");
  if (text["game.description"] !== manifest.description) {
    err("manifest description differs from text.json game.description");
  }
  for (const s of Object.values(data).flatMap((v) => stringsThatCouldBeText(v)))
    err(`data has a string that could be text: "${s.slice(0, 24)}"`);

  // 6. Code (loaded only now: it needs the TypeScript parser).
  if (errors.length === 0) {
    const { staticCheck } = await import("../build/static-check.ts");
    const keys = new Set(textKeys);
    const found = [
      ...staticCheck(sources as Record<string, string>, { textKeys: keys, mode: "source" }),
      ...staticCheck({ "game.js": code }, { textKeys: keys, mode: "compiled" }),
    ];
    for (const f of found.slice(0, 10)) err(`${f.file}:${f.line}: ${f.message}`);
  }

  if (errors.length) return { ok: false, errors };
  // 7. Whoever made the game, the shell says, never the bundle.
  const { madeIn: _ignored, ...rest } = manifest;
  void _ignored;
  return {
    ok: true,
    bundle: { ...(raw as unknown as Bundle), manifest: rest as Manifest },
    warnings: [],
  };
}
