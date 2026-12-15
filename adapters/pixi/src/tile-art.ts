/**
 * Painted tiles (session 15), shared by the side, top-down and flat tile layers: a kind's seamless
 * texture laid in world space, and tiles drawn from a picture (a tree, a boulder).
 */
import { Matrix, type FillInput, type Graphics } from "pixi.js";
import type { TileStyle } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";
import { TILE_PX } from "./looks.ts";

const K = TILE_PX;

export class TileArt {
  private readonly fills = new Map<string, FillInput>();
  constructor(
    private readonly styles: Readonly<Record<string, TileStyle>>,
    private readonly bank: ImageBank | null | undefined,
  ) {}

  /** The kind's texture as a fill, darkened by `tint`; undefined when it has none. */
  texture(code: number, tint = "#ffffff"): FillInput | undefined {
    const name = this.styles[String(code)]?.texture;
    if (!name || !this.bank) return undefined;
    const key = `${String(code)}${tint}`;
    const hit = this.fills.get(key);
    if (hit) return hit;
    const tex = this.bank.whole(name);
    const entry = this.bank.entry(name);
    if (!tex || !entry) return undefined;
    const k = K / entry.scale;
    const fill: FillInput = {
      texture: tex,
      color: tint,
      textureSpace: "global",
      matrix: new Matrix().scale(k, k),
    };
    this.fills.set(key, fill);
    return fill;
  }

  /** Draws the kind's cap along the top of tile (x, y); false when it has none. */
  cap(g: Graphics, code: number, x: number, y: number): boolean {
    const name = this.styles[String(code)]?.cap;
    const tex = name ? this.bank?.whole(name) : undefined;
    const entry = name ? this.bank?.entry(name) : undefined;
    if (!tex || !entry) return false;
    const k = K / entry.scale;
    const top = y * K - K / 4;
    // the strip starts again at this tile's own place in it, so neighbours join
    const matrix = new Matrix().scale(k, k).translate(0, top);
    g.rect(x * K, top, K + 0.5, tex.height * k).fill({
      texture: tex,
      color: "#ffffff",
      textureSpace: "global",
      matrix,
    });
    return true;
  }

  hasCap(code: number): boolean {
    const name = this.styles[String(code)]?.cap;
    return !!name && !!this.bank?.whole(name);
  }

  /** Draws the kind's own picture standing on tile (x, y), or returns false when it has none. */
  picture(g: Graphics, code: number, x: number, y: number, roll: number, mask = -1): boolean {
    const st = this.styles[String(code)];
    if (!st?.image || !this.bank) return false;
    const list = st.frames ?? [0];
    const frame = st.autotile && mask >= 0 ? list[mask] : list[Math.floor(roll * list.length)];
    const tex = this.bank.frame(st.image, frame ?? 0);
    const entry = this.bank.entry(st.image);
    if (!tex || !entry) return false;
    const w = (tex.width / entry.scale) * K;
    const h = (tex.height / entry.scale) * K;
    // a filled box, not `g.texture`: that draws nothing in a Graphics that also has fills
    g.rect(x * K + K / 2 - w / 2, y * K + K - h, w, h).fill({
      texture: tex,
      color: "#ffffff",
      textureSpace: "local",
    });
    return true;
  }
}
