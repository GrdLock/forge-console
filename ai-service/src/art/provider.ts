/**
 * Services that make pictures or models for pay (session 15, M9). None is connected: this is the
 * shape one would have, a fake for tests, and the only way its files could come in. What comes
 * from outside is never used as it arrived: a picture is read to pixels, cut out, made the size
 * and colours the game uses and written again by us, so nothing else in the file survives.
 *
 * Off in kid mode. A child's game carries only pictures our own kit made and the art check
 * passed, so turning this on for kids is a decision, not a setting.
 */
import { deflateSync } from "node:zlib";
import { type Picture, encodePng, fewerColours, resize, rgb, trim } from "@forge/art-kit";
import { checkGlb, readPng } from "@forge/game-lib";
import type { Cost, Mode } from "../types.ts";
import { readPicture } from "./png.ts";
import type { StyleSheet } from "./style.ts";

export interface PictureAsk {
  readonly prompt: string;
  readonly sheet: StyleSheet;
  /** Pixels, at most. */
  readonly size: readonly [number, number];
  readonly transparent: boolean;
  /** A picture to be like (PNG). */
  readonly reference?: Uint8Array;
  readonly signal?: AbortSignal;
}
export interface ModelAsk {
  readonly prompt: string;
  readonly sheet: StyleSheet;
  readonly triangles: number;
  readonly reference?: Uint8Array;
  readonly signal?: AbortSignal;
}
export interface FromOutside {
  readonly bytes: Uint8Array;
  readonly cost: Cost;
  readonly provider: string;
}
export interface ArtProvider {
  readonly id: string;
  readonly can: {
    readonly pictures: boolean;
    readonly models: boolean;
    readonly transparent: boolean;
    readonly reference: boolean;
  };
  image(ask: PictureAsk): Promise<FromOutside>;
  model(ask: ModelAsk): Promise<FromOutside>;
}

export const INTAKE = {
  bytes: 12 * 1024 * 1024,
  side: 2048,
  modelBytes: 2 * 1024 * 1024,
  triangles: 12_000,
} as const;

const deflate = (d: Uint8Array) => new Uint8Array(deflateSync(d));

/** A provider's picture as ours, or why it can't be used. */
export function takePicture(
  bytes: Uint8Array,
  o: {
    readonly size: readonly [number, number];
    readonly transparent: boolean;
    /** Pulls every colour to the nearest of these. */
    readonly palette?: readonly string[];
  },
): { readonly png: Uint8Array; readonly w: number; readonly h: number } | string {
  if (bytes.length > INTAKE.bytes) return "the file is too big";
  const info = readPng(bytes);
  if (typeof info === "string") return info;
  if (info.width > INTAKE.side || info.height > INTAKE.side) return "the picture is too big";
  // our reader takes 8 bits a channel, not interlaced: RGB, indexed and RGBA
  if (bytes[24] !== 8 || ![2, 3, 6].includes(bytes[25]!) || bytes[28] !== 0)
    return "a kind of PNG we don't read";
  let p: Picture;
  try {
    p = readPicture(bytes, info.width * info.height * 4 + info.height);
  } catch {
    return "a broken PNG";
  }
  if (o.transparent) {
    cutOut(p);
    p = trim(p, 2).picture;
    if (p.w < 8 || p.h < 8) return "there is nothing in the picture";
  }
  const k = Math.min(1, o.size[0] / p.w, o.size[1] / p.h);
  if (k < 1) p = resize(p, Math.max(1, Math.round(p.w * k)), Math.max(1, Math.round(p.h * k)));
  if (o.palette?.length) snap(p, o.palette);
  const png = encodePng(fewerColours(p), deflate);
  return { png, w: p.w, h: p.h };
}

/** A provider's model, or why it can't be used. Its file is checked as a package's would be. */
export function takeModel(bytes: Uint8Array): { readonly glb: Uint8Array } | string {
  if (bytes.length > INTAKE.modelBytes) return "the model's file is too big";
  const facts = checkGlb(bytes);
  if (typeof facts === "string") return facts;
  if (facts.triangles > INTAKE.triangles) return "the model has too many triangles";
  return { glb: bytes };
}

/** Takes away a plain ground that reaches the edges, when the picture has no clear places yet. */
function cutOut(p: Picture): void {
  const { w, h, rgba } = p;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! < 20) return;
  const ground = [0, 1, 2].map((c) => {
    const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((i) => rgba[i * 4 + c]!);
    return (
      corners
        .sort((a, b) => a - b)
        .slice(1, 3)
        .reduce((a, b) => a + b) / 2
    );
  });
  const far = (i: number) =>
    Math.max(...[0, 1, 2].map((c) => Math.abs(rgba[i * 4 + c]! - ground[c]!)));
  const todo: number[] = [];
  for (let x = 0; x < w; x++) todo.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) todo.push(y * w, y * w + w - 1);
  while (todo.length) {
    const i = todo.pop()!;
    if (!rgba[i * 4 + 3] || far(i) > 26) continue;
    rgba[i * 4 + 3] = 0;
    const x = i % w;
    if (x) todo.push(i - 1);
    if (x < w - 1) todo.push(i + 1);
    if (i >= w) todo.push(i - w);
    if (i < w * (h - 1)) todo.push(i + w);
  }
}

function snap(p: Picture, palette: readonly string[]): void {
  const colours = palette.map(
    (c) => rgb(c).map((v) => Math.round(v * 255)) as [number, number, number],
  );
  for (let i = 0; i < p.rgba.length; i += 4) {
    if (!p.rgba[i + 3]) continue;
    let best = colours[0]!;
    let least = Infinity;
    for (const c of colours) {
      const d =
        (c[0] - p.rgba[i]!) ** 2 + (c[1] - p.rgba[i + 1]!) ** 2 + (c[2] - p.rgba[i + 2]!) ** 2;
      if (d < least) [least, best] = [d, c];
    }
    p.rgba.set([best[0], best[1], best[2]], i);
  }
}

/** The provider a build may ask: none in kid mode, whatever is set up. */
export const providerFor = (mode: Mode, set: ArtProvider | undefined): ArtProvider | undefined =>
  mode === "adult" ? set : undefined;

/** Answers with given files, and notes what it was asked. */
export function fakeProvider(files: {
  readonly picture?: Uint8Array;
  readonly model?: Uint8Array;
}): ArtProvider & { readonly asked: (PictureAsk | ModelAsk)[] } {
  const asked: (PictureAsk | ModelAsk)[] = [];
  const answer = (bytes: Uint8Array | undefined, ask: PictureAsk | ModelAsk) => {
    asked.push(ask);
    if (!bytes) return Promise.reject(new Error("This provider can't make that."));
    return Promise.resolve({
      bytes,
      provider: "fake",
      cost: { inputTokens: 0, outputTokens: 0, usd: 0.04 } as Cost,
    });
  };
  return {
    id: "fake",
    can: {
      pictures: files.picture !== undefined,
      models: files.model !== undefined,
      transparent: false,
      reference: true,
    },
    asked,
    image: (a) => answer(files.picture, a),
    model: (a) => answer(files.model, a),
  };
}
