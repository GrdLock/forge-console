/**
 * Finished pictures: PNG files (the host gives the compressor), trimming, and sheets that show
 * many pictures at once to the artist and the judge.
 */
import { rgb } from "./core/color.ts";
import type { Picture } from "./render/media.ts";

/** zlib-format compression; the host passes Node's `deflateSync`. */
export type Deflate = (data: Uint8Array) => Uint8Array;

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A PNG with only the chunks a picture needs: no metadata. Clear pixels carry no colour. A picture
 * of 256 colours or fewer is stored with a palette.
 */
export function encodePng(p: Picture, deflate: Deflate): Uint8Array {
  const { w, h } = p;
  const colours = new Map<number, number>();
  const px = new Uint32Array(w * h);
  for (let i = 0; i < px.length; i++) {
    const a = p.rgba[i * 4 + 3]!;
    const v = a
      ? ((p.rgba[i * 4]! << 24) | (p.rgba[i * 4 + 1]! << 16) | (p.rgba[i * 4 + 2]! << 8) | a) >>> 0
      : 0;
    px[i] = v;
    if (colours.size <= 256 && !colours.has(v)) colours.set(v, colours.size);
  }
  const chunks: Uint8Array[] = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)];
  const add = (type: string, data: Uint8Array) => {
    const body = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
    body.set(data, 4);
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(body, 4);
    view.setUint32(8 + data.length, crc(body));
    chunks.push(out);
  };
  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, w);
  hv.setUint32(4, h);
  head[8] = 8;
  const indexed = colours.size <= 256;
  head[9] = indexed ? 3 : 6;
  add("IHDR", head);
  if (indexed) {
    const plte = new Uint8Array(colours.size * 3);
    const trns = new Uint8Array(colours.size);
    for (const [v, i] of colours) {
      plte.set([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255], i * 3);
      trns[i] = v & 255;
    }
    add("PLTE", plte);
    if (trns.some((v) => v < 255)) add("tRNS", trns);
    const raw = new Uint8Array((w + 1) * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = colours.get(px[y * w + x]!)!;
    add("IDAT", deflate(raw));
  } else add("IDAT", deflate(filtered(px, w, h)));
  add("IEND", new Uint8Array(0));
  const size = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** RGBA rows, each with the PNG filter that leaves the smallest numbers. */
function filtered(px: Uint32Array, w: number, h: number): Uint8Array {
  const n = w * 4;
  const raw = new Uint8Array((n + 1) * h);
  let prev = new Uint8Array(n);
  let row = new Uint8Array(n);
  const tries = [0, 1, 2, 4].map(() => new Uint8Array(n));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = px[y * w + x]!;
      row[x * 4] = v >>> 24;
      row[x * 4 + 1] = (v >>> 16) & 255;
      row[x * 4 + 2] = (v >>> 8) & 255;
      row[x * 4 + 3] = v & 255;
    }
    let best = 0;
    let least = Infinity;
    [0, 1, 2, 4].forEach((type, t) => {
      const o = tries[t]!;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const a = i >= 4 ? row[i - 4]! : 0;
        const b = prev[i]!;
        let p = 0;
        if (type === 1) p = a;
        else if (type === 2) p = b;
        else if (type === 4) {
          const c = i >= 4 ? prev[i - 4]! : 0;
          const q = a + b - c;
          const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - b), Math.abs(q - c)];
          p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        const v = (row[i]! - p) & 255;
        o[i] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < least) [least, best] = [sum, t];
    });
    raw[y * (n + 1)] = [0, 1, 2, 4][best]!;
    raw.set(tries[best]!, y * (n + 1) + 1);
    [prev, row] = [row, prev];
  }
  return raw;
}

export interface Trimmed {
  readonly picture: Picture;
  /** Where the trimmed picture was, in pixels of the whole. */
  readonly x: number;
  readonly y: number;
}
/** Cuts the clear border away, leaving `pad` pixels. */
export function trim(p: Picture, pad = 2): Trimmed {
  let [x0, y0, x1, y1] = [p.w, p.h, -1, -1];
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++)
      if (p.rgba[(y * p.w + x) * 4 + 3]! > 3) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return { picture: { w: 1, h: 1, rgba: new Uint8Array(4) }, x: 0, y: 0 };
  x0 = Math.max(0, x0 - pad);
  y0 = Math.max(0, y0 - pad);
  x1 = Math.min(p.w - 1, x1 + pad);
  y1 = Math.min(p.h - 1, y1 + pad);
  return { picture: crop(p, x0, y0, x1 - x0 + 1, y1 - y0 + 1), x: x0, y: y0 };
}
export function crop(p: Picture, x0: number, y0: number, w: number, h: number): Picture {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    rgba.set(p.rgba.subarray(((y + y0) * p.w + x0) * 4, ((y + y0) * p.w + x0 + w) * 4), y * w * 4);
  return { w, h, rgba };
}

/** Smaller by averaging, or bigger in whole pixels. */
export function resize(p: Picture, w: number, h: number): Picture {
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * p.w) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.w) / w));
      const y0 = Math.floor((y * p.h) / h);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.h) / h));
      let [r, g, b, a, n] = [0, 0, 0, 0, 0];
      for (let j = y0; j < Math.min(p.h, y1); j++)
        for (let i = x0; i < Math.min(p.w, x1); i++) {
          const q = (j * p.w + i) * 4;
          const k = p.rgba[q + 3]!;
          r += p.rgba[q]! * k;
          g += p.rgba[q + 1]! * k;
          b += p.rgba[q + 2]! * k;
          a += k;
          n++;
        }
      if (!a) continue;
      const q = (y * w + x) * 4;
      rgba[q] = r / a;
      rgba[q + 1] = g / a;
      rgba[q + 2] = b / a;
      rgba[q + 3] = a / n;
    }
  return { w, h, rgba };
}

/** Lays `top` over `base` at x, y (changes `base`). */
export function over(base: Picture, top: Picture, x0: number, y0: number): void {
  for (let y = 0; y < top.h; y++) {
    const by = y + y0;
    if (by < 0 || by >= base.h) continue;
    for (let x = 0; x < top.w; x++) {
      const bx = x + x0;
      if (bx < 0 || bx >= base.w) continue;
      const s = (y * top.w + x) * 4;
      const a = top.rgba[s + 3]! / 255;
      if (a === 0) continue;
      const d = (by * base.w + bx) * 4;
      const ba = base.rgba[d + 3]! / 255;
      const out = a + ba * (1 - a);
      for (let k = 0; k < 3; k++)
        base.rgba[d + k] = Math.round(
          (top.rgba[s + k]! * a + base.rgba[d + k]! * ba * (1 - a)) / out,
        );
      base.rgba[d + 3] = Math.round(out * 255);
    }
  }
}

export function blank(w: number, h: number, color?: string): Picture {
  const rgba = new Uint8Array(w * h * 4);
  if (color) {
    const c = rgb(color).map((v) => Math.round(v * 255));
    for (let i = 0; i < w * h; i++) rgba.set([c[0]!, c[1]!, c[2]!, 255], i * 4);
  }
  return { w, h, rgba };
}

/**
 * Pictures in a grid, each fitted into a cell on its own ground, in order: left to right, then down.
 */
export function sheet(
  pictures: readonly Picture[],
  o: { columns: number; cell: number; ground?: string | readonly string[]; gap?: number },
): Picture {
  const gap = o.gap ?? 6;
  const rows = Math.ceil(pictures.length / o.columns);
  const out = blank(o.columns * (o.cell + gap) + gap, rows * (o.cell + gap) + gap, "#2a2a2e");
  pictures.forEach((p, i) => {
    const x = gap + (i % o.columns) * (o.cell + gap);
    const y = gap + Math.floor(i / o.columns) * (o.cell + gap);
    const ground =
      typeof o.ground === "string" ? o.ground : (o.ground?.[i % o.ground.length] ?? "#b9bdc4");
    over(out, blank(o.cell, o.cell, ground), x, y);
    const k = Math.min(o.cell / p.w, o.cell / p.h);
    const fit = k >= 1 ? enlarge(p, Math.max(1, Math.floor(k))) : resize(p, p.w * k, p.h * k);
    over(out, fit, x + ((o.cell - fit.w) >> 1), y + ((o.cell - fit.h) >> 1));
  });
  return out;
}
export function enlarge(p: Picture, k: number): Picture {
  if (k === 1) return p;
  const rgba = new Uint8Array(p.w * k * p.h * k * 4);
  for (let y = 0; y < p.h * k; y++)
    for (let x = 0; x < p.w * k; x++) {
      const s = (Math.floor(y / k) * p.w + Math.floor(x / k)) * 4;
      rgba.set(p.rgba.subarray(s, s + 4), (y * p.w * k + x) * 4);
    }
  return { w: p.w * k, h: p.h * k, rgba };
}
