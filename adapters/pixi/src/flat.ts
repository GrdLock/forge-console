/**
 * The flat view (session 14b, general games): every tile code is a plain cell in its theme
 * style's colours, a fill and a thin edge, slightly rounded. No code means anything special, so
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
    this.dirty.add(Math.floor(y / CHUNK) * this.chunksX + Math.floor(x / CHUNK));
  }

  // the same call as the other tile layers; a flat board has no water to move
  update(): void {
    for (const i of this.dirty) {
      this.drawChunk(i % this.chunksX, Math.floor(i / this.chunksX));
    }
    this.dirty.clear();
  }

  private drawChunk(cx: number, cy: number): void {
    const g = this.chunks[cy * this.chunksX + cx]!;
    g.clear();
    const r = Math.min(this.rounding, K / 2);
    for (let y = cy * CHUNK; y < Math.min(this.height, (cy + 1) * CHUNK); y++) {
      for (let x = cx * CHUNK; x < Math.min(this.width, (cx + 1) * CHUNK); x++) {
        const code = this.tiles[y * this.width + x]!;
        const s = this.styles[String(code)];
        // code 0 is empty unless the theme gives it a style (a board's empty cells)
        if (!s) continue;
        const px = x * K;
        const py = y * K;
        if (r > 0) g.roundRect(px + 1, py + 1, K - 2, K - 2, r).fill({ color: s.fill });
        else g.rect(px, py, K, K).fill({ color: s.fill });
        if (s.top) g.rect(px + 3, py + 3, K - 6, 5).fill({ color: s.top, alpha: 0.7 });
        if (s.accent)
          g.circle(px + K / 2, py + K / 2, K * 0.12).fill({ color: s.accent, alpha: 0.6 });
        if (r > 0) g.roundRect(px + 1, py + 1, K - 2, K - 2, r).stroke({ color: s.edge, width: 2 });
        else g.rect(px + 0.5, py + 0.5, K - 1, K - 1).stroke({ color: s.edge, width: 1 });
      }
    }
  }
}
