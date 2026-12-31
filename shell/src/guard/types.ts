/**
 * The guard: everything that decides or protects kid mode and is not a game. The PIN, the mode,
 * the adult's settings and approved lists, the kid activity history, the kid's time used today
 * and the AI keys. The shell asks the guard and never touches that data itself.
 *
 * On a PC (simulator, dev page, tests) the guard runs in the same process (`createLocalGuard`).
 * In the OS image it is a small root helper, and each mode's app is a separate Linux user that
 * reaches it through its own socket (`createGuardServer`, `createRemoteGuard`); what a session
 * may ask is decided by which socket it could open, never by what it says.
 */
import type { Levels } from "../content.ts";
import type {
  AccountsView,
  ApprovalKind,
  BuildBudget,
  ChildCurrent,
  ChildInput,
  ChildPick,
  ChildProfile,
  HistoryEntry,
  Mode,
  ProviderName,
  RouteSetting,
  Settings,
  TimeStatus,
} from "../protocol.ts";

import type { UpdateControl } from "../updates/record.ts";
import type { ArtStamp } from "./art.ts";
import type { Pairing, PairingView } from "@forge/home-link";

export interface GuardState {
  readonly pinSet: boolean;
  /** Seconds until the PIN can be tried again (0 when not locked). */
  readonly pinLockedSeconds: number;
  /** An adult lets kids' drawings be shown to the AI provider. */
  readonly kidDrawings: boolean;
}

/** What the AI service needs: which providers, and their keys. Never sent to a launcher. */
export interface AiAccess {
  readonly main: ProviderName;
  readonly fallback: ProviderName | null;
  readonly keys: {
    readonly anthropic?: string;
    readonly openai?: string;
    readonly xai?: string;
    readonly ollamaHost?: string;
    /** The paired home PC with its token (session 19). */
    readonly home?: Pairing;
    /** Claude Code's credential file (session 23). */
    readonly claudeSignIn?: string;
  };
  /** Which tiers the adult allows (session 19). */
  readonly route: RouteSetting;
  /** Kids' drawings may be shown to the provider. */
  readonly kidDrawings: boolean;
  /** The active child's levels, for a kid's job (see `AiLevels`). Asked again with every message. */
  readonly kidLevels: AiLevels;
}

/** What the AI service needs to keep a kid's game inside the active child's levels. */
export interface AiLevels {
  readonly levels: Levels;
  /** An age band for prompts ("about 7 to 9"). Never a name. */
  readonly band: string;
}

export interface Guard {
  /** The mode this session runs in. Every doubt is kid mode. */
  mode(): Mode;
  /**
   * The mode the device is about to restart into, once a switch was accepted. Only where each
   * mode is its own Linux user; in one process the mode just changes and this stays undefined.
   */
  switching(): Mode | undefined;
  state(): Promise<GuardState>;
  /**
   * Adult to kid, handing the device to one child (default: the last one). Needs a PIN to
   * exist, so there is a way back.
   */
  enterKid(childId?: string): Promise<void>;
  /** Kid to adult: resolves only for the right PIN (wrong tries lock it for a while). */
  enterAdult(pin: string): Promise<void>;
  /** Set a first PIN, or change it with the old one. */
  setPin(pin: string, oldPin?: string): Promise<void>;

  settings(): Promise<Settings>;
  saveSettings(next: Settings): Promise<void>;
  /**
   * What the adult set for building games, and what this month's builds cost. Both sessions may
   * ask (a kid's build follows the adult's profile and cap) and add a build's cost; neither the
   * numbers nor the settings behind them ever reach a kid's launcher.
   */
  readonly budget: {
    get(): Promise<BuildBudget>;
    /** Adds what a finished build cost, in dollars. */
    spend(usd: number): Promise<void>;
  };
  /** A child's approved list (default: the active child's). */
  approvals(kind: ApprovalKind, childId?: string): Promise<string[]>;
  setApproval(
    kind: ApprovalKind,
    id: string,
    approved: boolean,
    childId?: string,
  ): Promise<string[]>;
  /**
   * Takes one id off every child's approved list (session 20: before an import puts a file under
   * it, so an approval of an older file can't fall on a new one).
   */
  forgetApproval(kind: ApprovalKind, id: string): Promise<void>;
  /** What the active child asked for and made. The guard stamps the time. */
  addHistory(entry: Omit<HistoryEntry, "at">): Promise<void>;
  /** A child's history (default: the active child's). */
  history(childId?: string): Promise<HistoryEntry[]>;

  /** Children: profiles, the levels, and who is playing (session 18). */
  readonly children: {
    /** Every child in full. Adults only: the server never lets a kid session ask. */
    list(): Promise<ChildProfile[]>;
    /** Names and colours for the picker. */
    pick(): Promise<ChildPick[]>;
    /** The active child, or the strict guest when nothing can be trusted. */
    current(): Promise<ChildCurrent>;
    save(input: ChildInput): Promise<ChildProfile[]>;
    remove(id: string): Promise<ChildProfile[]>;
    setPin(id: string, pin: string | null): Promise<ChildProfile[]>;
    /** Kid mode: change who is playing, with that child's player PIN. */
    switch(id: string, pin: string): Promise<ChildCurrent>;
  };

  /** The active child's play time today against their daily limit. */
  readonly time: {
    status(): Promise<TimeStatus>;
    /** Start counting, or keep counting. */
    tick(): Promise<TimeStatus>;
    /** Stop counting after adding the time since the last tick. */
    pause(): Promise<TimeStatus>;
  };

  /** Which picture files a kid-made game may carry (see `art.ts`). */
  readonly art: {
    /** The art check passed these files. Only the AI service may say so. */
    stamp(stamp: ArtStamp): Promise<void>;
    /** An adult lets one file in (or no longer), having looked at it. */
    allow(hash: string, allowed: boolean): Promise<void>;
    /** Whether a kid-made game may carry exactly these files. */
    covers(assets: readonly string[]): Promise<boolean>;
  };

  /** The root side of updating (session 21). */
  readonly update: UpdateControl;

  /**
   * Factory reset and the recovery code (session 22). Adults only: the server refuses both other
   * sockets, and a kid session can't get here from the launcher either.
   */
  readonly reset: {
    /**
     * Erase the console: everything on the data partition. With a PIN set the PIN must be right
     * (the usual lock of wrong tries); with none, none is asked. The root side then restarts into
     * recovery, which erases.
     */
    factory(pin: string | undefined): Promise<void>;
    /** A new recovery code for the adult PIN, replacing any old one. It is returned once. */
    makeCode(pin: string): Promise<string>;
    /** Whether a recovery code exists, never the code. */
    codeState(): Promise<{ made: boolean }>;
  };

  readonly accounts: {
    view(): Promise<AccountsView>;
    setKey(provider: string, key: string): Promise<void>;
    clearKey(provider: string): Promise<void>;
    setChoice(main: string, fallback: string | null): Promise<void>;
    setOllamaHost(host: string): Promise<void>;
  };
  /**
   * The paired home PC (session 19). Its token is kept like the AI keys and never shown. A
   * pairing is saved only while an adult has armed it (10 minutes) and the device is in adult
   * mode; on the device only the AI service saves one, straight from its own socket.
   */
  readonly home: {
    view(): Promise<PairingView | null>;
    /** An adult is about to pair: a pairing may be saved for the next 10 minutes. */
    arm(): Promise<void>;
    save(pairing: unknown): Promise<void>;
    forget(): Promise<void>;
  };
  /**
   * The Claude subscription sign-in (session 23), kept like the AI keys and never shown. A new
   * one is saved only while an adult has armed it and the device is in adult mode; on the device
   * only the AI service saves or refreshes one, straight from its own socket.
   */
  readonly signIn: {
    /** An adult is signing in: a sign-in may be saved for the next 15 minutes. */
    arm(): Promise<void>;
    save(credentials: unknown): Promise<void>;
    /** A refresh (or null: it ended), taken only if `was` still names the stored one. */
    update(was: string, next: string | null): Promise<void>;
    forget(): Promise<void>;
  };
  /**
   * Providers and keys for an AI service this process starts itself. A session in the OS image
   * is refused: there the AI service is another Linux user and asks the guard on its own socket.
   */
  aiAccess(): Promise<AiAccess>;
  /** Text with any saved key removed, for error messages. */
  scrub(text: string): Promise<string>;
}
