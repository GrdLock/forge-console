/**
 * What the recovery screen and the recovery helper say to each other (session 22): plain JSON
 * over the one socket the screen's user can open. The screen only shows and asks; every decision
 * (the PIN, the code, what may be installed, what is erased) is the helper's.
 */

/** Why recovery started: a reset an adult asked for, the buttons, or no system slot left. */
export type RecoveryWhy = "reset" | "buttons" | "failed";

/** The data partition: mounted (perhaps after a repair), or not even after fsck. */
export type DataState = "ok" | "damaged";

/** How the data partition was erased: discarded and read back as zeros, or written with zeros. */
export type ErasePath = "discard" | "zero-fill";

export interface SlotView {
  readonly name: "A" | "B";
  /** The version written there, when RAUC knows it. */
  readonly version?: string;
  /** RAUC's word on it: "good", "bad" or unknown. */
  readonly status?: string;
}

export type JobKind = "reinstall" | "reset";

/** Why a reinstall was refused, in one plain word the screen turns into a sentence. */
export type JobRefusal =
  "unsigned" | "wrong-device" | "older" | "no-room" | "battery" | "missing" | "failed";

export interface JobView {
  readonly kind: JobKind;
  readonly phase: "running" | "done" | "failed";
  /** 0 to 100 while running. */
  readonly progress: number;
  /** What is being done now, for the screen. */
  readonly step: string;
  readonly refusal?: JobRefusal;
  /** A reinstall: the version that went in. */
  readonly version?: string;
  /** A reset: which way the data was erased. */
  readonly erase?: ErasePath;
}

export interface RecoveryView {
  readonly why: RecoveryWhy;
  readonly recoveryVersion: string;
  readonly slots: readonly SlotView[];
  readonly data: DataState;
  /** Whether an adult PIN is set ("corrupt" when its record can't be read). */
  readonly pin: "none" | "set" | "corrupt";
  /** Seconds until the PIN may be tried again. */
  readonly pinLockedSeconds: number;
  readonly code: "none" | "set" | "corrupt";
  readonly codeLockedSeconds: number;
  /** Under half and not charging: reinstall and reset wait. */
  readonly lowBattery: boolean;
  readonly job?: JobView;
}

export interface BundleView {
  readonly name: string;
  readonly size: number;
}

/** What proves an adult is asking: the PIN, the recovery code, or (only where nothing can be checked) holding A. */
export interface Proof {
  readonly pin?: string;
  readonly code?: string;
  readonly held?: boolean;
}

export interface RecoveryProtocol {
  state: [Record<never, never>, RecoveryView];
  /** Both slots get fresh tries, then a restart. Nothing else changes. */
  "try-again": [Record<never, never>, Record<never, never>];
  restart: [Record<never, never>, Record<never, never>];
  /** Update files in the card's top folder, by name and size. */
  bundles: [Record<never, never>, { bundles: BundleView[]; card: boolean }];
  reinstall: [{ name: string } & Proof, RecoveryView];
  reset: [Proof, RecoveryView];
  /** A forgotten PIN: the recovery code sets a new one, and nothing else changes. */
  "pin.new": [{ code: string; pin: string }, RecoveryView];
  /** The last failed starts' log lines (the PIN). */
  log: [Proof, { logs: { name: string; lines: string[] }[] }];
}

export type RecoveryRequestType = keyof RecoveryProtocol;

export type RecoveryResponse<T = unknown> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: string; readonly message: string };
