/**
 * Reads a PNG's header without decoding it (session 13d): its size and whether it is animated,
 * so the package check can refuse a picture over the limits before anything decodes it. Pure and
 * engine-neutral (Node, the page and the worker).
 */

export interface PngInfo {
  readonly width: number;
  readonly height: number;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const u32 = (b: Uint8Array, at: number): number =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
const tag = (b: Uint8Array, at: number): string =>
  String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

/** The PNG's size, or why it isn't a PNG the platform takes (not a PNG, animated, broken). */
export function readPng(bytes: Uint8Array): PngInfo | string {
  if (bytes.length < 33 || !SIGNATURE.every((v, i) => bytes[i] === v)) return "not a PNG";
  if (tag(bytes, 12) !== "IHDR" || u32(bytes, 8) !== 13) return "a PNG without its header first";
  const width = u32(bytes, 16);
  const height = u32(bytes, 20);
  const depth = bytes[24]!;
  const colour = bytes[25]!;
  if (!width || !height) return "a PNG with no pixels";
  if (![1, 2, 4, 8, 16].includes(depth) || ![0, 2, 3, 4, 6].includes(colour))
    return "a PNG of an unknown kind";
  if (bytes[28] !== 0 && bytes[28] !== 1) return "a PNG with an unknown interlace";
  // walk the chunks: an animated PNG (acTL) is refused, and the chunks must fit the file
  let at = 8;
  let sawEnd = false;
  while (at + 12 <= bytes.length) {
    const len = u32(bytes, at);
    const name = tag(bytes, at + 4);
    if (name === "acTL") return "an animated PNG";
    at += 12 + len;
    if (name === "IEND") {
      sawEnd = true;
      break;
    }
  }
  if (!sawEnd || at > bytes.length) return "a broken PNG";
  return { width, height };
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_VALUE = new Int16Array(128).fill(-1);
for (let i = 0; i < B64.length; i++) B64_VALUE[B64.charCodeAt(i)] = i;

/** Base64 to bytes (the library has no DOM or Node to lean on). Anything not base64 is skipped. */
export function base64Bytes(b64: string): Uint8Array {
  const out = new Uint8Array(Math.floor((b64.length * 3) / 4));
  let n = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < b64.length; i++) {
    const c = b64.charCodeAt(i);
    const v = c < 128 ? B64_VALUE[c]! : -1;
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}
