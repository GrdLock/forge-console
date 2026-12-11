import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ChildLike, type SpawnFn, createRetroRunner, findOnPath } from "./runner.ts";
import { type RomEntry, RetroError } from "./types.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "forge-runner-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const CORE = join("/cores", "snes9x_libretro.so");
const rom: RomEntry = {
  id: "snes/Game.sfc",
  title: "Game",
  system: "snes",
  systemName: "Super NES",
  path: "/roms/snes/Game.sfc",
  playable: true,
};

/** A child process that exits when the test says so. */
function fakeChild() {
  let onExit: (code: number | null, signal: string | null) => void = () => undefined;
  let onError: (e: Error) => void = () => undefined;
  let killed = 0;
  const child: ChildLike = {
    once(event: "exit" | "error", listener: never) {
      if (event === "exit") onExit = listener;
      else onError = listener;
    },
    kill() {
      killed++;
      onExit(null, "SIGTERM");
      return true;
    },
  } as ChildLike;
  return {
    child,
    exit: (code: number | null) => onExit(code, null),
    fail: () => onError(new Error("spawn failed")),
    killed: () => killed,
  };
}

function setup(over: { present?: string[]; spawn?: SpawnFn } = {}) {
  const calls: { command: string; args: readonly string[]; options: object }[] = [];
  const kid = fakeChild();
  const present = new Set(over.present ?? ["/bin/retroarch", CORE]);
  const runner = createRetroRunner({
    executable: "/bin/retroarch",
    coresDir: "/cores",
    biosDir: "/bios",
    dataDir: dir,
    platform: "linux",
    exists: (p) => present.has(p),
    spawn:
      over.spawn ??
      ((command, args, options) => {
        calls.push({ command, args, options });
        return kid.child;
      }),
  });
  return { runner, calls, kid };
}

describe("retro runner", () => {
  it("runs RetroArch with the core, the mode's config and the ROM, never through a shell", async () => {
    const { runner, calls } = setup();
    await runner.launch(rom, "kid", { fullscreen: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe("/bin/retroarch");
    expect(calls[0]?.args).toEqual([
      "-L",
      CORE,
      "--config",
      join(dir, "kid", "retroarch.cfg"),
      "/roms/snes/Game.sfc",
    ]);
    expect(calls[0]?.options).toMatchObject({ shell: false });
  });

  it("writes the kid config for kid mode and the adult config for adult mode", async () => {
    const { runner } = setup();
    await runner.launch(rom, "kid", { fullscreen: true });
    await runner.launch(rom, "adult", { fullscreen: false });
    const kidCfg = await readFile(join(dir, "kid", "retroarch.cfg"), "utf8");
    const adultCfg = await readFile(join(dir, "adult", "retroarch.cfg"), "utf8");
    expect(kidCfg).toContain('kiosk_mode_enable = "true"');
    expect(kidCfg).toContain('video_fullscreen = "true"');
    expect(adultCfg).toContain('kiosk_mode_enable = "false"');
    expect(adultCfg).toContain('video_fullscreen = "false"');
    expect(await readFile(join(dir, "autoconfig", "Forge Console.cfg"), "utf8")).toContain(
      "Forge Console",
    );
  });

  it("reports a normal exit as quit and any other exit as crashed", async () => {
    const a = setup();
    const quit = await a.runner.launch(rom, "adult", { fullscreen: true });
    a.kid.exit(0);
    expect(await quit.done).toBe("quit");
    const b = setup();
    const crashed = await b.runner.launch(rom, "adult", { fullscreen: true });
    b.kid.exit(1);
    expect(await crashed.done).toBe("crashed");
    const c = setup();
    const failed = await c.runner.launch(rom, "adult", { fullscreen: true });
    c.kid.fail();
    expect(await failed.done).toBe("crashed");
  });

  it("stop() closes the child once and counts as quit", async () => {
    const { runner, kid } = setup();
    const running = await runner.launch(rom, "kid", { fullscreen: true });
    running.stop();
    expect(await running.done).toBe("quit");
    expect(kid.killed()).toBe(1);
  });

  it("refuses when RetroArch or the core isn't there", async () => {
    const noExe = setup({ present: [CORE] });
    expect(noExe.runner.installed()).toBe(false);
    expect(noExe.runner.isPlayable("snes")).toBe(false);
    await expect(noExe.runner.launch(rom, "kid", { fullscreen: true })).rejects.toMatchObject({
      code: "no-retroarch",
    });
    const noCore = setup({ present: ["/bin/retroarch"] });
    expect(noCore.runner.installed()).toBe(true);
    expect(noCore.runner.isPlayable("snes")).toBe(false);
    await expect(noCore.runner.launch(rom, "kid", { fullscreen: true })).rejects.toBeInstanceOf(
      RetroError,
    );
    expect(noCore.calls).toHaveLength(0);
  });

  it("refuses a system it doesn't know", async () => {
    const { runner } = setup();
    await expect(
      runner.launch({ ...rom, system: "xbox" }, "kid", { fullscreen: true }),
    ).rejects.toMatchObject({ code: "unknown-system" });
    expect(runner.isPlayable("xbox")).toBe(false);
  });

  it("looks for retroarch on the PATH when no path is given", () => {
    const exists = (p: string) => p === join("/opt/ra", "retroarch.exe");
    // PATH is split the way the machine running this does it (";" on Windows, ":" elsewhere).
    const path = ["/usr/bin", "/opt/ra"].join(delimiter);
    expect(findOnPath("retroarch", path, exists, "win32")).toBe(join("/opt/ra", "retroarch.exe"));
    expect(findOnPath("retroarch", "/usr/bin", exists, "linux")).toBeUndefined();
  });

  it("works with a real child process", async () => {
    // A stand-in "RetroArch": a node script that records its arguments and waits to be closed.
    const script = join(dir, "stub.mjs");
    const record = join(dir, "args.json");
    await writeFile(
      script,
      `import { writeFileSync } from "node:fs";
       writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)));
       setInterval(() => {}, 1000);`,
    );
    const spawn: SpawnFn = (_cmd, args, options) =>
      nodeSpawn(process.execPath, [script, ...args], options);
    const runner = createRetroRunner({
      executable: process.execPath,
      coresDir: "/cores",
      biosDir: "/bios",
      dataDir: dir,
      platform: "linux",
      exists: (p) => p === process.execPath || p.endsWith("snes9x_libretro.so"),
      spawn,
    });
    const running = await runner.launch(rom, "kid", { fullscreen: true });
    for (let i = 0; i < 100 && !existsSync(record); i++)
      await new Promise((r) => setTimeout(r, 50));
    const args = JSON.parse(await readFile(record, "utf8")) as string[];
    expect(args.slice(0, 2)).toEqual(["-L", CORE]);
    expect(args.at(-1)).toBe("/roms/snes/Game.sfc");
    running.stop();
    expect(await running.done).toBe("quit");
  });
});
