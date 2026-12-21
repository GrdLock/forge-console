/**
 * A game package while it is being made (session 14): plain JSON, so it is the checkpoint too.
 * The model never writes the manifest: code fills it in from the draft's files.
 */
import type { GameFolder } from "@forge/game-lib/build";
import type { Levels } from "@forge/game-lib/content";
import type { Mode } from "../types.ts";
import type { ArtItem } from "./art.ts";

export interface DraftContent {
  readonly scary: number;
  readonly violence: number;
  readonly jumpScares: number;
  readonly cartoonViolence: number;
  readonly realisticViolence: number;
  readonly blood: number;
  readonly darkThemes: number;
  readonly language: number;
}

export interface DraftFile {
  readonly schema: string;
  readonly value: unknown;
}

export interface Draft {
  readonly id: string;
  readonly family: string;
  readonly dimension: "2d" | "3d";
  readonly library: string;
  readonly mode: Mode;
  /** What the game declares on every axis (session 18); the look check can only raise it. */
  content: DraftContent;
  /** Kid mode: the child's levels when the build started (a resumed build keeps the lower). */
  levels?: Levels;
  text: Record<string, string>;
  /** Data files by path (`data/levels/01-gate.json`). */
  files: Record<string, DraftFile>;
  /** Code modules by path; `src/main.ts` is the entry. */
  sources: Record<string, string>;
  /** Pictures, places and sounds that are still stand-ins, by `kind/id` (session 14b, `art.ts`). */
  art?: Record<string, ArtItem>;
}

export const ENTRY = "src/main.ts";

export function newDraft(options: Omit<Draft, "text" | "files" | "sources">): Draft {
  return { ...options, text: {}, files: {}, sources: {} };
}

/** A copy that shares nothing with the original (for a checkpoint or a trial change). */
export const cloneDraft = (draft: Draft): Draft => structuredClone(draft);

/** The draft as a game folder for `buildBundle`: the manifest written by code. */
export function draftFolder(draft: Draft): GameFolder {
  const modules = [
    ENTRY,
    ...Object.keys(draft.sources)
      .filter((p) => p !== ENTRY)
      .sort(),
  ].filter((p) => p in draft.sources);
  const data: Record<string, { schema: string }> = {};
  for (const [path, f] of Object.entries(draft.files)) data[path] = { schema: f.schema };
  return {
    manifest: {
      format: "game/1",
      id: draft.id,
      title: draft.text["game.title"] ?? "",
      description: draft.text["game.description"] ?? "",
      dimension: draft.dimension,
      family: draft.family,
      library: draft.library,
      entry: ENTRY,
      modules: modules.map((path) => ({ path })),
      data,
      assets: {},
      save: { maxBytes: 4096 },
      content: {
        ...draft.content,
        // a horror game always has a gentle setting: kid mode plays it, never the full scare
        ...(draft.family === "horror"
          ? {
              gentle: {
                scary: Math.min(draft.content.scary, 2),
                jumpScares: 0,
              },
            }
          : {}),
      },
    },
    text: { ...draft.text },
    data: Object.fromEntries(Object.entries(draft.files).map(([p, f]) => [p, f.value])),
    sources: { ...draft.sources },
    assets: {},
  };
}

/** A package id from a title: lower case, dashes, at most 40 characters, never empty. */
export function idFromTitle(title: string): string {
  const id = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/, "");
  return /^[a-z0-9]/.test(id) ? id : `game-${id || "made"}`.slice(0, 32);
}
