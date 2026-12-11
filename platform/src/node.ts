/**
 * Storage for hosts that run on Node (the simulator on a PC, the device app on Linux): one JSON
 * file per profile in a data folder, and the AI-key secret in a file next to them. The folder is
 * private to its user (0700, files 0600), and a write replaces the file in one step, so a power
 * cut leaves either the old data or the new, never half a file. Kept out of the package's main
 * entry so pages never pull in Node.
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { memoryStore } from "./memory.ts";
import type { KeyValueStore } from "./types.ts";

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;
/** A store two Linux users share through a group (the kid's, which the adult's session also uses). */
const SHARED_DIR_MODE = 0o770;
const SHARED_FILE_MODE = 0o660;

function writeWhole(file: string, data: string, mode: number): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, data, { mode });
  // The mode again, by name: the process's umask may have taken the group's bits away.
  if (mode !== FILE_MODE) chmodSync(tmp, mode);
  renameSync(tmp, file);
}

const writePrivate = (file: string, data: string) => writeWhole(file, data, FILE_MODE);

function readEntries(file: string): Map<string, string> {
  try {
    const data: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof data !== "object" || data === null || Array.isArray(data)) return new Map();
    return new Map(
      Object.entries(data).filter((e): e is [string, string] => typeof e[1] === "string"),
    );
  } catch {
    // A missing or damaged file is empty; the shell treats damaged data as kid-strict.
    return new Map();
  }
}

export interface FileStoreOptions {
  /**
   * Readable and writable by the folder's group as well as its owner. The folder itself is made
   * by the OS image with the right owner, group and set-group-id bit; on a PC this changes nothing
   * that matters.
   */
  readonly shared?: boolean;
}

export function fileStore(
  dir: string,
  name: string,
  options: FileStoreOptions = {},
): KeyValueStore {
  mkdirSync(dir, { recursive: true, mode: options.shared ? SHARED_DIR_MODE : DIR_MODE });
  const file = join(dir, `${name}.json`);
  const mode = options.shared ? SHARED_FILE_MODE : FILE_MODE;
  const mem = memoryStore(readEntries(file));
  const flush = () => writeWhole(file, JSON.stringify(Object.fromEntries(mem.data)), mode);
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

/**
 * Reads another process's store file, fresh on every call and never written: how the root helper
 * looks at the adult's games, which the adult's session owns and changes.
 */
export function fileStoreReader(dir: string, name: string): Pick<KeyValueStore, "get" | "keys"> {
  const file = join(dir, `${name}.json`);
  return {
    get: async (key) => readEntries(file).get(key),
    keys: async (prefix = "") =>
      [...readEntries(file).keys()].filter((k) => k.startsWith(prefix)).sort(),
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
