/**
 * The root side of an install (`forge-update-install.service`). It trusts nothing: the adult's
 * downloaded file is copied to a folder only root can write, so what is verified is what is
 * installed; RAUC checks its signature; a version that isn't newer is refused; and the new slot
 * is left inactive until an adult presses Restart (`activate-installed=false`).
 */
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rm, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type Refusal, type UpdateRecord, cleanNotes, isNewer } from "@forge/shell/guard";
import { readRecord, writeRecord } from "./update-record.ts";

export const MAX_BUNDLE_BYTES = 1536 * 1024 * 1024;
const SPARE_BYTES = 100 * 1024 * 1024;
export const STAGED = "staged.raucb";

export interface Rauc {
  /** The signed manifest, after RAUC has checked the signature. Throws when it doesn't pass. */
  info(bundle: string): Promise<{ compatible: string; version: string; description?: string }>;
  install(bundle: string, progress: (percent: number) => void): Promise<void>;
  /** Makes the other slot the one to start. */
  activate(): Promise<void>;
}

export interface InstallOptions {
  /** Root's update folder. */
  readonly dir: string;
  /** The one file the adult's session downloads. */
  readonly bundle: string;
  readonly version: string;
  /** This system's `compatible`, from RAUC's configuration. */
  readonly compatible: string;
  readonly boot: string;
  readonly rauc: Rauc;
  readonly log?: (line: string) => void;
  /** Tests only. */
  readonly freeBytes?: () => Promise<number>;
}

class Refused extends Error {
  constructor(readonly reason: Refusal) {
    super(reason);
  }
}

const free = async (dir: string) => {
  const s = await statfs(dir);
  return s.bavail * s.bsize;
};

/** Copies the adult's file into root's folder. A link, or anything but a file, is refused. */
async function stage(options: InstallOptions, to: string): Promise<void> {
  const from = options.bundle;
  const folder = await lstat(dirname(from)).catch(() => undefined);
  const file = await lstat(from).catch(() => undefined);
  if (!folder?.isDirectory() || !file?.isFile()) throw new Refused("failed");
  // no-follow again on the open itself, where the system has it (Linux does)
  const source = await open(from, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const { size } = await source.stat();
    if (size <= 0 || size > MAX_BUNDLE_BYTES) throw new Refused("failed");
    const room = await (options.freeBytes ?? (() => free(options.dir)))();
    if (room < size + SPARE_BYTES) throw new Refused("no-room");
    const target = await open(to, "wx", 0o600);
    try {
      const chunk = Buffer.alloc(1024 * 1024);
      for (let at = 0; at < size;) {
        const { bytesRead } = await source.read(chunk, 0, Math.min(chunk.length, size - at), at);
        if (bytesRead === 0) throw new Refused("failed");
        await target.write(chunk, 0, bytesRead);
        at += bytesRead;
      }
      await target.sync();
    } finally {
      await target.close();
    }
  } finally {
    await source.close();
  }
  // root has its own copy now, and there may not be room for both
  await rm(from, { force: true });
}

export async function runInstall(options: InstallOptions): Promise<UpdateRecord> {
  const { dir, rauc } = options;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const asked = await readRecord(dir);
  let record: UpdateRecord = {
    id: asked?.phase === "installing" ? asked.id : randomUUID(),
    phase: "installing",
    from: options.version,
    boot: options.boot,
  };
  await writeRecord(dir, record);
  const staged = join(dir, STAGED);
  try {
    await rm(staged, { force: true });
    await stage(options, staged);
    const manifest = await rauc.info(staged).catch(() => {
      throw new Refused("unsigned");
    });
    if (manifest.compatible !== options.compatible) throw new Refused("wrong-device");
    if (!isNewer(manifest.version, options.version)) throw new Refused("older");
    const notes = cleanNotes(manifest.description);
    record = { ...record, to: manifest.version, ...(notes ? { notes } : {}), progress: 0 };
    await writeRecord(dir, record);
    let writing = Promise.resolve();
    let shown = 0;
    await rauc.install(staged, (percent) => {
      if (percent <= shown || percent > 100) return;
      shown = percent;
      const next = { ...record, progress: percent };
      writing = writing.then(() => writeRecord(dir, next)).catch(() => undefined);
    });
    await writing;
    record = { ...record, phase: "installed", progress: 100 };
    options.log?.(`installed ${manifest.version}; it starts when an adult restarts`);
  } catch (e) {
    const reason: Refusal = e instanceof Refused ? e.reason : "failed";
    record = { ...record, phase: "refused", reason };
    options.log?.(`not installed: ${reason}`);
  } finally {
    await rm(staged, { force: true });
  }
  await writeRecord(dir, record);
  return record;
}

/** After the install unit stopped, however it stopped: nothing is left half done or claimed. */
export async function settleInstall(dir: string): Promise<void> {
  const record = await readRecord(dir);
  await rm(join(dir, STAGED), { force: true });
  if (record?.phase === "installing")
    await writeRecord(dir, { ...record, phase: "refused", reason: "failed" });
}

export interface RestartOptions {
  readonly dir: string;
  readonly boot: string;
  readonly rauc: Pick<Rauc, "activate">;
  readonly reboot: () => Promise<void>;
}

/** Restart, pressed by an adult: only now does the new system become the one to start. */
export async function runRestart(options: RestartOptions): Promise<void> {
  const record = await readRecord(options.dir);
  if (record?.phase !== "installed") return;
  await writeRecord(options.dir, { ...record, phase: "restarting", boot: options.boot });
  try {
    await options.rauc.activate();
    await options.reboot();
  } catch (e) {
    await writeRecord(options.dir, record);
    throw e;
  }
}
