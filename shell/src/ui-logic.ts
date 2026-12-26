/**
 * The launcher's small decisions as plain functions (session 17): which step of a build it is on,
 * how to say a time or a price, what the plan screen tells an adult about the month's limit, and a
 * colour for a game's cover. Browser-safe, so the launcher page and the tests share it.
 */
import type { ImportItem, ImportResult } from "./import/types.ts";
import {
  AXES,
  type Axis,
  fits,
  HARD_MAX,
  LEVEL_WORDS,
  type Levels,
  needsText,
  PRESETS,
  type PresetId,
} from "@forge/game-lib/content";
import type { BuildEstimate, BuildView, GameSummary, Mode } from "./protocol.ts";

export const BUILD_STEPS = ["Foundations", "Levels", "Checking", "Ready"] as const;

/**
 * Which of `BUILD_STEPS` a build is at (0 to 3), or -1 while it has not started (queued, or
 * waiting for a grown-up). Read from the stage line the shell keeps in plain words.
 */
export function stepOf(b: Pick<BuildView, "state" | "stage">): number {
  if (b.state === "ready" || b.state === "needs-approval") return 3;
  if (b.state === "queued" || b.state === "held") return -1;
  const s = b.stage.toLowerCase();
  if (/ready to play$|^ready/.test(s)) return 3;
  if (/check|look|fix/.test(s)) return 2;
  if (/level|painting|painted|teaching|code/.test(s)) return 1;
  return 0;
}

export function minutesText(minutes: number): string {
  return `about ${minutes} minutes`;
}

/** "under a minute", "3 minutes", "1 hour 5 minutes". */
export function elapsedText(startedAt: number, now: number): string {
  const m = Math.max(0, Math.floor((now - startedAt) / 60000));
  if (m < 1) return "under a minute";
  if (m < 60) return m === 1 ? "1 minute" : `${m} minutes`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${h === 1 ? "1 hour" : `${h} hours`}${rest ? ` ${rest} min` : ""}`;
}

export const money = (usd: number): string =>
  `$${usd >= 100 ? usd.toFixed(0) : usd.toFixed(2).replace(/\.00$/, "")}`;

export interface PlanAdvice {
  /** "About $3 to $5 and 4 to 6 minutes". */
  readonly range: string;
  /** Said when no game of this kind was measured in the profile. */
  readonly unmeasured: string | null;
  /** "The most this game may cost is $6.97; $14 is left this month." */
  readonly limit: string;
  /** Said when the month's limit does not cover the build. */
  readonly warning: string | null;
  readonly covered: boolean;
}

const FAMILY_WORDS: Readonly<Record<string, string>> = {
  platformer: "platformer",
  racing: "racing",
  adventure: "adventure",
  shooter: "shooter",
  horror: "night-survival",
  custom: "one-of-a-kind",
};

/** What the plan screen says to an adult about cost, time and the month's limit. */
export function planAdvice(e: BuildEstimate): PlanAdvice {
  const usd =
    e.usdLow === e.usdHigh ? money(e.usdLow) : `${money(e.usdLow)} to ${money(e.usdHigh)}`;
  const min =
    e.minutesLow === e.minutesHigh
      ? `${e.minutesLow} minutes`
      : `${e.minutesLow} to ${e.minutesHigh} minutes`;
  const kind = FAMILY_WORDS[e.family] ?? "this kind of";
  const profile = e.profile.charAt(0).toUpperCase() + e.profile.slice(1);
  return {
    range: `About ${usd} and ${min}`,
    unmeasured: e.measured
      ? null
      : `No ${kind} game has been measured in ${profile} yet, so this is the whole range for ${profile}.`,
    limit: `The most this game may cost is ${money(e.perGameUsd)}. ${money(e.leftUsd)} of ${money(e.monthlyCapUsd)} is left this month.`,
    warning: e.covered
      ? null
      : e.leftUsd <= 0
        ? `This month's limit of ${money(e.monthlyCapUsd)} is used up.`
        : `This month's limit doesn't cover a ${profile} game of this kind: it may cost up to ${money(e.perGameUsd)} and ${money(e.leftUsd)} is left.`,
    covered: e.covered,
  };
}

/** The stage line a launcher badge shows for a build, short enough for the top bar. */
export function badgeText(b: Pick<BuildView, "title" | "state" | "stage" | "error">): string {
  if (b.state === "ready") return `${b.title} is ready!`;
  if (b.state === "held") return `${b.title}: waiting for a grown-up`;
  if (b.state === "needs-approval") return `${b.title}: waiting for a grown-up`;
  if (b.state === "failed") return `${b.title}: didn't work out`;
  if (b.state === "queued") return `${b.title}: waiting to start`;
  return `${b.title}: ${b.stage}`;
}

/** A build is going (the badge shows it and the screen keeps looking). */
export const isActive = (b: Pick<BuildView, "state">): boolean =>
  b.state === "queued" || b.state === "running";

/** The build the badge is about: one that is going, else one just finished or waiting. */
export function badgeBuild(builds: readonly BuildView[]): BuildView | undefined {
  const shown = builds.filter((b) => b.state !== "cancelled");
  return (
    shown.find((b) => b.state === "running") ??
    shown.find((b) => b.state === "queued") ??
    shown.find((b) => b.state === "held" || b.state === "needs-approval") ??
    shown.find((b) => b.state === "ready" || b.state === "failed")
  );
}

/**
 * What the buttons on a game's card may do. X changes the game only where the shell says it can
 * (a kid's own games: `canRefine`); Y deletes, for an adult, and never a game that ships with the
 * device. Kid mode has no Y.
 */
export function cardActions(
  g: Pick<GameSummary, "canRefine" | "builtin">,
  mode: Mode,
): { readonly change: boolean; readonly remove: boolean } {
  return { change: g.canRefine, remove: mode === "adult" && !g.builtin };
}

/** A colour (hue, 0 to 359) for a game's cover, the same for the same title. */
export function coverHue(title: string): number {
  let h = 7;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// --- children and content levels (session 18) ----------------------------------------------

/** One axis's level in plain words, for an adult's stepper. */
export const levelWords = (axis: Axis, level: number): string =>
  LEVEL_WORDS[axis][Math.max(0, Math.min(3, level))] ?? "";

/** Whether an axis can go up: never past what kid mode allows. */
export const canRaise = (levels: Levels, axis: Axis): boolean => levels[axis] < HARD_MAX[axis];

/** Steps one axis by one and holds it between 0 and the hard maximum. */
export function stepLevel(levels: Levels, axis: Axis, by: 1 | -1): Levels {
  const next = Math.max(0, Math.min(HARD_MAX[axis], levels[axis] + by));
  return { ...levels, [axis]: next };
}

/** Which age preset the levels equal, or "custom". */
export function presetFor(levels: Levels): PresetId | "custom" {
  return PRESETS.find((p) => AXES.every((a) => p.levels[a] === levels[a]))?.id ?? "custom";
}

/**
 * What an adult is told about a game and a child: nothing when it fits, "made before content
 * ratings" when it declares nothing, and the axes it goes past otherwise.
 */
export function gameNote(content: Levels | null | undefined, child: Levels, name: string): string {
  if (content === undefined) return "";
  if (content === null) return "Made before content ratings; can't be given to a child yet.";
  const fit = fits(child, content);
  return fit.ok
    ? ""
    : `Hidden from ${name}: ${needsText(fit.blocked, content)} is above their levels.`;
}

/** The time a child's limit reads as: "no limit", "45 minutes a day". */
export const limitText = (minutes: number): string =>
  minutes === 0 ? "no play time" : `${minutes} minutes a day`;

// --- the home shelf (session 17b) ---------------------------------------------------------------

export type ShelfTab = "games" | "retro" | "approved";

/**
 * The shelf tabs a mode shows. Kid mode: its games and the approved retro games; never an
 * approvals shelf. Adult mode adds "Kid's approved". There is no Android tab until the device
 * has an approved-apps request to fill it.
 */
export function shelfTabs(mode: Mode): readonly ShelfTab[] {
  return mode === "kid" ? ["games", "retro"] : ["games", "retro", "approved"];
}

export const TAB_NAMES: Readonly<Record<ShelfTab, string>> = {
  games: "My Games",
  retro: "Retro",
  approved: "Kid's approved",
};

/** L and R: the next tab, wrapping round. */
export function nextTab(tabs: readonly ShelfTab[], at: ShelfTab, by: 1 | -1): ShelfTab {
  const i = Math.max(0, tabs.indexOf(at));
  return tabs[(i + by + tabs.length) % tabs.length]!;
}

export const TILE = 236;
export const TILE_GAP = 20;

/** One carousel tile's place: how far forward it is, how far it is turned, and whether it is the chosen one. */
export interface Pose {
  readonly z: number;
  readonly rotY: number;
  readonly selected: boolean;
  /** Whether it gets a floor reflection (the chosen tile and two on each side). */
  readonly reflect: boolean;
  /** Whether it is close enough to be drawn in full (the rest are empty frames until near). */
  readonly near: boolean;
}

/** Tile `i` of a shelf whose chosen tile is `sel`: the mockup's pose, as plain numbers. */
export function poseOf(i: number, sel: number): Pose {
  const d = i - sel;
  if (d === 0) return { z: 90, rotY: 0, selected: true, reflect: true, near: true };
  return {
    z: -Math.abs(d) * 24,
    rotY: d < 0 ? 24 : -24,
    selected: false,
    reflect: Math.abs(d) <= 2,
    near: Math.abs(d) <= 4,
  };
}

/** The CSS transform for a pose (the only thing that changes when the choice moves). */
export const poseTransform = (p: Pose): string => `translateZ(${p.z}px) rotateY(${p.rotY}deg)`;

/** How far the row slides left so the chosen tile stays in the first two slots. */
export const rowOffset = (sel: number): number => Math.max(0, sel - 1) * (TILE + TILE_GAP);

/** Moves the choice by one and stops at the ends (no wrapping: the first tile is Make a game). */
export const moveChoice = (sel: number, by: 1 | -1, count: number): number =>
  Math.max(0, Math.min(Math.max(0, count - 1), sel + by));

export type CoverScene = "hills" | "road" | "sky" | "path" | "night";

export interface CoverSpec {
  readonly dim: "2D" | "3D";
  readonly scene: CoverScene;
  readonly sky: string;
  readonly sun: string;
  readonly hill: string;
  readonly ground: string;
  readonly hero: string;
}

const SCENE_OF: Readonly<Record<string, CoverScene>> = {
  platformer: "hills",
  racing: "road",
  shooter: "sky",
  adventure: "path",
  horror: "night",
};

/**
 * A generated cover for a game with no picture of its own: five colours from the title (the same
 * for the same title) and a scene from its family, as the mockup's illustrated tiles.
 */
export function coverFor(g: {
  readonly title: string;
  readonly dimension: "2d" | "3d";
  readonly family: string;
}): CoverSpec {
  const hue = coverHue(g.title);
  const night = g.family === "horror";
  const hsl = (dh: number, s: number, l: number) => `hsl(${(hue + dh) % 360} ${s}% ${l}%)`;
  return {
    dim: g.dimension === "3d" ? "3D" : "2D",
    scene: SCENE_OF[g.family] ?? "hills",
    sky: night ? hsl(0, 35, 14) : hsl(0, 62, 62),
    sun: night ? hsl(0, 15, 90) : hsl(40, 90, 78),
    hill: night ? hsl(0, 30, 26) : hsl(120, 38, 42),
    ground: night ? hsl(0, 30, 18) : hsl(25, 42, 34),
    hero: hsl(180, 75, 66),
  };
}

const KIND_TITLES: Readonly<Record<string, string>> = {
  platformer: "Platformer",
  shooter: "Shooter",
  adventure: "Adventure",
  racing: "Racing",
  horror: "Night survival",
  recipe: "Classic game",
  custom: "Original game",
};

/** The line under the chosen tile: "Racing · made by a grown-up". */
export function gameMeta(
  g: Pick<GameSummary, "family" | "builtin" | "madeIn">,
  fresh: boolean,
): string {
  const who = g.builtin
    ? "comes with Forge"
    : g.madeIn === "kid"
      ? "made in kid mode"
      : "made by a grown-up";
  return [KIND_TITLES[g.family] ?? "Game", who, ...(fresh ? ["new"] : [])].join(" · ");
}

// ---- the Making screen (session 17b) ----------------------------------------------------------

export interface MakingStage {
  readonly label: string;
  readonly state: "done" | "now" | "todo";
}

export interface MakingProgress {
  readonly stages: readonly MakingStage[];
  /** "4 of 6" for the stage in hand, or "" when none is. */
  readonly count: string;
  /** 0 to 1: finished stages, plus a little for the one in hand. */
  readonly fraction: number;
  /** "About 3 minutes left", "About a minute left", "Taking a little longer than usual" or "". */
  readonly left: string;
}

/**
 * The stage list, the bar and the time left, from what the build exposes. The time is the rough
 * figure every screen uses (`minutes`) less the time spent, never negative; past it, a kind
 * "taking longer" line instead of a number.
 */
export function makingProgress(
  b: Pick<
    BuildView,
    "state" | "minutes" | "startedAt" | "levelNames" | "levelsDone" | "phase" | "preview"
  >,
  now: number,
): MakingProgress {
  const levels = b.levelNames?.length
    ? b.levelNames
    : Array.from({ length: Math.max(1, b.preview?.of ?? 1) }, () => "");
  const labels = [
    "Rules and foundations",
    ...levels.map((n, i) => (n ? `Level ${i + 1}: ${n}` : `Level ${i + 1}`)),
    "Checking the whole game",
    "Looking at the pictures",
  ];
  const ready = b.state === "ready" || b.state === "needs-approval" || b.phase === "ready";
  const going = b.state === "running";
  const done = Math.min(levels.length, b.levelsDone ?? 0);
  // the index of the stage in hand
  let at = -1;
  if (ready) at = labels.length;
  else if (going || b.phase) {
    if (b.phase === "looking") at = labels.length - 1;
    else if (b.phase === "checking") at = labels.length - 2;
    else if (b.phase === "levels") at = 1 + Math.min(levels.length - 1, done);
    else at = 0;
  }
  const stages = labels.map((label, i): MakingStage => ({
    label,
    state: i < at ? "done" : i === at && !ready ? "now" : "todo",
  }));
  const fraction = ready ? 1 : at < 0 ? 0 : Math.min(0.97, (at + 0.4) / labels.length);
  const count = at >= 0 && at < labels.length ? `${at + 1} of ${labels.length}` : "";
  let left = "";
  if (going && b.minutes) {
    const remaining = b.minutes * 60000 - Math.max(0, now - b.startedAt);
    if (remaining <= 0) left = "Taking a little longer than usual";
    else {
      const m = Math.ceil(remaining / 60000);
      left = m <= 1 ? "About a minute left" : `About ${m} minutes left`;
    }
  }
  return { stages, count, fraction, left };
}

/**
 * The line at the bottom of the plan screen in kid mode, worded to fit this child's levels: it
 * never promises "never scary" to a child who may see scary things. Adults get none.
 */
export function kidTip(levels: Pick<Levels, "scary">): string {
  if (levels.scary <= 0) return "Kid mode keeps everything gentle and friendly.";
  if (levels.scary === 1) return "Kid mode keeps it silly-spooky, never scary.";
  return "Kid mode keeps scares mild and playful.";
}

/** What the home PC can do now, in words for an adult (session 19). */
export function homeStateWords(state: string, model?: string): string {
  switch (state) {
    case "ready":
      return model ? `Ready: ${model}` : "Ready";
    case "busy":
      return "Busy making something";
    case "no-model":
      return "No model chosen on the PC";
    case "starting":
      return "Starting up";
    case "no-ollama":
      return "Ollama isn't installed on the PC";
    case "refused":
      return "The PC no longer knows this handheld";
    case "off":
      return "Turned off";
    case "none":
      return "Not paired";
    default:
      return "Not answering";
  }
}

// --- importing (session 20) ---------------------------------------------------------------------

/** A file's size in words. */
export function sizeWords(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return mb < 1000
    ? `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
    : `${(mb / 1024).toFixed(1)} GB`;
}

/** The word on a row of the import list. */
export function importState(item: ImportItem, picked: boolean): string {
  if (item.state === "no") return item.note ?? "Can't be added";
  if (item.state === "here") return "Already here";
  if (item.state === "choose") return picked ? "New" : "Choose a console";
  return "New";
}

export function importCounts(results: readonly ImportResult[]) {
  const of = (state: ImportResult["state"]) => results.filter((r) => r.state === state).length;
  return {
    added: of("added"),
    here: of("here"),
    failed: of("failed"),
    choose: of("choose"),
    stopped: of("stopped"),
  };
}

/** The result screen's headline. */
export function importSummary(results: readonly ImportResult[]): string {
  const c = importCounts(results);
  const games = (n: number) => `${n} ${n === 1 ? "game" : "games"}`;
  const rest = [
    c.here && `${c.here} already here`,
    c.failed && `${c.failed} not added`,
    c.choose && `${c.choose} need a console`,
    c.stopped && "stopped",
  ].filter(Boolean);
  const head = c.added === 0 && rest.length ? "Nothing added" : `Added ${games(c.added)}`;
  return [head, ...rest].join(" · ");
}
