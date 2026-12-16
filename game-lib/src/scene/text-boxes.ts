/**
 * Where the texts of a frame land on the screen (session 15, M7), worked out with no page: the
 * library's own letter widths, the game's text styles and the renderers' wrapping. The playtest
 * uses it to find words over words, words cut off at the edge, and floating words over the HUD.
 */
import type { Style2d } from "../looks/style.ts";
import { type TextTable, formatText } from "../text/table.ts";
import type { FrameScene, SceneText } from "./protocol.ts";

/** Hundredths of the size each character from space to ~ is wide, in a heavy sans face. */
const WIDTHS = [
  31, 41, 47, 75, 63, 90, 78, 28, 41, 41, 47, 75, 34, 37, 34, 33, 63, 63, 63, 63, 63, 63, 63, 63,
  63, 63, 36, 36, 75, 75, 75, 52, 90, 70, 69, 66, 75, 61, 61, 74, 75, 33, 33, 70, 57, 90, 75, 76,
  66, 76, 69, 65, 61, 73, 70, 99, 69, 65, 65, 41, 33, 41, 75, 45, 45, 61, 64, 53, 64, 61, 39, 64,
  64, 31, 31, 60, 31, 94, 64, 62, 64, 64, 44, 54, 43, 64, 59, 83, 58, 59, 52, 64, 33, 64, 75,
];
/** A face's letters against those, or one width for all of them. */
const FACES: Readonly<Record<string, number | { readonly each: number }>> = {
  plain: 1.11,
  serif: 1.13,
  display: 1.01,
  stencil: 0.95,
  mono: { each: 60 },
  typewriter: { each: 60 },
  pixel: { each: 75 },
};

export interface TextBox {
  readonly key: string;
  readonly words: string;
  readonly world: boolean;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const wide = (s: string, face: string | undefined, spacing: number): number => {
  const f = FACES[face ?? ""] ?? 1;
  let n = 0;
  for (const c of s)
    n += (typeof f === "object" ? f.each : (WIDTHS[c.charCodeAt(0) - 32] ?? 66) * f) / 100;
  return n + spacing * s.length;
};

/** One text's box in screen pixels, or undefined when it shows nothing. */
export function textBox(
  t: SceneText,
  table: TextTable,
  camera?: { readonly x: number; readonly y: number; readonly zoom: number },
  style?: Style2d | null,
): TextBox | undefined {
  if ((t.alpha ?? 1) < 0.4) return undefined;
  const role = style?.text?.[t.role ?? "body"];
  const zoom = t.space === "world" ? (camera?.zoom ?? 1) : 1;
  const size = t.size * (role?.size ?? 1) * zoom;
  const all = formatText(table, t.key, t.args);
  const shown = (t.chars === undefined ? all : all.slice(0, t.chars)).trim();
  const words = role?.caps ? shown.toUpperCase() : shown;
  if (!words) return undefined;
  const measure = (s: string) => wide(s, role?.font, (role?.spacing ?? 0) / size) * size;
  const most = (t.wrap ?? 1100) * zoom;
  let [w, lines] = [0, 0];
  for (const para of words.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > most) {
        w = Math.max(w, measure(line));
        lines++;
        line = word;
      } else line = next;
    }
    w = Math.max(w, measure(line));
    lines++;
  }
  const px = t.space === "world" && camera ? (t.x - camera.x) * 40 * zoom : t.x;
  const py = t.space === "world" && camera ? (t.y - camera.y) * 40 * zoom : t.y;
  // the letters themselves: a line is 1.2 of its size, and capitals fill 0.75 of it
  const h = (lines - 1) * size * 1.2 + size * 0.8;
  return {
    key: t.key,
    words,
    world: t.space === "world",
    x: px - (t.anchor === "l" ? 0 : t.anchor === "r" ? w : w / 2),
    y: py - h / 2,
    w,
    h,
  };
}

const short = (s: string) => (s.length > 24 ? `${s.slice(0, 22)}…` : s);

/** What is wrong with a frame's words, each said the same way every time it is seen. */
export function textProblems(
  frame: Pick<FrameScene, "texts"> & { readonly camera?: unknown },
  table: TextTable,
  style?: Style2d | null,
): string[] {
  const cam = frame.camera as { x: number; y: number; zoom?: number } | undefined;
  const flat = cam && typeof cam.zoom === "number" ? { x: cam.x, y: cam.y, zoom: cam.zoom } : null;
  const boxes = frame.texts.flatMap((t) => {
    if (t.space === "world" && !flat) return [];
    const b = textBox(t, table, flat ?? undefined, style);
    return b ? [b] : [];
  });
  const out = new Set<string>();
  boxes.forEach((a, i) => {
    if (!a.world && (a.x < -4 || a.y < -4 || a.x + a.w > 1284 || a.y + a.h > 724))
      out.add(`"${a.key}" runs off the screen ("${short(a.words)}")`);
    for (const b of boxes.slice(i + 1)) {
      // the same words twice, a step apart, are a shadow; labels in the world pass each other
      if ((a.world && b.world) || (a.words === b.words && Math.abs(a.x - b.x) < 8)) continue;
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (w < 6 || h < Math.min(a.h, b.h) * 0.3) continue;
      out.add(
        a.world || b.world
          ? `the floating text "${a.world ? a.key : b.key}" lies over the HUD's "${a.world ? b.key : a.key}"`
          : `"${a.key}" and "${b.key}" are drawn over each other ("${short(a.words)}" and "${short(b.words)}")`,
      );
    }
  });
  return [...out];
}
