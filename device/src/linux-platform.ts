/**
 * The platform interface on Linux: what the shell needs from the handheld, read from the places
 * the kernel puts it. Data lives in one private folder (in the OS image: the folder of the mode
 * this session runs as, with the kid's store shared with the adult's session); battery, heat and
 * the network come from /sys. A virtual machine or a bare dev board has no battery or fan, so those readings are simply
 * absent and the launcher shows mains power. Buttons arrive as an ordinary keyboard or gamepad,
 * which the launcher and game pages read themselves; the real button codes, the mic and
 * speech to text come with the dev board (Phase 1).
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type {
  BatteryStatus,
  Platform,
  StoreId,
  ThermalStatus,
  Unsubscribe,
  WifiStatus,
} from "@forge/platform";
import { fileSecret, fileStore, localDate } from "@forge/platform/node";
import { type DeviceState, noticesFor } from "@forge/shell/host";
import type { DeviceStatus } from "@forge/shell";

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8").trim();
  } catch {
    return undefined;
  }
}

function readNumber(file: string): number | undefined {
  const text = readText(file);
  const n = text === undefined || text === "" ? NaN : Number(text);
  return Number.isFinite(n) ? n : undefined;
}

function list(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The first battery under /sys/class/power_supply, if the machine has one. */
export function readBattery(sys: string): BatteryStatus | undefined {
  const dir = join(sys, "class", "power_supply");
  for (const name of list(dir)) {
    if (readText(join(dir, name, "type")) !== "Battery") continue;
    const percent = readNumber(join(dir, name, "capacity"));
    if (percent === undefined) continue;
    // "Charging", "Full" and "Not charging" all mean it is on the charger.
    const charging = readText(join(dir, name, "status")) !== "Discharging";
    return { percent: clamp(Math.round(percent), 0, 100), charging };
  }
  return undefined;
}

/** The hottest thermal zone and the first fan's speed, if the machine reports any. */
export function readThermal(sys: string): ThermalStatus | undefined {
  const zones = join(sys, "class", "thermal");
  const temps = list(zones)
    .filter((n) => n.startsWith("thermal_zone"))
    .map((n) => readNumber(join(zones, n, "temp")))
    .filter((t): t is number => t !== undefined);
  if (temps.length === 0) return undefined;
  const hwmon = join(sys, "class", "hwmon");
  const pwm = list(hwmon)
    .map((n) => readNumber(join(hwmon, n, "pwm1")))
    .find((v) => v !== undefined);
  return {
    celsius: Math.round(Math.max(...temps) / 1000),
    fanPercent: pwm === undefined ? 0 : clamp(Math.round((pwm / 255) * 100), 0, 100),
  };
}

/** Connected when any network link except loopback is up (Wi-Fi on the device, wired in a VM). */
export function readNetwork(sys: string): WifiStatus {
  const dir = join(sys, "class", "net");
  const up = list(dir).some((n) => n !== "lo" && readText(join(dir, n, "operstate")) === "up");
  return { connected: up };
}

/** What the launcher shows when a reading is absent: mains power and a cool chip. */
const MAINS: BatteryStatus = { percent: 100, charging: true };
const COOL: ThermalStatus = { celsius: 0, fanPercent: 0 };

export interface LinuxPlatformOptions {
  /** The private data folder (`/data/forge` on the device). */
  readonly dataDir: string;
  /** Where sysfs is mounted; tests point this at a made-up tree. */
  readonly sysDir?: string;
  /**
   * A store that lives somewhere else than `dataDir`. In the OS image the kid's store is in the
   * kid user's folder, which the adult's session reaches through a group.
   */
  readonly stores?: Readonly<Partial<Record<StoreId, { dir: string; shared?: boolean }>>>;
  /**
   * Whether the device is online, when this process can't see for itself: in the OS image the
   * app has no network at all, and the AI service says.
   */
  readonly online?: () => boolean;
  /**
   * Where the microSD card shows up. With `mounts` (the image: `/proc/mounts`) it counts as in
   * only while something is mounted there; without it (a PC) the folder is enough.
   */
  readonly card?: { readonly dir: string; readonly mounts?: string };
}

/** The card's folder when a card is in. */
export function readCard(card: { dir: string; mounts?: string }): string | undefined {
  if (card.mounts === undefined) return existsSync(card.dir) ? card.dir : undefined;
  const mounted = readText(card.mounts)
    ?.split("\n")
    .some((line) => line.split(" ")[1] === card.dir);
  return mounted ? card.dir : undefined;
}

export interface LinuxPlatform extends Platform {
  /** The readings with stand-ins for the absent ones, and the launcher's warnings for them. */
  status(): DeviceStatus;
  /** Reads the hardware again and tells the listeners if anything changed. */
  poll(): void;
}

export function createLinuxPlatform(options: LinuxPlatformOptions): LinuxPlatform {
  const sys = options.sysDir ?? "/sys";
  const stores = new Map<StoreId, ReturnType<typeof fileStore>>();
  // Made on first use: a session behind the guard never asks, and then no file appears.
  let secret: Uint8Array | undefined;
  const network = (): WifiStatus =>
    options.online ? { connected: options.online() } : readNetwork(sys);
  const listeners = new Set<() => void>();

  const state = (): DeviceState => ({
    battery: readBattery(sys) ?? MAINS,
    thermal: readThermal(sys) ?? COOL,
    wifi: network(),
  });
  const status = (): DeviceStatus => {
    const s = state();
    return { ...s, notices: noticesFor(s) };
  };
  let last = JSON.stringify(state());

  return {
    store(id) {
      let store = stores.get(id);
      if (!store) {
        const place = options.stores?.[id];
        store = fileStore(place?.dir ?? options.dataDir, id, { shared: place?.shared === true });
        stores.set(id, store);
      }
      return store;
    },
    secret: async () => (secret ??= fileSecret(options.dataDir)),
    clock: { now: () => Date.now(), localDate: () => localDate() },
    // Only what the machine really has; the shell copes with a missing reading.
    ...(readBattery(sys) ? { battery: () => readBattery(sys) ?? MAINS } : {}),
    ...(readThermal(sys) ? { thermal: () => readThermal(sys) ?? COOL } : {}),
    wifi: network,
    ...(options.card ? { card: async () => readCard(options.card!) } : {}),
    onStatusChange(listener): Unsubscribe {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    status,
    poll() {
      const now = JSON.stringify(state());
      if (now === last) return;
      last = now;
      listeners.forEach((fn) => fn());
    },
  };
}
