/**
 * Save data: what a game remembers between plays. It is a few named numbers, so it is easy
 * to check and can't carry anything else. Whoever stores it (the shell, the dev page) runs it
 * through `cleanSaveData` before keeping it, and the session reads it the same way.
 */
import type { SaveData } from "./commands.ts";

export const MAX_SAVE_KEYS = 32;
const KEY = /^[a-z][a-zA-Z0-9]{0,23}$/;

/**
 * Save data as a game may keep it, or null when it isn't valid: an object of at most
 * MAX_SAVE_KEYS names (like variable names) holding finite numbers.
 */
export function cleanSaveData(data: unknown): SaveData | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const entries = Object.entries(data);
  if (entries.length > MAX_SAVE_KEYS) return null;
  const out: Record<string, number> = {};
  for (const [key, value] of entries) {
    if (!KEY.test(key) || typeof value !== "number" || !Number.isFinite(value)) return null;
    out[key] = value;
  }
  return out;
}
