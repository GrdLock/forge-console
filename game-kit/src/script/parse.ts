/**
 * Forge Script: the small language game recipes use for logic their parts and rules can't
 * express. It looks like a slice of JavaScript (let and const, if, while, for, arithmetic,
 * comparisons, object and array literals, calls) with nothing else: no functions of its own,
 * no classes, no prototypes, no string building, no access to anything but what the game
 * hands it. This file turns source text into a syntax tree; run.ts runs it.
 */

export interface Pos {
  readonly line: number;
  readonly col: number;
}

export type Expr =
  | { readonly type: "num"; readonly value: number; readonly pos: Pos }
  | { readonly type: "str"; readonly value: string; readonly pos: Pos }
  | { readonly type: "bool"; readonly value: boolean; readonly pos: Pos }
  | { readonly type: "null"; readonly pos: Pos }
  | { readonly type: "ident"; readonly name: string; readonly pos: Pos }
  | {
      readonly type: "member";
      readonly object: Expr;
      /** A name (`a.b`) or an expression (`a[b]`). */
      readonly prop: string | Expr;
      readonly pos: Pos;
    }
  | { readonly type: "call"; readonly callee: Expr; readonly args: Expr[]; readonly pos: Pos }
  | { readonly type: "unary"; readonly op: "!" | "-" | "+"; readonly arg: Expr; readonly pos: Pos }
  | {
      readonly type: "binary";
      readonly op: string;
      readonly left: Expr;
      readonly right: Expr;
      readonly pos: Pos;
    }
  | {
      readonly type: "logical";
      readonly op: "&&" | "||";
      readonly left: Expr;
      readonly right: Expr;
      readonly pos: Pos;
    }
  | {
      readonly type: "cond";
      readonly test: Expr;
      readonly then: Expr;
      readonly else: Expr;
      readonly pos: Pos;
    }
  | {
      readonly type: "assign";
      readonly op: "=" | "+=" | "-=" | "*=" | "/=" | "%=";
      readonly target: Expr;
      readonly value: Expr;
      readonly pos: Pos;
    }
  | {
      readonly type: "update";
      readonly op: "++" | "--";
      readonly prefix: boolean;
      readonly target: Expr;
      readonly pos: Pos;
    }
  | { readonly type: "object"; readonly props: [string, Expr][]; readonly pos: Pos }
  | { readonly type: "array"; readonly items: Expr[]; readonly pos: Pos };

export type Stmt =
  | {
      readonly type: "let";
      readonly constant: boolean;
      readonly name: string;
      readonly init: Expr | null;
      readonly pos: Pos;
    }
  | { readonly type: "expr"; readonly expr: Expr; readonly pos: Pos }
  | {
      readonly type: "if";
      readonly test: Expr;
      readonly then: Stmt;
      readonly else: Stmt | null;
      readonly pos: Pos;
    }
  | { readonly type: "while"; readonly test: Expr; readonly body: Stmt; readonly pos: Pos }
  | {
      readonly type: "for";
      readonly init: Stmt | null;
      readonly test: Expr | null;
      readonly update: Expr | null;
      readonly body: Stmt;
      readonly pos: Pos;
    }
  | { readonly type: "block"; readonly body: Stmt[]; readonly pos: Pos }
  | { readonly type: "break" | "continue" | "return"; readonly pos: Pos };

export interface Program {
  readonly body: Stmt[];
}

export class ScriptSyntaxError extends Error {
  readonly pos: Pos;
  constructor(message: string, pos: Pos) {
    super(`line ${pos.line}, column ${pos.col}: ${message}`);
    this.pos = pos;
  }
}

/** Longest script, in characters. */
export const MAX_SCRIPT_LENGTH = 4000;
/** Deepest nesting of expressions and blocks. */
const MAX_DEPTH = 40;

type TokenType = "num" | "str" | "name" | "punct" | "eof";
interface Token {
  readonly type: TokenType;
  readonly value: string;
  readonly pos: Pos;
}

const KEYWORDS = new Set([
  "let",
  "const",
  "var",
  "if",
  "else",
  "while",
  "for",
  "break",
  "continue",
  "return",
  "true",
  "false",
  "null",
]);
/** JavaScript words that mean something Forge Script doesn't have; a clear error beats a confusing one. */
const NOT_HERE = new Set([
  "function",
  "class",
  "new",
  "this",
  "import",
  "export",
  "async",
  "await",
  "yield",
  "try",
  "catch",
  "throw",
  "delete",
  "typeof",
  "instanceof",
  "in",
  "of",
  "do",
  "switch",
  "with",
  "debugger",
  "eval",
  "undefined",
]);
const PUNCTS = [
  "===",
  "!==",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "{",
  "}",
  "(",
  ")",
  "[",
  "]",
  ";",
  ",",
  ".",
  "?",
  ":",
  "=",
  "<",
  ">",
  "+",
  "-",
  "*",
  "/",
  "%",
  "!",
];

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const pos = (): Pos => ({ line, col: i - lineStart + 1 });
  const fail = (message: string): never => {
    throw new ScriptSyntaxError(message, pos());
  };
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\n") {
      i++;
      line++;
      lineStart = i;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (src.startsWith("//", i)) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (src.startsWith("/*", i)) {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) fail("this comment is never closed with */");
      for (; i < end + 2; i++)
        if (src[i] === "\n") {
          line++;
          lineStart = i + 1;
        }
      continue;
    }
    const start = pos();
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      i += m[0].length;
      if (/[A-Za-z_$]/.test(src[i] ?? "")) fail("a number can't run into a name");
      tokens.push({ type: "num", value: m[0], pos: start });
      continue;
    }
    if (ch === '"' || ch === "'") {
      let out = "";
      i++;
      for (;;) {
        if (i >= src.length || src[i] === "\n") fail("this text is never closed with a quote");
        const c = src[i]!;
        if (c === ch) {
          i++;
          break;
        }
        if (c === "\\") {
          const e = src[i + 1];
          const map: Record<string, string> = { n: "\n", t: "\t", "\\": "\\", "'": "'", '"': '"' };
          if (e === undefined || map[e] === undefined) fail("unknown escape in text");
          out += map[e!];
          i += 2;
          continue;
        }
        out += c;
        i++;
      }
      tokens.push({ type: "str", value: out, pos: start });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(src.slice(i))!;
      i += m[0].length;
      if (NOT_HERE.has(m[0]))
        throw new ScriptSyntaxError(`"${m[0]}" isn't part of Forge Script`, start);
      tokens.push({ type: "name", value: m[0], pos: start });
      continue;
    }
    if (ch === "`") fail("use quotes for text; template strings aren't part of Forge Script");
    const p = PUNCTS.find((x) => src.startsWith(x, i));
    if (!p) fail(`unexpected character "${ch}"`);
    i += p!.length;
    tokens.push({ type: "punct", value: p!, pos: start });
  }
  tokens.push({ type: "eof", value: "", pos: pos() });
  return tokens;
}

/** Parse a script. Throws ScriptSyntaxError with the line and column of the first problem. */
export function parseScript(src: string): Program {
  if (src.length > MAX_SCRIPT_LENGTH)
    throw new ScriptSyntaxError(`scripts can be at most ${MAX_SCRIPT_LENGTH} characters`, {
      line: 1,
      col: 1,
    });
  const tokens = tokenize(src);
  let k = 0;
  let depth = 0;
  const peek = (o = 0) => tokens[k + o]!;
  const is = (value: string, o = 0) => {
    const t = peek(o);
    return (t.type === "punct" || t.type === "name") && t.value === value;
  };
  const fail = (message: string, t: Token = peek()): never => {
    throw new ScriptSyntaxError(message, t.pos);
  };
  const describe = (t: Token) => (t.type === "eof" ? "the end" : `"${t.value}"`);
  const expect = (value: string): Token => {
    if (!is(value)) fail(`expected "${value}" but found ${describe(peek())}`);
    return tokens[k++]!;
  };
  const eat = (value: string) => (is(value) ? (k++, true) : false);
  const deeper = <T>(f: () => T): T => {
    if (++depth > MAX_DEPTH) fail("this is nested too deeply");
    try {
      return f();
    } finally {
      depth--;
    }
  };

  function statement(): Stmt {
    return deeper(() => {
      const t = peek();
      if (is("{")) {
        k++;
        const body: Stmt[] = [];
        while (!is("}")) {
          if (peek().type === "eof") fail('this block is never closed with "}"', t);
          body.push(statement());
        }
        k++;
        return { type: "block", body, pos: t.pos };
      }
      if (is("let") || is("const") || is("var")) {
        k++;
        const name = peek();
        if (name.type !== "name" || KEYWORDS.has(name.value)) fail("expected a name", name);
        k++;
        const init = eat("=") ? expression() : null;
        if (t.value === "const" && !init) fail("a const needs a value", name);
        eat(";");
        return { type: "let", constant: t.value === "const", name: name.value, init, pos: t.pos };
      }
      if (is("if")) {
        k++;
        expect("(");
        const test = expression();
        expect(")");
        const then = statement();
        const otherwise = eat("else") ? statement() : null;
        return { type: "if", test, then, else: otherwise, pos: t.pos };
      }
      if (is("while")) {
        k++;
        expect("(");
        const test = expression();
        expect(")");
        return { type: "while", test, body: statement(), pos: t.pos };
      }
      if (is("for")) {
        k++;
        expect("(");
        let init: Stmt | null = null;
        if (!eat(";")) {
          init = statement();
          if (init.type !== "let" && init.type !== "expr") fail("expected a let or an expression");
        }
        const test = is(";") ? null : expression();
        expect(";");
        const update = is(")") ? null : expression();
        expect(")");
        return { type: "for", init, test, update, body: statement(), pos: t.pos };
      }
      if (is("break") || is("continue") || is("return")) {
        k++;
        if (t.value === "return" && !is(";") && !is("}") && peek().pos.line === t.pos.line)
          fail("return can't give back a value: a script just stops there");
        eat(";");
        return { type: t.value as "break", pos: t.pos };
      }
      if (is(";")) {
        k++;
        return { type: "block", body: [], pos: t.pos };
      }
      const expr = expression();
      eat(";");
      return { type: "expr", expr, pos: t.pos };
    });
  }

  function expression(): Expr {
    return deeper(assignment);
  }

  function assignment(): Expr {
    const target = conditional();
    const t = peek();
    if (t.type === "punct" && ["=", "+=", "-=", "*=", "/=", "%="].includes(t.value)) {
      if (target.type !== "ident" && target.type !== "member")
        fail("only a name or a field can be given a value", t);
      k++;
      const value = assignment();
      return { type: "assign", op: t.value as "=", target, value, pos: t.pos };
    }
    return target;
  }

  function conditional(): Expr {
    const test = binary(0);
    if (!is("?")) return test;
    const t = tokens[k++]!;
    const then = assignment();
    expect(":");
    return { type: "cond", test, then, else: assignment(), pos: t.pos };
  }

  const LEVELS: string[][] = [
    ["||"],
    ["&&"],
    ["==", "!=", "===", "!=="],
    ["<", "<=", ">", ">="],
    ["+", "-"],
    ["*", "/", "%"],
  ];
  function binary(level: number): Expr {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      const t = peek();
      if (t.type !== "punct" || !LEVELS[level]!.includes(t.value)) return left;
      k++;
      const right = deeper(() => binary(level + 1));
      const op = t.value === "===" ? "==" : t.value === "!==" ? "!=" : t.value;
      left =
        op === "&&" || op === "||"
          ? { type: "logical", op, left, right, pos: t.pos }
          : { type: "binary", op, left, right, pos: t.pos };
    }
  }

  function unary(): Expr {
    const t = peek();
    if (is("!") || is("-") || is("+")) {
      k++;
      return { type: "unary", op: t.value as "!", arg: deeper(unary), pos: t.pos };
    }
    if (is("++") || is("--")) {
      k++;
      const target = deeper(unary);
      if (target.type !== "ident" && target.type !== "member")
        fail(`${t.value} needs a name or a field`, t);
      return { type: "update", op: t.value as "++", prefix: true, target, pos: t.pos };
    }
    return postfix();
  }

  function postfix(): Expr {
    let e = primary();
    for (;;) {
      const t = peek();
      if (is(".")) {
        k++;
        const name = peek();
        if (name.type !== "name") fail("expected a field name after the dot", name);
        k++;
        e = { type: "member", object: e, prop: name.value, pos: t.pos };
      } else if (is("[")) {
        k++;
        const prop = expression();
        expect("]");
        e = { type: "member", object: e, prop, pos: t.pos };
      } else if (is("(")) {
        k++;
        const args: Expr[] = [];
        if (!is(")"))
          do args.push(expression());
          while (eat(","));
        expect(")");
        e = { type: "call", callee: e, args, pos: t.pos };
      } else if ((is("++") || is("--")) && t.pos.line === tokens[k - 1]!.pos.line) {
        if (e.type !== "ident" && e.type !== "member")
          fail(`${t.value} needs a name or a field`, t);
        k++;
        e = { type: "update", op: t.value as "++", prefix: false, target: e, pos: t.pos };
      } else return e;
    }
  }

  function primary(): Expr {
    const t = peek();
    k++;
    switch (t.type) {
      case "num":
        return { type: "num", value: Number(t.value), pos: t.pos };
      case "str":
        return { type: "str", value: t.value, pos: t.pos };
      case "name":
        if (t.value === "true" || t.value === "false")
          return { type: "bool", value: t.value === "true", pos: t.pos };
        if (t.value === "null") return { type: "null", pos: t.pos };
        if (KEYWORDS.has(t.value)) return fail(`"${t.value}" can't be used here`, t);
        return { type: "ident", name: t.value, pos: t.pos };
      case "punct":
        if (t.value === "(") {
          const e = expression();
          expect(")");
          return e;
        }
        if (t.value === "[") {
          const items: Expr[] = [];
          if (!is("]"))
            do {
              if (is("]")) break;
              items.push(expression());
            } while (eat(","));
          expect("]");
          return { type: "array", items, pos: t.pos };
        }
        if (t.value === "{") {
          const props: [string, Expr][] = [];
          while (!is("}")) {
            const key = peek();
            if (key.type !== "name" && key.type !== "str") fail("expected a field name", key);
            k++;
            expect(":");
            props.push([key.value, expression()]);
            if (!eat(",")) break;
          }
          expect("}");
          return { type: "object", props, pos: t.pos };
        }
        return fail(`unexpected ${describe(t)}`, t);
      default:
        return fail("the script ends too early", t);
    }
  }

  const body: Stmt[] = [];
  while (peek().type !== "eof") body.push(statement());
  return { body };
}

/** Every text literal in a script: everything a script could ever show a player. */
export function stringLiterals(program: Program): string[] {
  const out: string[] = [];
  walk(program, (node) => {
    if (node.type === "str") out.push(node.value);
  });
  return out;
}

type Node = Expr | Stmt;

/** Visit every node of a program. */
export function walk(program: Program, visit: (node: Node) => void): void {
  const expr = (e: Expr | null): void => {
    if (!e) return;
    visit(e);
    switch (e.type) {
      case "member":
        expr(e.object);
        if (typeof e.prop !== "string") expr(e.prop);
        return;
      case "call":
        expr(e.callee);
        return e.args.forEach(expr);
      case "unary":
        return expr(e.arg);
      case "binary":
      case "logical":
        expr(e.left);
        return expr(e.right);
      case "cond":
        expr(e.test);
        expr(e.then);
        return expr(e.else);
      case "assign":
        expr(e.target);
        return expr(e.value);
      case "update":
        return expr(e.target);
      case "object":
        return e.props.forEach(([, v]) => expr(v));
      case "array":
        return e.items.forEach(expr);
      default:
        return;
    }
  };
  const stmt = (s: Stmt | null): void => {
    if (!s) return;
    visit(s);
    switch (s.type) {
      case "let":
        return expr(s.init);
      case "expr":
        return expr(s.expr);
      case "if":
        expr(s.test);
        stmt(s.then);
        return stmt(s.else);
      case "while":
        expr(s.test);
        return stmt(s.body);
      case "for":
        stmt(s.init);
        expr(s.test);
        expr(s.update);
        return stmt(s.body);
      case "block":
        return s.body.forEach(stmt);
      default:
        return;
    }
  };
  program.body.forEach(stmt);
}
