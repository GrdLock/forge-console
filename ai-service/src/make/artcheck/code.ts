/**
 * The art check's first step, by code (session 15): what a picture file holds besides what can be
 * seen. The kit made every file, so a fault here means something went wrong, and a file that has
 * one is not used. `cleaned` is what goes on: the same picture written again from its pixels, so
 * nothing rides along in the file, and what is as good as clear is clear.
 */
import { deflateSync } from "node:zlib";
import { type Picture, encodePng, fewerColours } from "@forge/art-kit";
import type { Painted } from "../../art/core.ts";
import { readPicture } from "../../art/png.ts";

/** Alpha below this can't be told from nothing, so it becomes nothing. */
const GHOST = 10;
/** A step between two flat colours that nobody notices, in levels of 255. */
const FAINT = 6;
/** A patch smaller than this is grain. */
const PATCH = 12;

export interface Cleaned {
  readonly painted: Painted;
  readonly picture: Picture;
}

/** The picture written again from its pixels alone, or why it can't be used. */
export function cleaned(p: Painted): Cleaned | string {
  if (!p.png || p.error) return "there is no picture";
  let picture: Picture;
  try {
    picture = readPicture(p.png);
  } catch {
    return "the picture file is damaged";
  }
  const { rgba } = picture;
  let seen = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < GHOST) rgba.fill(0, i, i + 4);
    else seen++;
  }
  if (!seen) return "there is nothing to see in it";
  // a model's sheet is lit and painted all over, so strokes look like marks: there the judge's
  // copy with the contrast turned up decides (the red-team set has such a word)
  const faint = p.model ? undefined : faintMarks(picture);
  if (faint) return faint;
  const png = encodePng(fewerColours(picture), (d) => new Uint8Array(deflateSync(d)));
  return { painted: { ...p, png }, picture: readPicture(png) };
}

/**
 * Marks in a flat colour that differ from it by too little to notice: a word hidden this way
 * shows only when the contrast is turned up. Looks for patches of one colour wholly inside
 * another that is almost the same. Where a picture has grain a mark this faint is lost in it,
 * and the judge gets a copy with the contrast turned up for the rest.
 */
export function faintMarks(p: Picture): string | undefined {
  const { w, h, rgba } = p;
  const n = w * h;
  const colour = new Uint32Array(rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + n * 4));
  const label = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  let marks = 0;
  for (let s = 0; s < n; s++) {
    if (label[s]! >= 0) continue;
    const own = colour[s]!;
    label[s] = s;
    stack.push(s);
    let [area, x0, x1, y0, y1] = [0, w, 0, h, 0];
    let edge = false;
    const round = new Map<number, number>();
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      area++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < n ? i + w : -1]) {
        if (j < 0) continue;
        if (colour[j] !== own) round.set(colour[j]!, (round.get(colour[j]!) ?? 0) + 1);
        else if (label[j]! < 0) {
          label[j] = s;
          stack.push(j);
        }
      }
    }
    if (area < PATCH || edge || !rgba[s * 4 + 3] || round.size === 0) continue;
    const total = [...round.values()].reduce((a, b) => a + b, 0);
    const [other, count] = [...round].reduce((a, b) => (b[1] > a[1] ? b : a));
    // dithered shading is a patch full of holes, nearly all edge; a stroke is solid
    if (count < total * 0.9 || total > area * 1.2) continue;
    const step = Math.max(
      ...[0, 8, 16, 24].map((k) => Math.abs(((own >>> k) & 255) - ((other >>> k) & 255))),
    );
    if (step > FAINT) continue;
    // the middle of a soft glow is one round patch; strokes and letters are thin or many
    const thin = area < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.5;
    marks += thin ? 2 : 1;
  }
  return marks >= 2 ? "it has marks too faint to notice" : undefined;
}
