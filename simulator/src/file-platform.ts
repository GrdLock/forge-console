/**
 * The simulator's storage: one JSON file per profile in a data folder (the device uses one Linux
 * user per profile). The AI-key secret lives in a file next to them.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { type KeyValueStore, type StoreId, memoryStore } from "@forge/platform";

export function fileStore(dir: string, id: StoreId): KeyValueStore {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${id}.json`);
  let initial = new Map<string, string>();
  try {
    initial = new Map(
      Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>),
    );
  } catch {
    // A missing or damaged file starts empty; the shell treats damaged data as kid-strict.
  }
  const mem = memoryStore(initial);
  const flush = () => writeFileSync(file, JSON.stringify(Object.fromEntries(mem.data)));
  return {
    get: mem.get,
    keys: mem.keys,
    set: async (k, v) => {
      await mem.set(k, v);
      flush();
    },
    delete: async (k) => {
      await mem.delete(k);
      flush();
    },
  };
}

export function fileSecret(dir: string): Uint8Array {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "secret.hex");
  try {
    const bytes = Buffer.from(readFileSync(file, "utf8").trim(), "hex");
    if (bytes.length === 32) return Uint8Array.from(bytes);
  } catch {
    // fall through and make one
  }
  const s = randomBytes(32);
  writeFileSync(file, s.toString("hex"));
  return Uint8Array.from(s);
}

export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
