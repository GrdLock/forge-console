/**
 * What a game sounds and looks like when things happen, with no rule asking for it: a jingle
 * and a sparkle when a pickup is collected, a thud when the player is hurt. Plain data keyed
 * by event and animation names (never by part), so an adapter plays it for any game. Rules
 * can still add their own `sound` actions on top.
 */
import type { PlayerAnimation } from "../runtime/engine.ts";

/** Small particle effects an adapter knows how to draw. */
export const EFFECTS = ["sparkle", "hit", "puff", "boost", "confetti"] as const;
export type Effect = (typeof EFFECTS)[number];

export interface Feedback {
  /** A `lib:` sound. */
  readonly sound?: string;
  /** Drawn at the thing the event is about, or at the player. */
  readonly effect?: Effect;
}

/** By event type (see the events in recipe-format.md). */
export const EVENT_FEEDBACK: Readonly<Record<string, Feedback>> = {
  "game.start": { sound: "lib:go" },
  "pickup.collected": { sound: "lib:pickup", effect: "sparkle" },
  "enemy.defeated": { sound: "lib:pop", effect: "puff" },
  "player.hurt": { sound: "lib:hurt", effect: "hit" },
  "player.fell": { sound: "lib:fall" },
  "checkpoint.passed": { sound: "lib:ding" },
  "lap.completed": { sound: "lib:lap-bell", effect: "confetti" },
};

/** By player animation: played when the session asks for it. */
export const ANIMATION_FEEDBACK: Readonly<Partial<Record<PlayerAnimation, Feedback>>> = {
  jump: { sound: "lib:jump" },
  attack: { sound: "lib:swoosh" },
};

/** When the game ends. */
export const OUTCOME_FEEDBACK: Readonly<Record<"won" | "lost", Feedback>> = {
  won: { sound: "lib:win", effect: "confetti" },
  lost: { sound: "lib:lose" },
};
