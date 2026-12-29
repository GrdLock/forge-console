/**
 * What root keeps about the last update, and what it means now. Pure: the guard, the root install
 * helper and the shell all read it the same way.
 */

export const REFUSALS = [
  "unsigned",
  "wrong-device",
  "older",
  "no-room",
  "failed",
  "interrupted",
] as const;
export type Refusal = (typeof REFUSALS)[number];

export interface UpdateRecord {
  readonly id: string;
  readonly phase: "installing" | "installed" | "refused" | "restarting";
  /** The version that was running when it was installed. */
  readonly from: string;
  /** From the signed manifest, once the signature was checked. */
  readonly to?: string;
  readonly notes?: string;
  readonly reason?: Refusal;
  /** The kernel's id of the boot this was written in. */
  readonly boot: string;
  /** Percent installed. */
  readonly progress?: number;
}

export interface UpdateStatus {
  /** The version running now. */
  readonly running: string;
  readonly phase:
    "none" | "installing" | "ready" | "refused" | "restarting" | "updated" | "rolled-back";
  readonly id?: string;
  readonly to?: string;
  readonly notes?: string;
  readonly reason?: Refusal;
  readonly progress?: number;
}

/** The root side of updating: the guard's part. It takes no file, path or version from anyone. */
export interface UpdateControl {
  status(): Promise<UpdateStatus>;
  /** Verifies and installs what the adult's side downloaded. Returns once it has started. */
  install(): Promise<void>;
  /** Makes the installed system the one to start, and restarts. */
  restart(): Promise<void>;
}

const VERSION = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

/** Whether `a` is a newer release than `b`. Anything that isn't `1.2.3` is never newer. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [VERSION.exec(a), VERSION.exec(b)];
  if (!x || !y) return false;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d !== 0) return d > 0;
  }
  return false;
}

/** Release notes as plain text: printable, short. */
export const cleanNotes = (v: unknown): string =>
  typeof v === "string"
    ? v
        .replace(/[^\p{L}\p{N}\p{P}\p{S} ]+/gu, " ")
        .trim()
        .slice(0, 600)
    : "";

/** A stored record, or undefined for anything that isn't one. */
export function parseRecord(raw: unknown): UpdateRecord | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  const phase = r.phase;
  if (
    typeof r.id !== "string" ||
    typeof r.from !== "string" ||
    typeof r.boot !== "string" ||
    (phase !== "installing" &&
      phase !== "installed" &&
      phase !== "refused" &&
      phase !== "restarting")
  )
    return undefined;
  return {
    id: r.id,
    phase,
    from: r.from,
    boot: r.boot,
    ...(typeof r.to === "string" ? { to: r.to } : {}),
    ...(typeof r.notes === "string" ? { notes: cleanNotes(r.notes) } : {}),
    ...(REFUSALS.includes(r.reason as Refusal) ? { reason: r.reason as Refusal } : {}),
    ...(typeof r.progress === "number" ? { progress: r.progress } : {}),
  };
}

/**
 * What a record means on the system running now. An install that a restart cut off changed
 * nothing that starts (the new slot is only made active by Restart); a restart that came back to
 * another version than the one installed is a rollback.
 */
export function statusOf(
  record: UpdateRecord | undefined,
  running: string,
  boot: string,
): UpdateStatus {
  if (!record) return { running, phase: "none" };
  const about = {
    running,
    id: record.id,
    ...(record.to === undefined ? {} : { to: record.to }),
    ...(record.notes ? { notes: record.notes } : {}),
  };
  switch (record.phase) {
    case "installing":
      return record.boot === boot
        ? { ...about, phase: "installing", progress: record.progress ?? 0 }
        : { ...about, phase: "refused", reason: "interrupted" };
    case "installed":
      return { ...about, phase: running === record.to ? "updated" : "ready" };
    case "restarting":
      if (record.boot === boot) return { ...about, phase: "restarting" };
      return { ...about, phase: running === record.to ? "updated" : "rolled-back" };
    case "refused":
      return { ...about, phase: "refused", reason: record.reason ?? "failed" };
  }
}
