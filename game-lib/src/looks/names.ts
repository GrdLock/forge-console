/**
 * Names the look and text tables use, kept free of zod so the declarations games are type
 * checked against (session 14b) can include them.
 */
export const STATES = [
  "idle",
  "run",
  "jump",
  "fall",
  "hurt",
  "hit",
  "attack",
  "special",
  "sleep",
  "happy",
  // poses for figures that fight, play or work up close (session 14b)
  "kick",
  "block",
  "crouch",
  "throw",
  "down",
] as const;
export type LookState = (typeof STATES)[number];

/** What a text is for: a runtime sets it, the style says how each looks. */
export const TEXT_ROLES = ["body", "title", "heading", "menu", "hud", "story", "small"] as const;
export type TextRole = (typeof TEXT_ROLES)[number];
