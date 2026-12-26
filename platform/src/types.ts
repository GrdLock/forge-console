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
  /**
   * A short mark of what is stored under a key, that changes whenever the value does: lets a
   * caller know a value it has seen without reading it again. A store may not have one.
   */
  tag?(key: string): Promise<string | undefined>;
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

export interface ThermalStatus {
  /** SoC temperature in degrees Celsius. */
  readonly celsius: number;
  /** Fan speed, 0 to 100. */
  readonly fanPercent: number;
}

/** Every physical control on the device. */
export const DEVICE_BUTTONS = [
  "up",
  "down",
  "left",
  "right",
  "a",
  "b",
  "x",
  "y",
  "start",
  "select",
  "l",
  "r",
  "talk",
] as const;
export type DeviceButton = (typeof DEVICE_BUTTONS)[number];

/** Left stick, each axis -1 to 1. The device has none; controllers on the simulator do. */
export interface Stick {
  readonly x: number;
  readonly y: number;
}

export type InputEvent =
  | { readonly type: "button"; readonly button: DeviceButton; readonly pressed: boolean }
  | { readonly type: "stick"; readonly stick: Stick };

export type Unsubscribe = () => void;

/** The mic while the talk button is held: 16 kHz mono 32-bit float PCM in chunks. */
export interface Mic {
  start(onChunk: (pcm: Float32Array) => void): Promise<void>;
  /** Stops capture and resolves once the last chunk was delivered. */
  stop(): Promise<void>;
}

export const MIC_SAMPLE_RATE = 16000;

export interface Platform {
  /** The store for one profile. */
  store(id: StoreId): KeyValueStore;
  readonly clock: Clock;
  /**
   * A 32-byte secret that encrypts the AI key store. On the device it lives in secure storage;
   * the simulator keeps it in a file. It never leaves the shell's main process.
   */
  secret(): Promise<Uint8Array>;
  /** The folder of the inserted microSD card (read-only), or nothing when there is none. */
  card?(): Promise<string | undefined>;
  battery?(): BatteryStatus;
  wifi?(): WifiStatus;
  thermal?(): ThermalStatus;
  /** Button, D-pad and stick events from the hardware (the simulator's keyboard, pad or screen). */
  onInput?(listener: (event: InputEvent) => void): Unsubscribe;
  /** Called after battery, Wi-Fi or heat readings change. */
  onStatusChange?(listener: () => void): Unsubscribe;
  readonly mic?: Mic;
}
