/**
 * The flat view (session 14b, general games): every tile code is a plain cell in its theme
 * style's colours, a fill and an edge; neighbours of one colour join into one area with rounded outer corners. No code means anything special, so
 * a board, a pitch or a grid looks the way its theme says. Chunks of 16 x 16 cells are drawn
 * once and redrawn only when a tile in them changes.
 */
import { Container, Graphics } from "pixi.js";
import type { TileStyle } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";
import { TILE_PX } from "./looks.ts";
import { TileArt } from "./tile-art.ts";

/** A stable number for a place, so a cell keeps its picture. */
const hash = (x: number, y: number): number => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const CHUNK = 16;
const K = TILE_PX;

export class FlatTileLayer {
  readonly solid = new Container();
  /** Nothing is drawn above the sprites in a flat view; kept for the renderer's layer order. */
  readonly water = new Container();
  private readonly tiles: Uint8Array;
  private readonly chunksX: number;
  private readonly chunksY: number;
  private readonly chunks: Graphics[] = [];
  private readonly dirty = new Set<number>();
  private readonly painted: TileArt;

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: readonly number[],
    private readonly styles: Readonly<Record<string, TileStyle>>,
    private readonly rounding = 6,
    bank: ImageBank | null = null,
  ) {
    this.painted = new TileArt(styles, bank);
    this.tiles = Uint8Array.from(tiles);
    this.chunksX = Math.ceil(width / CHUNK);
    this.chunksY = Math.ceil(height / CHUNK);
    for (let i = 0; i < this.chunksX * this.chunksY; i++) {
      const g = new Graphics();
      this.solid.addChild(g);
      this.chunks.push(g);
      this.dirty.add(i);
    }
  }

  setTile(x: number, y: number, code: number): void {
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return;
    this.tiles[y * this.width + x] = code;
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
      this.dirty.add(Math.floor(ny / CHUNK) * this.chunksX + Math.floor(nx / CHUNK));
    }
  }

  // the same call as the other tile layers; a flat board has no water to move
  update(): void {
    for (const i of this.dirty) {
      this.drawChunk(i % this.chunksX, Math.floor(i / this.chunksX));
    }
    this.dirty.clear();
  }

  private at(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.width || y >= this.height
      ? -1
      : this.tiles[y * this.width + x]!;
  }

  private drawChunk(cx: number, cy: number): void {
    const g = this.chunks[cy * this.chunksX + cx]!;
    g.clear();
    const r = Math.min(this.rounding, K / 2);
    for (let y = cy * CHUNK; y < Math.min(this.height, (cy + 1) * CHUNK); y++) {
      for (let x = cx * CHUNK; x < Math.min(this.width, (cx + 1) * CHUNK); x++) {
        const code = this.at(x, y);
        const s = this.styles[String(code)];
        // code 0 is empty unless the theme gives it a style (a board's empty cells)
        if (!s) continue;
        const px = x * K;
        const py = y * K;
        // cells of the same colour join into one area: only corners facing empty space are round and only
        // its outside has a strong edge, with a faint grid inside
        const same = (dx: number, dy: number) =>
          this.styles[String(this.at(x + dx, y + dy))]?.fill === s.fill;
        const filled = (dx: number, dy: number) =>
          this.styles[String(this.at(x + dx, y + dy))] !== undefined;
        const up = same(0, -1);
        const left = same(-1, 0);
        const fill = this.painted.texture(code) ?? { color: s.fill };
        g.roundRect(px, py, K, K, r).fill(fill);
        const square = (ox: number, oy: number) => g.rect(px + ox, py + oy, r, r).fill(fill);
        if (filled(0, -1) || filled(-1, 0)) square(0, 0);
        if (filled(0, -1) || filled(1, 0)) square(K - r, 0);
        if (filled(0, 1) || filled(-1, 0)) square(0, K - r);
        if (filled(0, 1) || filled(1, 0)) square(K - r, K - r);
        if (s.top && !up) g.rect(px + 2, py + 2, K - 4, 6).fill({ color: s.top, alpha: 0.85 });
        if (s.accent)
          g.circle(px + K / 2, py + K / 2, K * 0.09).fill({ color: s.accent, alpha: 0.5 });
        const line = (x0: number, y0: number, x1: number, y1: number, inner: boolean) =>
          g
            .moveTo(px + x0, py + y0)
            .lineTo(px + x1, py + y1)
            .stroke({ color: s.edge, width: inner ? 1 : 3, alpha: inner ? 0.45 : 1 });
        // edges shared by two cells are drawn once, by the lower or the right one
        const open = (a: boolean, b: boolean) => (a || b ? 0 : r);
        const [n, e, so, w] = [filled(0, -1), filled(1, 0), filled(0, 1), filled(-1, 0)];
        line(open(n, w), 0, K - open(n, e), 0, up);
        line(0, open(n, w), 0, K - open(so, w), left);
        if (!so) line(open(so, w), K, K - open(so, e), K, false);
        if (!e) line(K, open(n, e), K, K - open(so, e), false);
        this.painted.picture(g, code, x, y, hash(x, y));
      }
    }
  }
}
