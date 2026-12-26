import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLinuxPlatform,
  readBattery,
  readCard,
  readNetwork,
  readThermal,
} from "./linux-platform.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A made-up /sys: each key is a file path, each value its contents. */
function sysfs(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "forge-sys-"));
  dirs.push(root);
  for (const [path, text] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${text}\n`);
  }
  return root;
}
const dataDir = () => {
  const d = mkdtempSync(join(tmpdir(), "forge-data-"));
  dirs.push(d);
  return join(d, "forge");
};

const HANDHELD = {
  "class/power_supply/ac/type": "Mains",
  "class/power_supply/battery/type": "Battery",
  "class/power_supply/battery/capacity": "42",
  "class/power_supply/battery/status": "Discharging",
  "class/thermal/thermal_zone0/temp": "51000",
  "class/thermal/thermal_zone1/temp": "63500",
  "class/thermal/cooling_device0/type": "pwm-fan",
  "class/hwmon/hwmon0/name": "soc",
  "class/hwmon/hwmon1/pwm1": "128",
  "class/net/lo/operstate": "unknown",
  "class/net/wlan0/operstate": "up",
};

describe("readings from /sys", () => {
  it("reads the battery, the hottest zone, the fan and the network", () => {
    const sys = sysfs(HANDHELD);
    expect(readBattery(sys)).toEqual({ percent: 42, charging: false });
    expect(readThermal(sys)).toEqual({ celsius: 64, fanPercent: 50 });
    expect(readNetwork(sys)).toEqual({ connected: true });
  });

  it("counts a full or idle battery on the charger as charging", () => {
    for (const status of ["Charging", "Full", "Not charging"]) {
      const sys = sysfs({ ...HANDHELD, "class/power_supply/battery/status": status });
      expect(readBattery(sys)?.charging).toBe(true);
    }
  });

  it("has no battery or heat reading on a machine without them, and is offline with no link", () => {
    const sys = sysfs({ "class/net/lo/operstate": "unknown", "class/net/eth0/operstate": "down" });
    expect(readBattery(sys)).toBeUndefined();
    expect(readThermal(sys)).toBeUndefined();
    expect(readNetwork(sys)).toEqual({ connected: false });
    expect(readNetwork(join(sys, "missing"))).toEqual({ connected: false });
  });

  it("ignores damaged readings instead of passing them on", () => {
    const sys = sysfs({
      "class/power_supply/battery/type": "Battery",
      "class/power_supply/battery/capacity": "lots",
      "class/thermal/thermal_zone0/temp": "",
    });
    expect(readBattery(sys)).toBeUndefined();
    expect(readThermal(sys)).toBeUndefined();
  });

  it("keeps odd numbers in range", () => {
    const sys = sysfs({
      "class/power_supply/b/type": "Battery",
      "class/power_supply/b/capacity": "104",
      "class/thermal/thermal_zone0/temp": "40000",
      "class/hwmon/hwmon0/pwm1": "999",
    });
    expect(readBattery(sys)?.percent).toBe(100);
    expect(readThermal(sys)?.fanPercent).toBe(100);
  });
});

describe("linux platform", () => {
  it("offers only the readings the machine has, and shows mains power for the rest", () => {
    const vm = createLinuxPlatform({
      dataDir: dataDir(),
      sysDir: sysfs({ "class/net/eth0/operstate": "up" }),
    });
    expect(vm.battery).toBeUndefined();
    expect(vm.thermal).toBeUndefined();
    expect(vm.wifi?.()).toEqual({ connected: true });
    expect(vm.status()).toEqual({
      battery: { percent: 100, charging: true },
      thermal: { celsius: 0, fanPercent: 0 },
      wifi: { connected: true },
      notices: [],
    });

    const handheld = createLinuxPlatform({ dataDir: dataDir(), sysDir: sysfs(HANDHELD) });
    expect(handheld.battery?.()).toEqual({ percent: 42, charging: false });
    expect(handheld.thermal?.()).toEqual({ celsius: 64, fanPercent: 50 });
  });

  it("warns about a low battery, heat and no network", () => {
    const p = createLinuxPlatform({
      dataDir: dataDir(),
      sysDir: sysfs({
        ...HANDHELD,
        "class/power_supply/battery/capacity": "4",
        "class/thermal/thermal_zone1/temp": "91000",
        "class/net/wlan0/operstate": "down",
      }),
    });
    expect(p.status().notices.map((n) => n.id)).toEqual(["battery-critical", "hot", "offline"]);
  });

  it("tells listeners only when a reading changed", () => {
    const sys = sysfs(HANDHELD);
    const p = createLinuxPlatform({ dataDir: dataDir(), sysDir: sys });
    const changed = vi.fn();
    const stop = p.onStatusChange?.(changed);
    p.poll();
    expect(changed).not.toHaveBeenCalled();
    writeFileSync(join(sys, "class/power_supply/battery/capacity"), "41\n");
    p.poll();
    p.poll();
    expect(changed).toHaveBeenCalledTimes(1);
    stop?.();
    writeFileSync(join(sys, "class/power_supply/battery/capacity"), "40\n");
    p.poll();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("puts a store where it is told to, and makes no secret file until one is asked for", async () => {
    const dir = dataDir();
    const kidDir = join(dataDir(), "kid");
    const p = createLinuxPlatform({
      dataDir: dir,
      sysDir: sysfs({}),
      stores: { kid: { dir: kidDir, shared: true } },
    });
    await p.store("kid").set("games/k", "{}");
    await p.store("adult").set("games/a", "{}");
    expect(existsSync(join(kidDir, "kid.json"))).toBe(true);
    expect(existsSync(join(dir, "kid.json"))).toBe(false);
    expect(existsSync(join(dir, "adult.json"))).toBe(true);
    expect(existsSync(join(dir, "secret.hex"))).toBe(false);
    await p.secret();
    expect(existsSync(join(dir, "secret.hex"))).toBe(true);
  });

  it("takes online or offline from whoever can see the network, when it can't itself", () => {
    let online = false;
    // The session's own view: only loopback, as inside a private network namespace.
    const sys = sysfs({ "class/net/lo/operstate": "unknown" });
    const p = createLinuxPlatform({ dataDir: dataDir(), sysDir: sys, online: () => online });
    expect(p.wifi?.()).toEqual({ connected: false });
    expect(p.status().notices.map((n) => n.id)).toEqual(["offline"]);
    const changed = vi.fn();
    p.onStatusChange?.(changed);
    online = true;
    p.poll();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(p.status().wifi).toEqual({ connected: true });
  });

  it("keeps each profile's data and one secret in the data folder across restarts", async () => {
    const dir = dataDir();
    const sysDir = sysfs({});
    const first = createLinuxPlatform({ dataDir: dir, sysDir });
    await first.store("kid").set("games/a", "1");
    await first.store("system").set("mode", "kid");
    const second = createLinuxPlatform({ dataDir: dir, sysDir });
    expect(await second.store("kid").get("games/a")).toBe("1");
    expect(await second.store("adult").get("games/a")).toBeUndefined();
    expect(await second.store("system").get("mode")).toBe("kid");
    expect(await second.secret()).toEqual(await first.secret());
    expect(await second.secret()).toHaveLength(32);
  });
});

describe("the microSD card (session 20)", () => {
  it("counts as in only while something is mounted on its folder", () => {
    const root = sysfs({
      mounts: "/dev/vda / ext4 ro 0 0\n/dev/sda1 /run/forge-card/sd vfat ro,noexec 0 0",
      none: "/dev/vda / ext4 ro 0 0",
    });
    const dir = "/run/forge-card/sd";
    expect(readCard({ dir, mounts: join(root, "mounts") })).toBe(dir);
    expect(readCard({ dir, mounts: join(root, "none") })).toBeUndefined();
    expect(readCard({ dir, mounts: join(root, "gone") })).toBeUndefined();
  });

  it("is a plain folder on a PC", () => {
    const root = sysfs({});
    expect(readCard({ dir: root })).toBe(root);
    expect(readCard({ dir: join(root, "no") })).toBeUndefined();
  });
});
