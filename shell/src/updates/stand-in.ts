/**
 * A stand-in for the root side of updating, for PC hosts and tests: it installs nothing and
 * restarts nothing, but moves through the same states. The real checks are the root helper's
 * (`device/src/update-install.ts`).
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { ShellError } from "../errors.ts";
import { BUNDLE_FILE } from "./manager.ts";
import { type UpdateControl, type UpdateRecord, statusOf } from "./record.ts";

export interface StandInUpdates extends UpdateControl {
  /** Ends an install that is under way. */
  finish(): void;
  /** Ends a restart: the new version runs, or (`false`) the old one came back. */
  boot(works?: boolean): void;
}

export interface StandInOptions {
  /** The adult's download folder. */
  readonly dir: string;
  readonly version?: string;
  /** How long an install takes; without it, until `finish()` is called (tests). */
  readonly installMs?: number;
}

export function standInUpdates(options: StandInOptions): StandInUpdates {
  let running = options.version ?? "0.9.0";
  let boot = 1;
  let record: UpdateRecord | undefined;
  const finish = () => {
    if (record?.phase === "installing") record = { ...record, phase: "installed" };
  };
  const boots = (works = true) => {
    boot++;
    if (record?.phase === "restarting" && works) running = record.to ?? running;
  };
  const status = async () => statusOf(record, running, String(boot));
  return {
    status,
    async install() {
      if ((await status()).phase === "installing")
        throw new ShellError("unavailable", "An update is already going in.");
      const file = join(options.dir, BUNDLE_FILE);
      const body = await readFile(file, "utf8").catch(() => "");
      // a stand-in bundle may say its version and notes as `{"version": "0.9.1", "notes": "…"}`
      let said: { version?: unknown; notes?: unknown } = {};
      try {
        said = JSON.parse(body) as typeof said;
      } catch {
        // any other file stands for the next version
      }
      const [a, b, c] = running.split(".").map(Number);
      record = {
        id: `stand-in-${boot}-${Date.now()}`,
        phase: "installing",
        from: running,
        to: typeof said.version === "string" ? said.version : `${a}.${b}.${(c ?? 0) + 1}`,
        ...(typeof said.notes === "string" ? { notes: said.notes } : {}),
        boot: String(boot),
      };
      await rm(file, { force: true });
      if (options.installMs !== undefined) setTimeout(finish, options.installMs);
    },
    async restart() {
      if (record?.phase !== "installed")
        throw new ShellError("unavailable", "There is nothing to restart into.");
      record = { ...record, phase: "restarting", boot: String(boot) };
      if (options.installMs !== undefined) setTimeout(boots, options.installMs);
    },
    finish,
    boot: boots,
  };
}
