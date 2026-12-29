/**
 * The root helper's work, without its sockets: the guard on a store only root can read, the
 * kid's ROM folder kept in step with the approved list, and the two app sessions. `helper/guard.ts`
 * puts this behind the three sockets systemd made; the tests put it behind sockets of their own.
 */
import { fileSecret, fileStore, fileStoreReader, localDate } from "@forge/platform/node";
import {
  type Guard,
  type GuardServer,
  createGuardServer,
  createLocalGuard,
} from "@forge/shell/guard";
import { type RomMirrorResult, syncRomMirror } from "./rom-mirror.ts";
import { type Systemctl, createSessions } from "./sessions.ts";
import { createRecordControl } from "./update-record.ts";
import { UPDATE_DIR, bootId, releaseVersion } from "./update-system.ts";

/** The one unit a factory reset starts (os/board/forge/.../forge-factory-reset.service). */
export const RESET_UNIT = "forge-factory-reset.service";

export interface GuardHostOptions {
  /** Root's own folder: the PIN, the mode, the adult's records, the AI keys and their secret. */
  readonly guardDir: string;
  /** The adult session's data folder, to read approved games from. */
  readonly adultDir: string;
  /** The adult's ROM folder and the folder of links the kid user reads. */
  readonly romsDir: string;
  readonly kidRomsDir: string;
  readonly systemctl: Systemctl;
  readonly log?: (line: string) => void;
  /** Root's update folder, the running version and boot (session 21); the image's by default. */
  readonly updates?: { dir: string; version: () => Promise<string>; boot: () => Promise<string> };
  /** Tests only. */
  readonly pinIterations?: number;
  readonly switchDelayMs?: number;
}

export interface GuardHost {
  readonly guard: Guard;
  /** One request from one caller. The caller's role is the socket it used. */
  readonly server: GuardServer;
  /** Brings the kid's ROM folder in step with the approved list. */
  syncRoms(): Promise<RomMirrorResult>;
  /** Starts the session of the saved mode (kid mode on any doubt) and stops the other. */
  showSession(): Promise<void>;
}

export async function createGuardHost(options: GuardHostOptions): Promise<GuardHost> {
  const log = options.log ?? (() => undefined);
  const dir = options.guardDir;
  const guard = await createLocalGuard({
    stores: {
      policy: fileStore(dir, "policy"),
      usage: fileStore(dir, "usage"),
      system: fileStore(dir, "system"),
    },
    clock: { now: () => Date.now(), localDate: () => localDate() },
    secret: async () => fileSecret(dir),
    pinIterations: options.pinIterations,
    updates: createRecordControl({
      ...(options.updates ?? { dir: UPDATE_DIR, version: releaseVersion, boot: bootId }),
      // root units of their own: the guard has neither the disks nor the rights to install
      start: (unit) => options.systemctl(["start", "--no-block", unit]),
    }),
    // a fixed root unit (session 22): it leaves the bootloader a reset request and restarts, and
    // recovery erases. The guard has neither the boot partition nor the disks.
    reset: { request: () => options.systemctl(["start", "--no-block", RESET_UNIT]) },
  });

  const sessions = createSessions(options.systemctl, {
    ...(options.switchDelayMs === undefined ? {} : { delayMs: options.switchDelayMs }),
    onError: (message) => log(`could not switch session: ${message}`),
  });

  const syncRoms = async (): Promise<RomMirrorResult> => {
    try {
      const result = await syncRomMirror({
        romsDir: options.romsDir,
        mirrorDir: options.kidRomsDir,
        approved: await guard.approvals("roms"),
      });
      // How many, never which: a game's name says something about the family.
      if (result.missing.length > 0)
        log(`${result.missing.length} approved ROM(s) could not be put in the kid's ROM folder`);
      return result;
    } catch {
      log("could not update the kid's ROM folder");
      return { linked: [], missing: [] };
    }
  };

  const server = createGuardServer(guard, {
    // Read fresh each time: the adult's session owns this file and changes it.
    adultGames: fileStoreReader(options.adultDir, "adult"),
    async approvalsChanged(kind) {
      if (kind === "roms") await syncRoms();
    },
    // the kid's ROM folder holds only the child who is playing's approved games
    async childChanged() {
      await syncRoms();
    },
    switchTo(mode) {
      log(`switching to ${mode} mode`);
      // A ROM replaced since it was approved gets its link renewed before kid mode starts.
      if (mode === "kid") void syncRoms();
      sessions.showSoon(mode);
    },
  });

  return {
    guard,
    server,
    syncRoms,
    showSession: () => sessions.show(guard.mode()),
  };
}
