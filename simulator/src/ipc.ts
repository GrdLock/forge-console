/**
 * The one door from a window to shell main. Only the launcher's web contents may use it; every
 * request goes to the shell, which checks it against the current mode (the mode is never in a
 * request). Successful plays are remembered so a game window can open only for a play the shell
 * allowed.
 */
import type { Shell } from "@forge/shell";
import type { PlayRegistry } from "./plays.ts";

export interface ShellDoor {
  (fromLauncher: boolean, request: unknown): Promise<unknown>;
}

export function createShellDoor(shell: Shell, plays: PlayRegistry): ShellDoor {
  return async (fromLauncher, request) => {
    if (!fromLauncher) return { ok: false, code: "forbidden", message: "Not allowed." };
    const response = await shell.handle(request);
    plays.observe(request, response);
    return response;
  };
}
