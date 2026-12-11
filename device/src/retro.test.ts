import { describe, expect, it } from "vitest";
import { retroOptionsFromEnv } from "./retro.ts";

describe("RetroArch's place on the device", () => {
  it("is always sandboxed in a walled session, whatever the environment says", () => {
    for (const env of [{}, { FORGE_BWRAP: "" }, { FORGE_RETROARCH: "/opt/ra/retroarch" }]) {
      const o = retroOptionsFromEnv(env, { dataDir: "/data/forge/kid", walled: true });
      expect(o.sandbox?.bwrap).toBe("/usr/bin/bwrap");
    }
    const o = retroOptionsFromEnv(
      {
        XDG_RUNTIME_DIR: "/run/forge-kid",
        WAYLAND_DISPLAY: "wayland-1",
        FORGE_ROMS: "/data/forge/kid-roms",
      },
      { dataDir: "/data/forge/kid", walled: true },
    );
    expect(o).toMatchObject({
      executable: "/usr/bin/retroarch",
      coresDir: "/usr/lib/libretro",
      romsDir: "/data/forge/kid-roms",
      sandbox: { runtimeDir: "/run/forge-kid", waylandDisplay: "wayland-1", env: {} },
    });
  });

  it("can't start a game without a screen to show it on", () => {
    const o = retroOptionsFromEnv({}, { dataDir: "/data/forge/kid", walled: true });
    expect(o.sandbox?.runtimeDir).toBe("/nonexistent");
  });

  it("passes on only the graphics switches", () => {
    const o = retroOptionsFromEnv(
      {
        LIBGL_ALWAYS_SOFTWARE: "1",
        LD_PRELOAD: "/tmp/x.so",
        HOME: "/root",
        FORGE_GUARD_SOCKET: "/s",
      },
      { dataDir: "/d", walled: true },
    );
    expect(o.sandbox?.env).toEqual({ LIBGL_ALWAYS_SOFTWARE: "1" });
  });

  it("on a PC uses the simulator's variables and no sandbox", () => {
    const o = retroOptionsFromEnv({}, { dataDir: "/home/me/.forge/device", walled: false });
    expect(o.sandbox).toBeUndefined();
    expect(o.executable).toBeUndefined();
    const set = retroOptionsFromEnv(
      { FORGE_RETROARCH: "/opt/ra/retroarch", FORGE_ROMS: "/roms", FORGE_BIOS: "/bios" },
      { dataDir: "/d", walled: false },
    );
    expect(set.executable).toBe("/opt/ra/retroarch");
    expect(set.romsDir).toBe("/roms");
    expect(set.biosDir).toBe("/bios");
    expect(set.coresDir.replaceAll("\\", "/")).toBe("/opt/ra/cores");
  });
});
