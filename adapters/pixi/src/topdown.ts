/**
 * Draws a top-down level's tiles (the adventure family) in a three-quarter view: 16 by 16 chunks
 * drawn once. Floors vary tile by tile (seeded, so they never flicker): flagstones and grout,
 * planks, tufts, ripples, with soft edges where two floors meet and a theme's dressing (roots,
 * moss, shells, kelp, flowers, pebbles, frost, crystals) lying flat on them. Walls have a top and
 * a front face and cast a shadow on the floor; a theme can make its walls thatched houses or open
 * sky (a cloud island's edge). Water has a bank, foam and a moving shimmer; pits have a rim and
 * depth. Every look is made from a few colours a theme may override per tile code (`fill`,
 * `edge`, `accent`, `front`, `pattern`), so a package cannot draw anything it was not given.
 */
import { Container, Graphics } from "pixi.js";
import type { TileStyle } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";
import { TILE_PX } from "./looks.ts";
import { TileArt } from "./tile-art.ts";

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
  pattern: string;
}
const DEFAULTS: Readonly<Record<number, Omit<Pal, "pattern">>> = {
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
/** Smooth noise over a few tiles: big soft patches of a lighter or darker tone. */
function patch(x: number, y: number, size: number, n = 0): number {
  const gx = Math.floor(x / size);
  const gy = Math.floor(y / size);
  const fx = (x / size - gx) * (x / size - gx) * (3 - 2 * (x / size - gx));
  const fy = (y / size - gy) * (y / size - gy) * (3 - 2 * (y / size - gy));
  const a = hash(gx, gy, n);
  const b = hash(gx + 1, gy, n);
  const c = hash(gx, gy + 1, n);
  const d = hash(gx + 1, gy + 1, n);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function mix(hex: string, to: string, t: number): string {
  const a = parseInt(hex.slice(1, 7), 16);
  const b = parseInt(to.slice(1, 7), 16);
  const ch = (s: number) => {
    const x = (a >> s) & 255;
    const y = (b >> s) & 255;
    return Math.round(x + (y - x) * t);
  };
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}
const lighter = (hex: string, t: number) => mix(hex, "#ffffff", t);
const darker = (hex: string, t: number) => mix(hex, "#000000", t);

const isWallish = (c: number) =>
  c === C.WALL ||
  c === C.CRACKED ||
  c === C.DOOR ||
  c === C.LOCK ||
  c === C.BIGLOCK ||
  c === C.SHUTTER;
const isWater = (c: number) =>
  c === C.DEEP || c === C.SHALLOW || c === C.TIDE_HIGH || c === C.BRIDGE;
const isFloor = (c: number) =>
  (c >= C.GRASS && c <= C.ICE) || c === C.OPEN || c === C.STAIRS || c === C.TIDE_LOW;

export class TopTileLayer {
  /** Everything drawn once per chunk. */
  readonly solid = new Container();
  /** A moving shimmer over water. */
  readonly water = new Container();
  private readonly tiles: Uint8Array;
  private readonly chunksX: number;
  private readonly chunksY: number;
  private readonly chunks: Graphics[] = [];
  /** Each chunk is drawn into a texture while it is on screen: one quad a frame instead of thousands of shapes. */
  private readonly holders: Container[] = [];
  private readonly cached = new Set<number>();
  private readonly shimmer = new Graphics();
  private readonly dirty = new Set<number>();
  private lastShimmer = -1;
  private readonly pals = new Map<number, Pal>();
  private readonly painted: TileArt;

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: readonly number[],
    private readonly styles: Readonly<Record<string, TileStyle>>,
    bank: ImageBank | null = null,
  ) {
    this.painted = new TileArt(styles, bank);
    this.tiles = Uint8Array.from(tiles);
    this.chunksX = Math.ceil(width / CHUNK);
    this.chunksY = Math.ceil(height / CHUNK);
    for (let i = 0; i < this.chunksX * this.chunksY; i++) {
      const g = new Graphics();
      const holder = new Container();
      holder.addChild(g);
      this.solid.addChild(holder);
      this.holders.push(holder);
      this.chunks.push(g);
      this.dirty.add(i);
    }
    this.water.addChild(this.shimmer);
  }

  /** True when this theme shows open sky (a cloud island's edge) for a tile code. */
  isSky(code: number): boolean {
    return this.pal(code).pattern === "clouds";
  }

  private at(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return C.VOID;
    return this.tiles[y * this.width + x]!;
  }

  private pal(code: number): Pal {
    const hit = this.pals.get(code);
    if (hit) return hit;
    const base = DEFAULTS[code] ?? DEFAULTS[code - 1] ?? DEFAULTS[4]!;
    const s = this.styles[String(code)];
    const p: Pal = {
      fill: s?.fill ?? base.fill,
      edge: s?.edge ?? base.edge,
      accent: s?.accent ?? base.accent,
      front: s?.front ?? base.front,
      pattern: s?.pattern ?? "none",
    };
    this.pals.set(code, p);
    return p;
  }

  /** A tile the eye reads as open sky in this theme. */
  private sky(x: number, y: number): boolean {
    const c = this.at(x, y);
    return (c === C.VOID || c === C.WALL || c === C.PIT) && this.isSky(c);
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
        const holder = this.holders[i]!;
        holder.visible = show;
        if (show && this.dirty.has(i)) {
          this.dirty.delete(i);
          this.drawChunk(cx, cy);
          if (this.cached.has(i)) holder.updateCacheTexture();
        }
        if (show && !this.cached.has(i)) {
          holder.cacheAsTexture({ resolution: 2, antialias: true });
          this.cached.add(i);
        } else if (!show && this.cached.has(i)) {
          holder.cacheAsTexture(false);
          this.cached.delete(i);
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
        const a = 0.12 + 0.22 * Math.max(0, Math.sin(ph));
        const ox = hash(x, y, 2) * 0.5 * K;
        const oy = (0.25 + hash(x, y, 3) * 0.5) * K;
        const w = (0.28 + 0.2 * Math.sin(ph * 0.7)) * K;
        g.moveTo(x * K + ox, y * K + oy)
          .quadraticCurveTo(x * K + ox + w / 2, y * K + oy - 3, x * K + ox + w, y * K + oy)
          .stroke({ color: "#ffffff", width: 2, alpha: a });
        // foam along a shore breathes in and out
        for (const [dx, dy] of [
          [0, -1],
          [0, 1],
          [-1, 0],
          [1, 0],
        ] as const) {
          const n = this.at(x + dx, y + dy);
          if (isWater(n) || n === C.VOID || this.sky(x + dx, y + dy)) continue;
          const push = 3 + 2.5 * Math.sin(t * 2 + x * 0.9 + y * 1.3);
          const fx = x * K + (dx === 1 ? K - push : dx === -1 ? push : K / 2);
          const fy = y * K + (dy === 1 ? K - push : dy === -1 ? push : K / 2);
          if (dx === 0) g.moveTo(x * K + 2, fy).lineTo(x * K + K - 2, fy);
          else g.moveTo(fx, y * K + 2).lineTo(fx, y * K + K - 2);
          g.stroke({ color: "#ffffff", width: 2, alpha: 0.35 });
        }
      }
  }

  // ---- drawing -------------------------------------------------------------------------------
  private drawChunk(cx: number, cy: number): void {
    const g = this.chunks[cy * this.chunksX + cx]!.clear();
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const x1 = Math.min(this.width, x0 + CHUNK);
    const y1 = Math.min(this.height, y0 + CHUNK);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const code = this.tiles[y * this.width + x]!;
        if (code === C.VOID && !this.isSky(C.VOID)) continue;
        this.drawTile(g, x, y, code);
      }
    // shadows and cliff faces fall across tiles, so they go on top of the floors of this chunk
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) this.drawCast(g, x, y, this.tiles[y * this.width + x]!);
  }

  /** What one tile throws onto its neighbours: a wall's shadow, a bank above water. */
  private drawCast(g: Graphics, x: number, y: number, code: number): void {
    const px = x * K;
    const py = y * K;
    const groundish = isFloor(code) || code === C.PIT || isWater(code) || code === C.SPIKES;
    if (!groundish || this.sky(x, y)) return;
    const north = this.at(x, y - 1);
    if ((isWallish(north) && !this.sky(x, y - 1)) || north === C.TREE || north === C.HEDGE) {
      g.rect(px, py, K, K * 0.22).fill({ color: "#000000", alpha: 0.22 });
      g.rect(px, py + K * 0.22, K, K * 0.16).fill({ color: "#000000", alpha: 0.1 });
    }
    const west = this.at(x - 1, y);
    if (isWallish(west) && !this.sky(x - 1, y))
      g.rect(px, py, K * 0.12, K).fill({ color: "#000000", alpha: 0.1 });
  }

  /** The look of a floor: tone, texture, soft edges, and what the theme leaves lying on it. */
  private ground(g: Graphics, x: number, y: number, code: number): void {
    const p = this.pal(code);
    const px = x * K;
    const py = y * K;
    const h = hash(x, y);
    // a soft patch of tone over several tiles, and a little per tile, so no floor is one flat colour
    const tone = patch(x, y, 4.5, code) - 0.5;
    const base = tone > 0 ? lighter(p.fill, tone * 0.16) : darker(p.fill, -tone * 0.14);
    const texture = this.painted.texture(code);
    if (texture) {
      g.rect(px, py, K, K).fill(texture);
      g.rect(px, py, K, K).fill({
        color: tone > 0 ? "#ffffff" : "#000000",
        alpha: Math.abs(tone) * 0.12,
      });
      if (code === C.PATH || code === C.SAND || code === C.SNOW || code === C.TIDE_LOW)
        this.softEdges(g, x, y, code);
      if (code === C.STAIRS)
        for (let i = 1; i < 5; i++)
          g.rect(px, py + (i * K) / 4 - 3, K, 3).fill({ color: "#000000", alpha: 0.35 });
      this.islandEdge(g, x, y, p);
      return;
    }
    g.rect(px, py, K, K).fill(base);
    switch (code) {
      case C.GRASS: {
        if (patch(x, y, 3, 9) > 0.62)
          g.circle(px + K * 0.5, py + K * 0.5, K * 0.55).fill({ color: p.accent, alpha: 0.12 });
        for (let i = 0; i < 3; i++) {
          const tx = px + hash(x, y, i + 1) * (K - 8) + 4;
          const ty = py + hash(x, y, i + 7) * (K - 10) + 8;
          g.moveTo(tx, ty)
            .lineTo(tx - 2, ty - 5)
            .moveTo(tx + 3, ty)
            .lineTo(tx + 4, ty - 6)
            .stroke({ color: i ? p.accent : p.edge, width: 2, alpha: 0.85 });
        }
        if (h > 0.93) this.flower(g, px + 8 + hash(x, y, 30) * 24, py + 8 + hash(x, y, 31) * 24, h);
        break;
      }
      case C.PATH:
      case C.TIDE_LOW: {
        for (let i = 0; i < 3; i++)
          g.ellipse(
            px + hash(x, y, i + 1) * (K - 10) + 5,
            py + hash(x, y, i + 4) * (K - 10) + 5,
            3 + hash(x, y, i + 20) * 1.5,
            2,
          ).fill({ color: p.accent, alpha: 0.6 });
        this.softEdges(g, x, y, code);
        break;
      }
      case C.SAND: {
        const r = hash(x, y, 11);
        g.moveTo(px + 2, py + K * (0.3 + r * 0.2))
          .quadraticCurveTo(
            px + K / 2,
            py + K * (0.2 + r * 0.2),
            px + K - 2,
            py + K * (0.32 + r * 0.2),
          )
          .stroke({ color: p.edge, width: 1.5, alpha: 0.55 });
        g.moveTo(px + 4, py + K * (0.7 + r * 0.15))
          .quadraticCurveTo(
            px + K / 2,
            py + K * (0.6 + r * 0.15),
            px + K - 4,
            py + K * (0.72 + r * 0.15),
          )
          .stroke({ color: p.edge, width: 1.5, alpha: 0.4 });
        for (let i = 0; i < 4; i++)
          g.circle(px + hash(x, y, i + 1) * K, py + hash(x, y, i + 9) * K, 1.2).fill({
            color: p.accent,
            alpha: 0.8,
          });
        this.softEdges(g, x, y, code);
        break;
      }
      case C.STONE:
      case C.OPEN:
      case C.STAIRS: {
        if (p.pattern === "roots") this.earth(g, x, y, p);
        else this.flagstones(g, x, y, p);
        if (code === C.STAIRS)
          for (let i = 0; i < 4; i++) {
            g.rect(px + 2, py + (i * K) / 4, K - 4, K / 4 - 2).fill(
              lighter(p.fill, 0.08 - i * 0.04),
            );
            g.rect(px + 2, py + ((i + 1) * K) / 4 - 3, K - 4, 3).fill({
              color: p.front,
              alpha: 0.8,
            });
          }
        break;
      }
      case C.WOOD: {
        for (let i = 0; i < 4; i++) {
          const ty = py + (i * K) / 4;
          const plank = hash(x, y, 40 + i) - 0.5;
          g.rect(px, ty, K, K / 4).fill(
            plank > 0 ? lighter(base, plank * 0.18) : darker(base, -plank * 0.18),
          );
          g.rect(px, ty + K / 4 - 1.5, K, 1.5).fill({ color: p.edge, alpha: 0.9 });
          const joint = ((i * 17 + x * 23) % 40) + 0.5;
          if ((x + i) % 3 === 0)
            g.rect(px + joint, ty, 1.5, K / 4).fill({ color: p.edge, alpha: 0.8 });
          g.moveTo(px + 4 + hash(x, y, 50 + i) * 10, ty + 4)
            .lineTo(px + 18 + hash(x, y, 60 + i) * 16, ty + 5)
            .stroke({ color: p.edge, width: 1, alpha: 0.35 });
        }
        break;
      }
      case C.SNOW: {
        if (patch(x, y, 3, 5) > 0.6)
          g.ellipse(px + K / 2, py + K / 2, K * 0.6, K * 0.35).fill({
            color: "#ffffff",
            alpha: 0.4,
          });
        for (let i = 0; i < 4; i++)
          g.circle(px + hash(x, y, i + 1) * K, py + hash(x, y, i + 5) * K, 1.4).fill({
            color: i % 2 ? p.edge : p.accent,
            alpha: 0.9,
          });
        this.softEdges(g, x, y, code);
        break;
      }
      case C.ICE: {
        g.rect(px + 1, py + 1, K - 2, K - 2).fill({ color: p.accent, alpha: 0.12 });
        g.moveTo(px + 6, py + K - 6)
          .lineTo(px + K - 8, py + 8)
          .stroke({ color: p.accent, width: 3, alpha: 0.7 });
        g.moveTo(px + 14, py + K - 4)
          .lineTo(px + K - 4, py + 14)
          .stroke({ color: p.accent, width: 2, alpha: 0.45 });
        if (h > 0.7)
          g.moveTo(px + 10, py + 12)
            .lineTo(px + 18, py + 20)
            .lineTo(px + 15, py + 28)
            .stroke({ color: p.edge, width: 1, alpha: 0.6 });
        break;
      }
    }
    this.dressing(g, x, y, p);
    this.islandEdge(g, x, y, p);
  }

  /** Flagstones: one, two or four stones a tile, each its own tone, with grout and the odd crack. */
  private flagstones(g: Graphics, x: number, y: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    g.rect(px, py, K, K).fill(mix(p.fill, p.edge, 0.65));
    const r = hash(x, y, 3);
    const v = r < 0.35 ? 0 : r < 0.6 ? 1 : r < 0.82 ? 2 : 3;
    const stones: [number, number, number, number][] =
      v === 0
        ? [[0, 0, 1, 1]]
        : v === 1
          ? [
              [0, 0, 1, 0.5],
              [0, 0.5, 1, 0.5],
            ]
          : v === 2
            ? [
                [0, 0, 0.55, 1],
                [0.55, 0, 0.45, 1],
              ]
            : [
                [0, 0, 0.5, 0.5],
                [0.5, 0, 0.5, 0.5],
                [0, 0.5, 0.5, 0.5],
                [0.5, 0.5, 0.5, 0.5],
              ];
    stones.forEach(([sx, sy, sw, sh], i) => {
      const t = hash(x, y, 70 + i) - 0.5 + (patch(x, y, 5, 4) - 0.5) * 0.8;
      const c = t > 0 ? lighter(p.fill, t * 0.2) : darker(p.fill, -t * 0.18);
      g.roundRect(px + sx * K + 1.5, py + sy * K + 1.5, sw * K - 3, sh * K - 3, 4).fill(c);
      g.rect(px + sx * K + 3, py + sy * K + 2.5, sw * K - 6, 2).fill({
        color: p.accent,
        alpha: 0.35,
      });
    });
    if (hash(x, y, 80) > 0.95)
      g.moveTo(px + 8 + hash(x, y, 81) * 10, py + 6)
        .lineTo(px + 16 + hash(x, y, 82) * 8, py + 18)
        .lineTo(px + 12 + hash(x, y, 83) * 14, py + 30)
        .stroke({ color: darker(p.edge, 0.25), width: 1.5, alpha: 0.7 });
  }

  /** Packed earth: soft lumps of tone and a few stones pressed in, no grid at all. */
  private earth(g: Graphics, x: number, y: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    for (let i = 0; i < 3; i++) {
      const t = hash(x, y, 600 + i) - 0.5;
      g.ellipse(
        px + hash(x, y, 603 + i) * K,
        py + hash(x, y, 606 + i) * K,
        8 + hash(x, y, 609 + i) * 10,
        5 + hash(x, y, 612 + i) * 6,
      ).fill({ color: t > 0 ? p.accent : p.edge, alpha: 0.28 });
    }
    if (hash(x, y, 620) > 0.7)
      g.ellipse(px + 10 + hash(x, y, 621) * 20, py + 10 + hash(x, y, 622) * 20, 4, 3)
        .fill(mix(p.fill, "#9a9488", 0.5))
        .stroke({ color: p.edge, width: 1, alpha: 0.6 });
  }

  /** A small flower lying in the grass. */
  private flower(g: Graphics, fx: number, fy: number, h: number): void {
    const color = h > 0.975 ? "#ffd84a" : h > 0.955 ? "#ff9ec4" : "#ffffff";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.circle(fx + Math.cos(a) * 2.6, fy + Math.sin(a) * 2.6, 2).fill(color);
    }
    g.circle(fx, fy, 1.5).fill("#f2b33a");
  }

  /** Where this floor meets grass, the grass creeps over the edge in soft bumps. */
  private softEdges(g: Graphics, x: number, y: number, code: number): void {
    const px = x * K;
    const py = y * K;
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      const n = this.at(x + dx, y + dy);
      if (n === code || !(n === C.GRASS || (code === C.PATH && n === C.SAND))) continue;
      const q = this.pal(n);
      for (let i = 0; i < 4; i++) {
        const along = (i + 0.5 + (hash(x, y, 90 + i) - 0.5) * 0.6) * (K / 4);
        const r = 3.5 + hash(x, y, 95 + i) * 3;
        const bx = dx === 0 ? px + along : dx < 0 ? px : px + K;
        const by = dy === 0 ? py + along : dy < 0 ? py : py + K;
        g.circle(bx, by, r).fill(q.fill);
      }
    }
  }

  /** What a theme leaves on its floors: decoration only, drawn flat; nothing here blocks or hides. */
  private dressing(g: Graphics, x: number, y: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    const h = hash(x, y, 200);
    const ox = px + 6 + hash(x, y, 201) * (K - 12);
    const oy = py + 6 + hash(x, y, 202) * (K - 12);
    switch (p.pattern) {
      case "roots":
        if (h < 0.18)
          g.moveTo(px, oy)
            .bezierCurveTo(px + K * 0.3, oy - 8, px + K * 0.6, oy + 10, px + K, oy - 2)
            .stroke({ color: darker(p.edge, 0.3), width: 3, alpha: 0.65 })
            .moveTo(px + K * 0.45, oy + 2)
            .lineTo(px + K * 0.55, oy + 10)
            .stroke({ color: darker(p.edge, 0.3), width: 2, alpha: 0.55 });
        else if (h < 0.26) g.ellipse(ox, oy, 4, 3).fill({ color: p.accent, alpha: 0.6 });
        break;
      case "moss":
        if (patch(x, y, 2.5, 33) > 0.6)
          for (let i = 0; i < 4; i++)
            g.circle(
              px + hash(x, y, 210 + i) * K,
              py + hash(x, y, 215 + i) * K,
              4 + hash(x, y, 220 + i) * 5,
            ).fill({ color: "#5d9a48", alpha: 0.45 });
        break;
      case "shells":
        if (h < 0.07) {
          g.moveTo(ox - 5, oy + 3)
            .quadraticCurveTo(ox, oy - 7, ox + 5, oy + 3)
            .closePath()
            .fill("#ffe2d0")
            .stroke({ color: "#e0a890", width: 1 });
          g.moveTo(ox, oy + 3)
            .lineTo(ox, oy - 3)
            .stroke({ color: "#e0a890", width: 1 });
        } else if (h < 0.1) {
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
            g.moveTo(ox, oy)
              .lineTo(ox + Math.cos(a) * 6, oy + Math.sin(a) * 6)
              .stroke({ color: "#f08a5a", width: 3 });
          }
        } else if (h < 0.18) g.circle(ox, oy, 1.8).fill({ color: "#ffffff", alpha: 0.8 });
        break;
      case "kelp":
        if (h < 0.12)
          for (let i = 0; i < 3; i++)
            g.moveTo(ox + i * 4 - 4, oy + 8)
              .quadraticCurveTo(ox + i * 4 + 3, oy, ox + i * 4 - 2, oy - 9)
              .stroke({ color: i === 1 ? "#4fb48a" : "#2f8a6a", width: 2.5, alpha: 0.75 });
        else if (h < 0.18) this.crystal(g, ox, oy, "#7fe0f0", 0.75);
        break;
      case "crystals":
        if (h < 0.1) this.crystal(g, ox, oy, p.accent, 1);
        break;
      case "flowers":
        if (h < 0.1) this.flower(g, ox, oy, 0.9 + hash(x, y, 230) * 0.1);
        break;
      case "pebbles":
        if (h < 0.22)
          for (let i = 0; i < 3; i++)
            g.ellipse(ox + i * 5 - 5, oy + (i % 2) * 3, 3, 2.2).fill({
              color: i % 2 ? p.accent : darker(p.edge, 0.15),
              alpha: 0.85,
            });
        break;
      case "frost":
        if (h < 0.15)
          for (let i = 0; i < 3; i++) {
            const a = (i / 3) * Math.PI;
            g.moveTo(ox - Math.cos(a) * 5, oy - Math.sin(a) * 5)
              .lineTo(ox + Math.cos(a) * 5, oy + Math.sin(a) * 5)
              .stroke({ color: "#ffffff", width: 1.5, alpha: 0.8 });
          }
        break;
    }
  }

  private crystal(g: Graphics, cx: number, cy: number, color: string, alpha: number): void {
    g.poly([cx - 3, cy + 4, cx - 1, cy - 7, cx + 2, cy + 4]).fill({ color, alpha });
    g.poly([cx + 1, cy + 4, cx + 4, cy - 3, cx + 6, cy + 4]).fill({
      color: lighter(color, 0.3),
      alpha,
    });
  }

  /** A floor beside open sky: a lip of light along the island's edge. */
  private islandEdge(g: Graphics, x: number, y: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    if (this.sky(x, y - 1)) g.rect(px, py, K, 3).fill({ color: "#ffffff", alpha: 0.5 });
    if (this.sky(x - 1, y)) g.rect(px, py, 3, K).fill({ color: "#ffffff", alpha: 0.35 });
    if (this.sky(x + 1, y)) g.rect(px + K - 3, py, 3, K).fill({ color: p.edge, alpha: 0.6 });
    // a crossing between two islands is a little rope bridge
    const ew = this.sky(x - 1, y) && this.sky(x + 1, y);
    const ns = this.sky(x, y - 1) && this.sky(x, y + 1);
    if (ew || ns) {
      const wood = "#b98a52";
      const dark = "#7a5630";
      if (ew) {
        g.rect(px, py + 4, K, K - 8).fill(dark);
        for (let i = 0; i < 5; i++)
          g.rect(px + 1 + i * 8, py + 5, 6, K - 10).fill(lighter(wood, hash(x, y, 300 + i) * 0.15));
        g.rect(px, py + 3, K, 2)
          .fill("#e8d8b0")
          .rect(px, py + K - 5, K, 2)
          .fill("#e8d8b0");
      } else {
        g.rect(px + 4, py, K - 8, K).fill(dark);
        for (let i = 0; i < 5; i++)
          g.rect(px + 5, py + 1 + i * 8, K - 10, 6).fill(lighter(wood, hash(x, y, 300 + i) * 0.15));
        g.rect(px + 3, py, 2, K)
          .fill("#e8d8b0")
          .rect(px + K - 5, py, 2, K)
          .fill("#e8d8b0");
      }
    }
  }

  private drawTile(g: Graphics, x: number, y: number, code: number): void {
    const px = x * K;
    const py = y * K;
    const p = this.pal(code);
    if (isFloor(code)) {
      this.ground(g, x, y, code);
      return;
    }
    if ((code === C.VOID || code === C.WALL || code === C.PIT) && this.isSky(code)) {
      this.drawSky(g, x, y);
      return;
    }
    if (this.styles[String(code)]?.image) {
      this.ground(g, x, y, this.floorOf(x, y));
      if (this.painted.picture(g, code, x, y, hash(x, y, 77))) return;
    }
    switch (code) {
      case C.WALL:
      case C.CRACKED:
        if (p.pattern === "thatch" && code === C.WALL) this.drawHouse(g, x, y, p);
        else this.drawWall(g, x, y, code, p);
        break;
      case C.TREE: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.ellipse(px + K / 2, py + K - 4, K * 0.42, 6).fill({ color: "#000000", alpha: 0.22 });
        g.rect(px + K / 2 - 4, py + K * 0.5, 8, K * 0.46).fill(p.front);
        g.circle(px + K / 2, py + K * 0.38, K * 0.5).fill(p.edge);
        g.circle(px + K / 2 - 2, py + K * 0.34, K * 0.46).fill(p.fill);
        g.circle(px + K / 2 + 6, py + K * 0.44, K * 0.22).fill({ color: p.edge, alpha: 0.5 });
        g.circle(px + K / 2 - 8, py + K * 0.26, K * 0.16).fill({ color: p.accent, alpha: 0.8 });
        if (hash(x, y, 5) > 0.8) g.circle(px + K / 2 + 5, py + K * 0.3, 2.5).fill("#e8524a");
        break;
      }
      case C.HEDGE: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.roundRect(px + 1, py + 6, K - 2, K - 6, 8).fill(darker(p.edge, 0.15));
        g.roundRect(px + 1, py + 1, K - 2, K - 8, 9)
          .fill(p.fill)
          .stroke({ color: p.edge, width: 2 });
        for (let i = 0; i < 4; i++)
          g.circle(
            px + 6 + hash(x, y, i) * (K - 12),
            py + 6 + hash(x, y, i + 4) * (K - 18),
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
        g.circle(px + K * 0.6, py + K * 0.58, 3).fill({ color: p.accent, alpha: 0.6 });
        break;
      }
      case C.BOULDER: {
        this.ground(g, x, y, this.floorOf(x, y));
        g.ellipse(px + K / 2, py + K - 5, K * 0.42, 6).fill({ color: "#000000", alpha: 0.24 });
        g.roundRect(px + 4, py + 10, K - 8, K - 14, 12).fill(p.edge);
        g.roundRect(px + 4, py + 5, K - 8, K - 14, 12).fill(p.fill);
        g.ellipse(px + K * 0.4, py + K * 0.3, 6, 3.5).fill({ color: p.accent, alpha: 0.8 });
        break;
      }
      case C.PIT:
        this.drawPit(g, x, y, p);
        break;
      case C.LEDGE_S:
      case C.LEDGE_N:
      case C.LEDGE_W:
      case C.LEDGE_E: {
        this.ground(g, x, y, C.GRASS);
        const gp = this.pal(C.GRASS);
        const lip = { fill: gp.front, w: 9 };
        if (code === C.LEDGE_S) {
          g.rect(px, py + K - lip.w, K, lip.w).fill(lip.fill);
          g.rect(px, py + K - lip.w, K, 2).fill({ color: gp.accent, alpha: 0.7 });
        } else if (code === C.LEDGE_N) g.rect(px, py, K, lip.w).fill(lip.fill);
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
        g.ellipse(px + K / 2, py + K * 0.66, K * 0.42, K * 0.24).fill({
          color: "#000000",
          alpha: 0.2,
        });
        g.ellipse(px + K / 2, py + K * 0.62, K * 0.4, K * 0.3).fill(p.edge);
        g.ellipse(px + K / 2, py + K * 0.55, K * 0.36, K * 0.26).fill(p.fill);
        g.circle(px + K * 0.38, py + K * 0.48, 3).fill({ color: p.accent, alpha: 0.9 });
        g.moveTo(px + K * 0.45, py + K * 0.6)
          .lineTo(px + K * 0.6, py + K * 0.5)
          .stroke({ color: p.edge, width: 2 });
        break;
      }
      case C.LADDER: {
        this.drawPit(g, x, y, this.pal(C.PIT));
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
        for (let i = 1; i < 4; i++)
          g.moveTo(px + 3, py + (i * K) / 4)
            .lineTo(px + K - 3, py + (i * K) / 4)
            .stroke({ color: p.edge, width: 1, alpha: 0.5 });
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

  /**
   * A wall in three-quarter view: its top, and where the floor is in front of it (to the south)
   * a front face of stone courses with a dark foot.
   */
  private drawWall(g: Graphics, x: number, y: number, code: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    const below = this.at(x, y + 1);
    const face = !isWallish(below) || this.sky(x, y + 1);
    const faceH = face ? K * 0.55 : 0;
    const capH = K - faceH;
    // the top: a slightly textured cap with a lit rim where it ends
    const t = hash(x, y, 7) - 0.5;
    const texture = this.painted.texture(code);
    g.rect(px, py, K, capH).fill(
      texture ?? (t > 0 ? lighter(p.fill, t * 0.1) : darker(p.fill, -t * 0.1)),
    );
    if (!texture)
      g.rect(
        px + 4 + hash(x, y, 8) * 14,
        py + 4 + hash(x, y, 9) * Math.max(1, capH - 10),
        10,
        3,
      ).fill({
        color: p.accent,
        alpha: 0.35,
      });
    const up = this.at(x, y - 1);
    if (!isWallish(up) || this.sky(x, y - 1))
      g.rect(px, py, K, 3).fill({ color: p.accent, alpha: 0.85 });
    if (!isWallish(this.at(x - 1, y)))
      g.rect(px, py, 2.5, capH).fill({ color: p.accent, alpha: 0.6 });
    if (!isWallish(this.at(x + 1, y)))
      g.rect(px + K - 2.5, py, 2.5, capH).fill({ color: p.edge, alpha: 0.8 });
    if (face) {
      const fy = py + capH;
      const front = this.painted.texture(code, "#b6b6c2");
      g.rect(px, fy, K, faceH).fill(front ?? p.front);
      g.rect(px, fy, K, 3).fill({ color: darker(p.front, 0.35), alpha: 0.9 });
      // courses of stone on the face
      const rows = front ? 0 : 2;
      for (let r = 0; r < rows; r++) {
        const ry = fy + 3 + (r * (faceH - 3)) / rows;
        const rh = (faceH - 3) / rows;
        g.rect(px, ry + rh - 1.5, K, 1.5).fill({ color: darker(p.front, 0.3), alpha: 0.8 });
        const off = (r + y) % 2 ? K / 2 : K / 4;
        g.rect(px + off, ry, 1.5, rh).fill({ color: darker(p.front, 0.3), alpha: 0.8 });
        g.rect(px + 2, ry + 1, K - 4, 2).fill({ color: lighter(p.front, 0.15), alpha: 0.5 });
      }
      g.rect(px, py + K - 3, K, 3).fill({ color: "#000000", alpha: 0.25 });
    }
    if (code === C.CRACKED) {
      const cy = face ? py + capH + 2 : py + 4;
      g.moveTo(px + 8, cy)
        .lineTo(px + 17, cy + (face ? 8 : 10))
        .lineTo(px + 12, cy + (face ? 13 : 18))
        .lineTo(px + 24, cy + (face ? 18 : 26))
        .stroke({ color: "#2a2c38", width: 2.5 });
      g.moveTo(px + 26, cy + 2)
        .lineTo(px + 22, cy + 10)
        .stroke({ color: "#2a2c38", width: 2 });
    }
  }

  /** A thatched house: the roof over every wall tile, and a front wall with windows on the last row. */
  private drawHouse(g: Graphics, x: number, y: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    const isHouse = (c: number) => c === C.WALL;
    const front = !isHouse(this.at(x, y + 1));
    const top = !isHouse(this.at(x, y - 1));
    const left = !isHouse(this.at(x - 1, y));
    const right = !isHouse(this.at(x + 1, y));
    // a door gap next to this tile, in the front row
    const doorLeft = front && isFloor(this.at(x - 1, y)) && isHouse(this.at(x - 1, y - 1));
    const doorRight = front && isFloor(this.at(x + 1, y)) && isHouse(this.at(x + 1, y - 1));
    if (front) {
      // the front wall: plaster between timber, a window, the eave's shadow at the top
      const wall = p.front;
      g.rect(px, py, K, K).fill(wall);
      g.rect(px, py, K, 7).fill({ color: "#000000", alpha: 0.28 });
      g.rect(px, py + K - 5, K, 5).fill(darker(p.edge, 0.2));
      if (left) g.rect(px, py, 4, K).fill(p.edge);
      if (right) g.rect(px + K - 4, py, 4, K).fill(p.edge);
      if (!doorLeft && !doorRight && hash(x, y, 12) > 0.25) {
        g.roundRect(px + 10, py + 11, K - 20, K - 22, 3)
          .fill("#5a7fa8")
          .stroke({ color: p.edge, width: 3 });
        g.moveTo(px + K / 2, py + 12)
          .lineTo(px + K / 2, py + K - 12)
          .stroke({ color: p.edge, width: 2 });
        g.moveTo(px + 11, py + K / 2)
          .lineTo(px + K - 11, py + K / 2)
          .stroke({ color: p.edge, width: 2 });
        g.rect(px + 12, py + 13, 5, 4).fill({ color: "#ffffff", alpha: 0.6 });
        g.rect(px + 8, py + K - 11, K - 16, 4).fill("#8a5a2e");
        g.circle(px + 13, py + K - 12, 2.5)
          .fill("#ff6f8a")
          .circle(px + K - 13, py + K - 12, 2.5)
          .fill("#ffd24a");
      } else if (doorLeft || doorRight) {
        g.rect(doorLeft ? px : px + K - 6, py + 4, 6, K - 9).fill(p.edge);
      }
      return;
    }
    // the roof: straw in rows, a ridge along the top, darker at the eave
    g.rect(px, py, K, K).fill(p.fill);
    for (let i = 0; i < 5; i++) {
      const ry = py + 3 + i * 8;
      g.rect(px, ry + 5, K, 3).fill({ color: p.edge, alpha: 0.35 });
      for (let j = 0; j < 6; j++) {
        const sx = px + j * 7 + ((i + y) % 2) * 3 + hash(x, y, i * 7 + j) * 2;
        g.moveTo(sx, ry)
          .lineTo(sx + 1.5, ry + 7)
          .stroke({ color: p.accent, width: 1.2, alpha: 0.7 });
      }
    }
    if (top) {
      g.rect(px, py, K, 6).fill(p.edge);
      g.rect(px, py + 1, K, 2).fill({ color: p.accent, alpha: 0.7 });
    }
    if (left) g.rect(px, py, 4, K).fill({ color: p.edge, alpha: 0.8 });
    if (right) g.rect(px + K - 4, py, 4, K).fill({ color: darker(p.edge, 0.2), alpha: 0.9 });
    if (!isHouse(this.at(x, y + 2)) && isHouse(this.at(x, y + 1)))
      g.rect(px, py + K - 5, K, 5).fill({ color: darker(p.edge, 0.25), alpha: 0.9 });
  }

  /** A hole in the floor: a rim, a dark fall into the depth, and the far wall's face lit at the top. */
  private drawPit(g: Graphics, x: number, y: number, p: Pal): void {
    const px = x * K;
    const py = y * K;
    const isPit = (c: number) => c === C.PIT || c === C.LADDER;
    g.rect(px, py, K, K).fill(p.fill);
    const northOpen = !isPit(this.at(x, y - 1));
    if (northOpen) {
      // the far wall of the hole, fading into the dark
      g.rect(px, py, K, K * 0.5).fill(p.front === p.fill ? lighter(p.fill, 0.12) : p.front);
      g.rect(px, py + K * 0.3, K, K * 0.2).fill({ color: p.fill, alpha: 0.5 });
      g.rect(px, py, K, 3).fill({ color: lighter(p.accent, 0.3), alpha: 0.9 });
    }
    // the dark deepens away from the lip: a soft shade under the far wall, none further down
    else if (!isPit(this.at(x, y - 2)))
      g.rect(px, py, K, K * 0.45).fill({ color: "#000000", alpha: 0.12 });
    if (!isPit(this.at(x - 1, y))) g.rect(px, py, 3, K).fill({ color: p.accent, alpha: 0.6 });
    if (!isPit(this.at(x + 1, y)))
      g.rect(px + K - 3, py, 3, K).fill({ color: p.accent, alpha: 0.4 });
    if (!isPit(this.at(x, y + 1)))
      g.rect(px, py + K - 4, K, 4).fill({ color: lighter(p.accent, 0.2), alpha: 0.75 });
  }

  /**
   * Open sky: nothing is drawn, so the backdrop (the valley far below) shows; where an island is
   * above, its rocky underside hangs down, and cloud wisps soften every edge.
   */
  private drawSky(g: Graphics, x: number, y: number): void {
    const px = x * K;
    const py = y * K;
    const solidAbove = !this.sky(x, y - 1) && this.at(x, y - 1) !== C.VOID;
    if (solidAbove) {
      const rock = this.pal(C.WALL).front;
      const depth = K * (0.55 + hash(x, y, 400) * 0.25);
      g.poly([
        px,
        py,
        px + K,
        py,
        px + K,
        py + depth * (0.7 + hash(x + 1, y, 401) * 0.3),
        px + K * 0.5,
        py + depth,
        px,
        py + depth * (0.7 + hash(x, y, 401) * 0.3),
      ]).fill(rock);
      g.rect(px, py, K, 4).fill(darker(rock, 0.3));
      g.moveTo(px, py + depth * 0.4)
        .lineTo(px + K, py + depth * 0.45)
        .stroke({ color: darker(rock, 0.25), width: 1.5, alpha: 0.7 });
      if (hash(x, y, 402) > 0.5)
        g.moveTo(px + 10 + hash(x, y, 403) * 20, py + 4)
          .quadraticCurveTo(
            px + 14,
            py + depth * 0.7,
            px + 8 + hash(x, y, 404) * 24,
            py + depth + 6,
          )
          .stroke({ color: "#5e8a46", width: 2, alpha: 0.8 });
    }
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      if (this.sky(x + dx, y + dy) || this.at(x + dx, y + dy) === C.VOID) continue;
      if (dy === -1 && solidAbove) {
        // wisps under the cliff
        for (let i = 0; i < 2; i++)
          g.circle(
            px + 8 + i * 22 + hash(x, y, 410 + i) * 6,
            py + K * 0.85,
            7 + hash(x, y, 412 + i) * 4,
          ).fill({
            color: "#ffffff",
            alpha: 0.5,
          });
        continue;
      }
      for (let i = 0; i < 3; i++) {
        const along = (i + 0.5) * (K / 3) + (hash(x, y, 420 + i) - 0.5) * 6;
        const r = 6 + hash(x, y, 425 + i) * 4;
        const cx = dx === 0 ? px + along : dx < 0 ? px + 3 : px + K - 3;
        const cy = dy === 0 ? py + along : dy < 0 ? py + 3 : py + K - 3;
        g.circle(cx, cy, r).fill({ color: "#ffffff", alpha: 0.55 });
      }
    }
  }

  private drawWater(g: Graphics, x: number, y: number, code: number): void {
    const px = x * K;
    const py = y * K;
    const deep = this.pal(C.DEEP);
    const shallow = this.pal(C.SHALLOW);
    const tide = this.pal(C.TIDE_HIGH);
    const base = code === C.SHALLOW ? shallow : code === C.TIDE_HIGH ? tide : deep;
    const t = patch(x, y, 3, 19) - 0.5;
    g.rect(px, py, K, K).fill(t > 0 ? lighter(base.fill, t * 0.12) : darker(base.fill, -t * 0.12));
    // near a shore the water is lighter, further out it deepens
    let shore = 0;
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      const n = this.at(x + dx, y + dy);
      if (!isWater(n) && n !== C.VOID && n !== C.PIT && !this.sky(x + dx, y + dy)) {
        shore++;
        const band = { color: base.accent, alpha: 0.35 };
        if (dy === -1) {
          // the bank: the land's edge drops into the water
          g.rect(px, py, K, 7).fill(darker(this.pal(this.floorOf(x, y - 1)).front, 0.05));
          g.rect(px, py + 7, K, 6).fill(band);
        } else if (dy === 1) g.rect(px, py + K - 7, K, 7).fill(band);
        else if (dx === -1) g.rect(px, py, 7, K).fill(band);
        else g.rect(px + K - 7, py, 7, K).fill(band);
        // foam: a soft wavy line hugging the shore, and now and then a bubble
        const off = dy === -1 ? 14 : 5;
        const w = (i: number) => off + Math.sin(x * 2.1 + y * 1.7 + i * 1.9) * 2;
        if (dx === 0) {
          const fy = (i: number) => (dy < 0 ? py + w(i) : py + K - w(i));
          g.moveTo(px, fy(0))
            .quadraticCurveTo(px + K / 2, fy(1), px + K, fy(2))
            .stroke({ color: "#ffffff", width: 3, alpha: 0.5 });
        } else {
          const fx = (i: number) => (dx < 0 ? px + w(i) : px + K - w(i));
          g.moveTo(fx(0), py)
            .quadraticCurveTo(fx(1), py + K / 2, fx(2), py + K)
            .stroke({ color: "#ffffff", width: 3, alpha: 0.5 });
        }
        if (hash(x, y, 500 + dx * 3 + dy) > 0.6) {
          const along = 8 + hash(x, y, 503) * (K - 16);
          const fx = dx === 0 ? px + along : dx < 0 ? px + off + 5 : px + K - off - 5;
          const fy = dy === 0 ? py + along : dy < 0 ? py + off + 5 : py + K - off - 5;
          g.circle(fx, fy, 2).fill({ color: "#ffffff", alpha: 0.55 });
        }
      }
    }
    if (shore === 0 && code !== C.SHALLOW)
      g.rect(px, py, K, K).fill({ color: base.front, alpha: 0.18 });
    if (hash(x, y, 510) > 0.8)
      g.circle(px + 8 + hash(x, y, 511) * 24, py + 10 + hash(x, y, 512) * 20, 4).stroke({
        color: base.accent,
        width: 1.2,
        alpha: 0.5,
      });
    if (code === C.BRIDGE) {
      const p = this.pal(C.BRIDGE);
      g.rect(px + 2, py + 3, K - 4, K).fill({ color: "#000000", alpha: 0.2 });
      g.rect(px + 2, py, K - 4, K).fill(p.fill);
      for (let i = 0; i < 4; i++)
        g.rect(px + 3, py + 1 + i * 10, K - 6, 8).fill(lighter(p.fill, hash(x, y, 520 + i) * 0.15));
      for (let i = 0; i < 4; i++)
        g.moveTo(px + 2, py + 9.5 + i * 10)
          .lineTo(px + K - 2, py + 9.5 + i * 10)
          .stroke({ color: p.edge, width: 2 });
      g.rect(px + 2, py, 3, K).fill(p.front);
      g.rect(px + K - 5, py, 3, K).fill(p.front);
    }
  }
}
