/**
 * The update record on disk, and the guard's side of updating: it writes down that an install or
 * a restart was asked for and starts the fixed unit that does it. It never runs RAUC itself,
 * and nothing it takes from a session is a path, a version or a command.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ShellError,
  type UpdateControl,
  type UpdateRecord,
  parseRecord,
  statusOf,
} from "@forge/shell/guard";

export const INSTALL_UNIT = "forge-update-install.service";
export const RESTART_UNIT = "forge-update-restart.service";
const RECORD = "record.json";

export async function readRecord(dir: string): Promise<UpdateRecord | undefined> {
  try {
    return parseRecord(JSON.parse(await readFile(join(dir, RECORD), "utf8")));
  } catch {
    return undefined;
  }
}

/** Whole or not at all: a power cut leaves the old record. */
export async function writeRecord(dir: string, record: UpdateRecord): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, `${RECORD}.tmp`);
  await writeFile(temp, JSON.stringify(record), { mode: 0o600, flush: true });
  await rename(temp, join(dir, RECORD));
}

export interface RecordControlOptions {
  /** Root's update folder. */
  readonly dir: string;
  /** The version running now. */
  readonly version: () => Promise<string>;
  /** The kernel's id of this boot. */
  readonly boot: () => Promise<string>;
  /** Starts one of the two units, without waiting for it. */
  readonly start: (unit: typeof INSTALL_UNIT | typeof RESTART_UNIT) => Promise<void>;
}

export function createRecordControl(options: RecordControlOptions): UpdateControl {
  const { dir } = options;
  const status = async () =>
    statusOf(await readRecord(dir), await options.version(), await options.boot());
  return {
    status,
    async install() {
      const now = await status();
      if (now.phase === "installing" || now.phase === "restarting")
        throw new ShellError("unavailable", "An update is already going in.");
      const record: UpdateRecord = {
        id: randomUUID(),
        phase: "installing",
        from: now.running,
        boot: await options.boot(),
      };
      await writeRecord(dir, record);
      try {
        await options.start(INSTALL_UNIT);
      } catch {
        await writeRecord(dir, { ...record, phase: "refused", reason: "failed" });
      }
    },
    async restart() {
      if ((await status()).phase !== "ready")
        throw new ShellError("unavailable", "There is nothing to restart into.");
      await options.start(RESTART_UNIT);
    },
  };
}
