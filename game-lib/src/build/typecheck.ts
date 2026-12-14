/**
 * Type checks a package's code modules against the library's declarations (session 14), in
 * memory, so a model gets "line 3: 'plyer' does not exist in type PlatformerOptions" back
 * instead of a game that won't start. `forge:lib` resolves to `FORGE_LIB_DECLARATIONS`, written
 * from `src/api.ts` by `node scripts/write-lib-declarations.ts` (a test keeps it current).
 */
import ts from "typescript";
import { FORGE_LIB_DECLARATIONS } from "./lib-declarations.ts";

/**
 * Turns the source of `api.ts` into the declarations a game sees: the public signatures, with
 * the families' definition types (internal to the library) kept opaque.
 */
export function declarationsFromApi(apiSource: string): string {
  const out = ts.transpileDeclaration(apiSource, {
    fileName: "api.ts",
    compilerOptions: { isolatedDeclarations: true, declaration: true, removeComments: false },
  });
  const opaque = new Set<string>();
  const body = out.outputText
    .split("\n")
    .filter((line) => {
      const m = /^import type \{ (\w+) \} from "\.\/[^"]+";$/.exec(line.trim());
      if (m) opaque.add(m[1]!);
      return !m && !/^export \{ .* \} from "\.\/core\/math\.ts";$/.test(line.trim());
    })
    .join("\n");
  const types = [...opaque]
    .sort()
    .map((name) => `type ${name} = { readonly family: string } & { readonly __brand: "${name}" };`)
    .join("\n");
  const math = [
    "export declare function clamp(v: number, lo: number, hi: number): number;",
    "export declare function lerp(a: number, b: number, t: number): number;",
    "export declare function approach(v: number, target: number, step: number): number;",
    "export declare function sign(v: number): number;",
  ].join("\n");
  return `${types}\n${math}\n${body.trim()}\n`;
}

export interface TypeProblem {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

const LIB_FILE = "/forge-lib.d.ts";
const ES_LIB = "lib.es2022.d.ts";

let esLib: string | undefined;
function esLibText(): string {
  // the default library is found next to the TypeScript compiler; a host without it gets a
  // minimal stand-in, enough for the few lines a game's code holds
  esLib ??= (ts.sys?.readFile?.(ts.getDefaultLibFilePath({ target: ts.ScriptTarget.ES2022 })) ??
    "") as string;
  return esLib;
}

/** Type problems in the package's modules (empty when the code checks). */
export function typecheckModules(sources: Readonly<Record<string, string>>): TypeProblem[] {
  const files = new Map<string, string>();
  for (const [path, text] of Object.entries(sources)) files.set(`/${path}`, text);
  files.set(LIB_FILE, FORGE_LIB_DECLARATIONS);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    noLib: esLibText() === "",
    lib: [ES_LIB],
    types: [],
  };
  const host: ts.CompilerHost = {
    fileExists: (f) => files.has(f) || f.endsWith(ES_LIB),
    readFile: (f) => files.get(f) ?? (f.endsWith(ES_LIB) ? esLibText() : undefined),
    getSourceFile: (f, version) => {
      const text = files.get(f) ?? (f.endsWith(ES_LIB) ? esLibText() : undefined);
      return text === undefined ? undefined : ts.createSourceFile(f, text, version, true);
    },
    getDefaultLibFileName: () => `/${ES_LIB}`,
    getDefaultLibLocation: () => "/",
    writeFile: () => {},
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    resolveModuleNameLiterals: (literals, containing) =>
      literals.map((lit) => {
        const spec = lit.text;
        if (spec === "forge:lib" || spec.startsWith("forge:lib/"))
          return {
            resolvedModule: { resolvedFileName: LIB_FILE, extension: ts.Extension.Dts },
          };
        if (spec.startsWith(".")) {
          const base = containing.slice(0, containing.lastIndexOf("/") + 1);
          const parts: string[] = [];
          for (const p of `${base}${spec}`.split("/")) {
            if (p === "..") parts.pop();
            else if (p !== "." && p !== "") parts.push(p);
          }
          const target = `/${parts.join("/")}`;
          if (files.has(target))
            return { resolvedModule: { resolvedFileName: target, extension: ts.Extension.Ts } };
        }
        return { resolvedModule: undefined };
      }),
  };
  const roots = [...files.keys()].filter((f) => f !== LIB_FILE);
  const program = ts.createProgram(roots, options, host);
  const problems: TypeProblem[] = [];
  for (const d of ts.getPreEmitDiagnostics(program)) {
    if (!d.file || d.file.fileName === LIB_FILE || d.file.fileName.endsWith(ES_LIB)) continue;
    const { line } = d.file.getLineAndCharacterOfPosition(d.start ?? 0);
    problems.push({
      file: d.file.fileName.slice(1),
      line: line + 1,
      message: ts.flattenDiagnosticMessageText(d.messageText, " "),
    });
  }
  return problems;
}
