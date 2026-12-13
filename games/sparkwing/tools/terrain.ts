/**
 * A small painter for Sparkwing's stage terrain: a grid of aerial tile characters (see the
 * shooter's tiles in game-lib/src/shooter/tiles.ts), painted with seeded noise and shapes, then
 * written out as the stage's `rows` (the top row is the end of the stage). Builders only; the
 * stage files stay plain rows the AI could write by hand.
 */

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function hash(x: number, y: number, n: number): number {
  let h = (x * 374761393 + y * 668265263 + n * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise, 0 to 1. */
export function noise(x: number, y: number, size: number, n = 0): number {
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
/** Two octaves of noise. */
export const fbm = (x: number, y: number, size: number, n = 0): number =>
  noise(x, y, size, n) * 0.65 + noise(x, y, size / 2.5, n + 7) * 0.35;

export class Grid {
  readonly cells: string[][];
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number, fill = "~") {
    this.width = width;
    this.height = height;
    this.cells = Array.from({ length: height }, () => Array.from({ length: width }, () => fill));
  }
  get(x: number, y: number): string {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return "";
    return this.cells[y]![x]!;
  }
  set(x: number, y: number, c: string): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    this.cells[y]![x] = c;
  }
  /** Paints every cell where `test` holds, in rows y0..y1 (inclusive). */
  where(
    y0: number,
    y1: number,
    test: (x: number, y: number) => boolean,
    c: string | ((x: number, y: number) => string),
  ): this {
    for (let y = Math.max(0, y0); y <= Math.min(this.height - 1, y1); y++)
      for (let x = 0; x < this.width; x++)
        if (test(x, y)) this.set(x, y, typeof c === "string" ? c : c(x, y));
    return this;
  }
  rect(x: number, y: number, w: number, h: number, c: string): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
    return this;
  }
  /** A soft-edged blob (an island, a lake, a snowfield). */
  blob(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    c: string,
    seed: number,
    rough = 0.35,
    only?: string,
  ): this {
    for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y++)
      for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        const edge = 1 + (noise(x, y, 3, seed) - 0.5) * rough * 2;
        if (d <= edge && (!only || only.includes(this.get(x, y)))) this.set(x, y, c);
      }
    return this;
  }
  /** A ring of `c` round every cell of `inner` that touches one of `outer` (a beach round land). */
  ring(inner: string, outer: string, c: string, y0 = 0, y1 = this.height - 1): this {
    const marks: [number, number][] = [];
    for (let y = y0; y <= y1; y++)
      for (let x = 0; x < this.width; x++) {
        if (!outer.includes(this.get(x, y))) continue;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const)
          if (this.get(x + dx, y + dy) && inner.includes(this.get(x + dx, y + dy))) {
            marks.push([x, y]);
            break;
          }
      }
    for (const [x, y] of marks) this.set(x, y, c);
    return this;
  }
  /** A winding band from row y0 up to row y1 (a river, a road, a canyon floor). */
  path(
    y0: number,
    y1: number,
    x0: number,
    width: number,
    c: string,
    seed: number,
    swing = 4,
    only?: string,
  ): this {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
      const cx = x0 + (noise(0, y, 9, seed) - 0.5) * swing * 2;
      for (let x = Math.round(cx - width / 2); x < Math.round(cx + width / 2); x++)
        if (!only || only.includes(this.get(x, y))) this.set(x, y, c);
    }
    return this;
  }
  /** The rows, top first. */
  rows(): string[] {
    return this.cells.map((r) => r.join(""));
  }
}
