/**
 * Progress events of a build (session 14). Only codes, numbers and screened words (the title and
 * level names come from screened text), never a model's free text: the launcher turns codes into
 * its own words, so nothing unscreened reaches a player through a progress screen.
 */
import type { Cost } from "../types.ts";

export type MakeEvent = { readonly at: number; readonly cost: Cost } & (
  | { readonly kind: "queued" }
  | { readonly kind: "questions" }
  | { readonly kind: "designing" }
  | { readonly kind: "plan-ready"; readonly title: string }
  | { readonly kind: "foundation" }
  | { readonly kind: "level"; readonly n: number; readonly of: number; readonly name: string }
  | { readonly kind: "level-ready"; readonly n: number; readonly of: number }
  | { readonly kind: "level-dropped"; readonly n: number; readonly of: number }
  /** An artist starts on, or has finished, one of the game's characters (its screened name). */
  | { readonly kind: "painting"; readonly name: string }
  | { readonly kind: "painted"; readonly name: string }
  | { readonly kind: "first-level-playable" }
  /**
   * The levels made so far can be played (session 14b): how many, and whether a kid may play
   * them (`ok` false: a grown-up has to look first).
   */
  | { readonly kind: "preview"; readonly levels: number; readonly of: number; readonly ok: boolean }
  /** The code is being changed so a level can be made. */
  | { readonly kind: "code" }
  | { readonly kind: "checking"; readonly what: "package" | "playtest" | "variety" | "facts" }
  | { readonly kind: "looking" }
  | { readonly kind: "fixing"; readonly round: number }
  | { readonly kind: "ready" }
  | { readonly kind: "failed"; readonly error: string }
  | { readonly kind: "paused"; readonly why: "sleep" | "battery" | "cancelled" }
  | { readonly kind: "resumed" }
);

/** An event without the stamp the pipeline adds. */
export type MakeEventBody = MakeEvent extends infer E
  ? E extends MakeEvent
    ? Omit<E, "at" | "cost">
    : never
  : never;
