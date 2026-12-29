/**
 * forge-recovery-helper: the root helper of recovery mode (session 22). It runs only when the
 * bootloader started the recovery partition. It mounts the data partition itself (fsck first),
 * carries out a factory reset an adult asked for from the launcher, and answers the recovery
 * screen on the one socket systemd made for that screen's user. See `src/recovery/core.ts`.
 *
 * No network, no screen, plain Node (the image's Electron binary runs this file as Node).
 */
import { listenFds, requireFds, serverOnFd } from "../src/listen-fds.ts";
import { createRecovery } from "../src/recovery/core.ts";
import { linuxRecoverySystem } from "../src/recovery/system.ts";
import { serveChannel } from "../src/socket-channel.ts";

const log = (line: string) => console.error(`forge-recovery: ${line}`);

async function main(): Promise<void> {
  const fds = requireFds(listenFds(process.env), ["screen"] as const);
  const recovery = createRecovery(await linuxRecoverySystem(log));
  serveChannel(serverOnFd(fds.screen), (message) => recovery.handle(message));
  log("ready");
  await recovery.start();
}

// Whatever goes wrong, say only that it did: an error's text could hold a path or a value.
process.on("uncaughtException", () => {
  log("stopped on an unexpected error");
  process.exit(1);
});
main().catch((e: unknown) => {
  log(`could not start: ${e instanceof Error ? e.message : "unknown error"}`);
  process.exit(1);
});
