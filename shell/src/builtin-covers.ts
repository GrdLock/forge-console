/**
 * The cover pictures of the games that ship with the device (`assets/covers/<id>.png` or
 * `.jpg`), read as data URLs for the shell (`builtinCovers`). Node only: hosts call this.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const KINDS: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg" };

/** `{ lumi: "data:image/png;base64,…" }` for every picture in the folder (none when it is missing). */
export function readBuiltinCovers(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(dir)) return out;
  for (const file of readdirSync(dir)) {
    const m = /^([a-z0-9-]{1,32})\.(png|jpg)$/.exec(file);
    if (!m) continue;
    const bytes = readFileSync(join(dir, file));
    if (bytes.length > 300_000) continue; // a cover is small; anything bigger is a mistake
    out[m[1]!] = `data:${KINDS[m[2]!]};base64,${bytes.toString("base64")}`;
  }
  return out;
}
