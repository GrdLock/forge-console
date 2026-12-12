/**
 * Turns a game's TypeScript modules into `game.js`: each module transpiled to CommonJS (types
 * stripped, comments dropped) and put in a table, in the order of the manifest's `modules`.
 * Type checking is `tsc -p games` (pnpm typecheck); this step only strips types, so it can
 * run anywhere, quickly.
 */
import ts from "typescript";

export interface CompileResult {
  readonly code: string;
  readonly errors: readonly string[];
}

export function compileModules(
  order: readonly string[],
  sources: Readonly<Record<string, string>>,
): CompileResult {
  const errors: string[] = [];
  const parts: string[] = [];
  for (const path of order) {
    const text = sources[path];
    if (text === undefined) {
      errors.push(`missing module ${path}`);
      continue;
    }
    const out = ts.transpileModule(text, {
      fileName: path,
      reportDiagnostics: true,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        removeComments: true,
        verbatimModuleSyntax: false,
        isolatedModules: true,
        importHelpers: false,
        sourceMap: false,
      },
    });
    for (const d of out.diagnostics ?? []) {
      errors.push(`${path}: ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
    }
    parts.push(`function (require, exports) {\n${out.outputText}\n}`);
  }
  return { code: `[\n${parts.join(",\n")}\n]`, errors };
}
