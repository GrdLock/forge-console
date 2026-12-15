/**
 * The static code check (safety layer 5). Game code may import only the library and its own
 * modules, may not use a fixed list of dangerous names in any position, builds no strings
 * (no template literals) and writes every string literal as a text key or a short id, so the
 * kid-mode filter sees all the text there is. Runs on the TypeScript sources and on the
 * compiled `game.js`. Never loaded by the worker or the page.
 */
import ts from "typescript";

export const BANNED_NAMES = [
  "eval",
  "Function",
  "globalThis",
  "self",
  "window",
  "document",
  "constructor",
  "prototype",
  "__proto__",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "postMessage",
  "importScripts",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Reflect",
  "Proxy",
  "arguments",
] as const;
const BANNED = new Set<string>(BANNED_NAMES);

/** A short id: lowercase letters, digits, dot, dash, underscore, colon. */
export const SHORT_ID = /^[a-z0-9._:-]{1,40}$/;
/** A colour (session 14b): general games draw panels and bars, and six hex digits carry no words. */
export const COLOUR_LITERAL = /^#[0-9a-fA-F]{6}$/;

export interface Finding {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly message: string;
}

export interface StaticCheckOptions {
  /** Keys in `text.json`: a string literal that is one of these is fine, whatever it looks like. */
  readonly textKeys: ReadonlySet<string>;
  /** `source` is the author's TypeScript; `compiled` is `game.js`, which has `require` calls. */
  readonly mode: "source" | "compiled";
}

const LIB_IMPORT = /^forge:lib(\/[a-z0-9-]+)?$/;
const RELATIVE_IMPORT = /^\.{1,2}\/[A-Za-z0-9._/-]+$/;

/** Where a relative import from `file` lands, or undefined if it leaves the package. */
function resolveInside(file: string, spec: string): string | undefined {
  const parts = file.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

/** `file` is the importing module; in compiled code (`game.js`) the host resolves names itself. */
export const isAllowedImport = (spec: string, file?: string): boolean =>
  LIB_IMPORT.test(spec) ||
  (RELATIVE_IMPORT.test(spec) &&
    (file === undefined || file === "game.js" || resolveInside(file, spec) !== undefined));

export function staticCheck(
  files: Readonly<Record<string, string>>,
  options: StaticCheckOptions,
): Finding[] {
  const findings: Finding[] = [];
  for (const [name, text] of Object.entries(files)) {
    const kind = options.mode === "compiled" ? ts.ScriptKind.JS : ts.ScriptKind.TS;
    const source = ts.createSourceFile(name, text, ts.ScriptTarget.ES2023, true, kind);
    const add = (node: ts.Node, rule: string, message: string) =>
      findings.push({
        file: name,
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        rule,
        message,
      });
    // A parse error means the check can't be trusted on this file.
    for (const d of (source as unknown as { parseDiagnostics?: ts.Diagnostic[] })
      .parseDiagnostics ?? []) {
      findings.push({
        file: name,
        line: 1,
        rule: "syntax",
        message: ts.flattenDiagnosticMessageText(d.messageText, " "),
      });
    }

    const checkSpecifier = (node: ts.Node, spec: string) => {
      if (!isAllowedImport(spec, name)) {
        add(
          node,
          "import",
          `imports "${spec}": only forge:lib and the game's own modules are allowed`,
        );
      }
    };

    const visit = (node: ts.Node): void => {
      switch (node.kind) {
        case ts.SyntaxKind.ImportDeclaration:
        case ts.SyntaxKind.ExportDeclaration: {
          const spec = (node as ts.ImportDeclaration | ts.ExportDeclaration).moduleSpecifier;
          if (spec && ts.isStringLiteral(spec)) checkSpecifier(spec, spec.text);
          if (options.mode === "compiled")
            add(node, "import", "compiled code has no import statements");
          return;
        }
        case ts.SyntaxKind.ImportEqualsDeclaration:
          add(node, "import", "import = require is not allowed");
          return;
        case ts.SyntaxKind.MetaProperty:
          add(node, "import", "import.meta is not allowed");
          return;
        case ts.SyntaxKind.WithStatement:
          add(node, "banned", "`with` is not allowed");
          break;
        case ts.SyntaxKind.DebuggerStatement:
          add(node, "banned", "`debugger` is not allowed");
          break;
        case ts.SyntaxKind.TemplateExpression:
        case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
        case ts.SyntaxKind.TaggedTemplateExpression:
          add(node, "template", "template literals are not allowed: strings are never built");
          return;
        case ts.SyntaxKind.RegularExpressionLiteral:
          add(node, "regex", "regular expression literals are not allowed");
          return;
        case ts.SyntaxKind.CallExpression: {
          const call = node as ts.CallExpression;
          if (call.expression.kind === ts.SyntaxKind.ImportKeyword) {
            add(node, "import", "dynamic import() is not allowed");
            return;
          }
          if (
            options.mode === "compiled" &&
            ts.isIdentifier(call.expression) &&
            call.expression.text === "require"
          ) {
            const arg = call.arguments[0];
            if (call.arguments.length === 1 && arg && ts.isStringLiteral(arg)) {
              checkSpecifier(arg, arg.text);
              return;
            }
            add(node, "import", "require needs one literal module name");
            return;
          }
          break;
        }
        case ts.SyntaxKind.Identifier: {
          const name = (node as ts.Identifier).text;
          if (BANNED.has(name)) add(node, "banned", `\`${name}\` is not allowed`);
          if (options.mode === "source" && name === "require") {
            add(node, "import", "`require` is not allowed: use import from forge:lib");
          }
          break;
        }
        case ts.SyntaxKind.StringLiteral: {
          const value = (node as ts.StringLiteral).text;
          if (BANNED.has(value)) {
            add(node, "banned", `the string "${value}" is not allowed`);
          } else if (!isCompiledPreamble(node, value, options.mode)) {
            // an empty string says nothing ("no state yet"); a space or any word is still refused
            if (
              value !== "" &&
              !SHORT_ID.test(value) &&
              !COLOUR_LITERAL.test(value) &&
              !options.textKeys.has(value)
            ) {
              add(
                node,
                "string",
                `the string "${value.slice(0, 24)}" is not a text key, a short id (lowercase letters, digits and . - _ : up to 40) or a #rrggbb colour`,
              );
            }
          }
          break;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return findings;
}

/** What TypeScript puts at the top of a compiled module: "use strict" and the __esModule flag. */
function isCompiledPreamble(node: ts.Node, value: string, mode: "source" | "compiled"): boolean {
  if (mode !== "compiled") return false;
  if (value === "use strict" && ts.isExpressionStatement(node.parent)) return true;
  if (value === "__esModule") {
    const call = node.parent;
    return (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.expression.getText() === "Object" &&
      call.expression.name.text === "defineProperty"
    );
  }
  return false;
}
