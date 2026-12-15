/**
 * What the AI service knows about a game family (session 14): its files, what its runtime needs,
 * which file is a level, and how the order file (world map, cups, stage list) is written from the
 * design. The model never sees a reference game whole; this is its skeleton instead.
 */
import type { Bundle } from "@forge/game-lib";
import type { ArtKind } from "../art.ts";
import type { Design } from "../design.ts";
import type { Draft, DraftFile } from "../draft.ts";

export interface FamilyAdapter {
  readonly family: Design["family"];
  readonly dimension: "2d" | "3d";
  /** The library version a new package of this family is written for. */
  readonly library: string;
  /** The `define…` call and the option that names the hero's look (or null). */
  readonly define: string;
  readonly heroOption: string | null;
  /** More options for the `define…` call, written as they appear (`intro: "intro"`). */
  readonly defineOptions?: string;
  /** The ideas a level may be built around (the design's `signature`). */
  readonly signatures: readonly string[];
  /** Guide sections (by heading prefix) the family's prompts carry, after the general ones. */
  readonly guideTrees: readonly string[];
  readonly guideSections: readonly string[];
  /** Data schemas a package of this family may name. */
  readonly schemas: readonly string[];
  /** Foundation files: path and schema; `required` ones must exist before levels are built. */
  readonly foundation: readonly {
    readonly path: string;
    readonly schema: string;
    readonly required: boolean;
    readonly what: string;
  }[];
  readonly levelSchema: string;
  /** The level file's path for a design level (its file name, without `.json`, is the level id). */
  levelPath(index: number, designId: string): string;
  /** What a level's notes in the design should say, for the design prompt. */
  readonly levelNotes: string;
  /** Text keys the runtime shows itself. */
  requiredText(draft: Draft): string[];
  /** Look ids the runtime draws itself. */
  requiredLooks(draft: Draft): string[];
  /** The files code writes from the design and the levels built so far. */
  orderFiles(design: Design, draft: Draft): Record<string, DraftFile>;
  /** The family's own whole-game check (problems that stop the package). */
  familyProblems(bundle: Bundle): string[];
  /** Files a game may add freely (a general game's own tables): the schema for a path, or null. */
  extraData?(path: string): string | null;
  /** Fills a new draft with what code can write from the design (session 14b). */
  skeleton?(design: Design, draft: Draft): void;
  /**
   * What the art task draws while the rules are written (session 14b). A family whose rules and
   * environments are one piece of work (a track names its world's scenery sets) leaves them out.
   */
  readonly art: readonly ArtKind[];
  /** A level task may say the code can't do what its level needs (general games). */
  readonly ownCode?: boolean;
  /** The fewest levels a game of this family may keep. */
  readonly minLevels: number;
  /** What the depth report holds a level of this challenge to, in plain words for its task. */
  depthTargets(challenge: number): string;
  /**
   * Facts the bot reports at the end of a level, by name, for a design's `expect` (the pipeline
   * adds `levels`, the number of levels, itself).
   */
  readonly facts: readonly string[];
  /** A level task may also change the level before it (adventure doorways must meet). */
  readonly linksPrevious?: boolean;
  /** How a level joins the ones around it, for its task (paths; null at the ends). */
  levelLinks?(previous: string | null, current: string, next: string | null): string;
  /** A family's extra advice for one level (a climb's example, say), or nothing. */
  levelAdvice?(level: { name: string; setPiece: string; notes: string; challenge: number }): string;
}

/** The ids in a draft's data file of a schema (looks, tiles, backgrounds...). */
export function idsOf(draft: Draft, schema: string): Set<string> {
  const ids = new Set<string>();
  for (const f of Object.values(draft.files)) {
    if (f.schema !== schema) continue;
    if (typeof f.value === "object" && f.value !== null)
      for (const k of Object.keys(f.value)) ids.add(k);
  }
  return ids;
}

/** The level files of a draft, in play order (their paths sort in arc order). */
export function levelFiles(draft: Draft, schema: string): [string, DraftFile][] {
  return Object.entries(draft.files)
    .filter(([, f]) => f.schema === schema)
    .sort(([a], [b]) => a.localeCompare(b));
}

/** The level id of a level file path (its file name without `.json`). */
export const levelIdOf = (path: string): string =>
  (path.split("/").pop() ?? path).replace(/\.json$/, "");
