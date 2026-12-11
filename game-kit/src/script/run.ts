/**
 * Runs Forge Script (parse.ts) inside a game. A script sees only what the game hands it in
 * `globals`; every step it takes is counted against a budget, so a bad script stops instead
 * of freezing the game. Values are numbers, true/false, null, text from the script itself,
 * and plain objects and lists. Text can't be joined or built, so anything a script can show a
 * player is a literal in its source, which kid mode screens before the game is played.
 */
import type { Expr, Pos, Program, Stmt } from "./parse.ts";

export interface ScriptObject {
  readonly kind: "object";
  readonly fields: Map<string, Value>;
}
export interface ScriptList {
  readonly kind: "list";
  readonly items: Value[];
}
/** A function the game provides. */
export interface ScriptFunction {
  readonly kind: "function";
  readonly name: string;
  call(args: Value[], at: Pos): Value;
}
/** An object the game provides, read and written through hooks (vars, player). */
export interface HostObject {
  readonly kind: "host";
  readonly name: string;
  get(field: string, at: Pos): Value;
  set?(field: string, value: Value, at: Pos): void;
}
export type Value =
  number | string | boolean | null | ScriptObject | ScriptList | ScriptFunction | HostObject;

export class ScriptError extends Error {
  readonly pos: Pos | null;
  constructor(message: string, pos: Pos | null) {
    super(pos ? `line ${pos.line}, column ${pos.col}: ${message}` : message);
    this.pos = pos;
  }
}

/** What a script can see by name. Read when the script reads, so values are always current. */
export interface ScriptGlobals {
  has(name: string): boolean;
  get(name: string): Value | undefined;
}

/** Steps left; shared by every script in a frame. */
export interface Budget {
  steps: number;
}

/** Most local names one run may create, and most items in a list or fields in an object. */
const MAX_LOCALS = 200;
const MAX_ITEMS = 1000;

export const fn = (name: string, call: (args: Value[], at: Pos) => Value): ScriptFunction => ({
  kind: "function",
  name,
  call,
});

/** Plain JSON-like data from a script value (for checking action arguments). */
export function toPlain(v: Value): unknown {
  if (v === null || typeof v !== "object") return v;
  switch (v.kind) {
    case "object":
      return Object.fromEntries([...v.fields].map(([k, x]) => [k, toPlain(x)]));
    case "list":
      return v.items.map(toPlain);
    default:
      return null;
  }
}

/** A script value from plain data. */
export function fromPlain(v: unknown): Value {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return { kind: "list", items: v.map(fromPlain) };
  if (typeof v === "object")
    return {
      kind: "object",
      fields: new Map(Object.entries(v).map(([k, x]) => [k, fromPlain(x)])),
    };
  return null;
}

export const describeValue = (v: Value): string =>
  v === null
    ? "null"
    : typeof v === "object"
      ? v.kind === "function"
        ? `the function ${v.name}`
        : v.kind
      : typeof v === "string"
        ? "text"
        : typeof v === "boolean"
          ? "true/false"
          : "a number";

const truthy = (v: Value): boolean =>
  v === null
    ? false
    : typeof v === "object"
      ? true
      : typeof v === "number"
        ? v !== 0 && !Number.isNaN(v)
        : Boolean(v);

const BREAK = Symbol("break");
const CONTINUE = Symbol("continue");
const RETURN = Symbol("return");
type Flow = typeof BREAK | typeof CONTINUE | typeof RETURN | undefined;

interface Local {
  value: Value;
  readonly constant: boolean;
}

/** Run a parsed script. Throws ScriptError on a mistake or when the budget runs out. */
export function runScript(program: Program, globals: ScriptGlobals, budget: Budget): void {
  const scopes: Map<string, Local>[] = [new Map()];
  let locals = 0;

  const tick = (at: Pos) => {
    if (--budget.steps < 0)
      throw new ScriptError("the script ran out of steps (is a loop endless?)", at);
  };
  const lookup = (name: string): Local | undefined => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const v = scopes[i]!.get(name);
      if (v) return v;
    }
    return undefined;
  };
  const num = (v: Value, at: Pos, what: string): number => {
    if (typeof v !== "number")
      throw new ScriptError(`${what} needs a number, not ${describeValue(v)}`, at);
    return v;
  };

  function read(e: Expr): Value {
    tick(e.pos);
    switch (e.type) {
      case "num":
      case "str":
      case "bool":
        return e.value;
      case "null":
        return null;
      case "ident": {
        const local = lookup(e.name);
        if (local) return local.value;
        if (globals.has(e.name)) return globals.get(e.name)!;
        throw new ScriptError(`"${e.name}" isn't known here`, e.pos);
      }
      case "member":
        return getField(read(e.object), field(e), e.pos);
      case "call": {
        const callee = read(e.callee);
        if (callee === null || typeof callee !== "object" || callee.kind !== "function")
          throw new ScriptError(`${describeValue(callee)} can't be called`, e.pos);
        return callee.call(e.args.map(read), e.pos);
      }
      case "unary": {
        const v = read(e.arg);
        if (e.op === "!") return !truthy(v);
        const n = num(v, e.pos, `"${e.op}"`);
        return e.op === "-" ? -n : n;
      }
      case "logical": {
        const left = read(e.left);
        if (e.op === "&&") return truthy(left) ? read(e.right) : left;
        return truthy(left) ? left : read(e.right);
      }
      case "binary":
        return binary(e.op, read(e.left), read(e.right), e.pos);
      case "cond":
        return truthy(read(e.test)) ? read(e.then) : read(e.else);
      case "assign": {
        let value = read(e.value);
        if (e.op !== "=") value = binary(e.op.slice(0, 1), readTarget(e.target), value, e.pos);
        write(e.target, value);
        return value;
      }
      case "update": {
        const before = num(readTarget(e.target), e.pos, e.op);
        const after = e.op === "++" ? before + 1 : before - 1;
        write(e.target, after);
        return e.prefix ? after : before;
      }
      case "object": {
        if (e.props.length > MAX_ITEMS) throw new ScriptError("this object is too big", e.pos);
        return { kind: "object", fields: new Map(e.props.map(([k, v]) => [k, read(v)])) };
      }
      case "array":
        return { kind: "list", items: e.items.map(read) };
    }
  }

  const field = (e: Extract<Expr, { type: "member" }>): string | number => {
    if (typeof e.prop === "string") return e.prop;
    const key = read(e.prop);
    if (typeof key !== "number" && typeof key !== "string")
      throw new ScriptError(
        `a field name must be text or a number, not ${describeValue(key)}`,
        e.pos,
      );
    return key;
  };

  function getField(obj: Value, key: string | number, at: Pos): Value {
    if (obj === null || typeof obj !== "object") {
      if (typeof obj === "string" && key === "length") return obj.length;
      throw new ScriptError(`${describeValue(obj)} has no field "${key}"`, at);
    }
    switch (obj.kind) {
      case "object":
        return obj.fields.get(String(key)) ?? null;
      case "list":
        if (key === "length") return obj.items.length;
        if (typeof key !== "number")
          throw new ScriptError(`lists are read by number, not "${key}"`, at);
        return obj.items[key] ?? null;
      case "host":
        return obj.get(String(key), at);
      default:
        throw new ScriptError(`${describeValue(obj)} has no fields`, at);
    }
  }

  function readTarget(e: Expr): Value {
    if (e.type === "ident") return read(e);
    if (e.type === "member") return getField(read(e.object), field(e), e.pos);
    throw new ScriptError("only a name or a field can be changed", e.pos);
  }

  function write(e: Expr, value: Value): void {
    if (e.type === "ident") {
      const local = lookup(e.name);
      if (!local)
        throw new ScriptError(
          globals.has(e.name)
            ? `"${e.name}" belongs to the game and can't be changed${e.name === "score" ? ": use addScore" : ""}`
            : `"${e.name}" isn't known here: make it first with let`,
          e.pos,
        );
      if (local.constant)
        throw new ScriptError(`"${e.name}" is a const and can't be changed`, e.pos);
      local.value = value;
      return;
    }
    if (e.type !== "member") throw new ScriptError("only a name or a field can be changed", e.pos);
    const obj = read(e.object);
    const key = field(e);
    if (obj !== null && typeof obj === "object") {
      if (obj.kind === "object") {
        if (!obj.fields.has(String(key)) && obj.fields.size >= MAX_ITEMS)
          throw new ScriptError("this object is too big", e.pos);
        obj.fields.set(String(key), value);
        return;
      }
      if (obj.kind === "list" && typeof key === "number") {
        if (!Number.isInteger(key) || key < 0 || key > obj.items.length || key >= MAX_ITEMS)
          throw new ScriptError(`a list can't be set at ${key}`, e.pos);
        obj.items[key] = value;
        return;
      }
      if (obj.kind === "host" && obj.set) return obj.set(String(key), value, e.pos);
    }
    throw new ScriptError(`${describeValue(obj)} can't be changed`, e.pos);
  }

  function binary(op: string, a: Value, b: Value, at: Pos): Value {
    if (op === "==") return a === b;
    if (op === "!=") return a !== b;
    if (typeof a === "string" || typeof b === "string")
      throw new ScriptError(
        op === "+"
          ? "text can't be joined in a script; put {name} in a message to show a variable"
          : `"${op}" works on numbers, not text`,
        at,
      );
    const x = num(a, at, `"${op}"`);
    const y = num(b, at, `"${op}"`);
    switch (op) {
      case "+":
        return x + y;
      case "-":
        return x - y;
      case "*":
        return x * y;
      case "/":
        return x / y;
      case "%":
        return x % y;
      case "<":
        return x < y;
      case "<=":
        return x <= y;
      case ">":
        return x > y;
      case ">=":
        return x >= y;
    }
    throw new ScriptError(`unknown operator "${op}"`, at);
  }

  function exec(s: Stmt): Flow {
    tick(s.pos);
    switch (s.type) {
      case "let": {
        const scope = scopes[scopes.length - 1]!;
        if (scope.has(s.name)) throw new ScriptError(`"${s.name}" is already made here`, s.pos);
        if (globals.has(s.name))
          throw new ScriptError(`"${s.name}" belongs to the game; pick another name`, s.pos);
        if (++locals > MAX_LOCALS) throw new ScriptError("too many names in one script", s.pos);
        scope.set(s.name, { value: s.init ? read(s.init) : null, constant: s.constant });
        return undefined;
      }
      case "expr":
        read(s.expr);
        return undefined;
      case "if":
        if (truthy(read(s.test))) return exec(s.then);
        return s.else ? exec(s.else) : undefined;
      case "while":
        while (truthy(read(s.test))) {
          const flow = block(s.body);
          if (flow === BREAK) break;
          if (flow === RETURN) return flow;
        }
        return undefined;
      case "for": {
        scopes.push(new Map());
        try {
          if (s.init) exec(s.init);
          while (!s.test || truthy(read(s.test))) {
            const flow = block(s.body);
            if (flow === BREAK) break;
            if (flow === RETURN) return flow;
            if (s.update) read(s.update);
          }
          return undefined;
        } finally {
          scopes.pop();
        }
      }
      case "block":
        return block(s);
      case "break":
        return BREAK;
      case "continue":
        return CONTINUE;
      case "return":
        return RETURN;
    }
  }

  function block(s: Stmt): Flow {
    if (s.type !== "block") return exec(s);
    scopes.push(new Map());
    try {
      for (const inner of s.body) {
        const flow = exec(inner);
        if (flow) return flow;
      }
      return undefined;
    } finally {
      scopes.pop();
    }
  }

  for (const s of program.body) {
    const flow = exec(s);
    if (flow === RETURN) return;
    if (flow === BREAK || flow === CONTINUE)
      throw new ScriptError(
        `${flow === BREAK ? "break" : "continue"} only works inside a loop`,
        s.pos,
      );
  }
}
