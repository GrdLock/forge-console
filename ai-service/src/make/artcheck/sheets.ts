/**
 * Contact sheets for the art check: every picture at its full pixels, as its file is and put
 * together as the game shows it, beside a copy with the contrast turned up. Each has a number
 * that code draws outside it. Nothing is ever shown smaller than it is, so nothing can be in a
 * picture that the judge had no chance to see.
 */
import { type Picture, blank, blur, crop, enlarge, over } from "@forge/art-kit";
import type { Painted } from "../../art/core.ts";

export interface SheetItem {
  readonly key: string;
  readonly painted: Painted;
  readonly picture: Picture;
}
/** One sheet and the pictures on it, by number. */
export interface CheckSheet {
  readonly picture: Picture;
  readonly items: ReadonlyMap<number, string>;
}

/** Models shrink anything wider or taller than this, so no sheet is. */
export const SHEET_SIDE = 1500;
const SHEET_TALL = 1100;
const LABEL = 24;
const GAP = 10;
const GROUND = "#7c8088";
const DARK = "#20242c";

/** 3 x 5 digits, a row a number (bits from the left). */
const GLYPHS: readonly (readonly number[])[] = [
  [7, 5, 5, 5, 7],
  [2, 6, 2, 2, 7],
  [7, 1, 7, 4, 7],
  [7, 1, 7, 1, 7],
  [5, 5, 7, 1, 1],
  [7, 4, 7, 1, 7],
  [7, 4, 7, 5, 7],
  [7, 1, 1, 1, 1],
  [7, 5, 7, 5, 7],
  [7, 5, 7, 1, 7],
];

/** A number in white on a black tab. */
export function label(n: number): Picture {
  const text = [...String(n)].map(Number);
  const k = 3;
  const out = blank(text.length * 4 * k + k, 7 * k, "#000000");
  text.forEach((d, i) =>
    GLYPHS[d]!.forEach((row, y) => {
      for (let x = 0; x < 3; x++)
        if (row & (4 >> x)) over(out, blank(k, k, "#ffffff"), (i * 4 + x + 1) * k, (y + 1) * k);
    }),
  );
  return out;
}

/** The parts where the game puts them, back to front; undefined when there is only one. */
export function together(p: Painted, file: Picture): Picture | undefined {
  if (p.parts.length < 2) return undefined;
  const at = p.parts.map((q) => ({ q, k: q.cell[2] / q.box[2] }));
  const [x0, y0] = [
    Math.min(...at.map(({ q, k }) => q.box[0] * k)),
    Math.min(...at.map(({ q, k }) => q.box[1] * k)),
  ];
  const w = Math.ceil(Math.max(...at.map(({ q, k }) => q.box[0] * k + q.cell[2])) - x0);
  const h = Math.ceil(Math.max(...at.map(({ q, k }) => q.box[1] * k + q.cell[3])) - y0);
  if (!(w > 0 && h > 0 && w <= SHEET_SIDE && h <= SHEET_SIDE)) return undefined;
  const out = blank(w, h);
  for (const { q, k } of [...at].sort((a, b) => a.q.z - b.q.z))
    over(
      out,
      crop(file, ...(q.cell as [number, number, number, number])),
      Math.round(q.box[0] * k - x0),
      Math.round(q.box[1] * k - y0),
    );
  return out;
}

/** The picture on a dark ground with every small difference made plain. */
export function stretched(p: Picture): Picture {
  const { w, h } = p;
  const out = blank(w, h, DARK);
  over(out, p, 0, 0);
  for (let c = 0; c < 3; c++) {
    const f = new Float32Array(w * h);
    for (let i = 0; i < f.length; i++) f[i] = out.rgba[i * 4 + c]!;
    const mean = blur(f.slice(), w, h, 7);
    for (let i = 0; i < f.length; i++)
      out.rgba[i * 4 + c] = Math.max(0, Math.min(255, 128 + (f[i]! - mean[i]!) * 7));
  }
  return out;
}

/** Cuts what is bigger than a sheet into pieces that fit, edge over edge. */
function pieces(p: Picture): Picture[] {
  const [maxW, maxH] = [SHEET_SIDE - GAP * 2, SHEET_TALL - LABEL - GAP * 2];
  if (p.w <= maxW && p.h <= maxH) return [p];
  const out: Picture[] = [];
  for (let y = 0; y < p.h; y += maxH - 60)
    for (let x = 0; x < p.w; x += maxW - 60) {
      out.push(crop(p, x, y, Math.min(maxW, p.w - x), Math.min(maxH, p.h - y)));
      if (x + maxW >= p.w) break;
    }
  return out;
}

const halves = (p: Picture): Picture[] => [
  crop(p, 0, 0, p.w, p.h / 2),
  crop(p, 0, p.h / 2, p.w, p.h / 2),
];

/** Small pictures are enlarged by whole pixels: a hand can be ten pixels wide. */
const grown = (p: Picture): Picture => {
  const k = Math.min(4, Math.floor(200 / Math.max(p.w, p.h)));
  return k > 1 ? enlarge(p, k) : p;
};

/**
 * Lays the pictures out in order. `perSheet` bounds how many a judge has to keep apart; one
 * picture's views always share a number, and stay together where they fit.
 */
export function checkSheets(items: readonly SheetItem[], perSheet = 12): CheckSheet[] {
  const sheets: CheckSheet[] = [];
  let page = blank(SHEET_SIDE, SHEET_TALL, GROUND);
  let on = new Map<number, string>();
  let [x, y, row] = [GAP, GAP, 0];
  const turn = () => {
    if (on.size) sheets.push({ picture: crop(page, 0, 0, SHEET_SIDE, y + row + GAP), items: on });
    page = blank(SHEET_SIDE, SHEET_TALL, GROUND);
    on = new Map();
    [x, y, row] = [GAP, GAP, 0];
  };
  items.forEach((it, i) => {
    const whole = together(it.painted, it.picture);
    const views = [it.picture, ...(whole ? [whole] : [])];
    // a model's sheet has its own second half in false colours, which shows more than contrast can
    const all = (
      it.painted.model ? halves(it.picture) : [...views, ...views.map(stretched)].flatMap(pieces)
    ).map(grown);
    if (on.size >= perSheet) turn();
    for (const v of all) {
      const [w, h] = [Math.max(v.w, LABEL * 2), v.h + LABEL];
      if (x + w + GAP > SHEET_SIDE) [x, y, row] = [GAP, y + row + GAP, 0];
      if (y + h + GAP > SHEET_TALL) turn();
      over(page, label(i + 1), x, y);
      over(page, v, x, y + LABEL);
      on.set(i + 1, it.key);
      x += w + GAP;
      row = Math.max(row, h);
    }
  });
  turn();
  return sheets;
}
