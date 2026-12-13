/**
 * A spatial hash over the playfield: things are put in the cells their box touches, so a shot
 * or a bullet looks only at what is near it. Rebuilt each step (it is cheap: a few dozen bodies).
 */
const CELL = 2;
const X0 = -6;
const Y0 = -8;
const COLS = 20;
const ROWS = 20;

export class SpaceHash {
  private readonly heads = new Int32Array(COLS * ROWS);
  private next = new Int32Array(256);
  private ids = new Int32Array(256);
  private used = 0;

  clear(): void {
    this.heads.fill(-1);
    this.used = 0;
  }

  /** Puts body `id` (any number) with radius `r` at (x, y). */
  insert(id: number, x: number, y: number, r: number): void {
    const c0 = Math.max(0, Math.floor((x - r - X0) / CELL));
    const c1 = Math.min(COLS - 1, Math.floor((x + r - X0) / CELL));
    const r0 = Math.max(0, Math.floor((y - r - Y0) / CELL));
    const r1 = Math.min(ROWS - 1, Math.floor((y + r - Y0) / CELL));
    for (let rr = r0; rr <= r1; rr++)
      for (let cc = c0; cc <= c1; cc++) {
        if (this.used >= this.ids.length) {
          const grow = (a: Int32Array) => {
            const b = new Int32Array(a.length * 2);
            b.set(a);
            return b;
          };
          this.ids = grow(this.ids);
          this.next = grow(this.next);
        }
        const cell = rr * COLS + cc;
        const k = this.used++;
        this.ids[k] = id;
        this.next[k] = this.heads[cell]!;
        this.heads[cell] = k;
      }
  }

  /** Calls `visit` for each body in the cell of (x, y); a body may come up once per cell it is in. */
  query(x: number, y: number, visit: (id: number) => boolean | void): void {
    const cc = Math.floor((x - X0) / CELL);
    const rr = Math.floor((y - Y0) / CELL);
    if (cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS) return;
    for (let k = this.heads[rr * COLS + cc]!; k !== -1; k = this.next[k]!)
      if (visit(this.ids[k]!) === true) return;
  }
}
