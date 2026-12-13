/**
 * Bullet patterns: named data on top of the library's kinds (aimed, ring, spiral, wall, wave,
 * rain, bloom, lance, burst). An emitter fires a pattern's volleys on its timetable, and every
 * volley is telegraphed: a glint at the muzzle 0.3 s before it fires, so nothing comes out of
 * nowhere. Everything is seeded, so a run replays exactly.
 */
import type { Random } from "../core/random.ts";
import type { BulletPool } from "./bullets.ts";
import type { PatternSpec } from "./data.ts";

const DEG = Math.PI / 180;
const DOWN = Math.PI / 2;
/** Seconds of warning before each volley. */
export const TELEGRAPH = 0.3;
/** A lance: seconds of warning line, then seconds of beam. */
export const LANCE_WARN = 0.8;
export const LANCE_LIVE = 0.45;

export interface Emitter {
  readonly pattern: string;
  /** Seconds to the next volley. */
  next: number;
  /** Volleys left (Infinity: while the shooter lives). */
  left: number;
  /** A turning pattern's angle so far (radians). */
  angle: number;
  /** The glint for the coming volley has been shown. */
  tele: boolean;
}

export interface FireHost {
  readonly bullets: BulletPool;
  readonly rng: Random;
  readonly craftX: number;
  readonly craftY: number;
  lookIndex(look: string): number;
  glint(x: number, y: number): void;
  lance(x: number, y: number, angle: number, spec: PatternSpec): void;
}

export function newEmitter(pattern: string, spec: PatternSpec, delay = 0): Emitter {
  return {
    pattern,
    next: spec.delay + delay,
    left: spec.volleys === 0 ? Infinity : spec.volleys,
    angle: 0,
    tele: false,
  };
}

/** One step of an emitter at (x, y); fires when its time comes. Returns bullets fired. */
export function stepEmitter(
  em: Emitter,
  spec: PatternSpec,
  dt: number,
  x: number,
  y: number,
  host: FireHost,
): number {
  if (em.left <= 0) return 0;
  em.next -= dt;
  if (!em.tele && em.next <= TELEGRAPH) {
    em.tele = true;
    // a spiral's stream is one long telegraphed burst: only its first volley glints
    if (spec.kind !== "spiral" || em.angle === 0) host.glint(x, y);
  }
  if (em.next > 0) return 0;
  em.next += spec.rate;
  em.left--;
  em.tele = spec.kind === "spiral" && em.angle !== 0;
  return volley(spec, em, x, y, host);
}

/** Fires one volley of a pattern from (x, y). Returns bullets fired. */
export function volley(
  spec: PatternSpec,
  em: Emitter,
  x: number,
  y: number,
  host: FireHost,
): number {
  const b = host.bullets;
  const look = host.lookIndex(spec.look);
  const aimAt = Math.atan2(host.craftY - y, host.craftX - x);
  const turn = spec.turn * DEG;
  let fired = 0;
  const add = (ax: number, ay: number, a: number, speed = spec.speed, bloom = 0) => {
    if (
      b.add(
        ax,
        ay,
        a,
        speed,
        spec.size,
        look,
        spec.kind === "spiral" || spec.kind === "ring" ? 0 : turn,
        bloom,
      )
    )
      fired++;
  };
  const spread = spec.spread * DEG;
  switch (spec.kind) {
    case "aimed": {
      const base = spec.aim === false ? DOWN : aimAt;
      for (let i = 0; i < spec.count; i++) {
        const k = spec.count === 1 ? 0 : i / (spec.count - 1) - 0.5;
        add(x, y, base + k * spread);
      }
      break;
    }
    case "burst": {
      const base = spec.aim === false ? DOWN : aimAt;
      for (let i = 0; i < spec.count; i++)
        add(
          x,
          y,
          base + (host.rng.next() - 0.5) * spread,
          spec.speed * (0.8 + host.rng.next() * 0.4),
        );
      break;
    }
    case "ring": {
      const base = (spec.aim ? aimAt : DOWN) + em.angle;
      for (let i = 0; i < spec.count; i++) add(x, y, base + (2 * Math.PI * i) / spec.count);
      em.angle += turn * spec.rate;
      break;
    }
    case "spiral": {
      for (let i = 0; i < spec.count; i++)
        add(x, y, DOWN + em.angle + (2 * Math.PI * i) / spec.count);
      em.angle += turn * spec.rate || 0.25;
      break;
    }
    case "wall": {
      // a row across the playfield with a gap `spread` tiles wide at the craft (or the middle)
      const gap = Math.max(1.6, spec.spread);
      const centre =
        spec.aim === false ? 12 : Math.max(gap / 2 + 0.5, Math.min(23.5 - gap / 2, host.craftX));
      const n = Math.max(2, spec.count);
      for (let i = 0; i < n; i++) {
        const bx = 0.5 + (23 * i) / (n - 1);
        if (Math.abs(bx - centre) < gap / 2) continue;
        add(bx, y, DOWN);
      }
      break;
    }
    case "wave": {
      // a stream that swings from side to side
      const base = spec.aim ? aimAt : DOWN;
      for (let i = 0; i < spec.count; i++)
        add(x, y, base + Math.sin(em.angle + i * 0.4) * (spread / 2 || 0.5));
      em.angle += 0.55;
      break;
    }
    case "rain": {
      for (let i = 0; i < spec.count; i++)
        add(
          0.8 + host.rng.next() * 22.4,
          -0.6 - host.rng.next() * 1.5,
          DOWN + (host.rng.next() - 0.5) * spread,
        );
      break;
    }
    case "bloom": {
      for (let i = 0; i < spec.count; i++)
        add(x, y, em.angle + (2 * Math.PI * i) / spec.count, spec.speed, spec.slow);
      em.angle += 0.3;
      break;
    }
    case "lance": {
      const base = spec.aim === false ? DOWN : aimAt;
      for (let i = 0; i < spec.count; i++) {
        const k = spec.count === 1 ? 0 : i / (spec.count - 1) - 0.5;
        host.lance(x, y, base + k * spread, spec);
      }
      fired = spec.count;
      break;
    }
  }
  return fired;
}
