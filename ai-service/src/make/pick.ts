/**
 * What the player chose before describing the game (session 17b): 2D or 3D, a kind of game and,
 * optionally, a look. The AI never decides these on its own: the design step is offered only the
 * chosen family, a game of its own must have the chosen dimension, and the prompts say so.
 */
import { z } from "zod";
import { PLAN_STYLES } from "../style.ts";
import { DESIGN_FAMILIES, type Design, dimensionOf } from "./design.ts";

export const gamePickSchema = z
  .object({
    dimension: z.enum(["2d", "3d"]),
    family: z.enum(DESIGN_FAMILIES),
    /** A few plain words on what a game of its own should be ("endless runner"). */
    hint: z
      .string()
      .max(100)
      .regex(/^[A-Za-z0-9 ,.'&-]*$/)
      .optional(),
    /** A look the player chose; left out, the AI picks from the idea. */
    style: z.enum(PLAN_STYLES).optional(),
  })
  .strict();
export type GamePick = z.infer<typeof gamePickSchema>;

/** The line the prompts add. */
export function pickNote(pick: GamePick | undefined): string {
  if (!pick) return "";
  const kind =
    pick.family === "custom"
      ? `a game of its own (family custom, dimension ${pick.dimension})${pick.hint ? `, of this kind: ${pick.hint}` : ""}`
      : `a ${pick.family} game (family ${pick.family}, dimension ${pick.dimension})${pick.hint ? `, with this twist: ${pick.hint}` : ""}`;
  return `\n\nThe player has already chosen: ${pick.dimension === "3d" ? "a 3D" : "a 2D"} game, ${kind}${pick.style ? `, in the ${pick.style} style` : ""}. Make exactly that; do not choose another dimension or kind, and do not ask about it.`;
}

/** Whether a finished design is what was chosen. */
export const designMatches = (design: Design, pick: GamePick | undefined): boolean =>
  !pick || (design.family === pick.family && dimensionOf(design) === pick.dimension);
