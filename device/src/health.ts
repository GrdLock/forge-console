/**
 * How the app tells the OS it came up. After an update the OS boots the new system on trial and
 * waits for this file; when it appears the update is marked good, and if it never does the device
 * restarts and, after a few tries, goes back to the system it had before (os/, docs/os-image.md).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** The systemd unit sets this; on a PC it is unset and nothing is written. */
export const READY_FILE_ENV = "FORGE_READY_FILE";

/** Writes the ready file. Returns false when there is none to write or it can't be written. */
export function markReady(file: string | undefined, now = Date.now()): boolean {
  if (!file) return false;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${new Date(now).toISOString()}\n`);
    return true;
  } catch {
    return false;
  }
}
