/**
 * The platformer's autopilot, for the auto-test bot and the tests. It looks ahead by running
 * the real simulation: a best-first search over short button macros, steered by a distance
 * field over the level's standing places (a "reach graph" built from jump arcs). It plans a
 * little, acts, and plans again, so moving platforms, enemies and crumbling floors are all
 * simulated, not guessed.
 */
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { SWITCH_COLORS, type SwitchColor } from "./tiles.ts";
import { type SwitchState, buildReach, cellAt, distances } from "./reach.ts";
import type { Sim, SimState } from "./sim.ts";

type Phase = readonly [PadState, number];
interface Macro {
  readonly phases: readonly Phase[];
}

const P = (over: Partial<PadState>): PadState => ({ ...NO_BUTTONS, ...over });
const R = { right: true };
const L = { left: true };
const macro = (...phases: Phase[]): Macro => ({ phases });

const MACROS: readonly Macro[] = [
  macro([P({}), 8]),
  macro([P(R), 10]),
  macro([P({ ...R, b: true }), 10]),
  macro([P(L), 10]),
  macro([P({ ...L, b: true }), 10]),
  macro([P({ ...R, a: true }), 26]),
  macro([P({ ...R, b: true, a: true }), 26]),
  macro([P({ ...L, a: true }), 26]),
  macro([P({ ...L, b: true, a: true }), 26]),
  macro([P({ a: true }), 26]),
  macro([P({ ...R, b: true, a: true }), 52]),
  macro([P({ ...L, b: true, a: true }), 52]),
  macro([P({ ...R, a: true }), 7], [P(R), 14]),
  macro(
    [P({ ...R, a: true }), 2],
    [P(R), 4],
    [P({ ...R, a: true }), 2],
    [P(R), 4],
    [P({ ...R, a: true }), 2],
    [P(R), 4],
  ),
  macro([P({ down: true, a: true }), 8], [P({}), 8]),
  macro([P({ up: true }), 3], [P({}), 12]),
  // wait for a beat block or a mover to come round
  macro([P({}), 30]),
];

interface Field {
  /** Rough seconds from a point (feet) to the target, Infinity if there is no way known. */
  d(x: number, y: number): number;
  /** The same, with a straight-line guess where the graph knows nothing. */
  h(x: number, y: number): number;
}

/**
 * Where to stand to get to `target`: the place under it, or, when that is more than a jump below
 * (a lantern over a gap, to be grabbed in the air), every place within a jump of it.
 */
function seedsFor(
  reach: ReturnType<typeof buildReach>,
  target: { x: number; y: number },
): number[] {
  const below = cellAt(reach, target.x, target.y);
  const cy = Math.floor(target.y - 0.02);
  if (below >= 0 && Math.floor(below / reach.width) - cy <= 3) return [below];
  const cx = Math.floor(target.x);
  const near: number[] = [];
  for (let y = Math.max(0, cy - 1); y <= cy + 3 && y < reach.height; y++)
    for (let x = Math.max(0, cx - 3); x <= cx + 3 && x < reach.width; x++)
      if (reach.stand(x, y)) near.push(y * reach.width + x);
  return near.length ? near : below >= 0 ? [below] : [];
}

/** Distances from every standing place to `target`, for one state of the switch blocks. */
function distanceField(
  sim: Sim,
  target: { x: number; y: number },
  state: SwitchState,
  merged: boolean,
): Field {
  const reach = buildReach(sim.level, sim.data, state, merged);
  const seeds = seedsFor(reach, target);
  const dist = seeds.length ? distances(reach, seeds, true) : null;
  const W = reach.width;
  // the guess for a place off the map must be worse than the longest known way, however long
  let far = 0;
  if (dist) for (const v of dist) if (Number.isFinite(v) && v > far) far = v;
  const d = (x: number, y: number): number => {
    if (!dist) return Infinity;
    const c = cellAt(reach, x, y);
    return c >= 0 ? dist[c]! + (Math.floor(c / W) - Math.floor(y - 0.02)) * 0.3 : Infinity;
  };
  return {
    d,
    h(x, y) {
      const v = d(x, y);
      if (Number.isFinite(v)) return v;
      // not above any standing place we know of: a straight-line guess, worse than any known way
      return far + 60 + Math.abs(x - target.x) * 1.3 + Math.abs(y - target.y);
    },
  };
}

interface Node {
  readonly snap: SimState;
  readonly g: number;
  readonly h: number;
  readonly path: readonly Macro[];
  readonly won: boolean;
}

export interface Pilot {
  /** The buttons for the next step. */
  pad(): PadState;
}

export function createPilot(
  sim: Sim,
  options: {
    nodes?: number;
    target?: () => { x: number; y: number };
    /** A goal of its own (a lantern, say): the search stops when it holds. */
    until?: (state: SimState) => boolean;
  } = {},
): Pilot {
  const targetOf = options.target ?? (() => sim.target());
  const budget = options.nodes ?? 150;
  const fields = new Map<string, Field>();
  const fieldFor = (t: { x: number; y: number }, state: SwitchState, merged: boolean): Field => {
    const k = `${Math.round(t.x)},${Math.round(t.y)},${state.red ? 1 : 0}${state.blue ? 1 : 0}${state.green ? 1 : 0},${merged ? 1 : 0}`;
    let f = fields.get(k);
    if (!f) {
      if (fields.size > 64) fields.clear();
      f = distanceField(sim, t, state, merged);
      fields.set(k, f);
    }
    return f;
  };
  const queue: Phase[] = [];
  let left = 0;
  let current: PadState = NO_BUTTONS;

  const key = (s: SimState): string =>
    `${Math.round(s.p.x * 3)},${Math.round(s.p.y * 3)},${s.p.grounded ? 1 : 0},${Math.round(s.p.vx / 3)},${Math.round(s.p.vy / 8)},${s.p.fainted > 0 ? 1 : 0},${s.on.red ? 1 : 0}${s.on.blue ? 1 : 0}${s.on.green ? 1 : 0}`;

  /**
   * Where to head and by which field: the target if there is a way to it with the blocks as
   * they are; else a switch that opens one; else the hopeful view where every switch block can
   * be both stood on and passed (beat blocks flip by themselves).
   */
  const choose = (): { t: { x: number; y: number }; field: Field; press?: SwitchColor } => {
    const t = targetOf();
    const st = sim.state;
    const now = fieldFor(t, st.on, false);
    if (Number.isFinite(now.d(st.p.x, st.p.y)) || st.switches.length === 0 || sim.data.boss)
      return { t, field: Number.isFinite(now.d(st.p.x, st.p.y)) ? now : fieldFor(t, st.on, true) };
    // a small search over the switch blocks' states (8 at most): which switch to press first so
    // that, maybe after more switches, the target can be reached
    interface Step {
      readonly on: SwitchState;
      readonly x: number;
      readonly y: number;
      readonly first: (typeof st.switches)[number] | null;
    }
    const keyOf = (on: SwitchState, i: number) =>
      `${on.red ? 1 : 0}${on.blue ? 1 : 0}${on.green ? 1 : 0}:${i}`;
    const seen = new Set<string>([keyOf(st.on, -1)]);
    const queue: Step[] = [{ on: st.on, x: st.p.x, y: st.p.y, first: null }];
    for (let q = 0; q < queue.length && q < 40; q++) {
      const n = queue[q]!;
      const next: { step: Step; cost: number }[] = [];
      st.switches.forEach((w, i) => {
        if (!n.first && w.cool > 0) return;
        const cost = fieldFor({ x: w.x, y: w.y - 1 }, n.on, false).d(n.x, n.y);
        if (!Number.isFinite(cost)) return;
        const on = { ...n.on, [w.color]: !n.on[w.color] };
        const k = keyOf(on, i);
        if (seen.has(k)) return;
        seen.add(k);
        next.push({ step: { on, x: w.x, y: w.y, first: n.first ?? w }, cost });
      });
      next.sort((a, b) => a.cost - b.cost);
      for (const { step } of next) {
        if (Number.isFinite(fieldFor(t, step.on, false).d(step.x, step.y))) {
          const w = step.first!;
          return {
            t: { x: w.x, y: w.y - 1 },
            field: fieldFor({ x: w.x, y: w.y - 1 }, st.on, false),
            press: w.color,
          };
        }
        queue.push(step);
      }
    }
    return { t, field: fieldFor(t, st.on, true) };
  };
  void SWITCH_COLORS;

  const plan = (): Macro[] => {
    const goal = choose();
    const t = goal.t;
    const field = goal.field;
    const boss = sim.data.boss !== undefined;
    // heading for a switch: being beside it isn't enough, it counts once its colour has flipped
    const press = goal.press;
    const pressedFrom = press ? sim.state.on[press] : false;
    // a boss: by the map until close (there may be a climb to its arena), then straight at it
    const toBoss = boss ? field.d(sim.state.p.x, sim.state.p.y) : 0;
    const nearBoss = !Number.isFinite(toBoss) || toBoss < 8;
    const hOf = (s: SimState): number => {
      if (boss && nearBoss) return Math.abs(s.p.x - t.x) * 0.4 + Math.abs(s.p.y - t.y) * 0.3;
      if (boss) return field.h(s.p.x, s.p.y);
      if (press) return s.on[press] !== pressedFrom ? 0 : field.h(s.p.x, s.p.y) + 1;
      if (options.until) {
        // the map's way there; close by (in a straight line or by the map, as under water), also
        // straight at it (a thing in the air is jumped for), but never straight at it from far
        // off (it may be behind a wall, through a door)
        const fh = field.h(s.p.x, s.p.y);
        const dx = Math.abs(s.p.x - t.x);
        const dy = Math.abs(s.p.y - 0.45 - t.y);
        const near = dx + dy < 7 || fh < 5;
        return near ? fh * 0.5 + dy * 0.5 + dx * 0.3 : fh;
      }
      return field.h(s.p.x, s.p.y);
    };
    const root = sim.snapshot();
    const start: Node = { snap: root, g: 0, h: hOf(root), path: [], won: false };
    const open: Node[] = [start];
    const seen = new Map<string, number>([[key(root), 0]]);
    let best = start;
    let expanded = 0;
    while (open.length && expanded < budget) {
      let bi = 0;
      let bf = Infinity;
      for (let i = 0; i < open.length; i++) {
        const f = open[i]!.g + open[i]!.h * 0.7;
        if (f < bf) {
          bf = f;
          bi = i;
        }
      }
      const node = open.splice(bi, 1)[0]!;
      expanded++;
      if (node.won) {
        best = node;
        break;
      }
      for (const m of MACROS) {
        sim.restore(node.snap);
        const hurt0 = sim.state.hurt;
        let frames = 0;
        for (const [pad, n] of m.phases) {
          for (let i = 0; i < n && sim.state.outcome === "playing"; i++) {
            sim.step(pad);
            frames++;
          }
        }
        const snap = sim.snapshot();
        const won =
          snap.outcome === "won" ||
          (press !== undefined && snap.on[press] !== pressedFrom) ||
          (options.until?.(snap) ?? false);
        const g = node.g + frames / 60 + (snap.hurt - hurt0) * 4 + (snap.p.fainted > 0 ? 5 : 0);
        const k = key(snap);
        const prev = seen.get(k);
        if (prev !== undefined && prev <= g - 0.001) continue;
        seen.set(k, g);
        const child: Node = { snap, g, h: won ? 0 : hOf(snap), path: [...node.path, m], won };
        open.push(child);
        if (won || child.h < best.h - 1e-9 || (child.h === best.h && child.g < best.g))
          best = child;
      }
    }
    sim.restore(root);
    if (best.path.length === 0) {
      // nothing better found: stay put a moment
      return [MACROS[0]!];
    }
    return best.path.slice(0, 3) as Macro[];
  };

  return {
    pad() {
      while (left <= 0) {
        if (queue.length === 0) {
          for (const m of plan()) queue.push(...m.phases);
        }
        const next = queue.shift();
        if (!next) return NO_BUTTONS;
        current = next[0];
        left = next[1];
      }
      left--;
      return current;
    },
  };
}
