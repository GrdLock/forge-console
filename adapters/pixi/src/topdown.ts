/**
 * Draws a top-down level's tiles (the adventure family): 16 by 16 chunks drawn once, walls as
 * blocks with a front face, grass with tufts, water with a shoreline and a shimmer that moves.
 * Every look here is made from a few colours a theme may override per tile code (`fill`,
 * `edge`, `accent`, `front`), so a package cannot draw anything it was not given.
 */
import { Container, Graphics } from "pixi.js";
import type { TileStyle } from "@forge/game-lib";
import { TILE_PX } from "./looks.ts";

const K = TILE_PX;
const CHUNK = 16;

const C = {
  VOID: 0,
  GRASS: 1,
  PATH: 2,
  SAND: 3,
  STONE: 4,
  WOOD: 5,
  SNOW: 6,
  ICE: 7,
  WALL: 8,
  TREE: 9,
  HEDGE: 10,
  CRACKED: 11,
  BUSH: 12,
  BOULDER: 13,
  PIT: 14,
  LEDGE_S: 15,
  LEDGE_N: 16,
  LEDGE_W: 17,
  LEDGE_E: 18,
  DEEP: 19,
  SHALLOW: 20,
  BRIDGE: 21,
  SPIKES: 22,
  CLOD: 23,
  STAIRS: 24,
  LADDER: 25,
  PEG_A_UP: 26,
  PEG_A_DOWN: 27,
  PEG_B_UP: 28,
  PEG_B_DOWN: 29,
  DOOR: 30,
  LOCK: 31,
  BIGLOCK: 32,
  SHUTTER: 33,
  TIDE_LOW: 34,
  TIDE_HIGH: 35,
  OPEN: 36,
} as const;

interface Pal {
  fill: string;
  edge: string;
  accent: string;
  front: string;
}
const DEFAULTS: Readonly<Record<number, Pal>> = {
  0: { fill: "#0e0b18", edge: "#0e0b18", accent: "#0e0b18", front: "#0e0b18" },
  1: { fill: "#6fbf5a", edge: "#5aa84a", accent: "#8fd87a", front: "#4c9440" },
  2: { fill: "#dcbb7e", edge: "#c8a266", accent: "#b88a50", front: "#a07840" },
  3: { fill: "#ecd9a0", edge: "#d9c488", accent: "#c9ad6a", front: "#b89a58" },
  4: { fill: "#9aa0ad", edge: "#868c99", accent: "#b9bfcb", front: "#707684" },
  5: { fill: "#b27a42", edge: "#8f5d2e", accent: "#c98f52", front: "#7a4e26" },
  6: { fill: "#eef4fb", edge: "#d6e2f0", accent: "#ffffff", front: "#bcd0e6" },
  7: { fill: "#b8e4f5", edge: "#8fcde6", accent: "#e8fbff", front: "#7ab8d4" },
  8: { fill: "#7a7f93", edge: "#4d5063", accent: "#9499ad", front: "#575b70" },
  9: { fill: "#2f8a47", edge: "#256c38", accent: "#4fae62", front: "#6b4a2b" },
  10: { fill: "#3f9a4d", edge: "#2c7a3a", accent: "#5cb868", front: "#2c7a3a" },
  12: { fill: "#3fae55", edge: "#2c8a40", accent: "#66cc78", front: "#2c8a40" },
  13: { fill: "#8c8f9a", edge: "#6a6d78", accent: "#adb0bb", front: "#6a6d78" },
  14: { fill: "#15121f", edge: "#0a0813", accent: "#241d36", front: "#0a0813" },
  19: { fill: "#2c6db0", edge: "#255c96", accent: "#4a92d4", front: "#1e4a7c" },
  20: { fill: "#6bbbe2", edge: "#52a3cc", accent: "#a4dcf4", front: "#3f88b0" },
  21: { fill: "#c08848", edge: "#8f5d2e", accent: "#d9a45e", front: "#6e4624" },
  22: { fill: "#8d92a0", edge: "#707584", accent: "#d8dce6", front: "#555a68" },
  23: { fill: "#8a6a44", edge: "#6a4e2e", accent: "#a98557", front: "#6a4e2e" },
  24: { fill: "#8b92a2", edge: "#6b7283", accent: "#b2b9c8", front: "#565c6c" },
  25: { fill: "#b58a52", edge: "#7a5830", accent: "#d4a96a", front: "#5e4224" },
  26: { fill: "#e6794f", edge: "#b85630", accent: "#ff9d77", front: "#8f3f22" },
  28: { fill: "#4f9be6", edge: "#2e72b8", accent: "#7fbcf5", front: "#1f5288" },
  30: { fill: "#a56a36", edge: "#6a4020", accent: "#c98f52", front: "#4f2f16" },
  31: { fill: "#a56a36", edge: "#6a4020", accent: "#ffd45a", front: "#4f2f16" },
  32: { fill: "#8f5a2e", edge: "#5a3618", accent: "#ffcf3a", front: "#3f2410" },
  33: { fill: "#656a7a", edge: "#3e4250", accent: "#9aa0b2", front: "#2c2f3a" },
  34: { fill: "#d6c38a", edge: "#bfa96e", accent: "#a58f58", front: "#8f7a48" },
  35: { fill: "#3f8fd0", edge: "#2f78b4", accent: "#6cb2ea", front: "#25609a" },
  36: { fill: "#9aa0ad", edge: "#868c99", accent: "#b9bfcb", front: "#707684" },
};

/** A stable pseudo-random number for a place, so scenery doesn't flicker or change. */
function hash(x: number, y: number, n = 0): number {
  let h = (x * 374761393 + y * 668265263 + n * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const isWallish = (c: number) =>
  c === C.WALL ||
  c === C.CRACKED ||
  c === C.DOOR ||
  c === C.LOCK ||
  c === C.BIGLOCK ||
  c === C.SHUTTER;
const isWater = (c: number) =>
  c === C.DEEP || c === C.SHALLOW || c === C.TIDE_HIGH || c === C.BRIDGE;
const isDeepish = (c: number) => c === C.DEEP || c === C.TIDE_HIGH;

export class TopTileLayer {
  /** Everything drawn once per chunk. */
  readonly solid = new Container();
  /** A moving shimmer over water. */
  readonly water = new Container();
  private readonly tiles: Uint8Array;
  private readonly chunksX: number;
  private readonly chunksY: number;
  private readonly chunks: Graphics[] = [];
  private readonly shimmer = new Graphics();
  private readonly dirty = new Set<number>();
  private lastShimmer = -1;

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: readonly number[],
    private readonly styles: Readonly<Record<string, TileStyle>>,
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
    this.water.addChild(this.shimmer);
  }

  private at(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return C.VOID;
    return this.tiles[y * this.width + x]!;
  }

  private pal(code: number): Pal {
    const base = DEFAULTS[code] ?? DEFAULTS[code - 1] ?? DEFAULTS[4]!;
    const s = this.styles[String(code)] as (TileStyle & { front?: string }) | undefined;
    if (!s) return base;
    return {
      fill: s.fill ?? base.fill,
      edge: s.edge ?? base.edge,
      accent: s.accent ?? base.accent,
      front: s.front ?? base.front,
    };
  }

  /** The floor to show under a tile that stands on one (a tree, a bush, a boulder). */
  private floorOf(x: number, y: number): number {
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = this.at(x + dx, y + dy);
      if (n >= C.GRASS && n <= C.ICE) return n;
    }
    return C.GRASS;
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
      if (nx >= 0 && ny >= 0 && nx < this.width && ny < this.height)
        this.dirty.add(Math.floor(ny / CHUNK) * this.chunksX + Math.floor(nx / CHUNK));
    }
  }

  update(camX: number, camY: number, timeSec: number): void {
    const x0 = Math.floor((camX - 1) / CHUNK);
    const x1 = Math.floor((camX + 33) / CHUNK);
    const y0 = Math.floor((camY - 1) / CHUNK);
    const y1 = Math.floor((camY + 19) / CHUNK);
    for (let cy = 0; cy < this.chunksY; cy++)
      for (let cx = 0; cx < this.chunksX; cx++) {
        const i = cy * this.chunksX + cx;
        const show = cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
        this.chunks[i]!.visible = show;
        if (show && this.dirty.has(i)) {
          this.dirty.delete(i);
          this.drawChunk(cx, cy);
        }
      }
    const step = Math.floor(timeSec * 5);
    if (step !== this.lastShimmer) {
      this.lastShimmer = step;
      this.drawShimmer(camX, camY, timeSec);
    }
  }

  private drawShimmer(camX: number, camY: number, t: number): void {
    const g = this.shimmer.clear();
    const x0 = Math.max(0, Math.floor(camX) - 1);
    const y0 = Math.max(0, Math.floor(camY) - 1);
    const x1 = Math.min(this.width - 1, Math.ceil(camX + 21));
    const y1 = Math.min(this.height - 1, Math.ceil(camY + 12));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const c = this.tiles[y * this.width + x]!;
        if (c !== C.DEEP && c !== C.SHALLOW && c !== C.TIDE_HIGH) continue;
        const ph = t * 1.4 + hash(x, y) * 6.28;
        const a = 0.15 + 0.2 * Math.max(0, Math.sin(ph));
        const ox = hash(x, y, 2) * 0.5 * K;
        const oy = (0.25 + hash(x, y, 3) * 0.5) * K;
        const w = (0.28 + 0.2 * Math.sin(ph * 0.7)) * K;
        g.moveTo(x * K + ox, y * K + oy)
          .lineTo(x * K + ox + w, y * K + oy)
          .stroke({ color: "#ffffff", width: 2, alpha: a });
      }
  }

  // ---- drawing -------------------------------------------------------------------------------
  private drawChunk(cx: number, cy: number): void {
    const g = this.chunks[cy * this.chunksX + cx]!.clear();
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    for (let y = y0; y < Math.min(this.height, y0 + CHUNK); y++)
      for (let x = x0; x < Math.min(this.width, x0 + CHUNK); x++) {
        const code = this.tiles[y * this.width + x]!;
        if (code === C.VOID) continue;
        this.drawTile(g, x, y, code);
      }
  }

  private ground(g: Graphics, x: number, y: number, code: number): void {
    const p = this.pal(code);
    const px = x * K;
    const py = y * K;
    g.rect(px, py, K, K).fill(p.fill);
    const h = hash(x, y);
    if (code === C.GRASS) {
      if ((x + y) % 2 === 0) g.rect(px, py, K, K).fill({ color: p.edge, alpha: 0.12 });
      for (let i = 0; i < 3; i++) {
        const tx = px + hash(x, y, i + 1) * (K - 8) + 4;
        const ty = py + hash(x, y, i + 7) * (K - 10) + 8;
        g.moveTo(tx, ty)
          .lineTo(tx - 2, ty - 5)
          .stroke({ color: p.accent, width: 2, alpha: 0.9 });
        g.moveTo(tx + 3, ty)
          .lineTo(tx + 4, ty - 6)
          .stroke({ color: p.accent, width: 2, alpha: 0.9 });
      }
      if (h > 0.9) g.circle(px + h * 30 + 5, py + 20, 2.5).fill("#ffffff");
    } else if (code === C.PATH || code === C.TIDE_LOW) {
      for (let i = 0; i < 3; i++)
        g.ellipse(
          px + hash(x, y, i + 1) * (K - 10) + 5,
          py + hash(x, y, i + 4) * (K - 10) + 5,
          3,
          2,
        ).fill({
          color: p.accent,
          alpha: 0.7,
        });
    } else if (code === C.SAND) {
      for (let i = 0; i < 5; i++)
        g.circle(px + hash(x, y, i + 1) * K, py + hash(x, y, i + 9) * K, 1.2).fill({
          color: p.accent,
          alpha: 0.8,
        });
    } else if (code === C.STONE || code === C.OPEN || code === C.STAIRS) {
      g.rect(px + 0.5, py + 0.5, K - 1, K - 1).stroke({ color: p.edge, width: 1, alpha: 0.7 });
      g.rect(px + 4, py + 4, K * 0.35, 2).fill({ color: p.accent, alpha: 0.5 });
      if (code === C.STAIRS)
        for (let i = 1; i < 4; i++)
          g.moveTo(px, py + (i * K) / 4)
            .lineTo(px + K, py + (i * K) / 4)
            .stroke({ color: p.edge, width: 2, alpha: 0.8 });
    } else if (code === C.WOOD) {
      for (let i = 1; i < 4; i++)
        g.moveTo(px, py + (i * K) / 4)
          .lineTo(px + K, py + (i * K) / 4)
          .stroke({ color: p.edge, width: 1.5, alpha: 0.8 });
      const off = hash(x, y) * K;
      g.moveTo(px + off, py)
        .lineTo(px + off, py + K / 4)
        .stroke({ color: p.edge, width: 1.5, alpha: 0.8 });
    } else if (code === C.SNOW) {
      for (let i = 0; i < 4; i++)
        g.circle(px + hash(x, y, i + 1) * K, py + hash(x, y, i + 5) * K, 1.4).fill({
          color: p.accent,
          alpha: 0.9,
        });
      g.rect(px, py + K - 4, K, 4).fill({ color: p.edge, alpha: 0.3 });
    } else if (code === C.ICE) {
      g.moveTo(px + 6, py + K - 6)
        .lineTo(px + K - 8, py + 8)
        .stroke({ color: p.accent, width: 3, alpha: 0.7 });
      g.moveTo(px + 14, py + K - 4)
        .lineTo(px + K - 4, py + 14)
        .stroke({ color: p.accent, width: 2, alpha: 0.5 });
      g.rect(px + 0.5, py + 0.5, K - 1, K - 1).stroke({ color: p.edge, width: 1, alpha: 0.5 });
    }
  }

  private drawTile(g: Graphics, x: number, y: number, code: number): void {
    const px = x * K;
    const py = y * K;
    const p = this.pal(code);
    if (code <= C.ICE || code === C.OPEN || code === C.STAIRS) {
      this.ground(g, x, y, code);
      // a floor in the shadow of a wall to the north
      if (isWallish(this.at(x, y - 1)) || this.at(x, y - 1) === C.TREE)
        g.rect(px, py, K, K * 0.28).fill({ color: "#000000", alpha: 0.18 });
      return;
    }
    switch (code) {
      case C.WALL:
      case C.CRACKED: {
        const below = isWallish(this.at(x, y + 1));
        const faceH = below ? 0 : K * 0.3;
        g.rect(px, py, K, K - faceH).fill(p.fill);
        if (faceH) g.rect(px, py + K - faceH, K, faceH).fill(p.front);
        g.rect(px + 1, py + 1, K - 2, K - faceH - 2).stroke({
          color: p.accent,
          width: 1.5,
          alpha: 0.55,
        });
        if (!isWallish(this.at(x, y - 1)))
          g.rect(px, py, K, 3).fill({ color: p.accent, alpha: 0.7 });
        g.rect(px, py + K - 1, K, 1).fill({ color: p.edge, alpha: 0.8 });
        if (code === C.CRACKED) {
          g.moveTo(px + 8, py + 4)
            .lineTo(px + 17, py + 14)
            .lineTo(px + 12, py + 22)
            .lineTo(px + 24, py + 30)
            .stroke({ color: "#2a2c38", width: 2.5 });
          g.moveTo(px + 26, py + 6)
            .lineTo(px + 22, py + 14)
            .stroke({ color: "#2a2c38", width: 2 });
        }
        break;
      }
      case C.TREE: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.ellipse(px + K / 2, py + K - 4, K * 0.38, 6).fill({ color: "#000000", alpha: 0.2 });
        g.rect(px + K / 2 - 4, py + K * 0.5, 8, K * 0.46).fill(p.front);
        g.circle(px + K / 2, py + K * 0.38, K * 0.5).fill(p.edge);
        g.circle(px + K / 2 - 2, py + K * 0.34, K * 0.46).fill(p.fill);
        g.circle(px + K / 2 - 8, py + K * 0.26, K * 0.16).fill({ color: p.accent, alpha: 0.8 });
        break;
      }
      case C.HEDGE: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.roundRect(px + 1, py + 2, K - 2, K - 4, 9)
          .fill(p.fill)
          .stroke({ color: p.edge, width: 2 });
        for (let i = 0; i < 4; i++)
          g.circle(
            px + 6 + hash(x, y, i) * (K - 12),
            py + 6 + hash(x, y, i + 4) * (K - 14),
            2.4,
          ).fill({ color: p.accent, alpha: 0.8 });
        break;
      }
      case C.BUSH: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.ellipse(px + K / 2, py + K - 6, K * 0.36, 5).fill({ color: "#000000", alpha: 0.2 });
        g.circle(px + K / 2, py + K * 0.55, K * 0.36).fill(p.edge);
        g.circle(px + K / 2 - 1, py + K * 0.52, K * 0.33).fill(p.fill);
        g.circle(px + K * 0.4, py + K * 0.42, 4).fill({ color: p.accent, alpha: 0.9 });
        break;
      }
      case C.BOULDER: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.ellipse(px + K / 2, py + K - 5, K * 0.4, 6).fill({ color: "#000000", alpha: 0.22 });
        g.roundRect(px + 4, py + 6, K - 8, K - 12, 12)
          .fill(p.fill)
          .stroke({ color: p.edge, width: 2 });
        g.ellipse(px + K * 0.4, py + K * 0.34, 6, 3.5).fill({ color: p.accent, alpha: 0.8 });
        break;
      }
      case C.PIT: {
        g.rect(px, py, K, K).fill(p.edge);
        g.rect(px + 3, py + 3, K - 6, K - 6).fill(p.fill);
        g.rect(px + 8, py + 8, K - 16, K - 16).fill({ color: p.accent, alpha: 0.35 });
        break;
      }
      case C.LEDGE_S:
      case C.LEDGE_N:
      case C.LEDGE_W:
      case C.LEDGE_E: {
        this.ground(g, x, y, C.GRASS);
        const gp = this.pal(C.GRASS);
        const lip = { fill: gp.front, w: 7 };
        if (code === C.LEDGE_S) g.rect(px, py + K - lip.w, K, lip.w).fill(lip.fill);
        else if (code === C.LEDGE_N) g.rect(px, py, K, lip.w).fill(lip.fill);
        else if (code === C.LEDGE_W) g.rect(px, py, lip.w, K).fill(lip.fill);
        else g.rect(px + K - lip.w, py, lip.w, K).fill(lip.fill);
        const ax = code === C.LEDGE_W ? -1 : code === C.LEDGE_E ? 1 : 0;
        const ay = code === C.LEDGE_N ? -1 : code === C.LEDGE_S ? 1 : 0;
        const cx = px + K / 2;
        const cy = py + K / 2;
        g.poly([
          cx + ax * 8 - ay * 7,
          cy + ay * 8 + ax * 7,
          cx + ax * 8 + ay * 7,
          cy + ay * 8 - ax * 7,
          cx + ax * 15,
          cy + ay * 15,
        ]).fill({ color: gp.accent, alpha: 0.85 });
        break;
      }
      case C.DEEP:
      case C.SHALLOW:
      case C.TIDE_HIGH:
      case C.BRIDGE:
        this.drawWater(g, x, y, code);
        break;
      case C.SPIKES: {
        this.ground(g, x, y, C.STONE);
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++) {
            const sx = px + 7 + i * 12;
            const sy = py + 10 + j * 11;
            g.poly([sx - 4, sy + 5, sx + 4, sy + 5, sx, sy - 5])
              .fill(p.accent)
              .stroke({ color: p.edge, width: 1 });
          }
        break;
      }
      case C.CLOD: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.ellipse(px + K / 2, py + K * 0.62, K * 0.4, K * 0.3).fill(p.edge);
        g.ellipse(px + K / 2, py + K * 0.55, K * 0.36, K * 0.26).fill(p.fill);
        g.circle(px + K * 0.38, py + K * 0.48, 3).fill({ color: p.accent, alpha: 0.9 });
        g.moveTo(px + K * 0.45, py + K * 0.6)
          .lineTo(px + K * 0.6, py + K * 0.5)
          .stroke({ color: p.edge, width: 2 });
        break;
      }
      case C.LADDER: {
        g.rect(px, py, K, K).fill(this.pal(C.PIT).fill);
        g.rect(px + 8, py, 4, K).fill(p.edge);
        g.rect(px + K - 12, py, 4, K).fill(p.edge);
        for (let i = 0; i < 4; i++) g.rect(px + 8, py + 4 + i * 9, K - 16, 3).fill(p.fill);
        break;
      }
      case C.PEG_A_UP:
      case C.PEG_B_UP: {
        this.ground(g, x, y, C.STONE);
        g.rect(px + 3, py + 8, K - 6, K - 11).fill(p.front);
        g.rect(px + 3, py + 3, K - 6, K - 11)
          .fill(p.fill)
          .stroke({ color: p.edge, width: 2 });
        g.rect(px + 8, py + 8, K - 16, 4).fill({ color: p.accent, alpha: 0.8 });
        break;
      }
      case C.PEG_A_DOWN:
      case C.PEG_B_DOWN: {
        this.ground(g, x, y, C.STONE);
        const up = this.pal(code === C.PEG_A_DOWN ? C.PEG_A_UP : C.PEG_B_UP);
        g.roundRect(px + 9, py + 9, K - 18, K - 18, 4).stroke({
          color: up.fill,
          width: 2.5,
          alpha: 0.7,
        });
        break;
      }
      case C.DOOR:
      case C.LOCK:
      case C.BIGLOCK:
      case C.SHUTTER: {
        this.ground(g, x, y, C.STONE);
        if (code === C.SHUTTER) {
          g.rect(px + 1, py + 1, K - 2, K - 2).fill(p.front);
          for (let i = 0; i < 4; i++)
            g.rect(px + 5 + i * 9, py + 2, 5, K - 4)
              .fill(p.fill)
              .stroke({ color: p.edge, width: 1 });
          break;
        }
        g.rect(px + 1, py + 1, K - 2, K - 2)
          .fill(p.fill)
          .stroke({ color: p.edge, width: 2 });
        g.moveTo(px + K / 2, py + 3)
          .lineTo(px + K / 2, py + K - 3)
          .stroke({ color: p.edge, width: 2 });
        g.rect(px + 3, py + 3, K - 6, 4).fill({ color: p.accent, alpha: 0.25 });
        if (code !== C.DOOR) {
          const r = code === C.BIGLOCK ? 9 : 6;
          g.circle(px + K / 2, py + K / 2 - 1, r)
            .fill(p.accent)
            .stroke({ color: "#7a5a10", width: 2 });
          g.rect(px + K / 2 - 1.5, py + K / 2 - 1, 3, r).fill("#4a3408");
        }
        break;
      }
      default:
        g.rect(px, py, K, K).fill(p.fill);
    }
  }

  private drawWater(g: Graphics, x: number, y: number, code: number): void {
    const px = x * K;
    const py = y * K;
    const deep = this.pal(C.DEEP);
    const shallow = this.pal(C.SHALLOW);
    const tide = this.pal(C.TIDE_HIGH);
    const base = code === C.SHALLOW ? shallow : code === C.TIDE_HIGH ? tide : deep;
    g.rect(px, py, K, K).fill(base.fill);
    if (code === C.DEEP || code === C.TIDE_HIGH)
      g.rect(px + 2, py + 2, K - 4, K - 4).fill({ color: base.edge, alpha: 0.35 });
    // a shoreline where water meets land
    for (const [dx, dy, rx, ry, rw, rh] of [
      [0, -1, 0, 0, K, 4],
      [0, 1, 0, K - 4, K, 4],
      [-1, 0, 0, 0, 4, K],
      [1, 0, K - 4, 0, 4, K],
    ] as const) {
      const n = this.at(x + dx, y + dy);
      if (!isWater(n) && n !== C.VOID && n !== C.PIT)
        g.rect(px + rx, py + ry, rw, rh).fill({ color: "#ffffff", alpha: 0.55 });
    }
    if (code === C.BRIDGE) {
      const p = this.pal(C.BRIDGE);
      g.rect(px + 2, py, K - 4, K).fill(p.fill);
      for (let i = 0; i < 4; i++)
        g.moveTo(px + 2, py + 4 + i * 10)
          .lineTo(px + K - 2, py + 4 + i * 10)
          .stroke({ color: p.edge, width: 2 });
      g.rect(px + 2, py, 3, K).fill(p.front);
      g.rect(px + K - 5, py, 3, K).fill(p.front);
    }
    void isDeepish;
  }
}
