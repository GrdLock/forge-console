/** Reads a PNG back into pixels (8-bit RGBA or indexed, as our encoder writes; RGB too). */
import { inflateSync } from "node:zlib";
import type { Picture } from "@forge/art-kit";

/** `most`: bytes its pixels may unpack to, for a file from outside. */
export function readPicture(png: Uint8Array, most?: number): Picture {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const w = v.getUint32(16);
  const h = v.getUint32(20);
  const indexed = png[25] === 3;
  let [plte, trns] = [new Uint8Array(0), new Uint8Array(0)];
  const idat: Uint8Array[] = [];
  for (let at = 8; at < png.length;) {
    const n = v.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + n);
    if (type === "PLTE") plte = new Uint8Array(data);
    if (type === "tRNS") trns = new Uint8Array(data);
    if (type === "IDAT") idat.push(data);
    at += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(idat), most ? { maxOutputLength: most } : {});
  const bpp = indexed ? 1 : png[25] === 2 ? 3 : 4;
  const row = w * bpp;
  if (most !== undefined && raw.length !== (row + 1) * h) throw new Error("a broken PNG");
  const px = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)]!;
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? px[y * row + i - bpp]! : 0;
      const b = y ? px[(y - 1) * row + i]! : 0;
      const c = y && i >= bpp ? px[(y - 1) * row + i - bpp]! : 0;
      const q = a + b - c;
      const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - b), Math.abs(q - c)];
      const add =
        f === 1
          ? a
          : f === 2
            ? b
            : f === 3
              ? (a + b) >> 1
              : f === 4
                ? pa <= pb && pa <= pc
                  ? a
                  : pb <= pc
                    ? b
                    : c
                : 0;
      px[y * row + i] = raw[y * (row + 1) + 1 + i]! + add;
    }
  }
  if (bpp === 4) return { w, h, rgba: px };
  const rgba = new Uint8Array(w * h * 4);
  if (bpp === 3) {
    for (let i = 0; i < w * h; i++)
      rgba.set([px[i * 3]!, px[i * 3 + 1]!, px[i * 3 + 2]!, 255], i * 4);
    return { w, h, rgba };
  }
  for (let i = 0; i < w * h; i++) {
    const k = px[i]!;
    rgba.set([plte[k * 3]!, plte[k * 3 + 1]!, plte[k * 3 + 2]!, trns[k] ?? 255], i * 4);
  }
  return { w, h, rgba };
}
