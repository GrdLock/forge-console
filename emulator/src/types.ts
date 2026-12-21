/**
 * What the shell and the host app see of the emulator. No Node imports here, so the shell can
 * import these types without pulling the file system into the launcher.
 */

/** The two profiles. Same values as the shell's `Mode`. */
export type RetroMode = "adult" | "kid";

export interface RomEntry {
  /** `system/relative/path.ext`. Stable, and the key of the approved list. Never a real path. */
  readonly id: string;
  readonly title: string;
  readonly system: string;
  readonly systemName: string;
  /** Absolute path. Stays inside shell main and the host; the launcher never sees it. */
  readonly path: string;
  /** RetroArch and the core for this system are installed. */
  readonly playable: boolean;
}

/** The ROMs an adult put on the device. Every call looks at the folder again. */
export interface RomCatalog {
  list(): Promise<readonly RomEntry[]>;
  /** Looks the id up in a fresh scan; an id is never turned into a path any other way. */
  get(id: string): Promise<RomEntry | undefined>;
}

export type RetroExit = "quit" | "crashed";

export interface RunningRetro {
  /** Closes the emulator. Safe to call after it has already exited. */
  stop(): void;
  /** Resolves once the emulator has exited, however that happened. */
  readonly done: Promise<RetroExit>;
}

export interface LaunchOptions {
  /** Full screen on the device; a normal window on the PC simulator. */
  readonly fullscreen: boolean;
  /**
   * Kid mode: whose saves and states (a child's own folder). Left out for the first child, whose
   * saves are where they were before children existed, and for adult mode.
   */
  readonly child?: string;
}

export interface RetroRunner {
  /** RetroArch itself was found. */
  installed(): boolean;
  /** RetroArch and the core for this system are both there. */
  isPlayable(system: string): boolean;
  launch(rom: RomEntry, mode: RetroMode, options: LaunchOptions): Promise<RunningRetro>;
}

export type RetroErrorCode = "no-retroarch" | "no-core" | "no-sandbox" | "unknown-system";

export class RetroError extends Error {
  readonly code: RetroErrorCode;
  constructor(code: RetroErrorCode, message: string) {
    super(message);
    this.name = "RetroError";
    this.code = code;
  }
}
