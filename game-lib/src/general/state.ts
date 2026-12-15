/**
 * A general game's state is plain data (session 14b, decision 2): numbers, booleans, short
 * strings, arrays and plain objects, with no functions and no cycles. So the library can copy it
 * (the search pilot, the input check, snapshots), hash it (the determinism and stuck checks) and
 * keep it. The seeded random lives inside it as `$rng`, so a copy plays on exactly as the
 * original would.
 */

/** The most values (numbers, strings, booleans, nulls) a state may hold. */
export const MAX_STATE_VALUES = 50_000;
/** The longest string a state may hold (ids and keys, never sentences). */
export const MAX_STATE_STRING = 64;
/** The deepest nesting a state may have. */
export const MAX_STATE_DEPTH = 12;

/** What a game state is made of. */
export type Plain = number | string | boolean | null | readonly Plain[] | PlainObject;
export interface PlainObject {
  readonly [key: string]: Plain | undefined;
}

/** Why a value is not plain data, or null when it is. */
export function plainProblem(value: unknown): string | null {
  let count = 0;
  const seen = new Set<object>();
  const walk = (v: unknown, path: string, depth: number): string | null => {
    if (depth > MAX_STATE_DEPTH) return `${path} is nested too deeply`;
    if (v === null || typeof v === "boolean") return ++count > MAX_STATE_VALUES ? "too big" : null;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) return `${path} is not a finite number`;
      return ++count > MAX_STATE_VALUES ? "too big" : null;
    }
    if (typeof v === "string") {
      if (v.length > MAX_STATE_STRING) return `${path} is a string over ${MAX_STATE_STRING}`;
      return ++count > MAX_STATE_VALUES ? "too big" : null;
    }
    if (v === undefined) return null;
    if (typeof v !== "object") return `${path} is a ${typeof v}`;
    if (seen.has(v)) return `${path} is a cycle or a shared object`;
    seen.add(v);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const p = walk(v[i], `${path}[${i}]`, depth + 1);
        if (p) return p;
      }
      return null;
    }
    const proto = Object.getPrototypeOf(v) as unknown;
    if (proto !== Object.prototype && proto !== null) return `${path} is not a plain object`;
    for (const key of Object.keys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (!d || !("value" in d)) return `${path}.${key} is a getter`;
      const p = walk(d.value, `${path}.${key}`, depth + 1);
      if (p) return p;
    }
    return null;
  };
  return walk(value, "state", 0);
}

/** Throws when a value is not plain data (a `crash` for the bot, never a partial save). */
export function checkPlain(value: unknown): void {
  const p = plainProblem(value);
  if (p) throw new Error(`state must be plain data: ${p}`);
}

/** A deep copy of plain data. Throws on anything else. */
export function copyState<T>(value: T): T {
  const copy = (v: unknown, depth: number): unknown => {
    if (v === null || typeof v !== "object") {
      if (typeof v === "function" || typeof v === "symbol" || typeof v === "bigint")
        throw new Error(`state must be plain data: a ${typeof v}`);
      return v;
    }
    if (depth > MAX_STATE_DEPTH) throw new Error("state must be plain data: nested too deeply");
    if (Array.isArray(v)) {
      const out: unknown[] = new Array(v.length);
      for (let i = 0; i < v.length; i++) out[i] = copy(v[i], depth + 1);
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(v))
      out[key] = copy((v as Record<string, unknown>)[key], depth + 1);
    return out;
  };
  return copy(value, 0) as T;
}

/** A 32-bit hash of plain data (FNV-1a over a stable walk), as 8 hex digits. */
export function hashState(value: unknown): string {
  let h = 0x811c9dc5;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  const walk = (v: unknown): void => {
    if (v === null || v === undefined) return mix("n");
    if (typeof v === "number") return mix(`#${Math.round(v * 1e6) / 1e6}`);
    if (typeof v === "string") return mix(`'${v}`);
    if (typeof v === "boolean") return mix(v ? "T" : "F");
    if (Array.isArray(v)) {
      mix("[");
      for (const x of v) walk(x);
      return mix("]");
    }
    if (typeof v === "object") {
      mix("{");
      for (const key of Object.keys(v).sort()) {
        mix(key);
        walk((v as Record<string, unknown>)[key]);
      }
      return mix("}");
    }
    mix("?");
  };
  walk(value);
  return h.toString(16).padStart(8, "0");
}

/** The state's random seed (mulberry32), kept in `$rng`. */
interface HasRng {
  $rng?: number;
}

/** A number from 0 (inclusive) to 1 (exclusive), drawn from the state's own seed. */
export function rand(state: object): number {
  const s = state as HasRng;
  let seed = ((s.$rng ?? 1) + 0x6d2b79f5) >>> 0;
  s.$rng = seed;
  seed = Math.imul(seed ^ (seed >>> 15), seed | 1);
  seed ^= seed + Math.imul(seed ^ (seed >>> 7), seed | 61);
  return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
}

/** An integer from `lo` to `hi`, both included. */
export const randInt = (state: object, lo: number, hi: number): number =>
  lo + Math.floor(rand(state) * (hi - lo + 1));

/** One item of a list, or undefined for an empty one. */
export function pick<T>(state: object, items: readonly T[]): T | undefined {
  if (!items.length) return undefined;
  return items[Math.floor(rand(state) * items.length)];
}

/** Shuffles a list in place (Fisher-Yates) and returns it. */
export function shuffle<T>(state: object, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand(state) * (i + 1));
    const t = items[i]!;
    items[i] = items[j]!;
    items[j] = t;
  }
  return items;
}

/** A random choice by weight: `weights[i]` is how likely index i is. -1 for no weight at all. */
export function weighted(state: object, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  if (total <= 0) return -1;
  let r = rand(state) * total;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]!);
    if (r < 0) return i;
  }
  return weights.length - 1;
}
