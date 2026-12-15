/**
 * The flat view (session 14b, general games): every tile code is a plain cell in its theme
 * style's colours, a fill and an edge; neighbours of one colour join into one area with rounded outer corners. No code means anything special, so
 * a board, a pitch or a grid looks the way its theme says. Chunks of 16 x 16 cells are drawn
 * once and redrawn only when a tile in them changes.
 */
import { Container, Graphics } from "pixi.js";
import type { TileStyle } from "@forge/game-lib";
import { TILE_PX } from "./looks.ts";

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

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: readonly number[],
    private readonly styles: Readonly<Record<string, TileStyle>>,
    private readonly rounding = 6,
  ) {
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
        // cells of the same colour join into one area: only its outer corners are round and only
        // its outside has a strong edge, with a faint grid inside
        const same = (dx: number, dy: number) =>
          this.styles[String(this.at(x + dx, y + dy))]?.fill === s.fill;
        const up = same(0, -1);
        const down = same(0, 1);
        const left = same(-1, 0);
        const right = same(1, 0);
        g.roundRect(px, py, K, K, r).fill({ color: s.fill });
        const square = (ox: number, oy: number) =>
          g.rect(px + ox, py + oy, r, r).fill({ color: s.fill });
        if (up || left) square(0, 0);
        if (up || right) square(K - r, 0);
        if (down || left) square(0, K - r);
        if (down || right) square(K - r, K - r);
        if (s.top && !up) g.rect(px + 2, py + 2, K - 4, 6).fill({ color: s.top, alpha: 0.85 });
        if (s.accent)
          g.circle(px + K / 2, py + K / 2, K * 0.09).fill({ color: s.accent, alpha: 0.5 });
        const line = (x0: number, y0: number, x1: number, y1: number, inner: boolean) =>
          g
            .moveTo(px + x0, py + y0)
            .lineTo(px + x1, py + y1)
            .stroke({ color: s.edge, width: inner ? 1 : 3, alpha: inner ? 0.45 : 1 });
        line(up || left ? 0 : r, 0, up || right ? K : K - r, 0, up);
        line(0, up || left ? 0 : r, 0, down || left ? K : K - r, left);
        if (!down) line(left ? 0 : r, K, right ? K : K - r, K, false);
        if (!right) line(K, up ? 0 : r, K, down ? K : K - r, false);
      }
    }
  }
}
