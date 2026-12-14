/**
 * Writes game-lib/src/build/lib-declarations.ts: what `import … from "forge:lib"` looks like to
 * a game's type check (session 14), from game-lib/src/api.ts. tests/lib-declarations.test.ts
 * fails when it is out of date: run `node scripts/write-lib-declarations.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { declarationsFromApi } from "../game-lib/src/build/typecheck.ts";

export const LIB_DECLARATIONS_FILE = resolve(
  import.meta.dirname,
  "../game-lib/src/build/lib-declarations.ts",
);

export function libDeclarationsModule(): string {
  const api = readFileSync(resolve(import.meta.dirname, "../game-lib/src/api.ts"), "utf8");
  const text = declarationsFromApi(api);
  return `/** Written by scripts/write-lib-declarations.ts from src/api.ts. Don't edit by hand. */\nexport const FORGE_LIB_DECLARATIONS = ${JSON.stringify(text)};\n`;
}

if (import.meta.main) {
  writeFileSync(LIB_DECLARATIONS_FILE, libDeclarationsModule());
  console.log(`Wrote ${LIB_DECLARATIONS_FILE}`);
}
