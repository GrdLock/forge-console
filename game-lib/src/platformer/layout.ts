/** Levels written as pieces: small ASCII rectangles placed on an empty grid. */
import { z } from "zod";

const id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,39}$/);
export const row = z.string().regex(/^[ -~]{1,600}$/);

/** A level written as pieces: small ASCII rectangles placed on an empty grid, later ones on top. */
export const layoutSchema = z
  .object({
    width: z.number().int().min(8).max(600),
    height: z.number().int().min(4).max(120),
    pieces: z
      .array(
        z
          .object({
            x: z.number().int().min(0).max(599),
            y: z.number().int().min(0).max(119),
            rows: z.array(row).min(1).max(120),
            /** A name for people and the AI to find a piece by; not used by the game. */
            name: id.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(400),
  })
  .strict();
export type Layout = z.infer<typeof layoutSchema>;

/** The rows of a level: its `rows`, or its `layout` drawn out (spaces in a piece leave what is under it). */
export function levelRows(level: {
  rows?: readonly string[] | undefined;
  layout?: Layout | undefined;
}): string[] {
  if (level.rows) return [...level.rows];
  const L = level.layout;
  if (!L) return [];
  const grid = Array.from({ length: L.height }, () => Array<string>(L.width).fill(" "));
  for (const piece of L.pieces) {
    piece.rows.forEach((line, dy) => {
      const y = piece.y + dy;
      if (y >= L.height) return;
      for (let dx = 0; dx < line.length; dx++) {
        const x = piece.x + dx;
        if (x < L.width && line[dx] !== " ") grid[y]![x] = line[dx] === "." ? " " : line[dx]!;
      }
    });
  }
  return grid.map((r) => r.join(""));
}
