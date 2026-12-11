import { describe, expect, it } from "vitest";
import { type SpawnFn, createRetroRunner } from "./runner.ts";
import { type SandboxPlay, sandboxArgs } from "./sandbox.ts";
import { type RetroMode, type RomEntry, RetroError } from "./types.ts";

const OPTIONS = {
  bwrap: "/usr/bin/bwrap",
  runtimeDir: "/run/forge-kid",
  waylandDisplay: "wayland-0",
};
const DATA = "/data/forge/retro";

const play = (mode: RetroMode, rom = "/data/forge/kid-roms/nes/Fun Game.nes"): SandboxPlay => ({
  mode,
  rom,
  coresDir: "/usr/lib/libretro",
  biosDir: "/data/forge/bios",
  modeDir: `${DATA}/${mode}`,
  autoconfigDir: `${DATA}/autoconfig`,
});

/** Every `--flag source target` (or `--flag target`) in the list, by flag. */
function binds(args: readonly string[]) {
  const two = ["--bind", "--ro-bind", "--ro-bind-try", "--dev-bind", "--dev-bind-try"];
  const one = ["--tmpfs", "--dir", "--proc", "--dev", "--chdir"];
  const out: { flag: string; source?: string; target: string }[] = [];
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]!;
    if (two.includes(flag)) {
      out.push({ flag, source: args[i + 1]!, target: args[i + 2]! });
      i += 2;
    } else if (one.includes(flag)) {
      out.push({ flag, target: args[i + 1]! });
      i += 1;
    }
  }
  return out;
}

describe("the RetroArch sandbox", () => {
  it("never has a network, in either mode", () => {
    for (const mode of ["kid", "adult"] as const) {
      const args = sandboxArgs(OPTIONS, play(mode));
      expect(args).toContain("--unshare-all");
      expect(args.join(" ")).not.toMatch(/--share-net|--unshare-user-try/);
    }
  });

  it("gives a kid's game exactly one game file", () => {
    const args = sandboxArgs(OPTIONS, play("kid"));
    const fromData = binds(args).filter((b) => b.source?.startsWith("/data/"));
    expect(fromData).toEqual([
      { flag: "--ro-bind-try", source: "/data/forge/bios", target: "/data/forge/bios" },
      { flag: "--ro-bind", source: `${DATA}/autoconfig`, target: `${DATA}/autoconfig` },
      {
        flag: "--ro-bind",
        source: "/data/forge/kid-roms/nes/Fun Game.nes",
        target: "/data/forge/kid-roms/nes/Fun Game.nes",
      },
      { flag: "--bind", source: `${DATA}/kid`, target: `${DATA}/kid` },
    ]);
    // Not the folder of games, not the data partition, not the adult's side of anything.
    expect(args).not.toContain("/data/forge/kid-roms/nes");
    expect(args).not.toContain("/data/forge/kid-roms");
    expect(args).not.toContain("/data");
    expect(args.join("\n")).not.toContain("adult");
  });

  it("gives an adult's game its folder (multi-file games) and still not the kid's saves", () => {
    const args = sandboxArgs(OPTIONS, play("adult", "/data/forge/roms/psx/Game/Game.cue"));
    expect(args).toContain("/data/forge/roms/psx/Game");
    expect(binds(args).find((b) => b.source === "/data/forge/roms/psx/Game")?.flag).toBe(
      "--ro-bind",
    );
    expect(args).not.toContain(`${DATA}/kid`);
    expect(args.join("\n")).not.toContain("/kid/");
  });

  it("can write only to the mode's own folder", () => {
    for (const mode of ["kid", "adult"] as const) {
      const writable = binds(sandboxArgs(OPTIONS, play(mode))).filter(
        (b) => b.flag === "--bind" || b.flag === "--tmpfs" || b.flag.startsWith("--dev-bind"),
      );
      expect(writable).toEqual([
        { flag: "--dev-bind-try", source: "/dev/dri", target: "/dev/dri" },
        { flag: "--dev-bind-try", source: "/dev/input", target: "/dev/input" },
        { flag: "--dev-bind-try", source: "/dev/snd", target: "/dev/snd" },
        { flag: "--tmpfs", target: "/tmp" },
        { flag: "--bind", source: `${DATA}/${mode}`, target: `${DATA}/${mode}` },
      ]);
    }
  });

  it("never binds the whole system, the home folders or the whole runtime folder", () => {
    const all = binds(sandboxArgs(OPTIONS, play("kid")));
    for (const b of all) {
      expect(b.source ?? b.target).not.toBe("/");
      expect(["/data", "/data/forge", "/home", "/root", "/run", "/etc", "/var"]).not.toContain(
        b.source,
      );
    }
    // The compositor's socket is bound; the folder it lives in is an empty one made for it.
    expect(all).toContainEqual({ flag: "--dir", target: "/run/forge-kid" });
    expect(all).toContainEqual({
      flag: "--ro-bind",
      source: "/run/forge-kid/wayland-0",
      target: "/run/forge-kid/wayland-0",
    });
    expect(all.some((b) => b.source === "/run/forge-kid")).toBe(false);
  });

  it("passes on no environment but what it sets itself", () => {
    const args = sandboxArgs(
      { ...OPTIONS, env: { LIBGL_ALWAYS_SOFTWARE: "1", HOME: "/root", PATH: "/tmp" } },
      play("kid"),
    );
    expect(args).toContain("--clearenv");
    const env = new Map<string, string>();
    args.forEach((a, i) => a === "--setenv" && env.set(args[i + 1]!, args[i + 2]!));
    expect(Object.fromEntries(env)).toEqual({
      LIBGL_ALWAYS_SOFTWARE: "1",
      HOME: `${DATA}/kid`,
      PATH: "/usr/bin:/bin",
      XDG_RUNTIME_DIR: "/run/forge-kid",
      WAYLAND_DISPLAY: "wayland-0",
    });
  });

  it("ends with the separator, so a game's file name can never be read as an option", () => {
    const args = sandboxArgs(OPTIONS, play("kid", "/data/forge/kid-roms/nes/--share-net.nes"));
    expect(args.at(-1)).toBe("--");
    expect(args.indexOf("--")).toBe(args.length - 1);
  });
});

describe("the runner with a sandbox", () => {
  const rom: RomEntry = {
    id: "nes/Game.nes",
    title: "Game",
    system: "nes",
    systemName: "NES",
    path: "/roms/nes/Game.nes",
    playable: true,
  };
  const CORE = "/cores/fceumm_libretro.so";

  function setup(present: string[]) {
    const calls: { command: string; args: readonly string[] }[] = [];
    const spawn: SpawnFn = (command, args) => {
      calls.push({ command, args });
      return { once: () => undefined, kill: () => true };
    };
    const runner = createRetroRunner({
      executable: "/usr/bin/retroarch",
      coresDir: "/cores",
      biosDir: "/bios",
      dataDir: "/tmp/forge-sandbox-test",
      platform: "linux",
      sandbox: OPTIONS,
      exists: (p) => present.includes(p.replaceAll("\\", "/")),
      spawn,
    });
    return { runner, calls };
  }

  it("starts RetroArch through bwrap, after the wall's arguments", async () => {
    const { runner, calls } = setup(["/usr/bin/retroarch", "/usr/bin/bwrap", CORE]);
    expect(runner.isPlayable("nes")).toBe(true);
    await runner.launch(rom, "kid", { fullscreen: true });
    expect(calls.length).toBe(1);
    const { command, args } = calls[0]!;
    expect(command).toBe("/usr/bin/bwrap");
    expect(args[0]).toBe("--unshare-all");
    const split = args.indexOf("--");
    expect(args[split + 1]).toBe("/usr/bin/retroarch");
    expect(args.slice(split + 2, split + 3)).toEqual(["-L"]);
    expect(args.at(-1)).toBe("/roms/nes/Game.nes");
  });

  it("runs nothing at all when the sandbox tool is missing", async () => {
    const { runner, calls } = setup(["/usr/bin/retroarch", CORE]);
    expect(runner.installed()).toBe(false);
    expect(runner.isPlayable("nes")).toBe(false);
    const failed = await runner.launch(rom, "kid", { fullscreen: true }).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(RetroError);
    expect((failed as RetroError).code).toBe("no-sandbox");
    expect(calls).toEqual([]);
  });
});
