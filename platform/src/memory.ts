/** An in-memory platform for tests and the launcher dev page, with a clock you can move. */
import type { Clock, KeyValueStore, Platform, StoreId } from "./types.ts";

export function memoryStore(initial?: Map<string, string>): KeyValueStore & {
  readonly data: Map<string, string>;
} {
  const data = initial ?? new Map<string, string>();
  return {
    data,
    get: async (key) => data.get(key),
    tag: async (key) => {
      const v = data.get(key);
      if (v === undefined) return undefined;
      const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
      return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
    },
    set: async (key, value) => void data.set(key, value),
    delete: async (key) => void data.delete(key),
    keys: async (prefix = "") => [...data.keys()].filter((k) => k.startsWith(prefix)).sort(),
  };
}

export interface FakeClock extends Clock {
  set(ms: number): void;
  advance(ms: number): void;
}

/** A clock that only moves when told to. Days are UTC so tests don't depend on the machine's zone. */
export function fakeClock(start = Date.UTC(2026, 0, 1, 12, 0, 0)): FakeClock {
  let t = start;
  return {
    now: () => t,
    localDate: () => new Date(t).toISOString().slice(0, 10),
    set: (ms) => void (t = ms),
    advance: (ms) => void (t += ms),
  };
}

export interface MemoryPlatform extends Platform {
  readonly clock: FakeClock;
  readonly stores: Record<StoreId, ReturnType<typeof memoryStore>>;
}

export function memoryPlatform(secret?: Uint8Array): MemoryPlatform {
  const stores: Record<StoreId, ReturnType<typeof memoryStore>> = {
    adult: memoryStore(),
    kid: memoryStore(),
    system: memoryStore(),
  };
  const key = secret ?? crypto.getRandomValues(new Uint8Array(32));
  return {
    stores,
    clock: fakeClock(),
    store: (id) => stores[id],
    secret: async () => key,
  };
}
