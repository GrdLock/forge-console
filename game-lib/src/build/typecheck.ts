/**
 * Type checks a package's code modules against the library's declarations (session 14), in
 * memory, so a model gets "line 3: 'plyer' does not exist in type PlatformerOptions" back
 * instead of a game that won't start. `forge:lib` resolves to `FORGE_LIB_DECLARATIONS`, written
 * from `src/api.ts` by `node scripts/write-lib-declarations.ts` (a test keeps it current).
 */
import ts from "typescript";
import { FORGE_LIB_DECLARATIONS, FORGE_LIB_FILES } from "./lib-declarations.ts";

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

/** The library's declarations live in a folder of their own, `api.d.ts` at its root. */
const LIB_ROOT = "/__forge-lib/";
const LIB_FILE = `${LIB_ROOT}api.d.ts`;
const ES_LIB = "lib.es2022.d.ts";

/** The folder of TypeScript's own `lib.*.d.ts` files (next to the compiler), if it can be read. */
let libDir: string | null | undefined;
function standardLibDir(): string | null {
  if (libDir !== undefined) return libDir;
  const file = ts.getDefaultLibFilePath({ target: ts.ScriptTarget.ES2022 }).replace(/\\/g, "/");
  const dir = file.slice(0, file.lastIndexOf("/") + 1);
  libDir = ts.sys?.fileExists?.(`${dir}${ES_LIB}`) ? dir : null;
  return libDir;
}
const libCache = new Map<string, string | undefined>();
function readStandardLib(path: string): string | undefined {
  const dir = standardLibDir();
  if (!dir || !path.replace(/\\/g, "/").startsWith(dir)) return undefined;
  if (!libCache.has(path)) libCache.set(path, ts.sys.readFile(path));
  return libCache.get(path);
}
const sourceCache = new Map<string, ts.SourceFile>();

/** Type problems in the package's modules (empty when the code checks). */
export function typecheckModules(sources: Readonly<Record<string, string>>): TypeProblem[] {
  const files = new Map<string, string>();
  for (const [path, text] of Object.entries(sources)) files.set(`/${path}`, text);
  files.set(LIB_FILE, FORGE_LIB_DECLARATIONS);
  for (const [path, text] of Object.entries(FORGE_LIB_FILES)) files.set(`${LIB_ROOT}${path}`, text);
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    // without TypeScript's own lib files (a host that can't read them) only the game's code
    // and the library's declarations are checked, which is still most of the value
    noLib: standardLibDir() === null,
    lib: [ES_LIB],
    types: [],
  };
  const dir = standardLibDir() ?? "/";
  const host: ts.CompilerHost = {
    fileExists: (f) => files.has(f) || readStandardLib(f) !== undefined,
    readFile: (f) => files.get(f) ?? readStandardLib(f),
    getSourceFile: (f, version) => {
      const own = files.get(f);
      if (own !== undefined) return ts.createSourceFile(f, own, version, true);
      const cached = sourceCache.get(f);
      if (cached) return cached;
      const text = readStandardLib(f);
      if (text === undefined) return undefined;
      const sf = ts.createSourceFile(f, text, version, true);
      sourceCache.set(f, sf);
      return sf;
    },
    getDefaultLibFileName: () => `${dir}${ES_LIB}`,
    getDefaultLibLocation: () => dir,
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
          if (containing.startsWith(LIB_ROOT)) {
            const dts = target.replace(/\.ts$/, ".d.ts");
            if (dts.startsWith(LIB_ROOT) && files.has(dts))
              return { resolvedModule: { resolvedFileName: dts, extension: ts.Extension.Dts } };
            return { resolvedModule: undefined };
          }
          if (files.has(target) && !target.startsWith(LIB_ROOT))
            return { resolvedModule: { resolvedFileName: target, extension: ts.Extension.Ts } };
        }
        return { resolvedModule: undefined };
      }),
  };
  const roots = [...files.keys()].filter((f) => !f.startsWith(LIB_ROOT));
  const program = ts.createProgram(roots, options, host);
  const problems: TypeProblem[] = [];
  for (const d of ts.getPreEmitDiagnostics(program)) {
    if (!d.file || !files.has(d.file.fileName) || d.file.fileName.startsWith(LIB_ROOT)) continue;
    const { line } = d.file.getLineAndCharacterOfPosition(d.start ?? 0);
    problems.push({
      file: d.file.fileName.slice(1),
      line: line + 1,
      message: ts.flattenDiagnosticMessageText(d.messageText, " "),
    });
  }
  return problems;
}
