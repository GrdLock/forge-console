/**
 * Writes game-lib/src/build/lib-declarations.ts: what `import … from "forge:lib"` looks like to
 * a game's type check (session 14), from game-lib/src/api.ts, plus the declarations of the
 * general building blocks it re-exports (session 14b), emitted by the compiler from their
 * sources. tests/lib-declarations.test.ts fails when it is out of date: run
 * `node scripts/write-lib-declarations.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import ts from "typescript";
import { declarationsFromApi } from "../game-lib/src/build/typecheck.ts";

export const LIB_DECLARATIONS_FILE = resolve(
  import.meta.dirname,
  "../game-lib/src/build/lib-declarations.ts",
);

const SRC = resolve(import.meta.dirname, "../game-lib/src");

/** The general route's files as `.d.ts`, by path under `src/` (`general/board.d.ts`). */
export function generalDeclarations(): Record<string, string> {
  const roots = ["general/index.ts", "general/runtime.ts", "general/draw.ts"].map((f) =>
    resolve(SRC, f),
  );
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    declaration: true,
    emitDeclarationOnly: true,
    removeComments: false,
    strict: true,
    exactOptionalPropertyTypes: true,
    skipLibCheck: true,
    types: [],
    newLine: ts.NewLineKind.LineFeed,
  };
  const out: Record<string, string> = {};
  const program = ts.createProgram(roots, options);
  const result = program.emit(undefined, (file, text) => {
    const rel = relative(SRC, file).replace(/\\/g, "/");
    if (rel.startsWith("..")) throw new Error(`the general route reaches outside game-lib: ${rel}`);
    out[rel] = text.replace(/\r\n/g, "\n");
  });
  const errors = result.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, " "));
  if (errors.length) throw new Error(`declarations failed: ${errors.join("; ")}`);
  for (const f of program.getSourceFiles())
    if (!f.isDeclarationFile && !f.fileName.replace(/\\/g, "/").startsWith(SRC.replace(/\\/g, "/")))
      throw new Error(`the general route imports ${f.fileName}`);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export function libDeclarationsModule(): string {
  const api = readFileSync(resolve(SRC, "api.ts"), "utf8");
  const text = declarationsFromApi(api);
  const files = generalDeclarations();
  return `/** Written by scripts/write-lib-declarations.ts from src/api.ts. Don't edit by hand. */\nexport const FORGE_LIB_DECLARATIONS = ${JSON.stringify(text)};\n\n/** The declarations \`forge:lib\` re-exports, by path under src/. */\nexport const FORGE_LIB_FILES: Readonly<Record<string, string>> = ${JSON.stringify(files, null, 2)};\n`;
}

if (import.meta.main) {
  writeFileSync(LIB_DECLARATIONS_FILE, libDeclarationsModule());
  console.log(`Wrote ${LIB_DECLARATIONS_FILE}`);
}
