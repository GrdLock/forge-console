/**
 * The wall around RetroArch on the device. RetroArch is a native program running other
 * people's emulator cores on game files from anywhere, so it is started inside a bubblewrap
 * sandbox (`bwrap`, Linux only) that the launching user needs no privilege for:
 *
 *  - no network: its own empty network namespace, always
 *  - the system read-only; of the data partition only what this one play needs:
 *    the game being played (read-only), the BIOS folder (read-only) and this mode's own
 *    RetroArch folder (config, saves, states). The other mode's folder is not there at all
 *  - the screen (the compositor's socket), and the input, sound and GPU devices
 *
 * A kid's sandbox holds exactly one game file. An adult's holds the game's folder, because some
 * games are several files (a `.cue` and its tracks) and an adult may play everything anyway.
 * The function only builds the argument list; `runner.ts` starts it. Pure, so it is tested
 * without a Linux machine.
 */
import { posix } from "node:path";
import type { RetroMode } from "./types.ts";

export interface SandboxOptions {
  /** Path to bubblewrap (`/usr/bin/bwrap`). */
  readonly bwrap: string;
  /** The folder with the compositor's socket (`XDG_RUNTIME_DIR`). */
  readonly runtimeDir: string;
  /** The socket's name in that folder (`WAYLAND_DISPLAY`). */
  readonly waylandDisplay: string;
  /** Extra environment for RetroArch (graphics driver switches). Nothing else is passed on. */
  readonly env?: Readonly<Record<string, string>>;
}

export interface SandboxPlay {
  readonly mode: RetroMode;
  /** The game file. */
  readonly rom: string;
  readonly coresDir: string;
  readonly biosDir: string;
  /** This mode's RetroArch folder: the only place the sandbox can write. */
  readonly modeDir: string;
  /** The generated joypad profiles. */
  readonly autoconfigDir: string;
}

/** What the sandboxed program is allowed to see of the system itself. */
const SYSTEM_DIRS = ["/usr", "/lib", "/lib64", "/bin", "/sbin"];
/** Device folders: the GPU, buttons and gamepads, sound. */
const DEVICES = ["/dev/dri", "/dev/input", "/dev/snd"];

/** The `bwrap` arguments that come before the program to run. */
export function sandboxArgs(options: SandboxOptions, play: SandboxPlay): string[] {
  const socket = posix.join(options.runtimeDir, options.waylandDisplay);
  const game = play.mode === "kid" ? play.rom : posix.dirname(play.rom);
  const env: Record<string, string> = {
    ...options.env,
    HOME: play.modeDir,
    PATH: "/usr/bin:/bin",
    XDG_RUNTIME_DIR: options.runtimeDir,
    WAYLAND_DISPLAY: options.waylandDisplay,
  };

  return [
    // New user, PID, IPC, UTS, cgroup and network namespaces: the last one is the network wall.
    "--unshare-all",
    "--die-with-parent",
    "--new-session",
    "--clearenv",
    ...Object.entries(env).flatMap(([name, value]) => ["--setenv", name, value]),

    ...SYSTEM_DIRS.flatMap((dir) => ["--ro-bind-try", dir, dir]),
    "--ro-bind-try",
    "/etc/ld.so.cache",
    "/etc/ld.so.cache",
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    ...DEVICES.flatMap((dir) => ["--dev-bind-try", dir, dir]),
    // Device discovery (which pads are plugged in, which GPU): read-only.
    "--ro-bind",
    "/sys",
    "/sys",
    "--ro-bind-try",
    "/run/udev",
    "/run/udev",
    "--tmpfs",
    "/tmp",

    // The screen: only the compositor's socket, not the rest of the runtime folder.
    "--dir",
    options.runtimeDir,
    "--ro-bind",
    socket,
    socket,

    "--ro-bind",
    play.coresDir,
    play.coresDir,
    "--ro-bind-try",
    play.biosDir,
    play.biosDir,
    "--ro-bind",
    play.autoconfigDir,
    play.autoconfigDir,
    "--ro-bind",
    game,
    game,
    // The one writable place: this mode's config, saves and states.
    "--bind",
    play.modeDir,
    play.modeDir,
    "--chdir",
    play.modeDir,
    "--",
  ];
}
