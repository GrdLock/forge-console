/**
 * The shell IPC contract between the launcher and shell main: typed requests and responses.
 * Browser-safe (no Node imports) so the launcher renderer can share it. The mode is never in a
 * request: shell main knows it, and every request is checked against it.
 */

import type {
  ImportItem,
  ImportPick,
  ImportSource,
  ImportSources,
  ImportStatus,
} from "./import/types.ts";
import type { Drawing } from "@forge/game-lib";
import type { Levels, PresetId } from "./content.ts";
import type { UpdateView } from "./updates/types.ts";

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

/** The colours a child's badge can be (names, so the launcher picks the shades). */
export const CHILD_COLOURS = ["orange", "blue", "green", "purple", "pink", "teal"] as const;
export type ChildColour = (typeof CHILD_COLOURS)[number];
export const MAX_CHILDREN = 6;
export const MAX_CHILD_NAME = 24;

/** A child as an adult sees and edits it. */
export interface ChildProfile {
  readonly id: string;
  readonly name: string;
  readonly colour: ChildColour;
  /** The age preset the levels came from, or "custom" once an adult edited a level. */
  readonly preset: PresetId | "custom";
  readonly levels: Levels;
  readonly dailyMinutes: number;
  /** A player PIN is set (the PIN itself is never sent). */
  readonly hasPlayerPin: boolean;
}

/** A child as the "Who's playing?" picker shows it: no levels, no settings. */
export interface ChildPick {
  readonly id: string;
  readonly name: string;
  readonly colour: ChildColour;
  readonly current: boolean;
  /** Can be chosen from kid mode (needs the player PIN); otherwise a grown-up has to hand over. */
  readonly canPick: boolean;
}

/** The child whose profile is in force, as the shell and the kid's own launcher see it. */
export interface ChildCurrent {
  readonly id: string;
  readonly name: string;
  readonly colour: ChildColour;
  readonly levels: Levels;
  /** The words for the AI's prompts: an age band, never a name. */
  readonly band: string;
  readonly dailyMinutes: number;
  /** This child owns what the kid store held before children existed (moved on first start). */
  readonly ownsLegacy: boolean;
}

/** What an adult sends to add or change a child (no `id` adds). */
export interface ChildInput {
  readonly id?: string;
  readonly name: string;
  readonly colour: ChildColour;
  readonly preset: PresetId | "custom";
  readonly levels: Levels;
  readonly dailyMinutes: number;
}

/** What the player chose before describing a game: a kind (an id from `GAME_TYPES`) and a look. */
export interface GamePickRequest {
  readonly type: string;
  readonly style?: string;
}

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
  /** The 2D or 3D tag on the cover, and the game's family (a recipe game is "recipe", 3D). */
  readonly dimension: "2d" | "3d";
  readonly family: string;
  /** A recipe game (game-kit) or a game package (game-lib). */
  readonly kind: "recipe" | "package";
  /** Ships with the device. Can't be refined, undone or deleted. */
  readonly builtin: boolean;
  /** Adult view only: it came from a card or the home PC, so its ratings weren't checked here. */
  readonly imported?: true;
  /**
   * Adult view only: the game's declared content levels, or null when it was made before
   * content ratings ("can't be given to a child yet").
   */
  readonly content?: Levels | null;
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
  /** The child whose profile is in force (kid mode: who is playing). */
  readonly child: { readonly id: string; readonly name: string; readonly colour: ChildColour };
  /** How many children there are, so the launcher knows whether to offer the picker. */
  readonly children: number;
  /**
   * The device is about to restart into this mode (the OS image, where each mode is its own
   * Linux user). The launcher shows a waiting screen until it does.
   */
  readonly switching?: Mode;
  /** Whether this mode's drawings may be shown to the AI. */
  readonly drawingsToAi: boolean;
  /** Adult mode only: the Claude sign-in stopped working and needs doing again. */
  readonly signInEnded?: boolean;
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
  /** For an adult's list: whose drawing. */
  readonly child?: string;
  /** For a stopped drawing: what to do about it. */
  readonly message?: string;
}
/** The drawing itself as the hero, or made again to match the game. */
export type HeroWay = "drawn" | "match";

/** How much the AI may be asked to do for one game (session 16's profiles). */
export const BUILD_PROFILES = ["quick", "standard", "deep"] as const;
export type BuildProfile = (typeof BUILD_PROFILES)[number];
export const MAX_MONTHLY_CAP_USD = 1000;
export const MAX_GAMES_PER_MONTH = 100;

/** What the adult set for building games: the profile, the month's dollar cap and the games expected. */
export interface BuildBudget {
  readonly profile: BuildProfile;
  readonly monthlyCapUsd: number;
  readonly gamesPerMonth: number;
  /** What builds cost so far this month, in dollars. */
  readonly spentUsd: number;
}

export interface Settings {
  readonly kidDailyMinutes: number;
  /** The profile new builds use (kid mode gets whatever this is). */
  readonly buildProfile: BuildProfile;
  readonly monthlyCapUsd: number;
  readonly gamesPerMonth: number;
  readonly sharing: SharingPolicy;
  /** Kids' drawings may be sent to the AI provider, to be checked and drawn again. */
  readonly kidDrawingsToAi: boolean;
  /** Where games are made (session 19): the cloud, the home PC, and whether kids may use the PC. */
  readonly route: RouteSetting;
}

/**
 * Which tiers an adult allows. The cloud is on by default. Building on the home PC is
 * experimental (session 19 left it unfinished): off by default, adults only, and a kid's game is
 * never made there whatever this says.
 */
export interface RouteSetting {
  readonly cloud: boolean;
  readonly homeBuilds: boolean;
}

/** The Claude subscription sign-in: nothing of it but whether there is one. */
export type ClaudeSignInState = "none" | "signed-in" | "ended";

export interface AccountsView {
  readonly claude: ClaudeSignInState;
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

/** What a build is expected to cost, and what the month's limit says about it (adult only). */
export interface BuildEstimate {
  readonly family: string;
  readonly profile: BuildProfile;
  readonly usdLow: number;
  readonly usdHigh: number;
  readonly minutesLow: number;
  readonly minutesHigh: number;
  /** The one rough figure ("about N minutes") every screen shows for this profile and family. */
  readonly minutes: number;
  /** False when no game of this family was measured in this profile: the range is the whole profile's. */
  readonly measured: boolean;
  /** The most a game may cost: the monthly limit over the games expected, never under the 90th percentile. */
  readonly perGameUsd: number;
  readonly leftUsd: number;
  readonly spentUsd: number;
  readonly monthlyCapUsd: number;
  readonly covered: boolean;
}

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
  /**
   * A game's own picture for its cover (a small image as a data URL), or none, when the game has
   * no picture and the launcher draws one. Only for a game this mode may see.
   */
  "game.cover": [{ id: string }, { cover: string | null }];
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
  /** Session 20: games and ROMs from the microSD card or the home PC. Adults only. */
  "import.sources": [Empty, ImportSources];
  "import.scan": [{ source: ImportSource }, { items: ImportItem[] }];
  "import.start": [{ source: ImportSource; picks: ImportPick[] }, ImportStatus];
  "import.status": [Empty, ImportStatus];
  "import.cancel": [Empty, ImportStatus];
  /** Updating (session 21), adults only. Refused while a game runs, all but `update.state`. */
  "update.state": [Empty, UpdateView];
  "update.check": [Empty, UpdateView];
  "update.download": [{ key: string }, UpdateView];
  "update.cancel": [Empty, UpdateView];
  "update.install": [Empty, UpdateView];
  "update.restart": [Empty, UpdateView];
  "update.seen": [{ id: string }, UpdateView];
  /**
   * Factory reset and the recovery code (session 22), adults only. A reset takes the PIN (none
   * when no PIN is set) and restarts into recovery, which erases; refused while a game runs.
   */
  "reset.factory": [{ pin?: string }, Empty];
  /** A new recovery code for the PIN. The code is in this answer and nowhere else, once. */
  "recovery.code.make": [{ pin: string }, { code: string }];
  "recovery.code.state": [Empty, { made: boolean }];
  "retro.list": [Empty, { available: boolean; roms: RomSummary[] }];
  "retro.play": [{ id: string }, { playId: string; title: string }];
  "play.check": [{ playId: string }, { allowed: boolean; time: TimeStatus }];
  "play.stop": [{ playId: string }, { time: TimeStatus }];
  "make.plan": [{ request: string }, PlanView];
  "make.build": [{ planId: string }, { game: GameSummary }];
  /** Game packages (session 14): up to three questions about a request. */
  /** The kinds of game this mode may choose from (session 17b); a kid's follow the child's levels. */
  "make.types": [
    Empty,
    {
      types: {
        id: string;
        dimension: "2d" | "3d";
        label: string;
        dot: string;
        /** Only the cloud makes it, and the cloud isn't the route now (session 19). */
        needsInternet?: true;
      }[];
    },
  ];
  "make.questions": [
    { request: string; pick?: GamePickRequest },
    { questions: { question: string; options: string[] }[] },
  ];
  /** The design of a package game, with the player's answers; returns a plan to agree. */
  "make.design": [
    {
      request: string;
      answers?: { question: string; answer: string }[];
      drawingId?: string;
      pick?: GamePickRequest;
    },
    {
      designId: string;
      title: string;
      summary: string;
      style: string;
      family: string;
      /** The characters of the plan: names and roles. */
      cast: { name: string; role: string }[];
      /** About how long the build takes, in minutes (never money: kids see this too). */
      minutes: number;
    },
  ];
  /**
   * What a build of an agreed design costs and whether the month's limit covers it. Adult only:
   * kid mode never sees money.
   */
  "make.estimate": [{ designId: string; profile?: string }, BuildEstimate];
  /**
   * Starts building an agreed design in the background. An adult may pick a profile and, when the
   * month's limit doesn't cover it, say `anyway` (this once). A kid's build always follows the
   * adult's settings and, over the limit, waits for a grown-up (state "held").
   */
  "make.start": [
    { designId: string; drawingId?: string; how?: HeroWay; profile?: string; anyway?: boolean },
    { build: BuildView; where?: "cloud" | "home" },
  ];
  /** This mode's builds, with their stage lines. */
  "make.builds": [Empty, { builds: BuildView[] }];
  /** Plays the newest preview of a build (the levels made so far), as a package play. */
  "make.playPartial": [{ id: string }, DataOf<"game.play">];
  "make.cancel": [{ id: string }, Empty];
  /** For an adult: the kids' builds that wait for a grown-up (not started, or not yet looked at). */
  "make.kidBuilds": [Empty, { builds: BuildView[] }];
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
  /** An adult hands the device to one child. */
  "mode.enterKid": [{ childId?: string }, ShellState];
  "children.list": [Empty, { children: ChildProfile[] }];
  /** The picker: names and colours only, for both modes. */
  "children.pick": [Empty, { children: ChildPick[] }];
  "children.save": [{ child: ChildInput }, { children: ChildProfile[] }];
  "children.remove": [{ id: string }, { children: ChildProfile[] }];
  /** Sets or (with null) removes a child's player PIN. */
  "children.setPin": [{ id: string; pin: string | null }, { children: ChildProfile[] }];
  "child.current": [Empty, { child: ChildCurrent }];
  /** Kid mode: change who is playing, with that child's player PIN. */
  "child.switch": [{ id: string; pin: string }, ShellState];
  "mode.enterAdult": [{ pin: string }, ShellState];
  "pin.set": [{ pin: string; oldPin?: string }, ShellState];
  "settings.get": [Empty, Settings];
  /** For an adult: the profile, the month's limit and what builds cost so far this month. */
  "budget.get": [Empty, BuildBudget];
  "settings.set": [Partial<Omit<Settings, "route">> & { route?: Partial<RouteSetting> }, Settings];
  "approvals.get": [{ kind: ApprovalKind; childId?: string }, { ids: string[] }];
  "approvals.set": [
    { kind: ApprovalKind; id: string; approved: boolean; childId?: string },
    { ids: string[] },
  ];
  "history.list": [{ childId?: string }, { entries: HistoryEntry[] }];
  "accounts.get": [Empty, AccountsView];
  "accounts.setKey": [{ provider: KeyProvider; key: string }, AccountsView];
  "accounts.clearKey": [{ provider: KeyProvider }, AccountsView];
  "accounts.setChoice": [{ main: ProviderName; fallback: ProviderName | null }, AccountsView];
  "accounts.setOllamaHost": [{ host: string }, AccountsView];
  /**
   * Signing in to a Claude subscription (session 23), all adult only. `start` gives the address
   * of Anthropic's sign-in page; `code` is what that page shows afterwards.
   */
  "claude.start": [Empty, { url: string }];
  "claude.code": [{ code: string }, AccountsView];
  "claude.cancel": [Empty, AccountsView];
  "claude.signOut": [Empty, AccountsView];
  /**
   * The home PC (session 19), all adult only: what is paired, the route setting, and what each
   * tier can do now. Kid mode never sees the PC, its address, the route or money.
   */
  "home.get": [Empty, HomeView];
  /** Looks for Forge Home helpers on the network (one broadcast). */
  "home.find": [Empty, { found: { id: string; name: string; address: string; port: number }[] }];
  /** Pairs with the code the PC shows. */
  "home.pair": [{ address: string; port?: number; code: string }, HomeView];
  "home.forget": [Empty, HomeView];
  /** An adult moves a waiting build (theirs or a child's) to the other tier. */
  "make.retier": [{ id: string; tier: "cloud" | "home" }, { build: BuildView }];
}

/** The home PC as an adult's launcher sees it: never the token or the certificate. */
export interface HomeView {
  readonly paired: {
    readonly name: string;
    readonly address: string;
    readonly pairedAt: number;
  } | null;
  readonly route: RouteSetting;
  /** What can make a game right now. */
  readonly now: {
    readonly cloud: boolean;
    /** none, ready, busy, no-model, starting, no-ollama, away, refused, off. */
    readonly home: string;
    readonly model?: string;
  };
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
  /** The build is not covered by this month's limit; an adult may go ahead anyway. */
  | "over-limit"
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

export type {
  ConsoleChoice,
  ImportItem,
  ImportPick,
  ImportResult,
  ImportSource,
  ImportSources,
  ImportStatus,
} from "./import/types.ts";
export type { UpdateSourceId, UpdateView } from "./updates/types.ts";
