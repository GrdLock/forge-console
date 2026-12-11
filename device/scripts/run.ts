/**
 * `pnpm device`: builds the device app and runs it in a window on this PC, to check the packaged
 * app without building an OS image. Data lands in .forge/device/. Extra arguments go to Electron.
 */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const device = resolve(import.meta.dirname, "..");
const root = resolve(device, "..");

const built = spawnSync(process.execPath, [join(device, "scripts", "build.ts")], {
  stdio: "inherit",
});
if (built.status !== 0) process.exit(built.status ?? 1);

const electron = createRequire(join(device, "package.json"))("electron") as string;
// pnpm passes a "--" separator through; Electron would stop reading switches at it.
const extra = process.argv.slice(2).filter((a) => a !== "--");
const child = spawn(electron, [join(device, "dist", "app"), ...extra], {
  stdio: "inherit",
  env: {
    FORGE_DATA: join(root, ".forge", "device"),
    FORGE_WINDOWED: "1",
    // The same ROM folder as the simulator.
    FORGE_ROMS: join(root, "emulator", "roms"),
    FORGE_BIOS: join(root, "emulator", "bios"),
    ...process.env,
  },
});
child.on("exit", (code) => process.exit(code ?? 0));
