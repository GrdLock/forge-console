/**
 * A small helper for writing a stage: the terrain grid, and a timeline in seconds that turns
 * into the rows the shooter's data uses (a wave starts when the top of the view reaches its row;
 * rows count from the stage's top, so later means a smaller row). The output is the plain stage
 * format the AI writes too.
 */
import { Grid } from "./terrain.ts";

type Obj = Record<string, unknown>;

export class Plan {
  readonly id: string;
  readonly grid: Grid;
  readonly height: number;
  readonly width: number;
  readonly base: number;
  readonly speeds: { row: number; tps: number }[] = [];
  readonly waves: Obj[] = [];
  readonly parts: Obj[] = [];
  readonly movers: Obj[] = [];
  readonly hazards: Obj[] = [];
  readonly checkpoints: number[] = [];
  readonly forks: Obj[] = [];
  readonly setpieces: Obj[] = [];
  readonly legend: Record<string, Obj> = {};

  constructor(id: string, width: number, height: number, fill: string, base = 1.25) {
    this.id = id;
    this.width = width;
    this.height = height;
    this.base = base;
    this.grid = new Grid(width, height, fill);
  }

  /** The top row of the view at the start. */
  get bottom(): number {
    return this.height - 18;
  }

  /** The speed where the view's top is: the last speed key the view rose past. */
  private speedAt(top: number): number {
    let best = Infinity;
    let v = this.base;
    for (const s of this.speeds)
      if (s.row >= top && s.row < best) {
        best = s.row;
        v = s.tps;
      }
    return v;
  }

  /** The row the view's top reaches `t` seconds after the start. */
  row(t: number): number {
    let top = this.bottom;
    const dt = 1 / 60;
    for (let s = 0; s < t; s += dt) top = Math.max(0, top - this.speedAt(top) * dt);
    return Math.max(0, Math.round(top));
  }

  /** Seconds the scroll takes to the top. */
  scrollSeconds(): number {
    let top = this.bottom;
    let t = 0;
    while (top > 0) {
      top -= this.speedAt(top) / 60;
      t += 1 / 60;
    }
    return t;
  }

  /** From the row the view's top is at `t`, the scroll runs at `tps`. */
  speed(t: number, tps: number): this {
    this.speeds.push({ row: this.row(t), tps });
    return this;
  }

  /** A wave at second `t`. */
  wave(t: number, w: Obj): this {
    this.waves.push({ row: this.row(t), ...w });
    return this;
  }
  /** A wave a while after another has gone. */
  after(id: string, wait: number, w: Obj): this {
    this.waves.push({ after: id, wait, ...w });
    return this;
  }
  /** A ground thing at a world tile. */
  part(enemy: string, x: number, y: number, extra: Obj = {}): this {
    this.parts.push({ enemy, x, y, ...extra });
    return this;
  }
  /** A ground thing `dy` rows into the view (0 is the top edge) at second `t`. */
  partAt(t: number, enemy: string, x: number, dy: number, extra: Obj = {}): this {
    return this.part(enemy, x, this.row(t) + dy, extra);
  }
  checkpoint(t: number): this {
    this.checkpoints.push(this.row(t));
    return this;
  }
  setpiece(kind: string, t0: number, t1: number): this {
    this.setpieces.push({ kind, row: this.row(t0), until: this.row(t1) });
    return this;
  }
  hazard(h: Obj): this {
    this.hazards.push(h);
    return this;
  }
  mover(m: Obj): this {
    this.movers.push(m);
    return this;
  }

  /** The stage file. */
  build(spec: Obj): Obj {
    return {
      ...spec,
      rows: this.grid.rows(),
      ...(Object.keys(this.legend).length ? { legend: this.legend } : {}),
      parts: this.parts,
      ...(this.speeds.length ? { speed: this.speeds } : {}),
      movers: this.movers,
      hazards: this.hazards,
      waves: this.waves,
      checkpoints: this.checkpoints,
      forks: this.forks,
      setpieces: this.setpieces,
    };
  }
}
