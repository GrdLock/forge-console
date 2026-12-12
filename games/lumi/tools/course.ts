/**
 * A small builder for Lumi's levels: a grid of level characters with a cursor that walks to the
 * right along the ground, helpers for ground, slopes, pits, pools and the level's parts, and
 * named sections. A level is written out as `layout.pieces`, one piece per section, so the JSON
 * reads as the list of ideas the level is made of.
 *
 * Characters: # ground, = thin platform, ~ ice, ^ spikes, w water, c crumbling floor, o cloud,
 * f secret wall, / \ slopes, [ ] ( ) { } switch blocks (solid, see-through), P start, G goal,
 * * dewdrop, L lantern, K flag, S spring, H heart, 1-9 signs, e h b t r s enemies, other
 * letters scenery.
 */

export interface Piece {
  name: string;
  x: number;
  y: number;
  rows: string[];
}

type Json = Record<string, unknown>;

export class Course {
  /** The cursor: the next column, and the top row of the ground there. */
  x = 0;
  gy: number;
  readonly H: number;
  private readonly g: string[][];
  private readonly sections: { name: string; x0: number; x1: number }[] = [];
  private open: { name: string; x0: number } | null = null;
  readonly parts: Record<string, Json[]> = {};

  constructor(height: number, groundTop: number, maxWidth = 600) {
    this.H = height;
    this.gy = groundTop;
    this.g = Array.from({ length: height }, () => Array<string>(maxWidth).fill(" "));
  }

  // ---- drawing (absolute) -------------------------------------------------------------------
  at(x: number, y: number): string {
    return this.g[y]?.[x] ?? " ";
  }
  set(x: number, y: number, c: string): void {
    if (y < 0 || y >= this.H || x < 0 || x >= this.g[0]!.length)
      throw new Error(`(${x}, ${y}) is outside the level`);
    this.g[y]![x] = c;
  }
  /** A row of characters; spaces leave what is there. */
  text(x: number, y: number, s: string): void {
    for (let i = 0; i < s.length; i++) if (s[i] !== " ") this.set(x + i, y, s[i]!);
  }
  /** Lines of text from (x, y) downwards. */
  block(x: number, y: number, lines: string[]): void {
    lines.forEach((l, i) => this.text(x, y + i, l));
  }
  fill(x: number, y: number, w: number, h: number, c: string): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  /** Empties a rectangle (caves, shafts, tunnels). */
  carve(x: number, y: number, w: number, h: number): void {
    this.fill(x, y, w, h, " ");
  }
  /** Solid rock from row `top` to the bottom, `w` columns from `x`. */
  rock(x: number, w: number, top: number): void {
    for (let i = 0; i < w; i++) this.column(x + i, top);
  }
  /** Moves the cursor on `n` columns without drawing (after drawing a stretch by hand). */
  skip(n: number, groundTop = this.gy): this {
    this.x += n;
    this.gy = groundTop;
    return this;
  }
  /** Ground in a column from `top` to the bottom; `surface` is the top tile. */
  column(x: number, top: number, surface = "#"): void {
    for (let y = top; y < this.H; y++) this.set(x, y, y === top ? surface : "#");
  }
  part(kind: string, value: Json): void {
    (this.parts[kind] ??= []).push(value);
  }

  // ---- sections ---------------------------------------------------------------------------
  begin(name: string): this {
    if (this.open) this.end();
    this.open = { name, x0: this.x };
    return this;
  }
  end(): this {
    if (this.open && this.x > this.open.x0) this.sections.push({ ...this.open, x1: this.x });
    this.open = null;
    return this;
  }

  // ---- walking along the ground (relative to the cursor) ------------------------------------
  /**
   * Text `h` rows above the ground (h = 1 stands on it), `dx` columns from the start of the
   * section. The ground is the highest ground tile in that column (not planks or clouds).
   */
  above(dx: number, h: number, s: string): this {
    const x = (this.open?.x0 ?? 0) + dx;
    this.text(x, this.groundAt(x) - h, s);
    return this;
  }
  /** The top row of the ground in a column (not planks or clouds); the cursor's if none. */
  groundAt(x: number): number {
    let top = 0;
    while (top < this.H && !"#~/\\wcf".includes(this.at(x, top))) top++;
    return top < this.H ? top : this.gy;
  }
  /** Flat ground for `n` columns. */
  flat(n: number, surface = "#"): this {
    for (let i = 0; i < n; i++) this.column(this.x + i, this.gy, surface);
    this.x += n;
    return this;
  }
  /** A pit `n` wide. */
  gap(n: number): this {
    this.x += n;
    return this;
  }
  /** A 45 degree ramp up `n` rows (and `n` columns). */
  slopeUp(n: number, under = "#"): this {
    for (let k = 0; k < n; k++) {
      this.set(this.x + k, this.gy - 1 - k, "/");
      for (let y = this.gy - k; y < this.H; y++) this.set(this.x + k, y, under);
    }
    this.x += n;
    this.gy -= n;
    return this;
  }
  /** A 45 degree ramp down `n` rows. */
  slopeDown(n: number, under = "#"): this {
    for (let k = 0; k < n; k++) {
      this.set(this.x + k, this.gy + k, "\\");
      for (let y = this.gy + k + 1; y < this.H; y++) this.set(this.x + k, y, under);
    }
    this.x += n;
    this.gy += n;
    return this;
  }
  /** Steps of one row each, `w` columns wide: up when `dy` < 0. */
  stairs(dy: number, w = 2): this {
    const n = Math.abs(dy);
    for (let k = 0; k < n; k++) {
      this.gy += Math.sign(dy);
      this.flat(w);
    }
    return this;
  }
  /** Moves the ground line up or down with a sheer wall or drop. */
  cliff(dy: number): this {
    this.gy += dy;
    return this;
  }
  /** A pool sunk into the ground: water `depth` rows deep with ground under it and on both sides. */
  pool(n: number, depth: number): this {
    for (let i = 0; i < n; i++) {
      for (let y = this.gy; y < this.gy + depth; y++) this.set(this.x + i, y, "w");
      for (let y = this.gy + depth; y < this.H; y++) this.set(this.x + i, y, "#");
    }
    this.x += n;
    return this;
  }
  /**
   * Something the level has (a mover, a switch, a hazard...) `h` rows above the ground, `dx`
   * columns from the start of the section (like `above`). Absolute places go through `part`.
   */
  add(kind: string, dx: number, h: number, value: Json = {}): this {
    const x = (this.open?.x0 ?? 0) + dx;
    this.part(kind, { x, y: this.groundAt(x) - h, ...value });
    return this;
  }
  /** The column `dx` from the start of the open section. */
  col(dx: number): number {
    return (this.open?.x0 ?? 0) + dx;
  }

  // ---- out ----------------------------------------------------------------------------------
  /** The level as pieces: one per section, from its highest drawn row to the bottom. */
  layout(): { width: number; height: number; pieces: Piece[] } {
    this.end();
    const width = this.x;
    const pieces: Piece[] = [];
    let covered = 0;
    for (const s of this.sections) {
      if (s.x0 !== covered) throw new Error(`columns ${covered} to ${s.x0} have no section`);
      covered = s.x1;
      let top = 0;
      while (top < this.H && this.g[top]!.slice(s.x0, s.x1).every((c) => c === " ")) top++;
      if (top === this.H) continue;
      const rows = [];
      for (let y = top; y < this.H; y++) {
        const r = this.g[y]!.slice(s.x0, s.x1).join("").replace(/ +$/, "");
        rows.push(r || " ");
      }
      pieces.push({ name: s.name, x: s.x0, y: top, rows });
    }
    if (covered !== width) throw new Error(`columns ${covered} to ${width} have no section`);
    return { width, height: this.H, pieces };
  }

  /** The finished grid's rows, for checks while building. */
  rows(): string[] {
    return this.g.map((r) => r.slice(0, this.x).join(""));
  }

  /** Scenery on open ground, from a seeded random number, kept away from things that matter. */
  scatter(seed: number, ground: string[], sky: string[], chance = 0.14): void {
    let s = seed >>> 0 || 1;
    const rand = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const busy = (x: number, y: number) => {
      for (let dx = -1; dx <= 1; dx++) {
        const c = this.at(x + dx, y);
        if (c !== " ") return true;
      }
      return false;
    };
    for (let x = 2; x < this.x - 2; x++)
      for (let y = 1; y < this.H; y++) {
        const c = this.at(x, y);
        if ((c === "#" || c === "~") && this.at(x, y - 1) === " " && this.at(x, y - 2) === " ") {
          if (ground.length && !busy(x, y - 1) && rand() < chance)
            this.set(x, y - 1, ground[Math.floor(rand() * ground.length)]!);
          break;
        }
      }
    if (sky.length)
      for (let x = 3; x < this.x - 3; x += 6 + Math.floor(rand() * 9)) {
        const y = 1 + Math.floor(rand() * Math.max(1, this.H * 0.3));
        if (this.at(x, y) === " " && this.at(x, y + 1) === " ")
          this.set(x, y, sky[Math.floor(rand() * sky.length)]!);
      }
  }
}
