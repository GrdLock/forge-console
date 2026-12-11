/**
 * RetroArch integration: the ROM catalog, controller mapping, the per-mode RetroArch config and
 * the launcher. The approved-games list itself lives in the shell (adult-owned, `approved/roms`);
 * this module only finds ROMs and runs them. See docs/android-and-emulation.md.
 */
export const MODULE_NAME = "@forge/emulator";

import { createRomCatalog } from "./scan.ts";
import { type RetroRunnerOptions, createRetroRunner } from "./runner.ts";
import type { RomCatalog, RetroRunner } from "./types.ts";

export * from "./autoconfig.ts";
export * from "./config.ts";
export * from "./controls.ts";
export { MAX_DEPTH, MAX_ID_LENGTH, MAX_ROMS, createRomCatalog, titleFromFile } from "./scan.ts";
export { type ChildLike, type SpawnFn, createRetroRunner, findOnPath } from "./runner.ts";
export type { RetroRunnerOptions } from "./runner.ts";
export { type SandboxOptions, type SandboxPlay, sandboxArgs } from "./sandbox.ts";
export { SYSTEMS, type SystemInfo, coreExtension, systemByFolder, systemById } from "./systems.ts";
export * from "./types.ts";

export interface RetroOptions extends RetroRunnerOptions {
  readonly romsDir: string;
}

/** The catalog and the runner, wired so a ROM is "playable" only when its core is installed. */
export function createRetro(options: RetroOptions): { catalog: RomCatalog; runner: RetroRunner } {
  const runner = createRetroRunner(options);
  const catalog = createRomCatalog({
    romsDir: options.romsDir,
    isPlayable: (system) => runner.isPlayable(system),
  });
  return { catalog, runner };
}
