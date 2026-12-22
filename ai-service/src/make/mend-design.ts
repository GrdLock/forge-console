/**
 * Mechanical mends for a design a small local model wrote (session 19). They change only the
 * shape, never a choice: the design is checked again in full afterwards, and a mend is used only
 * when the first check failed.
 *
 *  - keys of the design written inside `style` (title, levels, sheet…) go back to the top, where
 *    they belong, when the top doesn't have them;
 *  - a 2D game's design loses `style.look3d`, a 3D game's loses `style.look2d`;
 *  - `look2d.pixel` written as `{ size: 3 }` or `"pixel.size": 3` becomes the number.
 */
const TOP = [
  "title",
  "premise",
  "summary",
  "fit",
  "family",
  "world",
  "cast",
  "levels",
  "finale",
  "secret",
  "music",
  "content",
  "expect",
  "custom",
  "sheet",
] as const; // fmt: skip
const DIMENSION: Readonly<Record<string, "2d" | "3d">> = {
  platformer: "2d",
  shooter: "2d",
  adventure: "2d",
  racing: "3d",
  horror: "3d",
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The design with its shape mended, and what was mended (empty when nothing was). */
export function mendDesign(design: Record<string, unknown>): {
  value: Record<string, unknown>;
  mended: string[];
} {
  const mended: string[] = [];
  const d: Record<string, unknown> = structuredClone(design);
  if (!isRecord(d.style)) return { value: d, mended };
  const style: Record<string, unknown> = d.style;
  for (const k of TOP)
    if (k in style && !(k in d)) {
      d[k] = style[k];
      delete style[k];
      mended.push(`style.${k} moved to the top`);
    }
  const family = typeof d.family === "string" ? d.family : "";
  const custom = isRecord(d.custom) ? d.custom.dimension : undefined;
  const dim = family === "custom" ? (custom === "3d" ? "3d" : "2d") : DIMENSION[family];
  if (dim === "2d" && "look3d" in style) {
    delete style.look3d;
    mended.push("style.look3d dropped (a 2D game)");
  }
  if (dim === "3d" && "look2d" in style) {
    delete style.look2d;
    mended.push("style.look2d dropped (a 3D game)");
  }
  if (isRecord(style.look2d)) {
    const look: Record<string, unknown> = style.look2d;
    if (typeof look["pixel.size"] === "number" && look.pixel === undefined) {
      look.pixel = look["pixel.size"];
      delete look["pixel.size"];
      mended.push("look2d.pixel.size made look2d.pixel");
    }
    if (isRecord(look.pixel)) {
      const n = Object.values(look.pixel).find((v) => typeof v === "number");
      if (n !== undefined) {
        look.pixel = n;
        mended.push("look2d.pixel made a number");
      }
    }
  }
  return { value: d, mended };
}
