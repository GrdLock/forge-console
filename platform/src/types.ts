/**
 * The device interface. Production code depends on these types and never on the simulator, so
 * it can't tell a PC from the device. Session 5 defines storage, time and the secret; session 6
 * fills in input, mic and the fake battery, heat and Wi-Fi.
 */

/** Where data lives. "adult" and "kid" are the two profiles; "system" holds only the last mode. */
export type StoreId = "adult" | "kid" | "system";

/** A small async key/value store for one profile (a folder per profile on a PC, a Linux user on the device). */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Keys that start with `prefix`, sorted. */
  keys(prefix?: string): Promise<string[]>;
}

export interface Clock {
  /** Milliseconds since the epoch. */
  now(): number;
  /** The local calendar day as YYYY-MM-DD, used to reset daily time limits. */
  localDate(): string;
}

export interface BatteryStatus {
  readonly percent: number;
  readonly charging: boolean;
}

export interface WifiStatus {
  readonly connected: boolean;
  readonly ssid?: string;
}

export interface Platform {
  /** The store for one profile. */
  store(id: StoreId): KeyValueStore;
  readonly clock: Clock;
  /**
   * A 32-byte secret that encrypts the AI key store. On the device it lives in secure storage;
   * the simulator keeps it in a file. It never leaves the shell's main process.
   */
  secret(): Promise<Uint8Array>;
  battery?(): BatteryStatus;
  wifi?(): WifiStatus;
}
