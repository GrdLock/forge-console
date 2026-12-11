/**
 * Where RetroArch and its files are, from the environment the app was started with. On a PC
 * that is the same set of variables as the simulator. In the OS image the app is one of the two
 * walled sessions, and there RetroArch always runs in its sandbox: that does not hang on a
 * variable being set.
 */
import { dirname, join } from "node:path";
import type { RetroOptions } from "@forge/emulator";

type Env = Readonly<Record<string, string | undefined>>;

/** Graphics switches that are passed on to RetroArch inside its sandbox. Nothing else is. */
const PASSED_ON = ["LIBGL_ALWAYS_SOFTWARE", "MESA_LOADER_DRIVER_OVERRIDE", "GALLIUM_DRIVER"];

export function retroOptionsFromEnv(
  env: Env,
  options: { dataDir: string; walled: boolean },
): RetroOptions {
  const { dataDir, walled } = options;
  const executable = env.FORGE_RETROARCH || (walled ? "/usr/bin/retroarch" : undefined);
  const passed = Object.fromEntries(
    PASSED_ON.flatMap((name) => (env[name] ? [[name, env[name]]] : [])),
  );
  return {
    executable,
    romsDir: env.FORGE_ROMS ?? join(dataDir, "roms"),
    biosDir: env.FORGE_BIOS ?? join(dataDir, "bios"),
    coresDir:
      env.FORGE_RETRO_CORES ??
      (walled
        ? "/usr/lib/libretro"
        : executable
          ? join(dirname(executable), "cores")
          : join(dataDir, "cores")),
    dataDir: join(dataDir, "retro"),
    sandbox: walled
      ? {
          bwrap: env.FORGE_BWRAP || "/usr/bin/bwrap",
          // Without a compositor to show it on there is nothing to run; a folder that can't
          // exist makes the sandbox fail to start instead of starting without a screen.
          runtimeDir: env.XDG_RUNTIME_DIR || "/nonexistent",
          waylandDisplay: env.WAYLAND_DISPLAY || "wayland-0",
          env: passed,
        }
      : undefined,
  };
}
