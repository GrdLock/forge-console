/** What the running system says about itself, and RAUC as a program. OS image only. */
import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import type { Rauc } from "./update-install.ts";

export const UPDATE_DIR = "/data/forge/update";
/** Where the adult's session puts a download (`<store>/updates/bundle.raucb`). */
export const ADULT_BUNDLE = "/data/forge/adult/store/updates/bundle.raucb";
const RAUC = "/usr/bin/rauc";

const value = (text: string, key: string) =>
  new RegExp(`^${key}=(.*)$`, "m").exec(text)?.[1]?.trim() ?? "";

export const releaseVersion = async (file = "/etc/forge-release") =>
  value(await readFile(file, "utf8"), "VERSION");

export const systemCompatible = async (file = "/etc/rauc/system.conf") =>
  value(await readFile(file, "utf8"), "compatible");

export const bootId = async () =>
  (await readFile("/proc/sys/kernel/random/boot_id", "utf8")).trim();

const run = (args: readonly string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile(RAUC, [...args], { maxBuffer: 1024 * 1024 }, (error, stdout) =>
      error ? reject(new Error(`rauc ${args[0]} failed`)) : resolve(stdout),
    );
  });

export const rauc: Rauc = {
  async info(bundle) {
    const out = JSON.parse(await run(["info", "--output-format=json", bundle])) as Record<
      string,
      unknown
    >;
    const { compatible, version, description } = out;
    if (typeof compatible !== "string" || typeof version !== "string")
      throw new Error("no usable manifest");
    return {
      compatible,
      version,
      ...(typeof description === "string" ? { description } : {}),
    };
  },
  install: (bundle, progress) =>
    new Promise((resolve, reject) => {
      // RAUC's own lines, "  40% Copying image…", go to the journal and the progress
      const child = spawn(RAUC, ["install", bundle], { stdio: ["ignore", "pipe", "inherit"] });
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
  async activate() {
    await run(["status", "mark-active", "other"]);
  },
};
