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
import type {
  AccountsView,
  ApprovalKind,
  BuildBudget,
  HistoryEntry,
  Mode,
  ProviderName,
  Settings,
  TimeStatus,
} from "../protocol.ts";

import type { ArtStamp } from "./art.ts";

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
  };
  /** Kids' drawings may be shown to the provider. */
  readonly kidDrawings: boolean;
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
  /** Adult to kid. Needs a PIN to exist, so there is a way back. */
  enterKid(): Promise<void>;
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
  approvals(kind: ApprovalKind): Promise<string[]>;
  setApproval(kind: ApprovalKind, id: string, approved: boolean): Promise<string[]>;
  /** What was asked for and made in kid mode. The guard stamps the time. */
  addHistory(entry: Omit<HistoryEntry, "at">): Promise<void>;
  history(): Promise<HistoryEntry[]>;

  /** The kid's play time today against the adult's daily limit. */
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

  readonly accounts: {
    view(): Promise<AccountsView>;
    setKey(provider: string, key: string): Promise<void>;
    clearKey(provider: string): Promise<void>;
    setChoice(main: string, fallback: string | null): Promise<void>;
    setOllamaHost(host: string): Promise<void>;
  };
  /**
   * Providers and keys for an AI service this process starts itself. A session in the OS image
   * is refused: there the AI service is another Linux user and asks the guard on its own socket.
   */
  aiAccess(): Promise<AiAccess>;
  /** Text with any saved key removed, for error messages. */
  scrub(text: string): Promise<string>;
}
