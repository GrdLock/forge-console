/**
 * Draws a level's tiles: chunks of 16 columns drawn once into graphics, so a frame only moves a
 * container. Crumbling floors redraw just their chunk. Water goes in its own layer, above the
 * sprites, so swimming looks like swimming.
 */
import { BufferImageSource, Container, type FillInput, Graphics, Sprite, Texture } from "pixi.js";
import type { ImageBank } from "./images.ts";

/** A platformer's art choices (the style file's `tiles`, session 13d); none is the old look. */
export interface PlatformArt {
  readonly bank?: ImageBank | null;
  /** Outline width round blocks, planks and switch blocks (old: 3; 0 none). */
  readonly outline?: number;
  /** The light strip along top edges (old: on). */
  readonly highlight?: boolean;
}
import { TILE, type TileStyle } from "@forge/game-lib";
import { TILE_PX } from "./looks.ts";
import { TileArt } from "./tile-art.ts";

const K = TILE_PX;
const CHUNK = 16;

const {
  EMPTY,
  SOLID,
  ONEWAY,
  ICE,
  SPIKE,
  WATER,
  CRUMBLE,
  CLOUD,
  FAKE,
  SLOPE_R,
  SLOPE_L,
  RED_ON,
  RED_OFF,
  BLUE_ON,
  BLUE_OFF,
  GREEN_ON,
  GREEN_OFF,
} = TILE;

/** Switch block colours when a theme gives none: red, blue and green, also told apart by shape. */
const SWITCH_FILL: Readonly<Record<number, string>> = {
  [RED_ON]: "#e0524a",
  [BLUE_ON]: "#4a86e0",
  [GREEN_ON]: "#46b85f",
};

const FALLBACK: TileStyle = { fill: "#9a6b43", edge: "#5e3d22" };

/** A stable pseudo-random number for a place, so scenery doesn't flicker or change. */
function hash(x: number, y: number, n = 0): number {
  let h = (x * 374761393 + y * 668265263 + n * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tiles to the darkest ground. */
const DEPTH = 5;

export class TileLayer {
  readonly solid = new Container();
  readonly water = new Container();
  private readonly tiles: Uint8Array;
  private readonly chunksX: number;
  private readonly chunksY: number;
  private readonly solidChunks: Graphics[] = [];
  private readonly waterChunks: Graphics[] = [];
  private readonly dirty = new Set<number>();
  private readonly painted: TileArt;

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: readonly number[],
    private readonly styles: Readonly<Record<string, TileStyle>>,
    private readonly art: PlatformArt = {},
  ) {
    this.painted = new TileArt(styles, art.bank);
    this.tiles = Uint8Array.from(tiles);
    this.chunksX = Math.ceil(width / CHUNK);
    this.chunksY = Math.ceil(height / CHUNK);
    for (let i = 0; i < this.chunksX * this.chunksY; i++) {
      const s = new Graphics();
      const w = new Graphics();
      this.solid.addChild(s);
      this.water.addChild(w);
      this.solidChunks.push(s);
      this.waterChunks.push(w);
      this.dirty.add(i);
    }
    // pixel art stays flat: a smooth shade over it would be a blur
    const { bank } = art;
    if (bank && Object.values(styles).some((s) => s.texture && bank.entry(s.texture)?.smooth))
      this.solid.addChild(this.depths());
  }

  private at(x: number, y: number): number {
    if (x < 0 || x >= this.width) return SOLID;
    if (y < 0 || y >= this.height) return EMPTY;
    return this.tiles[y * this.width + x]!;
  }

  private joins(code: number): boolean {
    return (
      code === SOLID ||
      code === ICE ||
      code === CRUMBLE ||
      code === FAKE ||
      code === SLOPE_R ||
      code === SLOPE_L
    );
  }

  private style(code: number): TileStyle {
    const k = code === FAKE ? SOLID : code;
    return this.styles[String(k)] ?? this.styles["1"] ?? FALLBACK;
  }

  setTile(x: number, y: number, code: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    this.tiles[y * this.width + x] = code;
    this.dirty.add(Math.floor(y / CHUNK) * this.chunksX + Math.floor(x / CHUNK));
  }

  /** Show only the chunks near the camera (tiles), and redraw any that changed. */
  update(camX: number, camY: number, timeSec: number): void {
    const x0 = Math.floor((camX - 1) / CHUNK);
    const x1 = Math.floor((camX + 33) / CHUNK);
    const y0 = Math.floor((camY - 1) / CHUNK);
    const y1 = Math.floor((camY + 19) / CHUNK);
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const i = cy * this.chunksX + cx;
        const show = cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
        this.solidChunks[i]!.visible = show;
        this.waterChunks[i]!.visible = show;
        if (show && this.dirty.has(i)) {
          this.dirty.delete(i);
          this.drawChunk(cx, cy);
        }
      }
    }
    this.water.alpha = 0.88 + Math.sin(timeSec * 2) * 0.04;
  }

  /** An outline width, scaled by the style's `outline` (3 is the old look, 0 none). */
  private line(old: number): number {
    return this.art.outline === undefined ? old : (old * this.art.outline) / 3;
  }

  /** A kind's fill: its theme `texture` laid in world space (seams line up), or its colour. */
  private fillOf(code: number, color: string): FillInput {
    return this.painted.texture(code) ?? color;
  }

  private drawChunk(cx: number, cy: number): void {
    const i = cy * this.chunksX + cx;
    const g = this.solidChunks[i]!.clear();
    const w = this.waterChunks[i]!.clear();
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    for (let y = y0; y < Math.min(this.height, y0 + CHUNK); y++) {
      for (let x = x0; x < Math.min(this.width, x0 + CHUNK); x++) {
        const code = this.tiles[y * this.width + x]!;
        if (code === EMPTY) continue;
        switch (code) {
          case SOLID:
          case ICE:
          case CRUMBLE:
          case FAKE:
            this.drawBlock(g, x, y, code);
            break;
          case ONEWAY:
            this.drawPlank(g, x, y);
            break;
          case SPIKE:
            this.drawSpikes(g, x, y);
            break;
          case WATER:
            this.drawWater(w, x, y);
            break;
          case CLOUD:
            this.drawCloud(g, x, y);
            break;
          case SLOPE_R:
          case SLOPE_L:
            this.drawSlope(g, x, y, code);
            break;
          case RED_ON:
          case BLUE_ON:
          case GREEN_ON:
            this.drawSwitchBlock(g, x, y, code, true);
            break;
          case RED_OFF:
          case BLUE_OFF:
          case GREEN_OFF:
            this.drawSwitchBlock(g, x, y, code - 1, false);
            break;
        }
      }
    }
  }

  /**
   * Painted ground gets darker away from the open air, so a mass of it reads as solid: a small
   * picture of the whole level, one pixel a tile corner, stretched smooth over the tiles.
   */
  private depths(): Sprite {
    const w = this.width + 1;
    const h = this.height + 1;
    const far = new Float32Array(w * h).fill(DEPTH);
    const solid = (x: number, y: number) => y >= this.height || this.joins(this.at(x, y));
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (!(solid(x - 1, y - 1) && solid(x, y - 1) && solid(x - 1, y) && solid(x, y)))
          far[y * w + x] = 0;
    for (const way of [1, -1])
      for (let n = 0; n < w * h; n++) {
        const i = way > 0 ? n : w * h - 1 - n;
        const x = i % w;
        const y = (i - x) / w;
        for (const [dx, dy, d] of [
          [1, 0, 1],
          [0, 1, 1],
          [1, 1, 1.4],
          [-1, 1, 1.4],
        ] as const) {
          const [nx, ny] = [x - dx * way, y - dy * way];
          if (nx >= 0 && nx < w && ny >= 0 && ny < h)
            far[i] = Math.min(far[i]!, far[ny * w + nx]! + d);
        }
      }
    const px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++)
      px[i * 4 + 3] = Math.round((Math.max(0, far[i]! - 0.6) / DEPTH) * 80);
    const shade = new Sprite(
      new Texture({
        source: new BufferImageSource({
          resource: px,
          width: w,
          height: h,
          scaleMode: "linear",
          alphaMode: "premultiplied-alpha",
        }),
      }),
    );
    // a pixel's middle is the corner it stands for
    shade.position.set(-K / 2, -K / 2);
    shade.scale.set(K);
    return shade;
  }

  private drawBlock(g: Graphics, x: number, y: number, code: number): void {
    const st = this.style(code);
    const px = x * K;
    const py = y * K;
    const above = this.joins(this.at(x, y - 1));
    const below = this.joins(this.at(x, y + 1));
    const left = this.joins(this.at(x - 1, y));
    const right = this.joins(this.at(x + 1, y));
    const own = code === FAKE ? SOLID : code;
    const texture = this.painted.texture(this.styles[String(own)] ? own : SOLID);
    g.rect(px, py, K + 0.5, K + 0.5).fill(texture ?? st.fill);
    // texture
    const r1 = hash(x, y, 1);
    const r2 = hash(x, y, 2);
    const accent = st.accent ?? st.edge;
    switch (texture ? "none" : st.pattern) {
      case "dots":
        g.circle(px + 8 + r1 * 24, py + 10 + r2 * 22, 2.5 + r1 * 2).fill({
          color: accent,
          alpha: 0.7,
        });
        g.circle(px + 6 + r2 * 26, py + 22 + r1 * 14, 1.8).fill({ color: accent, alpha: 0.55 });
        break;
      case "bricks":
        g.rect(px, py + K / 2 - 1, K, 2).fill({ color: accent, alpha: 0.7 });
        g.rect(px + (y % 2 ? 10 : 28), py, 2, K / 2).fill({ color: accent, alpha: 0.7 });
        break;
      case "crystals":
        g.poly([px + 10, py + 30, px + 16, py + 14, px + 22, py + 30]).fill({
          color: accent,
          alpha: 0.6,
        });
        g.poly([px + 24, py + 36, px + 28, py + 22, px + 34, py + 36]).fill({
          color: accent,
          alpha: 0.45,
        });
        break;
      case "stripes":
        for (let k = -1; k < 3; k++) {
          g.moveTo(px + k * 16, py + K)
            .lineTo(px + k * 16 + K, py)
            .stroke({ color: accent, width: 3, alpha: 0.5 });
        }
        break;
      case "waves":
        g.moveTo(px, py + 20)
          .quadraticCurveTo(px + 10, py + 14, px + 20, py + 20)
          .quadraticCurveTo(px + 30, py + 26, px + 40, py + 20)
          .stroke({ color: accent, width: 2, alpha: 0.6 });
        break;
      case "clouds":
        g.circle(px + 12, py + 24, 8).fill({ color: accent, alpha: 0.5 });
        g.circle(px + 26, py + 22, 10).fill({ color: accent, alpha: 0.5 });
        break;
      default:
        break;
    }
    if (code === CRUMBLE) {
      g.moveTo(px + 8, py + 4)
        .lineTo(px + 16, py + 18)
        .lineTo(px + 10, py + 32)
        .stroke({ color: st.edge, width: 2.5 });
      g.moveTo(px + 30, py + 6)
        .lineTo(px + 24, py + 22)
        .stroke({ color: st.edge, width: 2.5 });
    }
    if (code === FAKE) {
      // a secret wall reads as a secret: fine light cracks and a glint, so it never looks broken
      const s = this.styles["8"];
      const crack = s?.accent ?? "#ffffff";
      const r = hash(x, y, 7);
      g.moveTo(px + 6 + r * 8, py + 6)
        .lineTo(px + 18, py + 17 + r * 6)
        .lineTo(px + 13, py + 30)
        .lineTo(px + 20, py + K - 4)
        .stroke({ color: crack, width: 1.6, alpha: 0.55 });
      g.moveTo(px + 18, py + 17 + r * 6)
        .lineTo(px + 31, py + 22)
        .stroke({ color: crack, width: 1.4, alpha: 0.45 });
      if (r < 0.5) {
        const sx = px + 26 + r * 10;
        const sy = py + 9 + r * 8;
        g.poly([
          sx,
          sy - 5,
          sx + 1.6,
          sy - 1.6,
          sx + 5,
          sy,
          sx + 1.6,
          sy + 1.6,
          sx,
          sy + 5,
          sx - 1.6,
          sy + 1.6,
          sx - 5,
          sy,
          sx - 1.6,
          sy - 1.6,
        ]).fill({ color: "#ffffff", alpha: 0.7 });
      }
    }
    if (code === ICE) {
      g.rect(px + 6, py + 4, 16, 3).fill({ color: "#ffffff", alpha: 0.7 });
      g.rect(px + 26, py + 10, 6, 3).fill({ color: "#ffffff", alpha: 0.55 });
    }
    // darker shading on the underside, and an outline on the open sides
    if (!below) g.rect(px, py + K - 5, K, 5).fill({ color: st.edge, alpha: 0.35 });
    // a painted block has no outline unless its style draws one (ink, cartoon)
    const line = texture ? this.line(3) : 3;
    if (!left) g.rect(px, py, line, K).fill(st.edge);
    if (!right) g.rect(px + K - line, py, line, K).fill(st.edge);
    if (!below) g.rect(px, py + K - line, K, line).fill(st.edge);
    if (!above) {
      if (this.painted.cap(g, this.styles[String(own)] ? own : SOLID, x, y)) return;
      if (st.top) {
        // a strip along the top with a bumpy lower edge
        const depth = 12;
        g.rect(px, py, K + 0.5, depth - 4).fill(st.top);
        for (let k = 0; k < 4; k++) {
          const hh = 4 + hash(x * 4 + k, y, 3) * 5;
          g.poly([
            px + k * 10,
            py + depth - 5,
            px + k * 10 + 10,
            py + depth - 5,
            px + k * 10 + 5,
            py + depth - 5 + hh,
          ]).fill(st.top);
        }
        if (this.art.highlight !== false)
          g.rect(px, py, K + 0.5, 3).fill({ color: "#ffffff", alpha: 0.28 });
      } else {
        g.rect(px, py, K, line).fill(st.edge);
        if (this.art.highlight !== false)
          g.rect(px, py + line, K, 3).fill({ color: "#ffffff", alpha: 0.22 });
      }
    }
  }

  /** A 45 degree slope in the ground's colours, with the grass or edge along its face. */
  private drawSlope(g: Graphics, x: number, y: number, code: number): void {
    const st = this.styles[String(code)] ?? this.style(SOLID);
    const px = x * K;
    const py = y * K;
    const rising = code === SLOPE_R;
    const low = rising ? px : px + K;
    const high = rising ? px + K : px;
    const own = this.styles[String(code)] ? code : SOLID;
    const texture = this.painted.texture(own);
    g.poly([low, py + K, high, py, high, py + K]).fill(texture ?? st.fill);
    const accent = st.accent ?? st.edge;
    const r = hash(x, y, 1);
    if (!texture)
      g.circle(rising ? px + 26 + r * 6 : px + 14 - r * 6, py + 30 - r * 4, 2.2).fill({
        color: accent,
        alpha: 0.6,
      });
    if (!this.joins(this.at(x, y + 1))) g.rect(px, py + K - 3, K, 3).fill(st.edge);
    // the walking face: a thick strip of the top colour (grass, snow) or the edge
    const face = st.top ?? st.edge;
    const n = 7;
    const nx = rising ? -n : n;
    g.poly([
      low,
      py + K,
      high,
      py,
      high + nx * 0.7,
      py + n * 0.7,
      low + nx * 0.7,
      py + K + n * 0.7,
    ]).fill(face);
    g.moveTo(low, py + K)
      .lineTo(high, py)
      .stroke({ color: "#ffffff", width: 2, alpha: 0.25 });
  }

  /**
   * A switch block: solid, it is a bright block with its colour's mark; switched off, only a
   * dashed outline shows where it will be. Red is a circle, blue a square, green a triangle, so
   * the colours are told apart without colour too.
   */
  private drawSwitchBlock(g: Graphics, x: number, y: number, on: number, solid: boolean): void {
    const st = this.styles[String(solid ? on : on + 1)] ?? this.styles[String(on)];
    const fill = st?.fill ?? SWITCH_FILL[on] ?? "#cccccc";
    const edge = st?.edge ?? "#2b2b3a";
    const px = x * K;
    const py = y * K;
    const cx = px + K / 2;
    const cy = py + K / 2;
    const mark = (gr: Graphics): Graphics => {
      if (on === RED_ON) return gr.circle(cx, cy, 8);
      if (on === BLUE_ON) return gr.rect(cx - 7, cy - 7, 14, 14);
      return gr.poly([cx, cy - 9, cx + 9, cy + 7, cx - 9, cy + 7]);
    };
    if (solid) {
      g.roundRect(px + 1, py + 1, K - 2, K - 2, 5).fill(fill);
      if (this.line(3)) g.stroke({ color: edge, width: this.line(3) });
      if (this.art.highlight !== false)
        g.rect(px + 4, py + 4, K - 8, 4).fill({ color: "#ffffff", alpha: 0.35 });
      mark(g).fill({ color: "#ffffff", alpha: 0.85 });
    } else {
      const d = 6;
      for (let k = 0; k < K; k += d * 2) {
        g.rect(px + k + 2, py + 2, d, 2.5).fill({ color: fill, alpha: 0.8 });
        g.rect(px + k + 2, py + K - 4.5, d, 2.5).fill({ color: fill, alpha: 0.8 });
        g.rect(px + 2, py + k + 2, 2.5, d).fill({ color: fill, alpha: 0.8 });
        g.rect(px + K - 4.5, py + k + 2, 2.5, d).fill({ color: fill, alpha: 0.8 });
      }
      mark(g).stroke({ color: fill, width: 2, alpha: 0.6 });
    }
  }

  private drawPlank(g: Graphics, x: number, y: number): void {
    const st = this.style(ONEWAY);
    const px = x * K;
    const py = y * K;
    const texture = this.painted.texture(ONEWAY);
    g.roundRect(px, py, K + 0.5, 14, 5).fill(texture ?? st.fill);
    if (this.line(2.5)) g.stroke({ color: st.edge, width: this.line(2.5) });
    if (this.art.highlight !== false)
      g.roundRect(px + 2, py + 2, K - 4, 4, 2).fill({ color: st.top ?? "#ffffff", alpha: 0.65 });
    g.circle(px + 8, py + 8, 1.6).fill(st.edge);
    g.circle(px + K - 8, py + 8, 1.6).fill(st.edge);
  }

  private drawSpikes(g: Graphics, x: number, y: number): void {
    const st = this.style(SPIKE);
    const px = x * K;
    const py = y * K;
    for (let k = 0; k < 3; k++) {
      const bx = px + k * 13.3;
      g.poly([bx, py + K, bx + 6.65, py + 8, bx + 13.3, py + K])
        .fill(this.fillOf(SPIKE, st.fill))
        .stroke({ color: st.edge, width: 2.5, join: "round" });
      g.poly([bx + 3, py + K - 4, bx + 6.65, py + 14, bx + 7.5, py + K - 4]).fill({
        color: "#ffffff",
        alpha: 0.35,
      });
    }
  }

  private drawWater(g: Graphics, x: number, y: number): void {
    const st = this.style(WATER);
    const px = x * K;
    const py = y * K;
    const surface = this.at(x, y - 1) !== WATER;
    g.rect(px, py, K + 0.5, K + 0.5).fill({ color: st.fill, alpha: 0.6 });
    if (surface) {
      g.moveTo(px, py + 5)
        .quadraticCurveTo(px + 10, py - 1, px + 20, py + 5)
        .quadraticCurveTo(px + 30, py + 11, px + 40, py + 5)
        .stroke({ color: st.accent ?? "#ffffff", width: 3, alpha: 0.9 });
    } else if (hash(x, y, 4) < 0.25) {
      g.circle(px + 8 + hash(x, y, 5) * 24, py + 8 + hash(x, y, 6) * 24, 2.5).stroke({
        color: st.accent ?? "#ffffff",
        width: 1.5,
        alpha: 0.6,
      });
    }
  }

  private drawCloud(g: Graphics, x: number, y: number): void {
    const st = this.style(CLOUD);
    const px = x * K;
    const py = y * K;
    g.roundRect(px + 1, py + 10, K - 2, K - 10, 12)
      .fill(st.fill)
      .stroke({ color: st.edge, width: 2.5 });
    g.circle(px + 12, py + 12, 10)
      .fill(st.fill)
      .stroke({ color: st.edge, width: 2.5 });
    g.circle(px + 28, py + 10, 11)
      .fill(st.fill)
      .stroke({ color: st.edge, width: 2.5 });
    g.roundRect(px + 4, py + 12, K - 8, K - 14, 10).fill(st.fill);
    g.circle(px + 12, py + 12, 7).fill({ color: "#ffffff", alpha: 0.4 });
  }
}
