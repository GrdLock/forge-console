/**
 * Starts RetroArch for one ROM. It writes the mode's config, then runs
 * `retroarch -L <core> --config <cfg> <rom>` as a plain argument list (never through a shell),
 * so a file name can't turn into a command. RetroArch is a native process: it is outside the
 * Electron sandbox, and the OS has to wall it in on the device (session 9).
 */
import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { AUTOCONFIG_FILE, deviceAutoconfig } from "./autoconfig.ts";
import { autoconfigDir, modeDirs, retroConfig } from "./config.ts";
import { coreExtension, systemById } from "./systems.ts";
import {
  type LaunchOptions,
  type RetroExit,
  RetroError,
  type RetroMode,
  type RetroRunner,
  type RomEntry,
  type RunningRetro,
} from "./types.ts";

/** The part of a child process the runner uses (tests pass a fake). */
export interface ChildLike {
  once(event: "exit", listener: (code: number | null, signal: string | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(): boolean;
}

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: { readonly shell: false; readonly stdio: "ignore"; readonly windowsHide: false },
) => ChildLike;

export interface RetroRunnerOptions {
  /** Path to RetroArch. Default: `retroarch` on the PATH. */
  readonly executable?: string | undefined;
  readonly coresDir: string;
  readonly biosDir: string;
  /** Forge's RetroArch data: a folder per mode (config, saves, states) and the autoconfig. */
  readonly dataDir: string;
  readonly spawn?: SpawnFn;
  readonly exists?: (path: string) => boolean;
  readonly platform?: string;
  readonly pathEnv?: string | undefined;
}

/** `retroarch` on a PATH-style list, or undefined. */
export function findOnPath(
  name: string,
  pathEnv: string,
  exists: (p: string) => boolean,
  platform: string,
): string | undefined {
  const names = platform === "win32" ? [`${name}.exe`, name] : [name];
  for (const dir of pathEnv.split(delimiter).filter(Boolean))
    for (const n of names) if (exists(join(dir, n))) return join(dir, n);
  return undefined;
}

export function createRetroRunner(options: RetroRunnerOptions): RetroRunner {
  const exists = options.exists ?? existsSync;
  const platform = options.platform ?? process.platform;
  const spawn: SpawnFn = options.spawn ?? ((cmd, args, opts) => nodeSpawn(cmd, [...args], opts));
  const ext = coreExtension(platform);

  const executable = (): string | undefined => {
    if (options.executable) return exists(options.executable) ? options.executable : undefined;
    return findOnPath("retroarch", options.pathEnv ?? process.env.PATH ?? "", exists, platform);
  };
  const corePath = (system: string): string | undefined => {
    const info = systemById(system);
    return info ? join(options.coresDir, `${info.core}${ext}`) : undefined;
  };

  return {
    installed: () => executable() !== undefined,
    isPlayable(system) {
      const core = corePath(system);
      return executable() !== undefined && core !== undefined && exists(core);
    },
    async launch(rom: RomEntry, mode: RetroMode, launch: LaunchOptions): Promise<RunningRetro> {
      const exe = executable();
      if (!exe) throw new RetroError("no-retroarch", "RetroArch isn't installed.");
      const core = corePath(rom.system);
      if (!core) throw new RetroError("unknown-system", "That kind of game isn't supported.");
      if (!exists(core))
        throw new RetroError("no-core", `The ${rom.systemName} player isn't installed.`);

      const dirs = { cores: options.coresDir, bios: options.biosDir, data: options.dataDir };
      const d = modeDirs(options.dataDir, mode);
      await Promise.all(
        [d.saves, d.states, d.screenshots, autoconfigDir(options.dataDir)].map((p) =>
          mkdir(p, { recursive: true }),
        ),
      );
      await writeFile(d.config, retroConfig({ mode, fullscreen: launch.fullscreen, dirs }));
      await writeFile(join(autoconfigDir(options.dataDir), AUTOCONFIG_FILE), deviceAutoconfig());

      const child = spawn(exe, ["-L", core, "--config", d.config, rom.path], {
        shell: false,
        stdio: "ignore",
        windowsHide: false,
      });
      let stopped = false;
      const done = new Promise<RetroExit>((resolve) => {
        child.once("exit", (code) => resolve(stopped || code === 0 ? "quit" : "crashed"));
        child.once("error", () => resolve("crashed"));
      });
      return {
        done,
        stop() {
          stopped = true;
          try {
            child.kill();
          } catch {
            // Already gone.
          }
        },
      };
    },
  };
}
