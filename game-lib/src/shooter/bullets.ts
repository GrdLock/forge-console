/**
 * The bullet pools: enemy bullets and the craft's shots, kept in flat typed arrays so hundreds
 * move and collide cheaply. Positions are playfield tiles. A bullet flies straight, curves at
 * its turn rate for its first `TURN_SECONDS` (then straight on, so none circles forever), or
 * blooms (slows to a stop, then re-aims at the craft). Anything that leaves the playfield is
 * dropped; a full pool drops the new bullet and counts it.
 */

/** How far outside the playfield (tiles) a bullet may go before it is dropped. */
const MARGIN = 3;
/** A curving bullet turns for this long, then flies straight on. */
export const TURN_SECONDS = 2.5;

export class BulletPool {
  readonly cap: number;
  n = 0;
  /** Bullets that didn't fit (the pool was full). */
  dropped = 0;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  /** Radians a second. */
  readonly turn: Float32Array;
  readonly size: Float32Array;
  readonly look: Uint8Array;
  readonly age: Float32Array;
  /** 0 straight, 1 bloom (slows over `hold`, then re-aims at `speed`). */
  readonly mode: Uint8Array;
  readonly hold: Float32Array;
  readonly speed: Float32Array;
  /** Grazed already (a graze counts once). */
  readonly grazed: Uint8Array;

  constructor(cap: number) {
    this.cap = cap;
    this.x = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.turn = new Float32Array(cap);
    this.size = new Float32Array(cap);
    this.look = new Uint8Array(cap);
    this.age = new Float32Array(cap);
    this.mode = new Uint8Array(cap);
    this.hold = new Float32Array(cap);
    this.speed = new Float32Array(cap);
    this.grazed = new Uint8Array(cap);
  }

  add(
    x: number,
    y: number,
    angle: number,
    speed: number,
    size: number,
    look: number,
    turn = 0,
    bloom = 0,
  ): boolean {
    if (this.n >= this.cap) {
      this.dropped++;
      return false;
    }
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = Math.cos(angle) * speed;
    this.vy[i] = Math.sin(angle) * speed;
    this.turn[i] = turn;
    this.size[i] = size;
    this.look[i] = look;
    this.age[i] = 0;
    this.mode[i] = bloom > 0 ? 1 : 0;
    this.hold[i] = bloom;
    this.speed[i] = speed;
    this.grazed[i] = 0;
    return true;
  }

  remove(i: number): void {
    const j = --this.n;
    if (i === j) return;
    this.x[i] = this.x[j]!;
    this.y[i] = this.y[j]!;
    this.vx[i] = this.vx[j]!;
    this.vy[i] = this.vy[j]!;
    this.turn[i] = this.turn[j]!;
    this.size[i] = this.size[j]!;
    this.look[i] = this.look[j]!;
    this.age[i] = this.age[j]!;
    this.mode[i] = this.mode[j]!;
    this.hold[i] = this.hold[j]!;
    this.speed[i] = this.speed[j]!;
    this.grazed[i] = this.grazed[j]!;
  }

  clear(): void {
    this.n = 0;
  }

  /** Moves every bullet one step; `pace` slows them all (helper mode). */
  step(dt: number, craftX: number, craftY: number, pace = 1, left = 0, right = 24): void {
    const d = dt * pace;
    for (let i = 0; i < this.n; i++) {
      this.age[i]! += d;
      if (this.mode[i] === 1) {
        const hold = this.hold[i]!;
        if (this.age[i]! < hold) {
          // slowing to a stop
          const k = Math.max(0, 1 - d / Math.max(0.05, hold - this.age[i]! + d));
          this.vx[i]! *= k;
          this.vy[i]! *= k;
        } else {
          const a = Math.atan2(craftY - this.y[i]!, craftX - this.x[i]!);
          this.vx[i] = Math.cos(a) * this.speed[i]!;
          this.vy[i] = Math.sin(a) * this.speed[i]!;
          this.mode[i] = 0;
        }
      } else if (this.turn[i] !== 0 && this.age[i]! - d < TURN_SECONDS) {
        const a = this.turn[i]! * Math.min(d, TURN_SECONDS - (this.age[i]! - d));
        const c = Math.cos(a);
        const s = Math.sin(a);
        const vx = this.vx[i]!;
        this.vx[i] = vx * c - this.vy[i]! * s;
        this.vy[i] = vx * s + this.vy[i]! * c;
      }
      this.x[i]! += this.vx[i]! * d;
      this.y[i]! += this.vy[i]! * d;
      const x = this.x[i]!;
      const y = this.y[i]!;
      if (x < left - MARGIN || x > right + MARGIN || y < -MARGIN - 2 || y > 18 + MARGIN) {
        this.remove(i);
        i--;
      }
    }
  }

  /** Where bullet `i` will be `t` seconds from now if nothing changes (the pilot's look-ahead). */
  future(
    i: number,
    t: number,
    craftX: number,
    craftY: number,
    out: { x: number; y: number },
  ): void {
    let x = this.x[i]!;
    let y = this.y[i]!;
    const vx = this.vx[i]!;
    const vy = this.vy[i]!;
    if (this.mode[i] === 1) {
      const left = Math.max(0, this.hold[i]! - this.age[i]!);
      if (t <= left) {
        // slowing: it covers about half of what it would at its speed now
        const k = left > 0 ? t / left : 1;
        out.x = x + vx * t * (1 - k * 0.5);
        out.y = y + vy * t * (1 - k * 0.5);
        return;
      }
      x += vx * left * 0.5;
      y += vy * left * 0.5;
      const a = Math.atan2(craftY - y, craftX - x);
      out.x = x + Math.cos(a) * this.speed[i]! * (t - left);
      out.y = y + Math.sin(a) * this.speed[i]! * (t - left);
      return;
    }
    const w = this.turn[i]!;
    if (w === 0) {
      out.x = x + vx * t;
      out.y = y + vy * t;
      return;
    }
    // a curving bullet: the arc of a circle while it still turns, then a straight line
    const tt = Math.min(t, Math.max(0, TURN_SECONDS - this.age[i]!));
    const c = Math.cos(w * tt);
    const s = Math.sin(w * tt);
    out.x = x + (vx * s - vy * (1 - c)) / w + (vx * c - vy * s) * (t - tt);
    out.y = y + (vy * s + vx * (1 - c)) / w + (vx * s + vy * c) * (t - tt);
  }
}

/** The craft's shots: fast, some go through what they hit, some home in. */
export class ShotPool {
  readonly cap: number;
  n = 0;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly damage: Float32Array;
  /** 0 the weapon's shot, 1 a wingmate's. */
  readonly kind: Uint8Array;
  readonly pierce: Uint8Array;
  /** Radians a second it may turn towards a target (bees). */
  readonly home: Float32Array;
  /** The last enemy a piercing shot hit (so it hits each once). */
  readonly last: Int32Array;

  constructor(cap: number) {
    this.cap = cap;
    this.x = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.damage = new Float32Array(cap);
    this.kind = new Uint8Array(cap);
    this.pierce = new Uint8Array(cap);
    this.home = new Float32Array(cap);
    this.last = new Int32Array(cap);
  }

  add(
    x: number,
    y: number,
    angle: number,
    speed: number,
    damage: number,
    kind: number,
    pierce: boolean,
    home: number,
  ): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = Math.cos(angle) * speed;
    this.vy[i] = Math.sin(angle) * speed;
    this.damage[i] = damage;
    this.kind[i] = kind;
    this.pierce[i] = pierce ? 1 : 0;
    this.home[i] = home;
    this.last[i] = -1;
  }

  remove(i: number): void {
    const j = --this.n;
    if (i === j) return;
    this.x[i] = this.x[j]!;
    this.y[i] = this.y[j]!;
    this.vx[i] = this.vx[j]!;
    this.vy[i] = this.vy[j]!;
    this.damage[i] = this.damage[j]!;
    this.kind[i] = this.kind[j]!;
    this.pierce[i] = this.pierce[j]!;
    this.home[i] = this.home[j]!;
    this.last[i] = this.last[j]!;
  }

  clear(): void {
    this.n = 0;
  }
}
