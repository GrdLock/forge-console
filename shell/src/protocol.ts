/**
 * The shell IPC contract between the launcher and shell main: typed requests and responses.
 * Browser-safe (no Node imports) so the launcher renderer can share it. The mode is never in a
 * request: shell main knows it, and every request is checked against it.
 */

import type { Drawing } from "@forge/game-lib";

export type Mode = "adult" | "kid";
type Empty = Record<never, never>;
export type ApprovalKind = "games" | "roms" | "apps";
export const APPROVAL_KINDS: readonly ApprovalKind[] = ["games", "roms", "apps"];
export type SharingPolicy = "off" | "approved-devices";

export const PROVIDERS = ["claude-subscription", "claude", "openai", "xai", "ollama"] as const;
export type ProviderName = (typeof PROVIDERS)[number];
/** Providers that use an API key (the rest sign in or use a host). */
export const KEY_PROVIDERS = ["claude", "openai", "xai"] as const;
export type KeyProvider = (typeof KEY_PROVIDERS)[number];

export interface GameSummary {
  readonly id: string;
  readonly title: string;
  readonly madeIn: Mode;
  /** Shown to kids when an adult approved a game made in adult mode. */
  readonly approved: boolean;
  readonly versions: number;
  readonly canRefine: boolean;
  readonly canUndo: boolean;
  /** Its hero can be changed to one of this mode's drawings. */
  readonly canDrawHero: boolean;
  readonly updatedAt: number;
  /** A recipe game (game-kit) or a game package (game-lib). */
  readonly kind: "recipe" | "package";
  /** Ships with the device. Can't be refined, undone or deleted. */
  readonly builtin: boolean;
}

/** A retro game (a ROM file an adult put on the device). The file's path never reaches the launcher. */
export interface RomSummary {
  readonly id: string;
  readonly title: string;
  readonly system: string;
  readonly systemName: string;
  /** An adult approved it for kid mode. */
  readonly approved: boolean;
  /** RetroArch and the player for this system are installed. */
  readonly playable: boolean;
}

export interface TimeStatus {
  readonly limitMinutes: number;
  readonly usedMinutes: number;
  readonly remainingMinutes: number;
}

export interface ShellState {
  readonly mode: Mode;
  readonly pinSet: boolean;
  readonly time: TimeStatus;
  /** Seconds until the PIN can be tried again, when locked out. */
  readonly pinLockedSeconds: number;
  /**
   * The device is about to restart into this mode (the OS image, where each mode is its own
   * Linux user). The launcher shows a waiting screen until it does.
   */
  readonly switching?: Mode;
  /** Whether this mode's drawings may be shown to the AI. */
  readonly drawingsToAi: boolean;
}

/** One of the player's drawings. */
export interface DrawingView {
  readonly id: string;
  readonly at: number;
  readonly drawing: Drawing;
  /** Nobody looked yet, it may be used, or it was stopped. */
  readonly state: "new" | "ok" | "stopped";
  /** An adult let it in by hand. */
  readonly allowed: boolean;
  /** For a stopped drawing: what to do about it. */
  readonly message?: string;
}
/** The drawing itself as the hero, or made again to match the game. */
export type HeroWay = "drawn" | "match";

export interface Settings {
  readonly kidDailyMinutes: number;
  readonly sharing: SharingPolicy;
  /** Kids' drawings may be sent to the AI provider, to be checked and drawn again. */
  readonly kidDrawingsToAi: boolean;
}

export interface AccountsView {
  readonly providers: readonly {
    readonly id: ProviderName;
    /** An API key is saved. The key itself is never sent to the launcher. */
    readonly keySaved: boolean;
    readonly needsKey: boolean;
  }[];
  readonly main: ProviderName;
  readonly fallback: ProviderName | null;
  readonly ollamaHost: string;
}

export interface HistoryEntry {
  readonly at: number;
  readonly kind: "request" | "made" | "refined" | "blocked" | "played";
  readonly text: string;
  readonly gameId?: string;
  readonly ok: boolean;
}

export type { BuildView } from "./builds.ts";
import type { BuildView } from "./builds.ts";

export interface PlanView {
  readonly planId: string;
  readonly title: string;
  readonly summary: string;
  readonly template: string;
}

/** Request type -> [request fields, response data]. */
export interface Protocol {
  state: [Empty, ShellState];
  "games.list": [Empty, { games: GameSummary[] }];
  "game.play": [
    { id: string },
    {
      playId: string;
      kind: "recipe" | "package";
      /** The recipe for a recipe game, otherwise null. */
      recipe: unknown;
      /** The checked bundle for a package game, otherwise null. */
      package: unknown;
      title: string;
      /** What the game saved last time in this mode: named numbers (recipes) or a package save. */
      saved: Readonly<Record<string, unknown>> | null;
      /** Play the game's gentle setting: always true in kid mode for a game that has one. */
      gentle: boolean;
    },
  ];
  /** Retro games this mode may see: all of them for an adult, only approved ones for a kid. */
  "retro.list": [Empty, { available: boolean; roms: RomSummary[] }];
  "retro.play": [{ id: string }, { playId: string; title: string }];
  "play.check": [{ playId: string }, { allowed: boolean; time: TimeStatus }];
  "play.stop": [{ playId: string }, { time: TimeStatus }];
  "make.plan": [{ request: string }, PlanView];
  "make.build": [{ planId: string }, { game: GameSummary }];
  /** Game packages (session 14): up to three questions about a request. */
  "make.questions": [{ request: string }, { questions: { question: string; options: string[] }[] }];
  /** The design of a package game, with the player's answers; returns a plan to agree. */
  "make.design": [
    { request: string; answers?: { question: string; answer: string }[]; drawingId?: string },
    { designId: string; title: string; summary: string; style: string },
  ];
  /** Starts building an agreed design in the background. */
  "make.start": [{ designId: string; drawingId?: string; how?: HeroWay }, { build: BuildView }];
  /** This mode's builds, with their stage lines. */
  "make.builds": [Empty, { builds: BuildView[] }];
  /** Plays the newest preview of a build (the levels made so far), as a package play. */
  "make.playPartial": [{ id: string }, DataOf<"game.play">];
  "make.cancel": [{ id: string }, Empty];
  /** An adult lets in a kid's game whose look nobody could check. */
  "make.approve": [{ id: string }, { build: BuildView }];
  "game.refine": [{ id: string; request: string }, { game: GameSummary }];
  /** This mode's drawings, newest first. */
  "drawings.list": [Empty, { drawings: DrawingView[] }];
  /** Keeps a drawing; with an id, in place of that one. */
  "drawings.save": [{ drawing: Drawing; id?: string }, { drawing: DrawingView }];
  "drawings.delete": [{ id: string }, Empty];
  /** Has the AI look at a drawing, where that is allowed. */
  "drawings.check": [{ id: string }, { drawing: DrawingView }];
  /** For an adult: the kids' drawings, and letting one in by hand. */
  "drawings.kids": [Empty, { drawings: DrawingView[] }];
  "drawings.allow": [{ id: string; allowed: boolean }, { drawing: DrawingView }];
  /** A made game gets one of the drawings as its hero; undo takes it back. */
  "game.hero": [{ id: string; drawingId: string; how: HeroWay }, { game: GameSummary }];
  "game.undo": [{ id: string }, { game: GameSummary }];
  "game.delete": [{ id: string }, Empty];
  "mode.enterKid": [Empty, ShellState];
  "mode.enterAdult": [{ pin: string }, ShellState];
  "pin.set": [{ pin: string; oldPin?: string }, ShellState];
  "settings.get": [Empty, Settings];
  "settings.set": [Partial<Settings>, Settings];
  "approvals.get": [{ kind: ApprovalKind }, { ids: string[] }];
  "approvals.set": [{ kind: ApprovalKind; id: string; approved: boolean }, { ids: string[] }];
  "history.list": [Empty, { entries: HistoryEntry[] }];
  "accounts.get": [Empty, AccountsView];
  "accounts.setKey": [{ provider: KeyProvider; key: string }, AccountsView];
  "accounts.clearKey": [{ provider: KeyProvider }, AccountsView];
  "accounts.setChoice": [{ main: ProviderName; fallback: ProviderName | null }, AccountsView];
  "accounts.setOllamaHost": [{ host: string }, AccountsView];
}

export type RequestType = keyof Protocol;
export type RequestOf<T extends RequestType> = { type: T } & Protocol[T][0];
export type DataOf<T extends RequestType> = Protocol[T][1];

export type ErrorCode =
  /** Not allowed in the current mode. */
  | "forbidden"
  /** Wrong PIN, no PIN set, or too many tries. */
  | "pin"
  /** The daily time limit is used up. */
  | "time-limit"
  | "not-found"
  | "invalid"
  /** The game can't run on this device (no RetroArch or no player for its system). */
  | "unavailable"
  /** The AI service could not make it (blocked, down, over budget...). */
  | "ai"
  | "internal";

export type Response<T = unknown> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: ErrorCode;
      readonly message: string;
      /** For code "ai": the AiError kind. */
      readonly kind?: string;
    };

/** A typed client over any transport (Electron IPC, the dev page's fetch, tests). */
export type Send = (request: { type: string }) => Promise<Response>;

export function createClient(send: Send) {
  return async function call<T extends RequestType>(
    type: T,
    fields?: Omit<RequestOf<T>, "type">,
  ): Promise<Response<DataOf<T>>> {
    return (await send({ type, ...fields } as { type: string })) as Response<DataOf<T>>;
  };
}
export type Client = ReturnType<typeof createClient>;
