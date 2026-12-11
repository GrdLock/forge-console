/**
 * forge-guard: the small root helper of the OS image. It is the only Forge program that runs as
 * root, and it has no network, no screen and no Electron: the image's Electron binary runs this
 * file as plain Node.
 *
 * It keeps what kid mode must not reach (the PIN, the mode, the adult's settings, approved lists
 * and activity history, the AI keys) in a folder only root can read, and answers requests on
 * three sockets that systemd made, one per caller: the adult's session, the kid's session and the
 * AI service. Which socket a request came in on is who is asking; nothing in a request says so.
 * It also starts the session of the current mode and swaps the two on a mode change.
 */
import { execFile } from "node:child_process";
import { ROLES } from "@forge/shell/guard";
import { createGuardHost } from "../src/guard-host.ts";
import { listenFds, requireFds, serverOnFd } from "../src/listen-fds.ts";
import { serveChannel } from "../src/socket-channel.ts";

const SYSTEMCTL = "/usr/bin/systemctl";
const env = process.env;
const log = (line: string) => console.error(`forge-guard: ${line}`);

const systemctl = (args: readonly string[]) =>
  new Promise<void>((resolve, reject) => {
    // An argument list, never a shell line; and only ever the fixed unit names from sessions.ts.
    execFile(SYSTEMCTL, [...args], { timeout: 90_000 }, (error) =>
      error ? reject(new Error(`systemctl ${args[0]} failed`)) : resolve(),
    );
  });

async function main(): Promise<void> {
  const fds = requireFds(listenFds(env), ROLES);
  const host = await createGuardHost({
    guardDir: env.FORGE_GUARD_DATA ?? "/data/forge/guard",
    adultDir: env.FORGE_ADULT_DATA ?? "/data/forge/adult",
    romsDir: env.FORGE_ROMS ?? "/data/forge/roms",
    kidRomsDir: env.FORGE_KID_ROMS ?? "/data/forge/kid-roms",
    systemctl,
    log,
  });
  await host.syncRoms();
  for (const role of ROLES) serveChannel(serverOnFd(fds[role]), (m) => host.server(role, m));
  log(`ready, ${host.guard.mode()} mode`);
  await host.showSession();
}

// Whatever goes wrong, say only that it did: an error's text could hold what this helper guards.
process.on("uncaughtException", () => {
  log("stopped on an unexpected error");
  process.exit(1);
});
main().catch((e: unknown) => {
  log(`could not start: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
});
