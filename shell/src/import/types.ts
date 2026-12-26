/**
 * Getting games and ROMs onto the device (session 20): what the shell, the launcher and the host's
 * importer say to each other. No Node here, so the launcher can use these types.
 */

export type ImportSource = "card" | "home";

export interface ConsoleChoice {
  readonly id: string;
  readonly name: string;
}

export interface ImportItem {
  /** Names the item in `import.start`. Never a path the launcher can make up. */
  readonly key: string;
  readonly name: string;
  readonly size: number;
  /** `file` is something not looked into yet (on the home PC), `set` a disc's cue and tracks. */
  readonly kind: "rom" | "game" | "zip" | "set" | "file";
  /** The console the content proves, when it does. */
  readonly system?: ConsoleChoice;
  /** The content doesn't settle the console: the adult picks one of these. */
  readonly choose?: readonly ConsoleChoice[];
  /** `here`: the same file is already on the device. */
  readonly state: "new" | "here" | "choose" | "no";
  /** Why it can't be imported, or a note, in plain words. */
  readonly note?: string;
}

export interface ImportPick {
  readonly key: string;
  /** The console the adult chose, where one was asked for. */
  readonly system?: string;
}

export interface ImportResult {
  readonly key: string;
  readonly name: string;
  readonly state: "added" | "here" | "choose" | "failed" | "stopped";
  readonly note?: string;
  readonly choose?: readonly ConsoleChoice[];
}

export interface ImportStatus {
  readonly running: boolean;
  /** The file being copied or fetched now. */
  readonly current?: { readonly name: string; readonly done: number; readonly total: number };
  /** Items finished and items asked for. */
  readonly finished: number;
  readonly total: number;
  readonly results: readonly ImportResult[];
}

export interface ImportSources {
  readonly card: { readonly present: boolean };
  readonly home: {
    readonly paired: boolean;
    readonly name?: string;
    readonly reachable: boolean;
  };
}

/** A file the home PC offers. */
export interface Offer {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

/** The home PC's offered files, fetched through the AI service (the one program with a network). */
export interface Offers {
  list(): Promise<readonly Offer[]>;
  piece(id: string, offset: number, length: number): Promise<Uint8Array>;
  done(id: string, ok: boolean): Promise<void>;
}

/** What the shell gives the importer: the parts it must not reach by itself. */
export interface ImportDeps {
  /** Takes a ROM id off every child's approved list, before a file appears under it. */
  forgetRom(id: string): Promise<void>;
  /** Stores a game bundle as an adult game, unapproved. Throws with plain words if it can't. */
  addGame(raw: unknown): Promise<{ state: "added" | "here"; title: string }>;
  /** The home PC, when one is paired and this host can reach it. */
  offers(): Promise<{ name: string; offers: Offers } | null>;
  /** Importing is an adult's; this is asked again before anything lands. */
  adult(): boolean;
}

export interface Importer {
  sources(): Promise<ImportSources>;
  scan(source: ImportSource): Promise<readonly ImportItem[]>;
  /** Starts in the background. Only items of the last scan of that source. */
  start(source: ImportSource, picks: readonly ImportPick[]): Promise<ImportStatus>;
  status(): ImportStatus;
  /** Stops and throws away what was half copied. */
  cancel(): Promise<void>;
}

/** A host that can import makes one of these for its shell. */
export type ImportHost = (deps: ImportDeps) => Importer;
