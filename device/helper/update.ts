/**
 * forge-update: what the two update units run, as root, with plain Node. It takes one fixed word
 * from its unit file (`install`, `settle` or `restart`) and nothing from anyone else: every path
 * is fixed (see `src/update-install.ts`).
 */
import { execFile } from "node:child_process";
import { runInstall, runRestart, settleInstall } from "../src/update-install.ts";
import {
  ADULT_BUNDLE,
  UPDATE_DIR,
  bootId,
  rauc,
  releaseVersion,
  systemCompatible,
} from "../src/update-system.ts";

const log = (line: string) => console.error(`forge-update: ${line}`);

const reboot = () =>
  new Promise<void>((resolve, reject) => {
    execFile("/usr/bin/systemctl", ["--no-block", "reboot"], (error) =>
      error ? reject(new Error("systemctl reboot failed")) : resolve(),
    );
  });

async function main(what: string | undefined): Promise<void> {
  if (what === "install") {
    await runInstall({
      dir: UPDATE_DIR,
      bundle: ADULT_BUNDLE,
      version: await releaseVersion(),
      compatible: await systemCompatible(),
      boot: await bootId(),
      rauc,
      log,
    });
  } else if (what === "settle") {
    await settleInstall(UPDATE_DIR);
  } else if (what === "restart") {
    await runRestart({ dir: UPDATE_DIR, boot: await bootId(), rauc, reboot });
  } else {
    throw new Error("unknown word");
  }
}

main(process.argv[2]).catch((e: unknown) => {
  log(e instanceof Error ? e.message : "failed");
  process.exitCode = 1;
});
