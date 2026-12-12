/**
 * What a game package may keep as save data: a small JSON value of numbers, booleans and short
 * ids, at most 4 KB. The shell checks it when the game saves and again when it loads, and
 * anything damaged is a fresh start (never a partial one).
 */
import { PACKAGE_LIMITS } from "./limits.ts";

export type SaveValue =
  number | boolean | string | readonly SaveValue[] | { [k: string]: SaveValue };
export type PackageSave = { [k: string]: SaveValue };

const ID = /^[a-z0-9][a-z0-9._:-]{0,39}$/;
const MAX_DEPTH = 3;
const MAX_ITEMS = 200;

function valueOk(v: unknown, depth: number): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v === "boolean") return true;
  if (typeof v === "string") return v === "" || ID.test(v);
  if (depth >= MAX_DEPTH) return false;
  if (Array.isArray(v)) return v.length <= MAX_ITEMS && v.every((x) => valueOk(x, depth + 1));
  if (typeof v === "object" && v !== null) {
    if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
      return false;
    const entries = Object.entries(v);
    return (
      entries.length <= MAX_ITEMS && entries.every(([k, x]) => ID.test(k) && valueOk(x, depth + 1))
    );
  }
  return false;
}

/** The save if it follows the rule, otherwise null (a fresh start). */
export function cleanPackageSave(
  value: unknown,
  maxBytes: number = PACKAGE_LIMITS.saveBytes,
): PackageSave | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  if (!valueOk(value, 0)) return null;
  let text: string;
  try {
    text = JSON.stringify(value);
  } catch {
    return null;
  }
  // Size in bytes: every character the rule allows is ASCII, so the length is the size.
  return text.length <= maxBytes ? (value as PackageSave) : null;
}
