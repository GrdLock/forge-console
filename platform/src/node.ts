/**
 * Storage for hosts that run on Node (the simulator on a PC, the device app on Linux): one JSON
 * file per profile in a data folder, and the AI-key secret in a file next to them. The folder is
 * private to its user (0700, files 0600), and a write replaces the file in one step, so a power
 * cut leaves either the old data or the new, never half a file. Kept out of the package's main
 * entry so pages never pull in Node.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { memoryStore } from "./memory.ts";
import type { KeyValueStore, StoreId } from "./types.ts";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

function writePrivate(file: string, data: string): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, data, { mode: FILE_MODE });
  renameSync(tmp, file);
}

export function fileStore(dir: string, id: StoreId): KeyValueStore {
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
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
  const flush = () => writePrivate(file, JSON.stringify(Object.fromEntries(mem.data)));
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
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  const file = join(dir, "secret.hex");
  try {
    const bytes = Buffer.from(readFileSync(file, "utf8").trim(), "hex");
    if (bytes.length === 32) return Uint8Array.from(bytes);
  } catch {
    // fall through and make one
  }
  const s = randomBytes(32);
  writePrivate(file, s.toString("hex"));
  return Uint8Array.from(s);
}

export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
