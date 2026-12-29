/**
 * The recovery helper's system (session 22): the commands and files of the recovery partition's
 * Linux, behind `RecoverySystem`. OS image only. Every command is a fixed program with an argument
 * list, never a shell line, and nothing a request says becomes a path but a card file's name,
 * which is checked and opened without following links.
 */
import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileStore, localDate } from "@forge/platform/node";
import type { KeyValueStore } from "@forge/platform";
import {
  type BootEnv,
  MAX_BUNDLE_BYTES,
  type RecoveryRauc,
  type RecoverySystem,
  type SlotInfo,
} from "./core.ts";
import type { BundleView, ErasePath, RecoveryWhy } from "./protocol.ts";
import { parseScrubRules, scrubLine } from "./scrub.ts";

export const DATA_DEVICE = "/dev/disk/by-partlabel/data";
export const DATA_DIR = "/data";
export const GUARD_DIR = "/data/forge/guard";
export const BOOT_LOG_DIR = "/data/forge/boot-log";
export const RESET_NOTE = "/data/recovery/reset.json";
export const CARD_DIR = "/run/forge-card/sd";
export const STAGE_DIR = "/run/forge-recovery-helper";
const GRUBENV = "/boot/efi/EFI/BOOT/grubenv";
const SCRUB_RULES = "/usr/share/forge/scrub-log.sed";
/** Spots read back after a discard: the first and last MiB and this many between. */
const SAMPLES = 64;
const SAMPLE_BYTES = 64 * 1024;

/** Programs are found on this fixed path only, whatever the environment says. */
const PATH = "/usr/sbin:/usr/bin:/sbin:/bin";

const run = (program: string, args: readonly string[], timeout = 120_000) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    const options = { timeout, maxBuffer: 4 * 1024 * 1024, env: { PATH, LANG: "C" } };
    execFile(program, [...args], options, (error, stdout) => {
      const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
      resolve({ code, out: stdout });
    });
  });

const must = async (program: string, args: readonly string[], timeout?: number) => {
  const r = await run(program, args, timeout);
  if (r.code !== 0) throw new Error(`${program.split("/").pop()} failed (${r.code})`);
  return r.out;
};

const value = (text: string, key: string) =>
  new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1]?.trim() ?? "";

export async function readWhy(cmdline = "/proc/cmdline"): Promise<RecoveryWhy> {
  const m = /(?:^|\s)forge\.recovery=(\w+)/.exec(await readFile(cmdline, "utf8"));
  return m?.[1] === "reset" || m?.[1] === "buttons" ? m[1] : "failed";
}

/** The bootloader's variables, through RAUC's own tools for each bootloader. */
export async function bootEnv(systemConf = "/etc/rauc/system.conf"): Promise<BootEnv> {
  const uboot = value(await readFile(systemConf, "utf8"), "bootloader") === "uboot";
  return uboot
    ? {
        async get(name) {
          const r = await run("fw_printenv", ["-n", name]);
          return r.code === 0 ? r.out.trim() : undefined;
        },
        async set(name, v) {
          await must("fw_setenv", v === undefined ? [name] : [name, v]);
        },
      }
    : {
        async get(name) {
          const out = await must("grub-editenv", [GRUBENV, "list"]);
          const v = value(out, name);
          return v === "" ? undefined : v;
        },
        async set(name, v) {
          await must(
            "grub-editenv",
            v === undefined ? [GRUBENV, "unset", name] : [GRUBENV, "set", `${name}=${v}`],
          );
        },
      };
}

export const rauc: RecoveryRauc = {
  async info(bundle) {
    const out = JSON.parse(
      await must("rauc", ["info", "--output-format=json", bundle], 600_000),
    ) as Record<string, unknown>;
    if (typeof out.compatible !== "string" || typeof out.version !== "string")
      throw new Error("no usable manifest");
    return { compatible: out.compatible, version: out.version };
  },
  install: (bundle, progress) =>
    new Promise((resolve, reject) => {
      const child = spawn("rauc", ["install", bundle], {
        stdio: ["ignore", "pipe", "inherit"],
        env: { PATH, LANG: "C" },
      });
      let rest = "";
      child.stdout.on("data", (chunk: Buffer) => {
        const lines = (rest + chunk.toString()).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) {
          process.stdout.write(`${line}\n`);
          const percent = /^\s*(\d{1,3})%/.exec(line)?.[1];
          if (percent !== undefined) progress(Number(percent));
        }
      });
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error("rauc install failed")),
      );
    }),
  async slots() {
    const out = JSON.parse(
      await must("rauc", ["status", "--detailed", "--output-format=json"]),
    ) as { slots?: Record<string, Record<string, unknown>>[] };
    const found: SlotInfo[] = [];
    for (const entry of out.slots ?? []) {
      for (const [slot, info] of Object.entries(entry)) {
        const bootname = info.bootname;
        if (bootname !== "A" && bootname !== "B") continue;
        const status = info.slot_status as Record<string, Record<string, unknown>> | undefined;
        const version = status?.bundle?.version;
        const installs = status?.installed?.count;
        const at = status?.installed?.timestamp;
        found.push({
          slot,
          bootname,
          ...(typeof version === "string" ? { version } : {}),
          ...(typeof info.boot_status === "string" ? { status: info.boot_status } : {}),
          ...(typeof installs === "number" ? { installs } : {}),
          ...(typeof at === "string" ? { installedAt: at } : {}),
        });
      }
    }
    return found.sort((a, b) => a.bootname.localeCompare(b.bootname));
  },
  async markActive(slot) {
    await must("rauc", ["status", "mark-active", slot]);
  },
  async markGood(slot) {
    await must("rauc", ["status", "mark-good", slot]);
  },
};

async function deviceSize(device: string): Promise<number> {
  const out = await must("blockdev", ["--getsize64", device]).catch(async () => {
    // BusyBox may not have blockdev: the size is in sysfs, in 512-byte sectors
    const real = (await must("readlink", ["-f", device])).trim();
    return String(
      Number(await readFile(`/sys/class/block/${real.split("/").pop()}/size`, "utf8")) * 512,
    );
  });
  const size = Number(out.trim());
  if (!Number.isFinite(size) || size <= 0) throw new Error("no size");
  return size;
}

export function dataPartition(device = DATA_DEVICE, dir = DATA_DIR) {
  return {
    exists: () =>
      lstat(device).then(
        () => true,
        () => false,
      ),
    async mounted() {
      const mounts = await readFile("/proc/mounts", "utf8");
      return mounts.split("\n").some((line) => line.split(" ")[1] === dir);
    },
    fsck: async (how: "preen" | "yes") =>
      (await run("e2fsck", [how === "preen" ? "-p" : "-y", device], 600_000)).code,
    mount: async () =>
      (await run("mount", ["-t", "ext4", "-o", "noatime,nosuid,nodev", device, dir])).code === 0,
    async unmount() {
      await must("umount", [dir]);
    },
    discard: async () => (await run("blkdiscard", [device], 600_000)).code === 0,
    async readsZero() {
      const size = await deviceSize(device);
      const fd = await open(device, "r");
      try {
        const buf = Buffer.alloc(SAMPLE_BYTES);
        const spots = [0, Math.max(0, size - SAMPLE_BYTES)];
        for (let i = 1; i < SAMPLES; i++)
          spots.push(Math.floor(((size / SAMPLES) * i) / SAMPLE_BYTES) * SAMPLE_BYTES);
        for (const at of spots) {
          const { bytesRead } = await fd.read(buf, 0, buf.length, at);
          for (let i = 0; i < bytesRead; i++) if (buf[i] !== 0) return false;
        }
        return true;
      } finally {
        await fd.close();
      }
    },
    async zeroFill(progress: (percent: number) => void) {
      const size = await deviceSize(device);
      const fd = await open(device, "r+");
      try {
        const zeros = Buffer.alloc(4 * 1024 * 1024);
        let shown = -1;
        for (let at = 0; at < size; at += zeros.length) {
          await fd.write(zeros, 0, Math.min(zeros.length, size - at), at);
          const percent = Math.floor((at / size) * 100);
          if (percent !== shown) progress((shown = percent));
        }
        await fd.sync();
      } finally {
        await fd.close();
      }
    },
    async mkfs() {
      await must("mkfs.ext4", ["-F", "-q", "-L", "data", device], 600_000);
    },
  };
}

export async function cardBundles(dir = CARD_DIR): Promise<BundleView[] | null> {
  const mounts = await readFile("/proc/mounts", "utf8");
  if (!mounts.split("\n").some((line) => line.split(" ")[1] === dir)) return null;
  const out: BundleView[] = [];
  for (const name of (await readdir(dir).catch(() => [])).sort()) {
    if (!name.toLowerCase().endsWith(".raucb")) continue;
    const s = await lstat(join(dir, name)).catch(() => undefined);
    if (s?.isFile()) out.push({ name, size: s.size });
  }
  return out;
}

/** Copies a card file into root's own folder in memory, without following a link. */
export async function stageBundle(name: string, from = CARD_DIR, to = STAGE_DIR): Promise<string> {
  await mkdir(to, { recursive: true, mode: 0o700 });
  const target = join(to, "staged.raucb");
  await rm(target, { force: true });
  const source = await open(join(from, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const st = await source.stat();
    if (!st.isFile() || st.size <= 0 || st.size > MAX_BUNDLE_BYTES) throw new Error("not a bundle");
    const out = await open(target, "wx", 0o600);
    try {
      const chunk = Buffer.alloc(1024 * 1024);
      for (let at = 0; at < st.size;) {
        const { bytesRead } = await source.read(chunk, 0, Math.min(chunk.length, st.size - at), at);
        if (bytesRead === 0) throw new Error("short read");
        await out.write(chunk, 0, bytesRead);
        at += bytesRead;
      }
    } finally {
      await out.close();
    }
  } finally {
    await source.close();
  }
  return target;
}

export async function bootLogs(dir = BOOT_LOG_DIR): Promise<{ name: string; lines: string[] }[]> {
  const rules = parseScrubRules(await readFile(SCRUB_RULES, "utf8").catch(() => ""));
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(".log"));
  const out: { name: string; lines: string[] }[] = [];
  for (const name of names.sort().reverse().slice(0, 3)) {
    const text = await readFile(join(dir, name), "utf8").catch(() => "");
    out.push({
      name,
      lines: text
        .split("\n")
        .slice(0, 200)
        .map((l) => scrubLine(rules, l)),
    });
  }
  return out;
}

export async function linuxRecoverySystem(log: (line: string) => void): Promise<RecoverySystem> {
  const release = await readFile("/etc/forge-release", "utf8");
  const conf = await readFile("/etc/rauc/system.conf", "utf8");
  let store: KeyValueStore | undefined;
  return {
    why: await readWhy(),
    recoveryVersion: value(release, "VERSION"),
    compatible: value(conf, "compatible"),
    data: dataPartition(),
    // made only once the data partition is mounted (fileStore makes its folder)
    guardStore: () => (store ??= fileStore(GUARD_DIR, "policy")),
    env: await bootEnv(),
    rauc,
    clock: { now: () => Date.now(), localDate: () => localDate() },
    cardBundles: () => cardBundles(),
    stage: (name) => stageBundle(name),
    unstage: (path) => rm(path, { force: true }),
    // the recovery VMs have no battery; the device reads its own in Phase 1
    battery: () => undefined,
    logs: () => bootLogs(),
    async noteReset(erase: ErasePath) {
      await mkdir("/data/recovery", { recursive: true, mode: 0o700 });
      await writeFile(RESET_NOTE, `${JSON.stringify({ erase, at: new Date().toISOString() })}\n`, {
        mode: 0o600,
      });
    },
    async reboot() {
      await must("systemctl", ["--no-block", "reboot"]);
    },
    log,
  };
}
