/**
 * The recovery helper's decisions (session 22), with the system passed in so they can be tested:
 * the data partition (fsck, then mount), the adult PIN and the recovery code (the guard's own
 * records and locks), reinstalling a system from a signed bundle, erasing the data partition so
 * that nothing can be read back, and giving the slots their tries back.
 *
 * What it never does: change the mode, the settings, the children or the approved lists. Try
 * again, reinstall and restart touch none of the guard's records; a new PIN set with the code
 * changes only the PIN's record. A console that was in kid mode comes back in kid mode.
 */
import type { KeyValueStore } from "@forge/platform";
import {
  ShellError,
  createPinService,
  createRecoveryCodes,
  cleanCode,
  isNewer,
  isValidPin,
} from "@forge/shell/guard";
import type {
  BundleView,
  DataState,
  ErasePath,
  JobRefusal,
  JobView,
  Proof,
  RecoveryResponse,
  RecoveryView,
  RecoveryWhy,
  SlotView,
} from "./protocol.ts";

/** Reinstall and reset need half the battery, unless on the charger (session 21's rule). */
export const RECOVERY_BATTERY_PERCENT = 50;
export const MAX_BUNDLE_BYTES = 1536 * 1024 * 1024;
/** The bootloader variable a reset request is left in. */
export const RESET_REQUEST = "FORGE_RECOVERY";

export interface SlotInfo {
  /** RAUC's slot name, "rootfs.0". */
  readonly slot: string;
  readonly bootname: "A" | "B";
  readonly version?: string;
  readonly status?: string;
  /** How many times RAUC has written it, and when last: what tells which slot an install took. */
  readonly installs?: number;
  readonly installedAt?: string;
}

export interface RecoveryRauc {
  /** The signed manifest, after RAUC has checked the signature. Throws when it doesn't pass. */
  info(bundle: string): Promise<{ compatible: string; version: string }>;
  install(bundle: string, progress: (percent: number) => void): Promise<void>;
  slots(): Promise<SlotInfo[]>;
  markActive(slot: string): Promise<void>;
  /** Gives a slot fresh tries. */
  markGood(slot: string): Promise<void>;
}

export interface BootEnv {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string | undefined): Promise<void>;
}

export interface DataPartition {
  /** Whether the partition exists at all. */
  exists(): Promise<boolean>;
  mounted(): Promise<boolean>;
  /** e2fsck: "preen" repairs only what is safe, "yes" repairs everything. Resolves its exit code. */
  fsck(how: "preen" | "yes"): Promise<number>;
  /** Mounts it; resolves whether that worked. */
  mount(): Promise<boolean>;
  unmount(): Promise<void>;
  /** blkdiscard; resolves whether the storage took it. */
  discard(): Promise<boolean>;
  /** Reads the partition back in sampled places: whether every byte read was zero. */
  readsZero(): Promise<boolean>;
  /** Writes zeros over the whole partition. */
  zeroFill(progress: (percent: number) => void): Promise<void>;
  /** A new, empty file system labelled "data". */
  mkfs(): Promise<void>;
}

export interface RecoverySystem {
  readonly why: RecoveryWhy;
  readonly recoveryVersion: string;
  readonly compatible: string;
  readonly data: DataPartition;
  /** The guard's store (`/data/forge/guard/policy`), once the data partition is mounted. */
  readonly guardStore: () => KeyValueStore;
  readonly env: BootEnv;
  readonly rauc: RecoveryRauc;
  readonly clock: { now(): number; localDate(): string };
  /** Update files in the card's top folder, or null with no card. */
  cardBundles(): Promise<BundleView[] | null>;
  /** Copies one of them where only root can write; resolves the copy's path. Throws on a link, a folder, too big. */
  stage(name: string): Promise<string>;
  unstage(path: string): Promise<void>;
  battery(): { percent: number; charging: boolean } | undefined;
  /** The saved logs of failed starts, newest first. */
  logs(): Promise<{ name: string; lines: string[] }[]>;
  /** A note on the new data partition of how it was erased (for the tests and for support). */
  noteReset(erase: ErasePath): Promise<void>;
  reboot(): Promise<void>;
  /** PBKDF2 rounds of the PIN and code records (tests use few). */
  readonly pinIterations?: number;
  readonly log?: (line: string) => void;
}

export interface Recovery {
  /** Mounts the data partition, and carries out a reset request that is waiting. */
  start(): Promise<void>;
  handle(request: unknown): Promise<RecoveryResponse>;
  /** Resolves when the current job, if any, has ended (tests). */
  idle(): Promise<void>;
}

class Refused extends Error {
  constructor(readonly refusal: JobRefusal) {
    super(refusal);
  }
}

const NAME = /^[^/\\\0]{1,200}\.raucb$/;

/** Whether a version is at least another: recovery may go back, never below itself. */
export const atLeast = (version: string, floor: string) =>
  version === floor || isNewer(version, floor);

/**
 * The data partition's state, decided only after fsck was tried (rule 4 of the review): a repair
 * after which it mounts is a normal mount, and only a partition that still won't mount after
 * fsck counts as damaged.
 */
export async function prepareData(data: DataPartition): Promise<DataState> {
  if (await data.mounted()) return "ok";
  if (!(await data.exists())) return "damaged";
  await data.fsck("preen");
  if (await data.mount()) return "ok";
  await data.fsck("yes");
  if (await data.mount()) return "ok";
  return "damaged";
}

export function createRecovery(sys: RecoverySystem): Recovery {
  const log = sys.log ?? (() => undefined);
  let data: DataState = "damaged";
  // No request is answered before the data partition was checked: until then "damaged" is only
  // a placeholder, and a held reset would be let through while fsck is still running.
  let checked!: () => void;
  const ready = new Promise<void>((resolve) => (checked = resolve));
  let job: JobView | undefined;
  let running: Promise<void> = Promise.resolve();

  const pins = () => createPinService(sys.guardStore(), sys.clock, sys.pinIterations);
  const codes = () => createRecoveryCodes(sys.guardStore(), sys.clock, sys.pinIterations);

  const lowBattery = () => {
    const b = sys.battery();
    return b !== undefined && !b.charging && b.percent < RECOVERY_BATTERY_PERCENT;
  };

  async function view(): Promise<RecoveryView> {
    const slots: SlotView[] = (await sys.rauc.slots().catch(() => [])).map((s) => ({
      name: s.bootname,
      ...(s.version ? { version: s.version } : {}),
      ...(s.status ? { status: s.status } : {}),
    }));
    const records =
      data === "ok"
        ? {
            pin: await pins().state(),
            pinLockedSeconds: await pins().lockedSeconds(),
            code: await codes().service.state(),
            codeLockedSeconds: await codes().service.lockedSeconds(),
          }
        : {
            pin: "corrupt" as const,
            pinLockedSeconds: 0,
            code: "corrupt" as const,
            codeLockedSeconds: 0,
          };
    return {
      why: sys.why,
      recoveryVersion: sys.recoveryVersion,
      slots,
      data,
      ...records,
      lowBattery: lowBattery(),
      ...(job ? { job } : {}),
    };
  }

  /**
   * Whether this request comes with what it needs. The PIN is checked with the guard's own
   * record and lock, so wrong tries here count as they do on the kid screen.
   */
  async function prove(proof: Proof, what: "reinstall" | "reset" | "log"): Promise<void> {
    if (data === "damaged") {
      // nothing on the partition can be read: only erasing is left, after holding A
      if (what === "reset" && proof.held === true) return;
      throw new ShellError("forbidden", "The data can't be read. Only erasing is possible.");
    }
    const pin = pins();
    const state = await pin.state();
    if (state === "none") {
      if (what !== "reset" || proof.held === true) return;
      throw new ShellError("invalid", "Hold A to erase.");
    }
    if (typeof proof.pin === "string" && state === "set") return pin.verify(proof.pin);
    if (typeof proof.code === "string" && what === "reset") {
      const code = codes().service;
      if ((await code.state()) !== "set")
        throw new ShellError("pin", "No recovery code was made on this console.");
      return code.verify(cleanCode(proof.code));
    }
    throw new ShellError("pin", state === "set" ? "Enter the PIN." : "Enter the recovery code.");
  }

  function begin(kind: JobView["kind"], work: () => Promise<Partial<JobView>>): void {
    if (job?.phase === "running")
      throw new ShellError("forbidden", "Something is already running.");
    job = { kind, phase: "running", progress: 0, step: "Starting" };
    running = (async () => {
      try {
        const done = await work();
        job = { ...job!, ...done, phase: "done", progress: 100 };
      } catch (e) {
        const refusal = e instanceof Refused ? e.refusal : "failed";
        log(`${kind} did not finish: ${refusal}`);
        job = { ...job!, phase: "failed", refusal };
      }
    })();
  }

  const progress = (step: string, from: number, to: number) => (percent: number) => {
    if (job) job = { ...job, step, progress: Math.round(from + ((to - from) * percent) / 100) };
  };

  async function reinstall(name: string): Promise<Partial<JobView>> {
    if (lowBattery()) throw new Refused("battery");
    progress("Copying the update", 0, 10)(0);
    const bundles = (await sys.cardBundles()) ?? [];
    if (!NAME.test(name) || !bundles.some((b) => b.name === name)) throw new Refused("missing");
    const staged = await sys.stage(name).catch((e: unknown) => {
      throw e instanceof Refused ? e : new Refused("failed");
    });
    try {
      progress("Checking the signature", 10, 20)(0);
      const manifest = await sys.rauc.info(staged).catch(() => {
        throw new Refused("unsigned");
      });
      if (manifest.compatible !== sys.compatible) throw new Refused("wrong-device");
      if (!atLeast(manifest.version, sys.recoveryVersion)) throw new Refused("older");
      const before = await sys.rauc.slots();
      await sys.rauc.install(staged, progress("Writing the system", 20, 95));
      const after = await sys.rauc.slots();
      const target = after.find((s) => {
        const was = before.find((b) => b.slot === s.slot);
        return (s.installs ?? 0) !== (was?.installs ?? 0) || s.installedAt !== was?.installedAt;
      });
      if (!target) throw new Refused("failed");
      await sys.rauc.markActive(target.slot);
      log(`reinstalled ${manifest.version} on slot ${target.bootname}`);
      return { step: "Ready to restart", version: manifest.version };
    } finally {
      await sys.unstage(staged).catch(() => undefined);
    }
  }

  /**
   * Erases the data partition so nothing can be read back (rule 1 of the review): discard, read
   * it back; if the storage didn't take the discard, or it doesn't read as zeros, write zeros
   * over all of it. Then a new file system, the request cleared and fresh tries for both slots.
   */
  async function erase(): Promise<Partial<JobView>> {
    // left first, so a power cut part-way through carries on at the next start
    await sys.env.set(RESET_REQUEST, "reset");
    progress("Erasing", 0, 5)(0);
    if (await sys.data.mounted()) await sys.data.unmount();
    data = "damaged";
    const discarded = await sys.data.discard().catch(() => false);
    const zero = discarded && (await sys.data.readsZero().catch(() => false));
    const path: ErasePath = zero ? "discard" : "zero-fill";
    if (!zero) await sys.data.zeroFill(progress("Erasing", 5, 90));
    progress("Making it new", 90, 98)(0);
    await sys.data.mkfs();
    if (await sys.data.mount()) data = "ok";
    await sys.noteReset(path).catch(() => undefined);
    await sys.env.set(RESET_REQUEST, undefined);
    for (const slot of await sys.rauc.slots())
      await sys.rauc.markGood(slot.slot).catch(() => undefined);
    log(`data partition erased (${path})`);
    return { step: "Erased. Restarting", erase: path };
  }

  const handlers: Record<string, (req: Record<string, unknown>) => Promise<unknown>> = {
    state: () => view(),
    async "try-again"() {
      for (const slot of await sys.rauc.slots()) await sys.rauc.markGood(slot.slot);
      await sys.reboot();
      return {};
    },
    async restart() {
      if (job?.phase === "running") throw new ShellError("forbidden", "Wait until it is done.");
      await sys.reboot();
      return {};
    },
    async bundles() {
      const found = await sys.cardBundles();
      return { bundles: found ?? [], card: found !== null };
    },
    async reinstall(req) {
      const name = typeof req.name === "string" ? req.name : "";
      await prove(proofOf(req), "reinstall");
      if (lowBattery())
        throw new ShellError("forbidden", "Plug in first: the battery is under half.");
      begin("reinstall", () => reinstall(name));
      return view();
    },
    async reset(req) {
      await prove(proofOf(req), "reset");
      if (lowBattery())
        throw new ShellError("forbidden", "Plug in first: the battery is under half.");
      begin("reset", async () => {
        const done = await erase();
        setTimeout(() => void sys.reboot().catch(() => undefined), 3000);
        return done;
      });
      return view();
    },
    async "pin.new"(req) {
      if (data !== "ok") throw new ShellError("forbidden", "The data can't be read.");
      const next = req.pin;
      if (!isValidPin(next)) throw new ShellError("invalid", "A PIN is 4 to 8 digits.");
      if ((await codes().service.state()) !== "set")
        throw new ShellError("pin", "No recovery code was made on this console.");
      await codes().service.verify(cleanCode(req.code));
      // only the PIN's record changes: a new one, with no wrong tries
      const pin = pins();
      await pin.clear();
      await pin.set(next);
      log("a new PIN was set with the recovery code");
      return view();
    },
    async log(req) {
      await prove(proofOf(req), "log");
      return { logs: await sys.logs() };
    },
  };

  return {
    async start() {
      try {
        data = await prepareData(sys.data);
      } finally {
        checked();
      }
      log(`data partition: ${data}`);
      // a reset an adult asked for (with the PIN) waits in the bootloader's environment
      if ((await sys.env.get(RESET_REQUEST)) === "reset") {
        begin("reset", async () => {
          const done = await erase();
          await sys.reboot();
          return done;
        });
      }
    },
    async handle(request) {
      await ready;
      try {
        if (typeof request !== "object" || request === null || Array.isArray(request))
          throw new ShellError("invalid", "Not a valid request.");
        const req = request as Record<string, unknown>;
        const handler = typeof req.type === "string" ? handlers[req.type] : undefined;
        if (!handler || !Object.hasOwn(handlers, req.type as string))
          throw new ShellError("forbidden", "Not allowed.");
        return { ok: true, data: await handler(req) };
      } catch (e) {
        if (e instanceof ShellError) return { ok: false, code: e.code, message: e.message };
        // say only that it went wrong: an error's text could hold a path or a value
        return { ok: false, code: "internal", message: "Something went wrong." };
      }
    },
    idle: () => running,
  };
}

function proofOf(req: Record<string, unknown>): Proof {
  return {
    ...(typeof req.pin === "string" && req.pin.length <= 8 ? { pin: req.pin } : {}),
    ...(typeof req.code === "string" && req.code.length <= 40 ? { code: req.code } : {}),
    ...(req.held === true ? { held: true } : {}),
  };
}
