/**
 * Checks an artist's code before it runs (session 15): the same banned names and forms as game
 * code, no imports at all, and text only as short ids, colours and SVG path data. The kit has no
 * way to draw a letter from a string; this keeps words out of the source as well.
 */
import { staticCheck } from "@forge/game-lib/build";

/** SVG path data: commands and numbers, no other letters. */
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,+-]*$/;
/** A bone on one side: `earL`, `leg2R`. */
const SIDED = /^[a-z]{2,12}[0-9]?[LR]$/;
const STRING = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g;

export const MAX_SOURCE = 40_000;

export function checkPainter(source: string, name: "paint" | "sculpt" = "paint"): string[] {
  if (source.length > MAX_SOURCE) return [`the code is over ${MAX_SOURCE} characters`];
  if (!new RegExp(`\\bfunction\\s+${name}\\s*\\(`).test(source))
    return [
      `the code must be \`function ${name}(art) { … }\` (with helpers beside it if you like)`,
    ];
  // path data is let through by swapping it for an id the ordinary check accepts
  const swapped = source.replace(STRING, (all, a?: string, b?: string) => {
    const v = a ?? b ?? "";
    if (name === "sculpt" && SIDED.test(v)) return '"bone"';
    return v.length > 3 && PATH_DATA.test(v) && /\d/.test(v) ? '"path-data"' : all;
  });
  const keys = new Set(["$tint"]);
  const found = staticCheck({ "paint.ts": swapped }, { textKeys: keys, mode: "source" });
  const out = found.map((f) => `line ${f.line}: ${f.message}`);
  if (/\bimport\b|\bexport\b/.test(swapped)) out.push("no import or export: `art` has everything");
  return [...new Set(out)].slice(0, 12);
}
