/**
 * Hazards on a stretch of a stage, each on a timetable and each telegraphed:
 * - `vent`: a steam column that hisses and rings before it blows;
 * - `beam`: a searchlight that sweeps; dim while cool, hot for `on` seconds a cycle (a roll passes);
 * - `fall`: icicles or rocks dropping down lanes, each lane lit by its shadow first;
 * - `lightning`: a strike line that glows for a second, then strikes;
 * - `whirl`: a spot that pulls the craft gently (it never hurts);
 * - `fog`: mist that hides ground things until they are close (they still glint).
 * Every timetable is a pure function of time, so the pilot can read the future exactly.
 * The looks are the library's names: vent, steam, searchtower, searchbeam, icicle,
 * icicle-shadow, strike-line, bolt-zap, whirl, fog.
 */
import type { HazardKind, HazardSpec } from "./data.ts";
import type { Terrain } from "./terrain.ts";

export const HAZARD_LOOKS: Readonly<Record<HazardKind, readonly string[]>> = {
  vent: ["vent", "steam"],
  beam: ["searchtower", "searchbeam"],
  fall: ["icicle", "icicle-shadow"],
  lightning: ["strike-line", "bolt-zap"],
  whirl: ["whirl"],
  fog: ["fog"],
};

const DEG = Math.PI / 180;
const WARN = 0.8;
const BEAM_LEN = 16;
const FALL_SPEED = 13;

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface HazardSprite {
  look: string;
  /** Playfield tiles. */
  x: number;
  y: number;
  rot?: number;
  sx?: number;
  sy?: number;
  alpha?: number;
  z: number;
}

export class Hazards {
  readonly specs: readonly HazardSpec[];
  t = 0;
  /** Kinds that have been on screen this run (for the depth report). */
  readonly seen = new Set<HazardKind>();

  constructor(specs: readonly HazardSpec[]) {
    this.specs = specs;
  }

  /** On screen: the view overlaps its rows. */
  active(h: HazardSpec, terrain: Terrain): boolean {
    return terrain.top <= h.row && terrain.top + 18 >= h.until;
  }

  step(dt: number, terrain: Terrain): void {
    this.t += dt;
    for (const h of this.specs) if (this.active(h, terrain)) this.seen.add(h.kind);
  }

  /** Does anything hurt at playfield (fx, fy), `ahead` seconds from now? */
  danger(
    fx: number,
    fy: number,
    ahead: number,
    terrain: Terrain,
    rolling: boolean,
    scroll = 0,
  ): boolean {
    const t = this.t + ahead;
    // things fixed to the ground move down the playfield as the view rises
    const top = terrain.top - scroll * ahead;
    for (const h of this.specs) {
      if (!(top <= h.row && top + 18 >= h.until)) continue;
      switch (h.kind) {
        case "vent":
          for (let i = 0; i < h.x.length; i++) {
            const ph = (t + i * 0.7) % h.period;
            if (ph < h.period - h.on) continue;
            const vx = h.x[i]! - terrain.offX;
            const vy = (h.y ?? h.row) - top;
            if (Math.abs(fx - vx) < 0.8 && fy > vy - 5.5 && fy < vy + 0.6) return true;
          }
          break;
        case "beam": {
          if (rolling) break;
          if (t % h.period >= h.on) break;
          const [bx, by, ex, ey] = this.beamLine(h, t, terrain, top);
          if (segDist(fx, fy, bx, by, ex, ey) < 0.5) return true;
          break;
        }
        case "fall":
          for (let i = 0; i < h.x.length; i++) {
            const ph = (t + (i * h.period) / h.x.length) % h.period;
            if (ph < WARN) continue;
            const iy = -1.5 + FALL_SPEED * (ph - WARN);
            if (Math.abs(fx - (h.x[i]! - terrain.offX)) < 0.55 && Math.abs(fy - iy) < 0.8)
              return true;
          }
          break;
        case "lightning": {
          const c = Math.floor(t / h.period);
          const ph = t - c * h.period;
          if (ph < 1 || ph > 1.3) break;
          for (let k = 0; k < Math.max(1, Math.round(h.strength)); k++)
            if (Math.abs(fx - this.strikeX(h, c, k, terrain.offX)) < 0.75) return true;
          break;
        }
        default:
          break;
      }
    }
    return false;
  }

  /** Where a lightning strike lands (playfield x). */
  strikeX(h: HazardSpec, cycle: number, k: number, offX: number): number {
    if (h.x.length) return h.x[(cycle * 3 + k) % h.x.length]! - offX;
    return 1.5 + hash(cycle * 7 + k, h.row) * 21;
  }

  /** A beam's line: from its tower out along its sweep (playfield tiles). */
  beamLine(
    h: HazardSpec,
    t: number,
    terrain: Terrain,
    top = terrain.top,
  ): [number, number, number, number] {
    const bx = (h.x[0] ?? terrain.width / 2) - terrain.offX;
    const by = (h.y ?? h.row) - top;
    const a = (90 + h.swing * Math.sin((2 * Math.PI * t) / Math.max(1, h.period * 2))) * DEG;
    // the beam points up the screen (towards where the craft flies) from a tower below or level
    const dir = by > 9 ? -1 : 1;
    return [bx, by, bx + Math.cos(a) * BEAM_LEN, by + dir * Math.sin(a) * BEAM_LEN];
  }

  /** The gentle pull of whirls at a playfield point (tiles a second). */
  pull(fx: number, fy: number, terrain: Terrain): [number, number] {
    let px = 0;
    let py = 0;
    for (const h of this.specs) {
      if (h.kind !== "whirl" || !this.active(h, terrain)) continue;
      const cx = (h.x[0] ?? terrain.width / 2) - terrain.offX;
      const cy = (h.y ?? h.row) - terrain.top;
      const d = Math.hypot(cx - fx, cy - fy);
      if (d < 0.3 || d > 7) continue;
      const k = (h.strength * (1 - d / 7)) / d;
      px += (cx - fx) * k;
      py += (cy - fy) * k;
    }
    return [px, py];
  }

  /** Is a world row in fog now? */
  fogAt(wy: number, terrain: Terrain): boolean {
    for (const h of this.specs)
      if (h.kind === "fog" && this.active(h, terrain) && wy <= h.row && wy >= h.until) return true;
    return false;
  }

  /** What to draw now, and whether a telegraph sound starts this step (a hiss, a crackle). */
  draw(terrain: Terrain, out: HazardSprite[]): string[] {
    const t = this.t;
    const sounds: string[] = [];
    for (const h of this.specs) {
      if (!this.active(h, terrain)) continue;
      switch (h.kind) {
        case "vent":
          for (let i = 0; i < h.x.length; i++) {
            const vx = h.x[i]! - terrain.offX;
            const vy = (h.y ?? h.row) - terrain.top;
            const ph = (t + i * 0.7) % h.period;
            const warn = ph >= h.period - h.on - WARN && ph < h.period - h.on;
            const on = ph >= h.period - h.on;
            out.push({
              look: "vent",
              x: vx,
              y: vy + 0.4,
              z: -3,
              ...(warn ? { sx: 1 + 0.15 * Math.sin(t * 40), sy: 1 } : {}),
            });
            if (warn && ph - 1 / 60 < h.period - h.on - WARN) sounds.push("warn");
            if (on) {
              const k = Math.min(1, (ph - (h.period - h.on)) / 0.2);
              out.push({ look: "steam", x: vx, y: vy, sy: 1.2 * k, alpha: 0.9, z: 4 });
            } else if (warn) out.push({ look: "steam", x: vx, y: vy, sy: 0.25, alpha: 0.5, z: 4 });
          }
          break;
        case "beam": {
          const [bx, by, ex, ey] = this.beamLine(h, t, terrain);
          const hot = t % h.period < h.on;
          out.push({ look: "searchtower", x: bx, y: by + 0.5, z: -2 });
          out.push({
            look: "searchbeam",
            x: bx,
            y: by,
            rot: Math.atan2(ey - by, ex - bx) - Math.PI / 2,
            sy: BEAM_LEN / 4,
            alpha: hot ? 0.85 : 0.25,
            z: 4,
          });
          break;
        }
        case "fall":
          for (let i = 0; i < h.x.length; i++) {
            const ph = (t + (i * h.period) / h.x.length) % h.period;
            const lx = h.x[i]! - terrain.offX;
            if (ph < WARN) {
              for (let k = 2; k < 18; k += 3)
                out.push({
                  look: "icicle-shadow",
                  x: lx,
                  y: k,
                  alpha: 0.25 + 0.5 * (ph / WARN),
                  z: -1,
                });
            } else {
              const iy = -1.5 + FALL_SPEED * (ph - WARN);
              if (iy < 19) out.push({ look: "icicle", x: lx, y: iy + 0.6, z: 3 });
            }
          }
          break;
        case "lightning": {
          const c = Math.floor(t / h.period);
          const ph = t - c * h.period;
          for (let k = 0; k < Math.max(1, Math.round(h.strength)); k++) {
            const sx = this.strikeX(h, c, k, terrain.offX);
            if (ph < 1) {
              out.push({ look: "strike-line", x: sx, y: 0, sy: 4.6, alpha: 0.25 + 0.5 * ph, z: 4 });
              if (ph < 1 / 60) sounds.push("warn");
            } else if (ph < 1.3) {
              out.push({ look: "bolt-zap", x: sx, y: 0, sy: 4.6, z: 5 });
              if (ph - 1 < 1 / 60) sounds.push("zap");
            }
          }
          break;
        }
        case "whirl": {
          const cx = (h.x[0] ?? terrain.width / 2) - terrain.offX;
          const cy = (h.y ?? h.row) - terrain.top;
          out.push({
            look: "whirl",
            x: cx,
            y: cy,
            rot: (t * 2.5) % (Math.PI * 2),
            alpha: 0.8,
            z: -1,
          });
          break;
        }
        case "fog":
          for (let k = 0; k < 4; k++) {
            const y = h.row - terrain.top - k * ((h.row - h.until) / 4);
            if (y < -3 || y > 21) continue;
            out.push({
              look: "fog",
              x: 12 + Math.sin(t * 0.3 + k) * 3,
              y,
              alpha: 0.55,
              sx: 2.4,
              z: 2,
            });
          }
          break;
      }
    }
    return sounds;
  }
}

/** Distance from a point to a segment. */
export function segDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const u = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + dx * u), py - (ay + dy * u));
}
