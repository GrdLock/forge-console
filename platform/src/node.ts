/**
 * Storage for hosts that run on Node (the simulator on a PC, the device app on Linux): one JSON
 * file per profile in a data folder, and the AI-key secret in a file next to them. The folder is
 * private to its user (0700, files 0600), and a write replaces the file in one step, so a power
 * cut leaves either the old data or the new, never half a file. Large values have files of their own. Kept out of the package's main
 * entry so pages never pull in Node.
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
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

/**
 * A value this long is kept in a file of its own beside the store (a game with pictures is
 * megabytes), and the store's file holds only its name: the hash of what is in it. Otherwise
 * saving a high score would write every game again.
 */
const LARGE = 32 * 1024;
const FILE_NAME = /^[0-9a-f]{64}$/;

interface Large {
  readonly file: string;
}
type Entry = string | Large;
const isLarge = (v: unknown): v is Large =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as Large).file === "string" &&
  FILE_NAME.test((v as Large).file);
const largeDir = (dir: string, name: string) => join(dir, `${name}.files`);
const nameOf = (data: string) => createHash("sha256").update(data).digest("hex");

function readEntries(file: string): Map<string, Entry> {
  try {
    const data: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (typeof data !== "object" || data === null || Array.isArray(data)) return new Map();
    return new Map(
      Object.entries(data).filter(
        (e): e is [string, Entry] => typeof e[1] === "string" || isLarge(e[1]),
      ),
    );
  } catch {
    // A missing or damaged file is empty; the shell treats damaged data as kid-strict.
    return new Map();
  }
}

const tagOf = (entry: Entry | undefined): string | undefined =>
  isLarge(entry) ? entry.file : entry === undefined ? undefined : nameOf(entry);

/** The value of an entry. A file that is gone or isn't what its name says is no value at all. */
function valueOf(dir: string, name: string, entry: Entry | undefined): string | undefined {
  if (entry === undefined || typeof entry === "string") return entry;
  try {
    const data = readFileSync(join(largeDir(dir, name), entry.file), "utf8");
    return nameOf(data) === entry.file ? data : undefined;
  } catch {
    return undefined;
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
  const entries = readEntries(file);
  const large = largeDir(dir, name);
  const flush = () => writeWhole(file, JSON.stringify(Object.fromEntries(entries)), mode);
  /** Removes a value's own file once nothing names it. */
  const drop = (old: Entry | undefined) => {
    if (!isLarge(old)) return;
    for (const e of entries.values()) if (isLarge(e) && e.file === old.file) return;
    rmSync(join(large, old.file), { force: true });
  };
  return {
    get: async (key) => valueOf(dir, name, entries.get(key)),
    tag: async (key) => tagOf(entries.get(key)),
    keys: async (prefix = "") => [...entries.keys()].filter((k) => k.startsWith(prefix)).sort(),
    set: async (key, value) => {
      const old = entries.get(key);
      if (value.length > LARGE) {
        // the value first, then the name that points to it: a power cut leaves the old one whole
        mkdirSync(large, { recursive: true, mode: options.shared ? SHARED_DIR_MODE : DIR_MODE });
        // the umask may have taken the group's bits away
        if (options.shared) chmodSync(large, SHARED_DIR_MODE);
        const id = nameOf(value);
        writeWhole(join(large, id), value, mode);
        entries.set(key, { file: id });
      } else entries.set(key, value);
      flush();
      drop(old);
    },
    delete: async (key) => {
      const old = entries.get(key);
      entries.delete(key);
      flush();
      drop(old);
    },
  };
}

/**
 * Reads another process's store file, fresh on every call and never written: how the root helper
 * looks at the adult's games, which the adult's session owns and changes.
 */
export function fileStoreReader(
  dir: string,
  name: string,
): Pick<KeyValueStore, "get" | "keys" | "tag"> {
  const file = join(dir, `${name}.json`);
  return {
    get: async (key) => valueOf(dir, name, readEntries(file).get(key)),
    tag: async (key) => tagOf(readEntries(file).get(key)),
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
