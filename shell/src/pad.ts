/**
 * The paper of the drawing screen: numbered pixels, a round pen, a fill that a small gap in a
 * line doesn't spoil, and undo. No DOM, so the launcher draws it and the tests run it.
 */
import {
  DRAWING_COLOURS,
  DRAWING_SIDE as N,
  type Drawing,
  packDrawing,
  unpackDrawing,
} from "@forge/game-lib/drawing";

export const PALETTE = [
  "#222222",
  "#ffffff",
  "#8a8f98",
  "#e23b3b",
  "#f28c28",
  "#f7d038",
  "#37a84a",
  "#2fb8c6",
  "#3b6fe2",
  "#8a4fd0",
  "#f08bb4",
  "#8a5a33",
] as const;
const MAX_UNDO = 30;
/** Gaps in a line up to twice these don't let the colour out. */
const GAPS = [0, 4, 10];

export class Pad {
  readonly pixels: Uint8Array;
  readonly colours: string[];
  mirror = false;
  private readonly past: Uint8Array[] = [];

  constructor(from?: Drawing) {
    this.pixels = (from && unpackDrawing(from)) ?? new Uint8Array(N * N);
    this.colours = from ? [...from.colours] : [...PALETTE];
  }

  /** The number of a colour, added when it is new; the last place is used again when it is full. */
  colour(hex: string): number {
    const had = this.colours.indexOf(hex);
    if (had >= 0) return had + 1;
    if (this.colours.length < DRAWING_COLOURS) return this.colours.push(hex);
    const used = new Set(this.pixels);
    const free = this.colours.findIndex((_, i) => !used.has(i + 1));
    if (free < 0) return 1;
    this.colours[free] = hex;
    return free + 1;
  }

  /** Marks where undo goes back to; call it as a stroke or a fill begins. */
  mark(): void {
    this.past.push(this.pixels.slice());
    if (this.past.length > MAX_UNDO) this.past.shift();
  }
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  undo(): void {
    const was = this.past.pop();
    if (was) this.pixels.set(was);
  }
  clear(): void {
    this.mark();
    this.pixels.fill(0);
  }

  /** A stroke's piece from one place to the next; 0 rubs out. */
  stroke(x0: number, y0: number, x1: number, y1: number, r: number, c: number): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let t = 0; t <= n; t++) {
      const [x, y] = [x0 + ((x1 - x0) * t) / n, y0 + ((y1 - y0) * t) / n];
      this.dot(x, y, r, c);
      if (this.mirror) this.dot(N - x, y, r, c);
    }
  }
  private dot(x: number, y: number, r: number, c: number): void {
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(N - 1, y + r); j++)
      for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(N - 1, x + r); i++)
        if ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2 <= r * r) this.pixels[j * N + i] = c;
  }

  /**
   * Colours in the place at x, y. False when it is open to the edge of the page: the page behind
   * a hero is never coloured.
   */
  fill(x: number, y: number, c: number): boolean {
    const places = [this.place(x, y), ...(this.mirror ? [this.place(N - 1 - x, y)] : [])];
    const found = places.filter((p) => p !== undefined);
    if (!found.length) return false;
    this.mark();
    for (const p of found) for (const i of p) this.pixels[i] = c;
    return true;
  }
  private place(x: number, y: number): number[] | undefined {
    const start = Math.floor(y) * N + Math.floor(x);
    const was = this.pixels[start];
    if (was === undefined || x < 0 || x >= N) return undefined;
    if (was) return this.flood(start, (i) => this.pixels[i] === was).found;
    for (const gap of GAPS) {
      const near = gap ? this.nearInk(gap) : undefined;
      if (near?.[start]) continue;
      const { found, edge } = this.flood(start, (i) => this.pixels[i] === 0 && !near?.[i]);
      if (edge) continue;
      if (!gap) return found;
      // back out to the lines it was kept away from
      const all = new Set(found);
      for (const i of found)
        for (let j = -gap; j <= gap; j++)
          for (let k = -gap; k <= gap; k++)
            if (this.pixels[i + j * N + k] === 0) all.add(i + j * N + k);
      return [...all];
    }
    return undefined;
  }
  private flood(start: number, open: (i: number) => boolean): { found: number[]; edge: boolean } {
    const seen = new Uint8Array(N * N);
    const found: number[] = [];
    let edge = false;
    const todo = [start];
    seen[start] = 1;
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      found.push(i);
      const x = i % N;
      if (x === 0 || x === N - 1 || i < N || i >= N * (N - 1)) edge = true;
      for (const k of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N])
        if (k >= 0 && k < N * N && !seen[k] && open(k)) {
          seen[k] = 1;
          todo.push(k);
        }
    }
    return { found, edge };
  }
  private nearInk(r: number): Uint8Array {
    const out = new Uint8Array(N * N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        if (!this.pixels[y * N + x]) continue;
        // only the rim of a drawn place matters
        if (x && x < N - 1 && y && y < N - 1) {
          const i = y * N + x;
          if (
            this.pixels[i - 1] &&
            this.pixels[i + 1] &&
            this.pixels[i - N] &&
            this.pixels[i + N]
          ) {
            out[i] = 1;
            continue;
          }
        }
        for (let j = Math.max(0, y - r); j <= Math.min(N - 1, y + r); j++)
          out.fill(1, j * N + Math.max(0, x - r), j * N + Math.min(N - 1, x + r) + 1);
      }
    return out;
  }

  drawing(): Drawing {
    return packDrawing(this.pixels, this.colours);
  }
}
