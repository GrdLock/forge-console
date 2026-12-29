/**
 * The adult PIN: salted PBKDF2 (Web Crypto, so it also runs in a browser test), constant-time
 * compare, and a lockout that grows with repeated wrong tries and survives a restart.
 */
import type { Clock, KeyValueStore } from "@forge/platform";
import { ShellError, isRecord, parseJson } from "./errors.ts";

const KEY = "pin";
export const MAX_TRIES = 5;
const BASE_LOCK_MS = 30_000;
const MAX_LOCK_MS = 15 * 60_000;

export interface PinOptions {
  /** Where the record lives (default: the adult PIN's key). */
  readonly key?: string;
  readonly baseLockMs?: number;
  readonly maxLockMs?: number;
  /** What a valid entry looks like (default: 4 to 8 digits). The recovery code is 16 digits. */
  readonly pattern?: RegExp;
}

interface PinRecord {
  salt: string;
  hash: string;
  iterations: number;
  /** Wrong tries since the last success or lockout. */
  fails: number;
  /** How many lockouts since the last success (each one is longer). */
  lockouts: number;
  lockedUntil: number;
}

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s: string) =>
  new Uint8Array(s.match(/../g)?.map((h) => Number.parseInt(h, 16)) ?? []);

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    material,
    256,
  );
  return toHex(new Uint8Array(bits));
}

const sameHex = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

export const isValidPin = (pin: unknown): pin is string =>
  typeof pin === "string" && /^\d{4,8}$/.test(pin);

function parseRecord(raw: unknown): PinRecord | null {
  if (!isRecord(raw)) return null;
  const { salt, hash, iterations, fails, lockouts, lockedUntil } = raw;
  if (typeof salt !== "string" || !/^[0-9a-f]{32}$/.test(salt)) return null;
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return null;
  if (typeof iterations !== "number" || !Number.isInteger(iterations) || iterations < 1)
    return null;
  if (typeof fails !== "number" || typeof lockouts !== "number" || typeof lockedUntil !== "number")
    return null;
  return { salt, hash, iterations, fails, lockouts, lockedUntil };
}

export type PinState = "none" | "set" | "corrupt";

export interface PinService {
  state(): Promise<PinState>;
  /** Seconds until another try is allowed (0 when not locked). */
  lockedSeconds(): Promise<number>;
  /** Set a first PIN, or change it with the old one. */
  set(pin: string, oldPin?: string): Promise<void>;
  /** Forget the PIN (a child's player PIN only). */
  clear(): Promise<void>;
  /** Resolves when the PIN is right; throws a "pin" ShellError otherwise. */
  verify(pin: string): Promise<void>;
}

export function createPinService(
  store: KeyValueStore,
  clock: Clock,
  iterations = 100_000,
  options: PinOptions = {},
): PinService {
  const KEY_ = options.key ?? KEY;
  const BASE_ = options.baseLockMs ?? BASE_LOCK_MS;
  const MAX_ = options.maxLockMs ?? MAX_LOCK_MS;
  const valid = (entry: unknown): entry is string =>
    options.pattern ? typeof entry === "string" && options.pattern.test(entry) : isValidPin(entry);
  async function load(): Promise<{ state: PinState; record?: PinRecord }> {
    const raw = parseJson(await store.get(KEY_));
    if (raw === undefined) return { state: "none" };
    const record = parseRecord(raw);
    // A damaged PIN record never counts as "no PIN": the device stays in kid mode.
    return record ? { state: "set", record } : { state: "corrupt" };
  }

  const save = (r: PinRecord) => store.set(KEY_, JSON.stringify(r));

  async function lockedSeconds(): Promise<number> {
    const { record } = await load();
    if (!record) return 0;
    return Math.max(0, Math.ceil((record.lockedUntil - clock.now()) / 1000));
  }

  async function verify(pin: string): Promise<void> {
    const { state, record } = await load();
    if (state === "none") throw new ShellError("pin", "No PIN is set yet.");
    if (!record)
      throw new ShellError("pin", "The PIN data is damaged, so the PIN can't be checked.");
    const wait = Math.ceil((record.lockedUntil - clock.now()) / 1000);
    if (wait > 0)
      throw new ShellError("pin", `Too many wrong tries. Try again in ${wait} seconds.`);
    const ok =
      valid(pin) &&
      sameHex(await derive(pin, fromHex(record.salt), record.iterations), record.hash);
    if (ok) {
      if (record.fails || record.lockouts) await save({ ...record, fails: 0, lockouts: 0 });
      return;
    }
    const fails = record.fails + 1;
    if (fails >= MAX_TRIES) {
      const lockMs = Math.min(BASE_ * 2 ** record.lockouts, MAX_);
      await save({
        ...record,
        fails: 0,
        lockouts: record.lockouts + 1,
        lockedUntil: clock.now() + lockMs,
      });
      throw new ShellError("pin", `Too many wrong tries. Try again in ${lockMs / 1000} seconds.`);
    }
    await save({ ...record, fails });
    throw new ShellError("pin", "Wrong PIN.");
  }

  return {
    state: async () => (await load()).state,
    lockedSeconds,
    verify,
    clear: () => store.delete(KEY_),
    async set(pin, oldPin) {
      if (!valid(pin)) throw new ShellError("invalid", "A PIN is 4 to 8 digits.");
      const { state } = await load();
      if (state === "corrupt")
        throw new ShellError("pin", "The PIN data is damaged. Reset the device's adult data.");
      if (state === "set") {
        if (oldPin === undefined) throw new ShellError("pin", "Enter the current PIN first.");
        await verify(oldPin);
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      await save({
        salt: toHex(salt),
        hash: await derive(pin, salt, iterations),
        iterations,
        fails: 0,
        lockouts: 0,
        lockedUntil: 0,
      });
    },
  };
}
