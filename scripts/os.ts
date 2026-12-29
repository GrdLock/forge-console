// Runs the OS image scripts (os/scripts/) from the PC: `pnpm os:setup`, `os:build`, `os:run`,
// `os:test`. The scripts need Linux; on Windows they run in WSL, on Linux directly.
//
//   pnpm os:setup                      fetch Buildroot and make the dev signing key
//   pnpm os:build <target> [options]   build the app, then the image (options as os/scripts/build.sh)
//   pnpm os:run <target> [--fresh]     start the image in QEMU
//   pnpm os:test <target> [boot|update|wall|recovery]  the VM tests (all four when not named)
//
// <target> is aarch64 or x86_64.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TARGETS = ["aarch64", "x86_64"];

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

/** D:\git\forge → /mnt/d/git/forge, where WSL mounts the Windows drives. */
function wslPath(windowsPath: string): string {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(windowsPath);
  if (!match) fail(`cannot map '${windowsPath}' into WSL (not on a drive letter)`);
  return `/mnt/${match[1]!.toLowerCase()}/${match[2]!.replaceAll("\\", "/")}`;
}

function quote(arg: string): string {
  return `'${arg.replaceAll("'", `'\\''`)}'`;
}

function run(command: string, args: string[] = [], shell = false): void {
  const result = spawnSync(command, args, { cwd: repo, stdio: "inherit", shell });
  if (result.error) fail(`could not run ${command}: ${result.error.message}`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

/** Runs one of os/scripts/*.sh with the given arguments. */
function script(name: string, args: string[]): void {
  if (process.platform === "win32") {
    const line = `cd ${quote(wslPath(repo))} && bash os/scripts/${name}.sh ${args.map(quote).join(" ")}`;
    run("wsl.exe", ["-e", "bash", "-lc", line]);
  } else if (process.platform === "linux") {
    run("bash", [`os/scripts/${name}.sh`, ...args]);
  } else {
    fail("the OS image builds on Linux, or on Windows through WSL");
  }
}

function target(args: string[]): string {
  const name = args[0];
  if (!name || !TARGETS.includes(name)) fail(`name a target: ${TARGETS.join(" or ")}`);
  return name;
}

const [command, ...rest] = process.argv.slice(2).filter((arg) => arg !== "--");
switch (command) {
  case "setup":
    script("setup", []);
    break;
  case "build":
    target(rest);
    // The image carries the packaged app, which is built here, where Node is.
    run("pnpm device:build", [], true);
    script("build", rest);
    break;
  case "run":
    target(rest);
    script("run", rest);
    break;
  case "test": {
    const name = target(rest);
    const which = rest[1] ?? "all";
    if (!["all", "boot", "update", "wall", "recovery"].includes(which))
      fail("test is 'boot', 'update', 'wall' or 'recovery' (or none, for all four)");
    if (which === "all" || which === "boot") script("test-boot", [name]);
    if (which === "all" || which === "wall") script("test-wall", [name]);
    if (which === "all" || which === "update") script("test-update", [name]);
    // after the update test, whose bundles it uses
    if (which === "all" || which === "recovery") script("test-recovery", [name]);
    break;
  }
  default:
    fail("use: setup | build <target> | run <target> | test <target> [boot|update|wall|recovery]");
}
