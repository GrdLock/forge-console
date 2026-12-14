/**
 * Draws an aerial level's tiles (the shooter family): land seen from high in the sky. Chunks of
 * 16 by 16 tiles are drawn once, a little ahead of the scroll (one chunk a frame at most, so a new
 * stretch never stalls a frame), and cached as textures while on screen. Each kind has seeded
 * detail that never flickers: wave bands and foam on the shores, field rows, forest canopy with
 * shade, mesas with strata, canyon walls with a lit top, a face and a cast shadow, snow drifts,
 * ice cracks, reeds and lily pads, roofs and chimneys, deck plates with seams and rivets, girders,
 * and clouds. Higher ground throws a soft shadow down and to the right (the sun is top-left), and
 * land at the edge of open sky hangs a rocky underside, so floating islands read as floating.
 * Water shimmers on a separate layer redrawn a few times a second. Every look comes from a few
 * colours a theme may override per code (`fill`, `edge`, `accent`, `front`, `pattern`).
 */
import { Container, type FillInput, Graphics, Matrix } from "pixi.js";
import type { TileStyle } from "@forge/game-lib";
import type { ImageBank } from "./images.ts";
import { TILE_PX } from "./looks.ts";

/** A game's art choices for the tile painters (session 13d); none given is the old look. */
export interface TileArt {
  readonly bank?: ImageBank | null;
  /** `soft`: no dark outline along raised edges. */
  readonly edges?: "cartoon" | "soft";
}

const K = TILE_PX;
const CHUNK = 16;

/** The shooter's tile codes (game-lib/src/shooter/tiles.ts). */
export const A = {
  SKY: 0,
  DEEP: 1,
  SHALLOW: 2,
  SAND: 3,
  GRASS: 4,
  FIELD: 5,
  FOREST: 6,
  ROAD: 7,
  DIRT: 8,
  RIVER: 9,
  DOCK: 10,
  CLIFF: 11,
  MESA: 12,
  CRAG: 13,
  SNOW: 14,
  ICE: 15,
  MARSH: 16,
  POND: 17,
  DECK: 18,
  ROOF: 19,
  GIRDER: 20,
  CLOUD: 21,
} as const;

interface Pal {
  fill: string;
  edge: string;
  accent: string;
  front: string;
  pattern: string;
}
const DEFAULTS: Readonly<Record<number, Omit<Pal, "pattern">>> = {
  [A.SKY]: { fill: "#000000", edge: "#000000", accent: "#000000", front: "#000000" },
  [A.DEEP]: { fill: "#1f7fb8", edge: "#1a6c9e", accent: "#5cb8e6", front: "#145a86" },
  [A.SHALLOW]: { fill: "#3fb8c8", edge: "#2fa0b4", accent: "#8ae4ee", front: "#248a9c" },
  [A.SAND]: { fill: "#f0dca0", edge: "#e0c684", accent: "#fff2c8", front: "#c9ab6a" },
  [A.GRASS]: { fill: "#79c25a", edge: "#62aa48", accent: "#a2dc7a", front: "#4e8f3a" },
  [A.FIELD]: { fill: "#a9cc5a", edge: "#d8bd52", accent: "#e9d27a", front: "#7ea43e" },
  [A.FOREST]: { fill: "#2f8c4a", edge: "#22703a", accent: "#56b066", front: "#1a5a2e" },
  [A.ROAD]: { fill: "#7c7a84", edge: "#64626c", accent: "#efe6c8", front: "#55535c" },
  [A.DIRT]: { fill: "#c79a64", edge: "#b0844f", accent: "#dcb482", front: "#966c40" },
  [A.RIVER]: { fill: "#3d9ed4", edge: "#2f86b8", accent: "#9ad8f4", front: "#276e98" },
  [A.DOCK]: { fill: "#b07c48", edge: "#8a5e34", accent: "#cf9a62", front: "#6e4826" },
  [A.CLIFF]: { fill: "#c0704a", edge: "#9a5436", accent: "#dc9068", front: "#7a3e26" },
  [A.MESA]: { fill: "#d6905c", edge: "#bd7646", accent: "#eab080", front: "#a05e36" },
  [A.CRAG]: { fill: "#8f8a96", edge: "#6e6a78", accent: "#f4f8ff", front: "#57535f" },
  [A.SNOW]: { fill: "#f2f7fc", edge: "#d4e2f0", accent: "#ffffff", front: "#b8cce2" },
  [A.ICE]: { fill: "#a6dcf0", edge: "#7cc4e2", accent: "#eafaff", front: "#5ea8cc" },
  [A.MARSH]: { fill: "#6e8f5a", edge: "#5a7a48", accent: "#9cb878", front: "#46633a" },
  [A.POND]: { fill: "#4a8a8a", edge: "#3c7474", accent: "#7cc08a", front: "#2e5c5c" },
  [A.DECK]: { fill: "#8a8e98", edge: "#6c707a", accent: "#f2c84a", front: "#555862" },
  [A.ROOF]: { fill: "#c4583e", edge: "#9e4230", accent: "#e47a5a", front: "#7a3022" },
  [A.GIRDER]: { fill: "#8a6a4a", edge: "#5e4630", accent: "#b48c62", front: "#3e2e20" },
  [A.CLOUD]: { fill: "#f6f8ff", edge: "#d8deef", accent: "#ffffff", front: "#b8c2dc" },
};

/** A stable pseudo-random number for a place, so the ground never flickers or changes. */
function hash(x: number, y: number, n = 0): number {
  let h = (x * 374761393 + y * 668265263 + n * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise over a few tiles: big soft patches of a lighter or darker tone. */
function patch(x: number, y: number, size: number, n = 0): number {
  const gx = Math.floor(x / size);
  const gy = Math.floor(y / size);
  const ux = x / size - gx;
  const uy = y / size - gy;
  const fx = ux * ux * (3 - 2 * ux);
  const fy = uy * uy * (3 - 2 * uy);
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

const isWater = (c: number) => c === A.DEEP || c === A.SHALLOW || c === A.RIVER || c === A.POND;

/**
 * The order natural ground is laid in, lowest first; each layer covers every tile at or above it,
 * so the edge between any two kinds is one smooth outline. Built kinds count as the ground under
 * them (a dock stands in the shallows, a road on grass). Sky and cloud floors are no ground.
 */
const ORDER: Readonly<Record<number, number>> = {
  [A.DEEP]: 0,
  [A.SHALLOW]: 1,
  [A.DOCK]: 1,
  [A.RIVER]: 2,
  [A.POND]: 3,
  [A.ICE]: 4,
  [A.SAND]: 5,
  [A.MARSH]: 6,
  [A.DIRT]: 7,
  [A.SNOW]: 8,
  [A.GRASS]: 9,
  [A.FIELD]: 9,
  [A.ROAD]: 9,
  [A.ROOF]: 9,
  [A.FOREST]: 10,
  [A.MESA]: 11,
  [A.CLIFF]: 12,
  [A.CRAG]: 13,
};
const NATURAL = [
  A.DEEP,
  A.SHALLOW,
  A.RIVER,
  A.POND,
  A.ICE,
  A.SAND,
  A.MARSH,
  A.DIRT,
  A.SNOW,
  A.GRASS,
  A.FOREST,
  A.MESA,
  A.CLIFF,
  A.CRAG,
] as const;
const BUILT: ReadonlySet<number> = new Set([A.FIELD, A.ROAD, A.DOCK, A.DECK, A.ROOF, A.GIRDER]);
/** The natural layer a built kind stands on. */
const GROUND_OF: Readonly<Record<number, number>> = {
  [A.DOCK]: A.SHALLOW,
  [A.FIELD]: A.GRASS,
  [A.ROAD]: A.GRASS,
  [A.ROOF]: A.GRASS,
};
/** How far a layer stands up, in pixels: the face seen at a slant below its edge. */
const FACE: Readonly<Record<number, number>> = {
  [A.ICE]: 7,
  [A.SNOW]: 3,
  [A.GRASS]: 2,
  [A.MESA]: 12,
  [A.CLIFF]: 22,
  [A.CRAG]: 16,
};

export class AerialTileLayer {
  /** Everything drawn once per chunk. */
  readonly solid = new Container();
  /** A moving shimmer over water. */
  readonly water = new Container();
  private readonly tiles: Uint8Array;
  private readonly chunksX: number;
  private readonly chunksY: number;
  private readonly chunks: Graphics[] = [];
  private readonly holders: Container[] = [];
  private readonly drawn = new Set<number>();
  private readonly cached = new Set<number>();
  private readonly dirty = new Set<number>();
  private readonly shimmer = new Graphics();
  private lastShimmer = -1;
  private readonly pals = new Map<number, Pal>();

  constructor(
    readonly width: number,
    readonly height: number,
    tiles: readonly number[],
    private readonly styles: Readonly<Record<string, TileStyle>>,
    private readonly art: TileArt = {},
  ) {
    this.tiles = Uint8Array.from(tiles);
    this.chunksX = Math.ceil(width / CHUNK);
    this.chunksY = Math.ceil(height / CHUNK);
    for (let i = 0; i < this.chunksX * this.chunksY; i++) {
      const g = new Graphics();
      const holder = new Container();
      holder.addChild(g);
      // each chunk shows only its own square: what it draws round its edge is its neighbours'
      const cx = i % this.chunksX;
      const cy = Math.floor(i / this.chunksX);
      const mask = new Graphics()
        .rect(cx * CHUNK * K, cy * CHUNK * K, CHUNK * K + 2, CHUNK * K + 2)
        .fill(0xffffff);
      holder.addChild(mask);
      holder.mask = mask;
      holder.visible = false;
      this.solid.addChild(holder);
      this.holders.push(holder);
      this.chunks.push(g);
    }
    this.water.addChild(this.shimmer);
  }

  private readonly fills = new Map<string, FillInput>();
  /** Soft edges: textures, feathered shores and no cartoon detail (session 13d). */
  private get soft(): boolean {
    return this.art.edges === "soft";
  }
  /** Whether a kind is drawn from its theme's texture. */
  private textured(code: number): boolean {
    const name = this.styles[String(code)]?.texture;
    return !!name && !!this.art.bank?.entry(name);
  }
  /**
   * A kind's top: its theme `texture` laid in world space (seams line up), or its colour. `tint`
   * darkens the texture (a cliff face is its own rock in shade).
   */
  private fillOf(code: number, color: string, tint = "#ffffff"): FillInput {
    const name = this.styles[String(code)]?.texture;
    if (!name || !this.art.bank) return color;
    const key = `${String(code)}${tint}`;
    const hit = this.fills.get(key);
    if (hit) return hit;
    const tex = this.art.bank.whole(name);
    const entry = this.art.bank.entry(name);
    if (!tex || !entry) return color;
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

  private at(x: number, y: number): number {
    if (x < 0 || x >= this.width) return this.at(Math.max(0, Math.min(this.width - 1, x)), y);
    if (y < 0 || y >= this.height) return this.at(x, Math.max(0, Math.min(this.height - 1, y)));
    return this.tiles[y * this.width + x]!;
  }

  private pal(code: number): Pal {
    const hit = this.pals.get(code);
    if (hit) return hit;
    const base = DEFAULTS[code] ?? DEFAULTS[A.GRASS]!;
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

  setTile(x: number, y: number, code: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.tiles[y * this.width + x] = code;
    // a tile's neighbours draw its edges and shadows, so the chunks round it redraw too
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
    ] as const) {
      const cx = Math.floor((x + dx) / CHUNK);
      const cy = Math.floor((y + dy) / CHUNK);
      if (cx >= 0 && cy >= 0 && cx < this.chunksX && cy < this.chunksY) {
        const i = cy * this.chunksX + cx;
        if (this.drawn.has(i)) this.dirty.add(i);
      }
    }
  }

  /** Shows the chunks in view, draws at most one new one (or the next one ahead) a frame. */
  update(camX: number, camY: number, timeSec: number, viewW = 32, viewH = 18): void {
    const x0 = Math.floor((camX - 1) / CHUNK);
    const x1 = Math.floor((camX + viewW + 1) / CHUNK);
    const y0 = Math.floor((camY - 1) / CHUNK);
    const y1 = Math.floor((camY + viewH + 1) / CHUNK);
    let budget = 1;
    for (let cy = 0; cy < this.chunksY; cy++)
      for (let cx = 0; cx < this.chunksX; cx++) {
        const i = cy * this.chunksX + cx;
        const show = cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
        const holder = this.holders[i]!;
        if (show && (!this.drawn.has(i) || this.dirty.has(i))) {
          // a chunk that must be seen now is drawn whatever the budget
          this.drawChunk(cx, cy);
          if (this.cached.has(i)) holder.updateCacheTexture();
        }
        holder.visible = show;
        if (show && !this.cached.has(i)) {
          holder.cacheAsTexture({ resolution: 1.5, antialias: true });
          this.cached.add(i);
        } else if (!show && this.cached.has(i)) {
          holder.cacheAsTexture(false);
          this.cached.delete(i);
        }
      }
    // draw ahead: the next row of chunks above the view (the scroll runs up), one a frame
    for (let cy = y0 - 1; cy >= y0 - 2 && budget > 0; cy--) {
      if (cy < 0) break;
      for (let cx = x0; cx <= x1 && budget > 0; cx++) {
        if (cx < 0 || cx >= this.chunksX) continue;
        const i = cy * this.chunksX + cx;
        if (!this.drawn.has(i)) {
          this.drawChunk(cx, cy);
          budget--;
        }
      }
    }
    const step = Math.floor(timeSec * 6);
    if (step !== this.lastShimmer) {
      this.lastShimmer = step;
      this.drawShimmer(camX, camY, timeSec, viewW, viewH);
    }
  }

  // ---- chunks ---------------------------------------------------------------------------------

  /**
   * One chunk: natural ground is drawn as smooth layers, lowest first (deep water, shallows,
   * river, sand, grass, forest, mesas, cliffs, crags), each the rounded outline of every tile at
   * or above it; a raised layer shows a face below its edge and casts a shadow. Built things
   * (fields, roads, docks, decks, roofs, girders) sit on top as tiles, then cloud floors. The
   * chunk is masked to its own square, so what it draws round its edge never doubles up.
   */
  private drawChunk(cx: number, cy: number): void {
    const i = cy * this.chunksX + cx;
    const g = this.chunks[i]!;
    g.clear();
    this.drawn.add(i);
    this.dirty.delete(i);
    const xs = cx * CHUNK;
    const ys = cy * CHUNK;
    const xe = Math.min(this.width, xs + CHUNK);
    const ye = Math.min(this.height, ys + CHUNK);
    // cells lie between tile centres; a margin above catches faces and shadows falling into view
    const ci0 = xs - 1;
    const ci1 = xe;
    const cj0 = ys - 3;
    const cj1 = ye;
    const cells: [number, number][] = [];
    for (let j = cj0; j < cj1; j++) for (let ii = ci0; ii < ci1; ii++) cells.push([ii, j]);
    const ord = (x: number, y: number) => ORDER[this.at(x, y)] ?? -1;
    const corners = (ii: number, j: number) =>
      [this.at(ii, j), this.at(ii + 1, j), this.at(ii + 1, j + 1), this.at(ii, j + 1)] as const;

    // the rock under land that ends at open sky, so an island floats
    const rock = darker(this.pal(A.CLIFF).front, 0.35);
    const ground = (x: number, y: number) => ord(x, y) >= 0;
    for (const [ii, j] of cells) {
      if (!corners(ii, j).some((c) => c === A.SKY)) continue;
      if (this.cellPath(g, ii, j, ground, 0, K * 0.75, 7)) g.fill(rock);
      if (this.cellPath(g, ii, j, ground, 0, K * 0.3, 7)) g.fill(lighter(rock, 0.16));
    }
    for (let y = ys - 2; y < ye; y++)
      for (let x = xs - 1; x <= xe; x++) {
        if (!ground(x, y) || this.at(x, y + 1) !== A.SKY) continue;
        const d = 0.9 + hash(x, y, 5) * 0.5;
        const px = x * K + K * (0.2 + hash(x, y, 6) * 0.5);
        g.poly([
          px - 8,
          (y + 1) * K + K * 0.6,
          px + 8,
          (y + 1) * K + K * 0.6,
          px,
          (y + 1) * K + K * d,
        ]).fill(rock);
      }

    let surf = false;
    for (const L of NATURAL) {
      const p = this.pal(L);
      const mine = cells.filter(([ii, j]) => corners(ii, j).some((c) => (GROUND_OF[c] ?? c) === L));
      if (mine.length === 0) continue;
      const level = ORDER[L]!;
      // surf where the land begins, once the water is down
      if (!surf && level > ORDER[A.POND]!) {
        surf = true;
        this.drawSurf(g, cells);
      }
      const inside = (x: number, y: number) => ord(x, y) >= level;
      const face = FACE[L] ?? 0;
      if (face >= 6)
        for (const [ii, j] of mine)
          if (this.cellPath(g, ii, j, inside, face * 0.45 + 4, face + 6, L))
            g.fill({ color: "#1a1030", alpha: 0.2 });
      const soft = this.soft && this.textured(L);
      if (face > 0) {
        const front = soft ? this.fillOf(L, p.front, p.front) : p.front;
        for (const [ii, j] of mine) if (this.cellPath(g, ii, j, inside, 0, face, L)) g.fill(front);
      }
      const top = this.fillOf(L, p.fill);
      if (soft && L === A.FOREST)
        // a wood stands up: its canopy throws a shadow down and to the right
        for (const [ii, j] of mine)
          if (this.cellPath(g, ii, j, inside, 5, 8, L)) g.fill({ color: "#0a0c08", alpha: 0.35 });
      if (soft && face < 6 && L !== A.FOREST)
        // a flat kind fades into the one below it instead of ending on a hard line
        for (const [width, alpha] of [
          [22, 0.25],
          [11, 0.45],
        ] as const)
          for (const [ii, j] of mine)
            if (this.cellEdge(g, ii, j, inside, 0, 0, L)) {
              const t = top as { texture?: unknown };
              g.stroke(
                t.texture ? { ...(top as object), width, alpha } : { color: p.fill, width, alpha },
              );
            }
      for (const [ii, j] of mine) if (this.cellPath(g, ii, j, inside, 0, 0, L)) g.fill(top);
      if (face >= 10 && this.art.edges !== "soft")
        for (const [ii, j] of mine)
          if (this.cellEdge(g, ii, j, inside, 0, 0, L))
            g.stroke({ color: p.accent, width: 3, alpha: 0.75 });
      if (!soft)
        for (let y = ys - 2; y < ye; y++)
          for (let x = xs - 1; x <= xe; x++) if (this.at(x, y) === L) this.drawDetail(g, x, y);
    }
    if (!surf) this.drawSurf(g, cells);

    for (let y = ys - 2; y < ye; y++)
      for (let x = xs - 1; x <= xe; x++) if (BUILT.has(this.at(x, y))) this.drawBuiltUnder(g, x, y);
    for (let y = ys - 2; y < ye; y++)
      for (let x = xs - 1; x <= xe; x++) if (BUILT.has(this.at(x, y))) this.drawDetail(g, x, y);
    for (let y = ys - 2; y < ye; y++) for (let x = xs - 1; x <= xe; x++) this.drawHedges(g, x, y);

    // cloud floors last: soft white masses with shade underneath
    const cloud = (x: number, y: number) => this.at(x, y) === A.CLOUD;
    const cp = this.pal(A.CLOUD);
    const cloudy = cells.filter(([ii, j]) => corners(ii, j).some((c) => c === A.CLOUD));
    for (const [ii, j] of cloudy)
      if (this.cellPath(g, ii, j, cloud, 10, 18, 31)) g.fill({ color: "#1a1030", alpha: 0.16 });
    for (const [ii, j] of cloudy) if (this.cellPath(g, ii, j, cloud, 0, 9, 31)) g.fill(cp.front);
    for (const [ii, j] of cloudy) if (this.cellPath(g, ii, j, cloud, 0, 0, 31)) g.fill(cp.fill);
    for (let y = ys - 2; y < ye; y++)
      for (let x = xs - 1; x <= xe; x++) if (this.at(x, y) === A.CLOUD) this.drawDetail(g, x, y);
  }

  /** Foam along every coast: a soft glow on the water and a bright line at the edge. */
  private drawSurf(g: Graphics, cells: readonly [number, number][]): void {
    const land = (x: number, y: number) => (ORDER[this.at(x, y)] ?? -1) > ORDER[A.POND]!;
    for (const [ii, j] of cells) {
      const cs = [this.at(ii, j), this.at(ii + 1, j), this.at(ii + 1, j + 1), this.at(ii, j + 1)];
      if (
        !cs.some((c) => isWater(c) || c === A.DOCK) ||
        !cs.some((c) => (ORDER[c] ?? -1) > ORDER[A.POND]!)
      )
        continue;
      // the open sea breaks white on its shores; ponds and rivers only shine a little
      const k = cs.some((c) => c === A.DEEP || c === A.SHALLOW) ? 1 : 0.45;
      // soft edges: a pale wash of surf, not a white line
      const surf = this.soft
        ? ([
            [18, 0.1],
            [8, 0.18],
            [3, 0.32],
          ] as const)
        : ([
            [14, 0.18],
            [7, 0.35],
            [2.5, 0.9],
          ] as const);
      for (const [width, alpha] of surf)
        if (this.cellEdge(g, ii, j, land, 0, 0, 99))
          g.stroke({ color: this.soft ? "#e6ece6" : "#ffffff", width, alpha: alpha * k });
    }
  }

  /** Where an edge between two tile centres is crossed, nudged along it so outlines wander. */
  private mid(kind: "h" | "v", x: number, y: number, seed: number): number {
    // soft edges wander further, so a staircase of tiles reads as a ragged natural line
    return (hash(x, y, seed * 7 + (kind === "h" ? 1 : 2)) - 0.5) * K * (this.soft ? 0.62 : 0.34);
  }

  /**
   * The cell between tile centres (x, y) and (x+1, y+1): the outline of the tiles `inside` holds
   * for, rounded (a lone tile is a disc, a corner a quarter circle), as one closed path moved by
   * (ox, oy). False if the cell is empty.
   */
  private cellPath(
    g: Graphics,
    x: number,
    y: number,
    inside: (x: number, y: number) => boolean,
    ox: number,
    oy: number,
    seed: number,
  ): boolean {
    const pts = this.cellPoints(x, y, inside, ox, oy, seed);
    if (!pts) return false;
    const cX = (x + 1) * K + ox;
    const cY = (y + 1) * K + oy;
    g.moveTo(pts[0]!.x, pts[0]!.y);
    for (let k = 1; k <= pts.length; k++) {
      const a = pts[k - 1]!;
      const b = pts[k % pts.length]!;
      if (a.mid >= 0 && b.mid >= 0 && Math.abs(a.mid - b.mid) !== 2)
        g.quadraticCurveTo(cX, cY, b.x, b.y);
      else g.lineTo(b.x, b.y);
    }
    g.closePath();
    return true;
  }

  /** Only the outline's crossing of the cell, for strokes (shores, lit rims). */
  private cellEdge(
    g: Graphics,
    x: number,
    y: number,
    inside: (x: number, y: number) => boolean,
    ox: number,
    oy: number,
    seed: number,
  ): boolean {
    const pts = this.cellPoints(x, y, inside, ox, oy, seed);
    if (!pts || pts.length === 4) return false;
    const cX = (x + 1) * K + ox;
    const cY = (y + 1) * K + oy;
    let any = false;
    for (let k = 1; k <= pts.length; k++) {
      const a = pts[k - 1]!;
      const b = pts[k % pts.length]!;
      if (a.mid < 0 || b.mid < 0) continue;
      g.moveTo(a.x, a.y);
      if (Math.abs(a.mid - b.mid) !== 2) g.quadraticCurveTo(cX, cY, b.x, b.y);
      else g.lineTo(b.x, b.y);
      any = true;
    }
    return any;
  }

  private cellPoints(
    x: number,
    y: number,
    inside: (x: number, y: number) => boolean,
    ox: number,
    oy: number,
    seed: number,
  ): { x: number; y: number; mid: number }[] | null {
    const ins = [inside(x, y), inside(x + 1, y), inside(x + 1, y + 1), inside(x, y + 1)];
    if (!ins.some(Boolean)) return null;
    const x0 = (x + 0.5) * K + ox;
    const y0 = (y + 0.5) * K + oy;
    const corner = [
      [x0, y0],
      [x0 + K, y0],
      [x0 + K, y0 + K],
      [x0, y0 + K],
    ] as const;
    const mids = [
      [(x + 1) * K + ox + this.mid("h", x, y, seed), y0],
      [x0 + K, (y + 1) * K + oy + this.mid("v", x + 1, y, seed)],
      [(x + 1) * K + ox + this.mid("h", x, y + 1, seed), y0 + K],
      [x0, (y + 1) * K + oy + this.mid("v", x, y, seed)],
    ] as const;
    const out: { x: number; y: number; mid: number }[] = [];
    for (let k = 0; k < 4; k++) {
      if (ins[k]) out.push({ x: corner[k]![0], y: corner[k]![1], mid: -1 });
      if (ins[k] !== ins[(k + 1) % 4]) out.push({ x: mids[k]![0], y: mids[k]![1], mid: k });
    }
    const first = out.findIndex((p) => p.mid < 0);
    return [...out.slice(first), ...out.slice(0, first)];
  }

  /** A built tile's shadow and the wall below it (roofs stand up; decks over sky hang a hull). */
  private drawBuiltUnder(g: Graphics, x: number, y: number): void {
    const c = this.at(x, y);
    const p = this.pal(c);
    const px = x * K;
    const py = y * K;
    const below = this.at(x, y + 1);
    if (c === A.ROOF) {
      g.rect(px + 8, py + 14, K, K).fill({ color: "#1a1030", alpha: 0.2 });
      if (below !== A.ROOF && this.soft) {
        // a plain wall in shade, no painted windows
        g.rect(px, py + K, K, 10).fill(darker(p.front, 0.2));
      } else if (below !== A.ROOF) {
        g.rect(px, py + K, K, 12).fill(mix(p.front, "#e8d8c0", 0.55));
        g.rect(px + 8, py + K + 3, 7, 6).fill("#5a7aa8");
        g.rect(px + 24, py + K + 3, 7, 6).fill("#5a7aa8");
      }
    }
    if ((c === A.DECK || c === A.GIRDER) && below === A.SKY) {
      g.rect(px, py + K, K, 14).fill(darker(p.front, 0.15));
      g.rect(px, py + K, K, 3).fill(p.edge);
      for (let k = 6; k < K; k += 12) g.circle(px + k, py + K + 8, 1.6).fill(p.edge);
    }
  }

  /** Hedgerows between fields and meadow. */
  private drawHedges(g: Graphics, x: number, y: number): void {
    const c = this.at(x, y);
    if (c !== A.FIELD && c !== A.GRASS) return;
    const p = this.pal(c);
    const soft = this.soft;
    const px = x * K;
    const py = y * K;
    for (const [dx, dy] of [
      [0, -1],
      [-1, 0],
    ] as const) {
      const n = this.at(x + dx, y + dy);
      if ((n === A.FIELD) === (c === A.FIELD) || (n !== A.FIELD && n !== A.GRASS)) continue;
      for (let k = 0; k < K; k += 7) {
        const hx = dy !== 0 ? px + k + 3 : px;
        const hy = dy !== 0 ? py : py + k + 3;
        if (soft) {
          // bocage: a dark, ragged line of shrubs with its shadow
          const rr = 2.6 + hash(hx, hy, 3) * 1.8;
          g.circle(hx + 2, hy + 3, rr).fill({ color: "#0a0c08", alpha: 0.3 });
          g.circle(hx, hy, rr).fill(darker(p.front, 0.25 + hash(hx, hy, 4) * 0.15));
          continue;
        }
        g.circle(hx + 1.5, hy + 2, 4).fill({ color: "#1a1030", alpha: 0.2 });
        g.circle(hx, hy, 4).fill(darker(p.front, 0.1));
      }
    }
  }

  /** A tile's own texture: tufts, drifts, cracks, reeds, canopy, strata, peaks, roof rows. */
  private drawDetail(g: Graphics, x: number, y: number): void {
    const c = this.at(x, y);
    const p = this.pal(c);
    const px = x * K;
    const py = y * K;
    if (this.soft && BUILT.has(c) && this.textured(c)) {
      this.drawBuiltSoft(g, x, y);
      return;
    }
    const h = (n: number) => hash(x, y, n);
    // on a tile at the edge of its kind, details keep to the middle, inside the rounded outline
    const edge =
      this.at(x - 1, y) !== c ||
      this.at(x + 1, y) !== c ||
      this.at(x, y - 1) !== c ||
      this.at(x, y + 1) !== c;
    const r = (n: number) => (edge ? 0.24 + h(n) * 0.52 : 0.06 + h(n) * 0.88) * K;
    // big soft patches of a lighter or darker tone, on tiles well inside their kind
    if (!edge && !BUILT.has(c) && !isWater(c) && c !== A.FOREST && c !== A.CLOUD) {
      const tone = patch(x, y, 4, c) - 0.5;
      if (Math.abs(tone) > 0.12)
        g.circle(px + K / 2, py + K / 2, K * 1.1).fill({
          color: tone > 0 ? p.accent : p.front,
          alpha: Math.min(0.07, Math.abs(tone) * 0.14),
        });
    }
    switch (c) {
      case A.DEEP:
      case A.SHALLOW:
        if (h(1) > 0.5) {
          const wx = px + r(2);
          const wy = py + r(3);
          g.moveTo(wx - 7, wy)
            .quadraticCurveTo(wx, wy - 4, wx + 7, wy)
            .stroke({ color: p.accent, width: 2, alpha: 0.4 });
        }
        if (c === A.SHALLOW && h(4) > 0.7)
          g.circle(px + r(5), py + r(6), 3 + h(7) * 4).fill({ color: p.edge, alpha: 0.5 });
        break;
      case A.RIVER:
        for (let k = 0; k < 2; k++)
          g.rect(px + r(k), py + h(k + 4) * K, 8 + h(k + 8) * 6, 2).fill({
            color: p.accent,
            alpha: 0.5,
          });
        break;
      case A.POND:
        for (let k = 0; k < 2; k++) {
          if (h(k + 10) < 0.45) continue;
          const lx = px + r(k);
          const ly = py + r(k + 2);
          const rr = 5 + h(k + 4) * 5;
          g.circle(lx, ly, rr).fill(p.accent);
          g.poly([lx, ly, lx + rr, ly - rr * 0.3, lx + rr, ly + rr * 0.3]).fill(p.fill);
          if (h(k + 6) > 0.7) g.circle(lx - rr * 0.3, ly - rr * 0.2, 2.5).fill("#ffd6ec");
        }
        break;
      case A.SAND:
        for (let k = 0; k < 3; k++)
          g.ellipse(px + r(k), py + r(k + 3), 4, 1).fill({ color: p.edge, alpha: 0.7 });
        if (p.pattern === "shells" && h(9) > 0.75)
          g.circle(px + r(10), py + r(11), 2.5).fill("#ffe9f0");
        break;
      case A.GRASS:
        for (let k = 0; k < 4; k++) {
          const tx = px + r(k);
          const ty = py + r(k + 4);
          g.poly([tx - 2, ty + 2, tx, ty - 3, tx + 2, ty + 2]).fill({ color: p.edge, alpha: 0.8 });
        }
        if ((p.pattern === "flowers" || p.pattern === "none") && h(12) > 0.8)
          g.circle(px + r(13), py + r(14), 2).fill(
            ["#ffffff", "#ffd84a", "#ff8ab0"][Math.floor(h(15) * 3)]!,
          );
        break;
      case A.DIRT:
        for (let k = 0; k < 4; k++)
          g.circle(px + r(k), py + r(k + 4), 1.5 + h(k + 8) * 2.5).fill({
            color: k % 2 ? p.edge : p.accent,
            alpha: 0.8,
          });
        break;
      case A.SNOW:
        if (h(1) > 0.4)
          g.ellipse(px + r(2), py + r(3), 10, 3.5).fill({ color: p.front, alpha: 0.35 });
        if (h(4) > 0.5)
          g.ellipse(px + r(5), py + r(6) - 2, 8, 2.5).fill({ color: "#ffffff", alpha: 0.9 });
        if (p.pattern === "frost" && h(7) > 0.75) {
          // a small snowy fir
          const tx = px + r(8);
          const ty = py + r(9);
          g.ellipse(tx + 4, ty + 6, 7, 3).fill({ color: "#1a1030", alpha: 0.2 });
          g.poly([tx, ty - 10, tx + 7, ty + 5, tx - 7, ty + 5]).fill("#2f7a5a");
          g.poly([tx, ty - 10, tx + 4, ty - 2, tx - 4, ty - 2]).fill("#ffffff");
        }
        break;
      case A.ICE: {
        if (h(1) > 0.45) {
          const sx = px + r(2);
          const sy = py + r(3);
          g.moveTo(sx, sy)
            .lineTo(sx + (h(4) - 0.5) * 22, sy + (h(5) - 0.5) * 22)
            .lineTo(sx + (h(6) - 0.5) * 30, sy + (h(7) - 0.2) * 22)
            .stroke({ color: "#ffffff", width: 1.4, alpha: 0.7 });
        }
        if (h(8) > 0.75)
          g.moveTo(px + r(9) - 6, py + r(10) + 6)
            .lineTo(px + r(9) + 4, py + r(10) - 4)
            .stroke({ color: "#ffffff", width: 2.5, alpha: 0.6 });
        break;
      }
      case A.MARSH:
        if (h(1) > 0.55)
          g.ellipse(px + r(2), py + r(3), 7 + h(4) * 5, 3 + h(5) * 3).fill({
            color: "#4a7a76",
            alpha: 0.8,
          });
        for (let k = 0; k < 5; k++) {
          const rx = px + r(k + 10);
          const ry = py + r(k + 20);
          g.moveTo(rx, ry)
            .lineTo(rx + (h(k + 30) - 0.5) * 4, ry - 7)
            .stroke({ color: k % 2 ? p.accent : p.edge, width: 1.6 });
        }
        if (h(40) > 0.85) g.ellipse(px + r(41), py + r(42), 1.8, 4).fill("#7a4a2a");
        break;
      case A.FOREST: {
        const puffs = 3 + Math.floor(h(1) * 2);
        const pts: [number, number, number][] = [];
        for (let k = 0; k < puffs; k++)
          pts.push([
            px + 6 + h(k + 2) * (K - 12),
            py + 6 + h(k + 8) * (K - 12),
            (edge ? 9 : 11) + h(k + 14) * 7,
          ]);
        for (const [cx, cy, rr] of pts)
          g.circle(cx + 4, cy + 6, rr).fill({ color: "#1a1030", alpha: 0.22 });
        for (const [cx, cy, rr] of pts) g.circle(cx + 2, cy + 3, rr).fill(p.front);
        for (const [cx, cy, rr] of pts) g.circle(cx, cy, rr).fill(p.fill);
        for (const [cx, cy, rr] of pts)
          g.circle(cx - rr * 0.3, cy - rr * 0.35, rr * 0.5).fill({ color: p.accent, alpha: 0.75 });
        if (p.pattern === "flowers" && h(30) > 0.7)
          g.circle(pts[0]![0], pts[0]![1], 2).fill("#ff7a6a");
        if (p.pattern === "frost")
          for (const [cx, cy, rr] of pts)
            g.circle(cx - rr * 0.2, cy - rr * 0.45, rr * 0.35).fill({
              color: "#ffffff",
              alpha: 0.85,
            });
        break;
      }
      case A.MESA:
        // rings of strata, as layered rock seen from above
        for (let k = 0; k < 2; k++)
          if (h(k + 40) > 0.4)
            g.ellipse(px + r(k + 41), py + r(k + 43), 9 + h(k + 45) * 6, 2).fill({
              color: p.edge,
              alpha: 0.6,
            });
        if (p.pattern === "flowers" && h(30) > 0.55) {
          const ox = px + r(31);
          const oy = py + r(32);
          g.circle(ox + 3, oy + 4, 8).fill({ color: "#1a1030", alpha: 0.2 });
          g.circle(ox, oy, 8).fill("#4e9a48");
          g.circle(ox - 2, oy - 2, 4).fill("#7cc46a");
          g.circle(ox + 3, oy + 1, 1.8).fill("#ff6a5a");
        }
        break;
      case A.CLIFF:
        for (let k = 0; k < 2; k++)
          g.rect(px + r(k) - 8, py + r(k + 3), 16 + h(k + 6) * 8, 2).fill({
            color: p.edge,
            alpha: 0.55,
          });
        if (h(5) > 0.6)
          g.moveTo(px + r(6), py + r(7) - 6)
            .lineTo(px + r(6) + 5, py + r(7) + 6)
            .stroke({ color: p.front, width: 1.5, alpha: 0.6 });
        if (h(9) > 0.8) {
          const bx = px + r(10);
          const by = py + r(11);
          g.circle(bx + 2, by + 3, 6).fill({ color: "#1a1030", alpha: 0.2 });
          g.circle(bx, by, 6).fill("#4e9a48");
          g.circle(bx - 2, by - 2, 3).fill("#7cc46a");
        }
        break;
      case A.CRAG: {
        // a ridge of peaks, lit on the left, with snow on the tops
        for (let k = 0; k < 2; k++) {
          const bx = px + k * (K / 2) - 4 + (edge ? 4 : 0);
          const w = K / 2 + (edge ? 0 : 8);
          const base = py + K - (edge ? 6 : 0);
          const tip = py + 2 + h(k) * 10;
          const m = bx + w * (0.4 + h(k + 2) * 0.2);
          g.poly([bx, base, m, tip, bx + w, base]).fill(p.fill);
          g.poly([m, tip, bx + w, base, m + 2, base]).fill(p.front);
          g.poly([m, tip, m - 5, tip + 8, m + 5, tip + 7]).fill(p.accent);
        }
        break;
      }
      case A.FIELD: {
        // rows of crops; each patch of fields has its own crop and direction
        const crop = patch(x, y, 4, 21);
        const col = crop > 0.55 ? p.edge : crop > 0.3 ? p.fill : p.front;
        g.rect(px, py, K, K).fill(col);
        const vertical = hash(Math.floor(x / 4), Math.floor(y / 4), 22) > 0.5;
        for (let k = 0; k < 5; k++) {
          if (vertical)
            g.rect(px + k * 8 + 2, py, 3, K).fill({ color: darker(col, 0.18), alpha: 0.8 });
          else g.rect(px, py + k * 8 + 2, K, 3).fill({ color: darker(col, 0.18), alpha: 0.8 });
        }
        break;
      }
      case A.ROAD: {
        g.rect(px, py, K, K).fill(p.fill);
        const hor = this.at(x - 1, y) === A.ROAD || this.at(x + 1, y) === A.ROAD;
        const ver = this.at(x, y - 1) === A.ROAD || this.at(x, y + 1) === A.ROAD;
        if (ver && !hor) {
          g.rect(px, py, 3, K).fill(p.edge);
          g.rect(px + K - 3, py, 3, K).fill(p.edge);
          if (y % 2 === 0) g.rect(px + K / 2 - 1.5, py + 6, 3, K - 12).fill(p.accent);
        } else if (hor && !ver) {
          g.rect(px, py, K, 3).fill(p.edge);
          g.rect(px, py + K - 3, K, 3).fill(p.edge);
          if (x % 2 === 0) g.rect(px + 6, py + K / 2 - 1.5, K - 12, 3).fill(p.accent);
        }
        break;
      }
      case A.DOCK:
        g.rect(px + 3, py + 5, K, K).fill({ color: "#1a1030", alpha: 0.22 });
        for (let k = 0; k < 4; k++) {
          g.rect(px, py + k * 10, K, 9).fill(k % 2 ? p.fill : lighter(p.fill, 0.06));
          g.rect(px, py + k * 10 + 9, K, 1).fill(p.front);
        }
        g.circle(px + 4, py + 4, 1.5).fill(p.front);
        g.circle(px + K - 4, py + K - 4, 1.5).fill(p.front);
        break;
      case A.DECK: {
        // plates of two tiles, seams and rivets; hazard stripes where the deck ends
        const plate = (x + (y % 2)) % 2 === 0;
        const block = patch(x, y, 3, 61);
        const tone =
          block > 0.62
            ? lighter(p.fill, 0.08)
            : block < 0.36
              ? mix(p.fill, "#9a6a4a", 0.18)
              : p.fill;
        g.rect(px, py, K, K).fill(plate ? tone : darker(tone, 0.05));
        g.rect(px, py, K, 1.5).fill({ color: darker(p.fill, 0.3), alpha: 0.8 });
        g.rect(px, py, 1.5, K).fill({ color: darker(p.fill, 0.3), alpha: 0.8 });
        g.rect(px + 1.5, py + 1.5, K - 3, 1.5).fill({ color: lighter(p.fill, 0.25), alpha: 0.6 });
        for (const [rx, ry] of [
          [5, 5],
          [K - 5, 5],
          [5, K - 5],
          [K - 5, K - 5],
        ] as const)
          g.circle(px + rx, py + ry, 1.6).fill(lighter(p.fill, 0.3));
        for (const [on, yy] of [
          [this.at(x, y + 1) !== A.DECK, py + K - 6],
          [this.at(x, y - 1) !== A.DECK, py],
        ] as const)
          if (on)
            for (let k = 0; k < 4; k++)
              g.poly([
                px + k * 10,
                yy + 6,
                px + k * 10 + 5,
                yy,
                px + k * 10 + 10,
                yy,
                px + k * 10 + 5,
                yy + 6,
              ]).fill(k % 2 ? "#2b2a30" : p.accent);
        if (p.pattern === "stripes" && x % 3 === 0 && y % 3 === 0 && hash(x, y, 9) > 0.6)
          g.circle(px + K / 2, py + K / 2, 9).stroke({ color: p.accent, width: 2.5, alpha: 0.7 });
        else if (h(12) > 0.9) {
          // a grate
          g.rect(px + 9, py + 11, 22, 18).fill(darker(p.fill, 0.45));
          for (let k = 0; k < 4; k++)
            g.rect(px + 11, py + 13 + k * 4, 18, 2).fill(darker(p.fill, 0.2));
        }
        break;
      }
      case A.ROOF: {
        // rows of roof tiles, lit on top, and now and then a chimney or a skylight
        for (let k = 0; k < 5; k++)
          g.rect(px, py + k * 8, K, 7).fill(k % 2 ? p.fill : lighter(p.fill, 0.08));
        for (let k = 0; k < 5; k++)
          g.rect(px, py + k * 8 + 7, K, 1).fill({ color: p.front, alpha: 0.8 });
        if (this.at(x, y - 1) !== A.ROOF) g.rect(px, py, K, 3).fill(p.accent);
        if (this.at(x + 1, y) !== A.ROOF)
          g.rect(px + K - 4, py, 4, K).fill({ color: p.front, alpha: 0.7 });
        if (h(1) > 0.82) {
          g.rect(px + 16, py + 14, 12, 14).fill({ color: "#1a1030", alpha: 0.25 });
          g.rect(px + 12, py + 10, 12, 14).fill("#6a5a58");
          g.rect(px + 12, py + 10, 12, 3).fill("#8a7a76");
          g.rect(px + 15, py + 13, 6, 5).fill("#2b2226");
        } else if (h(2) > 0.85) {
          g.rect(px + 8, py + 12, 16, 12).fill("#9ad2ee");
          g.rect(px + 8, py + 12, 16, 3).fill("#dff4ff");
        }
        break;
      }
      case A.GIRDER:
        g.rect(px, py, K, K).fill({ color: darker(p.front, 0.2), alpha: 0.9 });
        g.rect(px + 2, py + 2, K - 4, K - 4).stroke({ color: p.fill, width: 4 });
        g.moveTo(px + 4, py + 4)
          .lineTo(px + K - 4, py + K - 4)
          .stroke({ color: p.fill, width: 3 });
        g.moveTo(px + K - 4, py + 4)
          .lineTo(px + 4, py + K - 4)
          .stroke({ color: p.edge, width: 3 });
        g.rect(px + 2, py + 2, K - 4, 2).fill(p.accent);
        break;
      case A.CLOUD:
        // a few big puffs, not one on every tile, so the floor reads as soft masses
        if ((x + y) % 2 === 0 || edge) {
          const cx = px + r(0);
          const cy = py + r(3);
          const rr = 12 + h(6) * 8;
          g.circle(cx + 3, cy + 5, rr).fill({ color: p.front, alpha: 0.3 });
          g.circle(cx, cy, rr).fill(p.accent);
          g.circle(cx - rr * 0.3, cy - rr * 0.35, rr * 0.4).fill({ color: "#ffffff", alpha: 0.5 });
        }
        break;
      default:
        break;
    }
  }

  /** A built tile in a soft style: its texture, and only the shade a real one would show. */
  private drawBuiltSoft(g: Graphics, x: number, y: number): void {
    const c = this.at(x, y);
    const p = this.pal(c);
    const px = x * K;
    const py = y * K;
    if (c === A.DOCK) g.rect(px + 3, py + 5, K, K).fill({ color: "#05080a", alpha: 0.3 });
    g.rect(px, py, K, K).fill(this.fillOf(c, p.fill));
    const n = (dx: number, dy: number) => this.at(x + dx, y + dy) === c;
    if (c === A.ROAD) {
      // verges: the road's edge darkens where it meets the ground
      if (!n(-1, 0)) g.rect(px, py, 3, K).fill({ color: p.edge, alpha: 0.6 });
      if (!n(1, 0)) g.rect(px + K - 3, py, 3, K).fill({ color: p.edge, alpha: 0.6 });
      if (!n(0, -1)) g.rect(px, py, K, 3).fill({ color: p.edge, alpha: 0.6 });
      if (!n(0, 1)) g.rect(px, py + K - 3, K, 3).fill({ color: p.edge, alpha: 0.6 });
    } else if (c === A.ROOF) {
      // a row of gabled houses: lit and shaded roof halves, a ridge, now and then a chimney
      g.rect(px, py, K, K / 2).fill({ color: "#ffffff", alpha: 0.1 });
      g.rect(px, py + K / 2, K, K / 2).fill({ color: "#000000", alpha: 0.2 });
      g.rect(px, py + K / 2 - 1, K, 2).fill({ color: "#000000", alpha: 0.35 });
      if (hash(x, y, 41) > 0.55)
        g.rect(px + K - 1.5, py + 2, 1.5, K - 4).fill({ color: "#000000", alpha: 0.35 });
      if (hash(x, y, 42) > 0.7) {
        g.rect(px + 9, py + 8, 6, 5).fill({ color: "#000000", alpha: 0.35 });
        g.rect(px + 7, py + 6, 6, 5).fill(darker(p.front, 0.3));
      }
      if (!n(0, 1)) g.rect(px, py + K - 3, K, 3).fill({ color: "#000000", alpha: 0.3 });
    } else if (c === A.DECK || c === A.DOCK) {
      // a lit top edge and a shaded right and bottom edge where the kind ends
      if (!n(0, -1)) g.rect(px, py, K, 2).fill({ color: "#ffffff", alpha: 0.18 });
      if (!n(1, 0)) g.rect(px + K - 3, py, 3, K).fill({ color: "#000000", alpha: 0.3 });
      if (!n(0, 1)) g.rect(px, py + K - 3, K, 3).fill({ color: "#000000", alpha: 0.3 });
    } else if (c === A.FIELD) {
      if (!n(0, -1) || !n(-1, 0)) g.rect(px, py, K, 1.5).fill({ color: "#000000", alpha: 0.12 });
    }
  }

  // ---- water shimmer -----------------------------------------------------------------------

  private drawShimmer(camX: number, camY: number, t: number, viewW: number, viewH: number): void {
    const s = this.shimmer;
    s.clear();
    const x0 = Math.max(0, Math.floor(camX) - 1);
    const y0 = Math.max(0, Math.floor(camY) - 1);
    const x1 = Math.min(this.width, Math.ceil(camX + viewW) + 1);
    const y1 = Math.min(this.height, Math.ceil(camY + viewH) + 1);
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const c = this.at(x, y);
        if (!isWater(c)) continue;
        const ph = hash(x, y, 77);
        const k = (t * 0.6 + ph) % 1;
        if (ph > 0.55) {
          const p = this.pal(c);
          const wx = x * K + ph * K * 0.6;
          const wy = y * K + K * (1 - k);
          const w = 10 + ph * 10;
          s.moveTo(wx, wy)
            .quadraticCurveTo(wx + w / 2, wy - 3, wx + w, wy)
            .stroke({
              color: c === A.POND ? p.accent : "#ffffff",
              width: 2,
              alpha: (this.soft ? 0.14 : 0.35) * Math.sin(Math.PI * k),
            });
        }
        if (c === A.RIVER && ph < 0.4) {
          const fy = y * K + ((t * 30 + ph * K) % K);
          s.rect(x * K + ph * 24, fy, 8, 2).fill({ color: "#ffffff", alpha: 0.4 });
        }
      }
  }
}
