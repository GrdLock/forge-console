/**
 * Reading the PC (session 19): graphics cards and their memory, RAM, the processor and disk space.
 * Windows first. Commands run through `run`, so every parser is tested on fixtures. Windows'
 * `Win32_VideoController.AdapterRAM` is never used: it is a 32-bit field and says 4 GB for a
 * 10 GB card.
 */
import { execFile } from "node:child_process";
import { statfs } from "node:fs/promises";
import os from "node:os";

export const GB = 1024 ** 3;

export interface Gpu {
  readonly name: string;
  readonly vendor: "nvidia" | "amd" | "intel" | "apple" | "other";
  readonly memory: number;
  /** Memory in use now, when the driver can say (NVIDIA). */
  readonly used?: number;
  /** Shares the computer's RAM (Apple silicon, most built-in graphics). */
  readonly unified?: boolean;
  readonly source: "nvidia-smi" | "registry" | "system";
}

export interface Drive {
  readonly path: string;
  readonly free: number;
  readonly total: number;
}

export interface Specs {
  readonly gpus: readonly Gpu[];
  readonly ram: number;
  readonly ramFree: number;
  readonly cpu: { readonly name: string; readonly cores: number; readonly threads: number };
  readonly drives: readonly Drive[];
  /** The drive the models live on. */
  readonly modelsDrive?: Drive;
  readonly platform: NodeJS.Platform;
}

export type Run = (file: string, args: readonly string[]) => Promise<string>;

export const runCommand: Run = (file, args) =>
  new Promise((resolve) => {
    execFile(file, [...args], { timeout: 8000, windowsHide: true, maxBuffer: 1 << 20 }, (e, out) =>
      resolve(e ? "" : String(out)),
    );
  });

const vendorOf = (name: string): Gpu["vendor"] =>
  /nvidia|geforce|rtx|quadro/i.test(name)
    ? "nvidia"
    : /amd|radeon/i.test(name)
      ? "amd"
      : /intel|arc/i.test(name)
        ? "intel"
        : /apple/i.test(name)
          ? "apple"
          : "other";

/** `nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv,noheader,nounits` (MiB). */
export function parseNvidiaSmi(out: string): Gpu[] {
  const gpus: Gpu[] = [];
  for (const line of out.split(/\r?\n/)) {
    const [name, total, used] = line.split(",").map((s) => s.trim());
    const t = Number(total);
    if (!name || !Number.isFinite(t) || t <= 0) continue;
    const u = Number(used);
    gpus.push({
      name,
      vendor: "nvidia",
      memory: t * 1024 * 1024,
      ...(Number.isFinite(u) ? { used: u * 1024 * 1024 } : {}),
      source: "nvidia-smi",
    });
  }
  return gpus;
}

/**
 * `reg query <display class> /s /v HardwareInformation.qwMemorySize` and the same for
 * `DriverDesc`: the card's real memory, for AMD and Intel (and NVIDIA without nvidia-smi).
 */
export function parseRegistry(memoryOut: string, namesOut: string): Gpu[] {
  const byKey = (out: string, value: string) => {
    const map = new Map<string, string>();
    let key = "";
    for (const line of out.split(/\r?\n/)) {
      if (/^HKEY_/i.test(line.trim())) key = line.trim();
      const m = line.match(new RegExp(`^\\s+${value.replace(/\./g, "\\.")}\\s+REG_\\w+\\s+(.+)$`));
      if (m && key) map.set(key, m[1]!.trim());
    }
    return map;
  };
  const mem = byKey(memoryOut, "HardwareInformation.qwMemorySize");
  const names = byKey(namesOut, "DriverDesc");
  const gpus: Gpu[] = [];
  for (const [key, raw] of mem) {
    const bytes = raw.startsWith("0x") ? Number(BigInt(raw)) : Number(raw);
    const name = names.get(key) ?? "Graphics card";
    if (!Number.isFinite(bytes) || bytes <= 0) continue;
    gpus.push({ name, vendor: vendorOf(name), memory: bytes, source: "registry" });
  }
  return gpus;
}

const DISPLAY_CLASS =
  "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}";

/** `Win32_Processor` cores (PowerShell prints a number per socket). */
export const parseCores = (out: string): number =>
  out
    .split(/\r?\n/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)
    .reduce((a, b) => a + b, 0);

export interface ReadOptions {
  readonly run?: Run;
  readonly platform?: NodeJS.Platform;
  readonly modelsFolder?: string;
  readonly drives?: readonly string[];
  readonly memory?: { readonly total: number; readonly free: number };
  readonly cpus?: readonly { readonly model: string }[];
  readonly statDrive?: (path: string) => Promise<Drive | null>;
}

const statDriveDefault = async (path: string): Promise<Drive | null> => {
  try {
    const s = await statfs(path);
    return { path, free: s.bavail * s.bsize, total: s.blocks * s.bsize };
  } catch {
    return null;
  }
};

/** Reads this PC. Never throws: what can't be read is left out. */
export async function readSpecs(options: ReadOptions = {}): Promise<Specs> {
  const run = options.run ?? runCommand;
  const platform = options.platform ?? process.platform;
  const cpus = options.cpus ?? os.cpus();
  const memory = options.memory ?? { total: os.totalmem(), free: os.freemem() };
  const stat = options.statDrive ?? statDriveDefault;

  let gpus = parseNvidiaSmi(
    await run("nvidia-smi", [
      "--query-gpu=name,memory.total,memory.used",
      "--format=csv,noheader,nounits",
    ]),
  );
  let cores = 0;
  if (platform === "win32") {
    const reg = parseRegistry(
      await run("reg", ["query", DISPLAY_CLASS, "/s", "/v", "HardwareInformation.qwMemorySize"]),
      await run("reg", ["query", DISPLAY_CLASS, "/s", "/v", "DriverDesc"]),
    );
    // nvidia-smi knows NVIDIA cards best; the registry adds the others
    gpus = [...gpus, ...reg.filter((g) => g.vendor !== "nvidia" || gpus.length === 0)];
    cores = parseCores(
      await run("powershell", [
        "-NoProfile",
        "-Command",
        "(Get-CimInstance Win32_Processor).NumberOfCores",
      ]),
    );
  } else if (platform === "darwin" && /apple/i.test(cpus[0]?.model ?? "")) {
    // Apple silicon: the GPU shares the RAM
    gpus = [
      {
        name: cpus[0]!.model,
        vendor: "apple",
        memory: memory.total,
        unified: true,
        source: "system",
      },
    ];
  }

  const drivePaths =
    options.drives ?? (platform === "win32" ? "CDEFGHIJ".split("").map((d) => `${d}:\\`) : ["/"]);
  const drives = (await Promise.all(drivePaths.map(stat))).filter(
    (d): d is Drive => d !== null && d.total > 0,
  );
  const modelsDrive = options.modelsFolder ? await stat(options.modelsFolder) : null;
  return {
    gpus,
    ram: memory.total,
    ramFree: memory.free,
    cpu: {
      name: (cpus[0]?.model ?? "Processor").trim(),
      cores: cores || Math.max(1, Math.round(cpus.length / 2)),
      threads: cpus.length,
    },
    drives,
    ...(modelsDrive ? { modelsDrive } : {}),
    platform,
  };
}
