/**
 * The shooter's autopilot, for the bot: it plays through the same buttons a player has.
 * - The dodger: every few steps it tries 9 directions (with and without focus, a short and a
 *   long push) over the next 40 steps. Bullets are deterministic, so it sees their futures
 *   exactly; it knows the hazards' timetables and the walls as they scroll. It keeps the move
 *   with the most clearance that also brings it near where it wants to be.
 * - The aimer: under the target worth most (finishing a formation, a feather's carrier, what
 *   the boss needs hit, else the nearest).
 * - The collector: power-ups, stars and feathers when that is safe.
 * - Routes: `route` picks each fork's side; without one it takes the feather's side.
 * - Bosses: a tactic per mechanic (bomb the shell, wait at the burrower's hole, roll through
 *   beams, wipe launched formations, hop floes).
 * When no move is safe it rolls, and if it can't roll, it bombs.
 */
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { type Intent, NO_INTENT } from "./player.ts";
import type { StageSim } from "./stage.ts";

export interface Pilot {
  /** This step's intent (call once a step). */
  intent(): Intent;
}

const DIRS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.707, 0.707],
  [-0.707, 0.707],
  [0.707, -0.707],
  [-0.707, -0.707],
];
const DT = 1 / 60;
const HORIZON = 40;
const SAMPLE = 3;
const NEAR = 7;

interface Plan {
  readonly dx: number;
  readonly dy: number;
  readonly focus: boolean;
  /** Steps it pushes before it holds still. */
  readonly push: number;
}

export function intentToPad(i: Intent): PadState {
  return {
    ...NO_BUTTONS,
    left: i.mx < -0.3,
    right: i.mx > 0.3,
    up: i.my < -0.3,
    down: i.my > 0.3,
    a: i.fire,
    l: i.focus,
    b: i.bomb,
    x: i.roll,
    r: i.formation,
  };
}

export function createPilot(sim: StageSim, route?: number): Pilot {
  let plan: Plan = { dx: 0, dy: 0, focus: false, push: 0 };
  let planAge = 99;
  let pushed = 0;
  let lastBomb = false;
  let lastRoll = false;
  const near: number[] = [];
  const pos = { x: 0, y: 0 };

  /** Where it wants to be: (x, y) in the playfield. */
  function goal(): [number, number] {
    const c = sim.craft;
    const tr = sim.terrain;
    let gx = c.x;
    let gy = 14;
    const b = sim.boss;
    // the stage's forks: the chosen side (or the feather's)
    const spec = sim.stage.spec;
    for (const f of spec.forks) {
      if (!(tr.top <= f.row + 4 && tr.top + 18 >= f.until)) continue;
      const medal = f.sides.findIndex((s) => s.reason === "medal");
      const k = route !== undefined ? route % f.sides.length : Math.max(0, medal);
      const s = f.sides[k]!;
      return [tr.fx((s.x0 + s.x1) / 2), 13];
    }
    if (b && b.state !== "gone") {
      if (b.mode === "burrow" && !b.up) return [b.x, 14];
      // a carrier: its launched formations first (wiping one knocks a plate off)
      if (b.mode === "launch" && b.guarded()) {
        let best = 1e9;
        let tx = -1;
        for (const e of sim.enemies) {
          if (e.gone || !e.fromBoss || !sim.onScreen(e) || e.y > c.y - 1) continue;
          const d = Math.abs(e.x - c.x) + (c.y - e.y) * 0.1;
          if (d < best) {
            best = d;
            tx = e.x;
          }
        }
        if (tx >= 0) return [tx, 14];
      }
      const p = b.target();
      gx = p.x;
      gy = Math.min(15, Math.max(p.y + 6, 11));
    } else {
      // the aimer: a formation half beaten first, then a feather's carrier, else the nearest above
      let best = 1e9;
      for (const e of sim.enemies) {
        if (e.gone || !sim.onScreen(e) || e.y > c.y - 1.5 || e.y < 0) continue;
        const f = sim.formations[e.formation];
        let w = Math.abs(e.x - c.x) + (c.y - e.y) * 0.15;
        if (f && f.beaten > 0) w -= 4;
        if (e.feather) w -= 8;
        if (w < best) {
          best = w;
          gx = e.x;
        }
      }
      // the collector: things close and worth it
      let bestItem = 4.5;
      for (const it of sim.items) {
        const d = Math.hypot(it.x - c.x, it.y - c.y);
        if (d < bestItem && it.y < 17 && it.y > 3) {
          bestItem = d;
          gx = it.x;
          gy = Math.max(it.y, 9);
        }
      }
    }
    return [Math.max(tr.left + 0.8, Math.min(tr.right - 0.8, gx)), gy];
  }

  /** A clear lane in the rows ahead nearest x (walls scroll into the playfield from above). */
  function lane(x: number): number {
    const tr = sim.terrain;
    const c = sim.craft;
    for (const ahead of [3, 6, 9]) {
      const fy = c.y - ahead;
      if (!tr.blocked(x, fy, 0.6)) continue;
      let best = x;
      let bd = 1e9;
      for (let fx = tr.left + 0.7; fx <= tr.right - 0.7; fx += 0.5) {
        if (tr.blocked(fx, fy, 0.9)) continue;
        const d = Math.abs(fx - c.x) * 0.6 + Math.abs(fx - x) * 0.4;
        if (d < bd) {
          bd = d;
          best = fx;
        }
      }
      return best;
    }
    return x;
  }

  /** Cost of a plan: a hit soon is worst; then low clearance; then far from the goal. */
  function cost(p: Plan, gx: number, gy: number): { cost: number; hitAt: number } {
    const c = sim.craft;
    const tr = sim.terrain;
    const t = sim.tuning;
    const scroll = sim.phase === "play" ? tr.speed() : 0;
    const speed = p.focus ? t.focus : t.speed;
    const hb = t.hitbox + 0.12;
    const solids = sim.solids();
    let x = c.x;
    let y = c.y;
    let clear = 3;
    let hitAt = Infinity;
    for (let s = SAMPLE; s <= HORIZON; s += SAMPLE) {
      const move = Math.min(SAMPLE, Math.max(0, p.push - (s - SAMPLE)));
      const nx = Math.max(tr.left + 0.6, Math.min(tr.right - 0.6, x + p.dx * speed * DT * move));
      const ny = Math.max(1, Math.min(17.3, y + p.dy * speed * DT * move));
      const ahead = s * DT;
      if (!tr.blocked(nx, ny - scroll * ahead, 0.38, solids)) {
        x = nx;
        y = ny;
      }
      // a wall scrolling into it
      if (tr.blocked(x, y - scroll * ahead, 0.36, solids)) {
        hitAt = Math.min(hitAt, ahead);
        break;
      }
      for (const i of near) {
        sim.bullets.future(i, ahead, x, y, pos);
        const d = Math.hypot(pos.x - x, pos.y - y) - hb - sim.bullets.size[i]!;
        if (d < 0) {
          hitAt = Math.min(hitAt, ahead);
          break;
        }
        if (d < clear) clear = d;
      }
      if (hitAt < Infinity) break;
      if (sim.hazards.danger(x, y, ahead, tr, false, scroll) || sim.lanceDanger(x, y, ahead)) {
        hitAt = ahead;
        break;
      }
      for (const e of sim.enemies) {
        if (e.gone || e.anchor !== "air") continue;
        if (Math.hypot(e.x - x, e.y - y) < e.spec.size * 0.7 + hb + 0.2 && ahead < 0.4) {
          hitAt = ahead;
          break;
        }
      }
      if (hitAt < Infinity) break;
    }
    const b = sim.boss;
    if (b && b.state === "fight")
      for (const p2 of b.parts) {
        if (!b.live(p2) || (b.mode === "burrow" && !b.up)) continue;
        if (Math.hypot(p2.x - x, p2.y - y) < p2.spec.size * 0.6 + 0.8) clear = Math.min(clear, 0);
      }
    let k = 0;
    if (hitAt < Infinity) k += 1000 + (1 - hitAt) * 1000;
    k += (1.6 - Math.min(1.6, clear)) * 6;
    k += Math.abs(x - gx) * 0.55 + Math.abs(y - gy) * 0.25;
    if (p.focus) k += 0.2;
    return { cost: k, hitAt };
  }

  function replan(): number {
    const c = sim.craft;
    near.length = 0;
    const b = sim.bullets;
    for (let i = 0; i < b.n; i++)
      if (Math.abs(b.x[i]! - c.x) < NEAR && Math.abs(b.y[i]! - c.y) < NEAR) near.push(i);
    const [goalX, gy] = goal();
    const gx = lane(goalX);
    let best: Plan = plan;
    let bestCost = Infinity;
    let bestHit = Infinity;
    for (const focus of [false, true])
      for (const push of [8, 30])
        for (const [dx, dy] of DIRS) {
          const p: Plan = { dx, dy, focus, push };
          const r = cost(p, gx, gy);
          if (r.cost < bestCost) {
            bestCost = r.cost;
            best = p;
            bestHit = r.hitAt;
          }
        }
    plan = best;
    pushed = 0;
    planAge = 0;
    return bestHit;
  }

  return {
    intent(): Intent {
      if (sim.phase === "out") return NO_INTENT;
      const c = sim.craft;
      planAge++;
      const crowded = sim.bullets.n > 0 || sim.lances.length > 0;
      let hitAt = Infinity;
      if (planAge >= (crowded ? 2 : 4) || pushed >= plan.push) hitAt = replan();
      pushed++;
      const moving = pushed <= plan.push;
      let roll = false;
      let bomb = false;
      // no safe move: roll, else bomb
      if (hitAt < 0.25 && !c.safe) {
        if (c.rollCd <= 0 && c.rollT <= 0) roll = true;
        else if (c.bombs > 0 && c.bombCd <= 0) bomb = true;
      }
      // beams: roll through them
      if (!roll && c.rollCd <= 0 && sim.nearHotBeam(1.1)) roll = true;
      const b = sim.boss;
      if (b && b.state === "fight") {
        // the shell: bomb it when it is whole
        if (b.mode === "shell" && b.guarded() && c.bombs > 0 && c.bombCd <= 0 && b.phaseT > 1.5) {
          const shell = b.parts.find((p) => b.live(p) && p.spec.role === "shell");
          if (shell && shell.hp > 0) bomb = true;
        }
      }
      // the stage's secret: a bomb where the feather hides
      const medal = sim.stage.spec.medal;
      if (medal && medal.reveal === "bomb" && !sim.feather && c.bombs > 0 && c.bombCd <= 0) {
        const fy = sim.terrain.fy(medal.at[1]);
        if (
          fy > 3 &&
          fy < 12 &&
          Math.abs(sim.terrain.fx(medal.at[0]) - c.x) < 9 &&
          !sim.items.some((i) => i.kind === "feather")
        )
          bomb = true;
      }
      if (bomb && lastBomb) bomb = false;
      if (roll && lastRoll) roll = false;
      lastBomb = bomb;
      lastRoll = roll;
      return {
        mx: moving ? plan.dx : 0,
        my: moving ? plan.dy : 0,
        fire: true,
        focus: plan.focus,
        bomb,
        roll,
        formation: false,
      };
    },
  };
}
