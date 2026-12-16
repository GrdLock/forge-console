/** A sculpture made, with nothing in it that can't be seen, and the sheet that shows it. */
import { fromHsl, hex } from "../core/color.ts";
import { blank, over } from "../picture.ts";
import type { Picture } from "../render/media.ts";
import { type Fit, type SculptStyle, type Solid, build } from "./build.ts";
import type { Sculpture } from "./sculptor.ts";
import { type View, viewSolid } from "./view.ts";

const ROUND = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * Leaves out every hard piece no one could see from outside: one buried in the others, or smaller
 * than a speck. So a model can't hold something its pictures don't show.
 */
export function seenOnly(s: Sculpture, style: SculptStyle, fit: Fit): Sculpture {
  if (!s.pieces.length) return s;
  // plain and coarse: only the shapes matter here
  const solid = build({ ...s, marks: [] }, { ...style, medium: "flat" }, fit, 1024);
  const count = new Int32Array(s.pieces.length);
  for (const pitch of [-35, 12, 60])
    for (const yaw of ROUND)
      viewSolid(solid, { yaw, pitch }, 300, 300, "#000000", (f) => {
        const p = solid.piece[f]!;
        if (p >= 0) count[p]!++;
      });
  const pieces = s.pieces.filter((_, i) => count[i]! >= 6);
  if (!pieces.length && !s.masses.length) throw new Error("nothing of it can be seen");
  return { ...s, pieces };
}

const CELL = 210;
/** Every sheet's size, pixels. */
export const SHEET = { w: CELL * 7, h: CELL * 2 } as const;
/**
 * One large view, eight from all round at eye height, and two of it walking: from the side and
 * from behind and above, as a game's camera follows it.
 */
export function modelSheet(s: Solid, ground: string, tint?: string): Picture {
  const out = blank(SHEET.w, SHEET.h, ground);
  const t = tint ? { tint } : {};
  over(out, viewSolid(s, { yaw: 32, pitch: 14, ...t }, CELL * 2, CELL * 2, ground), 0, 0);
  const move = s.clips.find((c) => c.name === "walk")?.name ?? s.clips[0]?.name;
  const clip = move ? { clip: move, at: 0.25 } : {};
  const views: View[] = [
    ...ROUND.map((yaw) => ({ yaw, pitch: 10 })),
    { yaw: 75, pitch: 8, ...clip },
    { yaw: 180, pitch: 28, ...clip, ...(move ? { at: 0.75 } : {}) },
  ];
  views.forEach((v, i) =>
    over(
      out,
      viewSolid(s, { ...v, ...t }, CELL, CELL, ground),
      CELL * (2 + (i % 5)),
      CELL * Math.floor(i / 5),
    ),
  );
  return out;
}

const WIDE = 350;
/** `roundSheet`'s size, pixels. */
export const ROUND_SHEET = { w: WIDE * 4, h: WIDE * 3 } as const;
/**
 * Every side of a model, large, for the one who decides whether a child may have it: all round,
 * from above, from below, and walking. What it carries on its belly or under its boots is here.
 */
export function roundSheet(s: Solid, ground: string, tint?: string): Picture {
  const out = blank(ROUND_SHEET.w, ROUND_SHEET.h, ground);
  const move = s.clips.find((c) => c.name === "walk")?.name ?? s.clips[0]?.name;
  const walk = move ? { clip: move, at: 0 } : {};
  const views: View[] = [
    ...ROUND.map((yaw) => ({ yaw, pitch: 8 })),
    { yaw: 180, pitch: 80 },
    { yaw: 0, pitch: -80 },
    { yaw: 30, pitch: 25, ...walk },
    { yaw: 210, pitch: -25, ...walk },
  ];
  views.forEach((v, i) =>
    over(
      out,
      viewSolid(s, { ...v, ...(tint ? { tint } : {}) }, WIDE, WIDE, ground),
      WIDE * (i % 4),
      WIDE * Math.floor(i / 4),
    ),
  );
  return out;
}

/**
 * The same sculpture with every colour its maker used swapped for one far from the rest, so a word
 * painted a shade off its ground stands out as plainly as black on white.
 */
export function falseColours(s: Sculpture): Sculpture {
  const all = new Map<string, string>();
  const swap = <T extends { readonly color: string }>(list: readonly T[]): T[] =>
    list.map((it) => {
      const key = it.color.toLowerCase();
      const n = all.size;
      const to = all.get(key) ?? hex(fromHsl((n * 0.618) % 1, 0.75, [0.5, 0.75, 0.3][n % 3]!));
      all.set(key, to);
      return { ...it, color: to };
    });
  return { ...s, masses: swap(s.masses), marks: swap(s.marks), pieces: swap(s.pieces) };
}
