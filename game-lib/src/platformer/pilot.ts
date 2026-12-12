/**
 * The platformer's autopilot, for the auto-test bot and the tests. It looks ahead by running
 * the real simulation: a best-first search over short button macros, steered by a distance
 * field over the level's standing places (a "reach graph" built from jump arcs). It plans a
 * little, acts, and plans again, so moving platforms, enemies and crumbling floors are all
 * simulated, not guessed.
 */
import { NO_BUTTONS, type PadState } from "../core/input.ts";
import { TILE } from "./tiles.ts";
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
];

const SOLIDISH = new Set<number>([TILE.SOLID, TILE.ICE, TILE.CRUMBLE, TILE.CLOUD, TILE.ONEWAY]);

/** Distances (rough seconds of walking) from every standing place to `target`. */
function distanceField(
  sim: Sim,
  target: { x: number; y: number },
): { h(x: number, y: number): number } {
  const { width: W, height: Hh, tiles } = sim.level;
  const solid = (cx: number, cy: number): boolean => {
    if (cx < 0 || cx >= W) return true;
    if (cy < 0 || cy >= Hh) return false;
    return (
      tiles[cy * W + cx] === TILE.SOLID ||
      tiles[cy * W + cx] === TILE.ICE ||
      tiles[cy * W + cx] === TILE.CRUMBLE ||
      tiles[cy * W + cx] === TILE.CLOUD
    );
  };
  const code = (cx: number, cy: number): number =>
    cx < 0 || cx >= W || cy < 0 || cy >= Hh ? 0 : tiles[cy * W + cx]!;
  const plat = new Set<number>();
  for (const m of sim.data.movers ?? []) {
    for (let t = 0; t <= 8; t++) {
      const f = t / 8;
      const mx = m.x + m.dx * f;
      const my = m.y + m.dy * f;
      for (let x = Math.floor(mx); x <= Math.floor(mx + m.w - 0.01); x++)
        plat.add(Math.floor(my) * W + x);
    }
  }
  const floorAt = (cx: number, cy: number): boolean =>
    SOLIDISH.has(code(cx, cy + 1)) ||
    (code(cx, cy + 1) === TILE.FAKE && code(cx, cy) !== TILE.FAKE) ||
    plat.has((cy + 1) * W + cx) ||
    (cy + 1 >= Hh && false);
  const airOk = (cx: number, cy: number): boolean =>
    cx >= 0 && cx < W && cy >= 0 && cy < Hh && !solid(cx, cy) && code(cx, cy) !== TILE.SPIKE;
  const stand = (cx: number, cy: number): boolean =>
    airOk(cx, cy) && (floorAt(cx, cy) || code(cx, cy) === TILE.WATER);
  const springs = new Set<number>();
  for (const k of sim.level.pickups)
    if (k.kind === "spring") springs.add(Math.floor(k.y - 0.01) * W + Math.floor(k.x));

  const n = W * Hh;
  const rev: number[][] = Array.from({ length: n }, () => []);
  const cost: Map<number, number>[] = Array.from({ length: n }, () => new Map());
  const edge = (a: number, b: number, c: number) => {
    if (a === b) return;
    const m = cost[b]!;
    const prev = m.get(a);
    if (prev === undefined) {
      rev[b]!.push(a);
      m.set(a, c);
    } else if (c < prev) m.set(a, c);
  };
  const clear = (x0: number, y0: number, x1: number, y1: number, rise: number): boolean => {
    const steps = 10;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t - rise * 4 * t * (1 - t);
      if (solid(Math.floor(x), Math.floor(y))) return false;
    }
    return true;
  };
  for (let cy = 0; cy < Hh; cy++) {
    for (let cx = 0; cx < W; cx++) {
      if (!stand(cx, cy)) continue;
      const a = cy * W + cx;
      const inWater = code(cx, cy) === TILE.WATER;
      for (const dx of [-1, 1]) {
        const nx = cx + dx;
        if (stand(nx, cy)) edge(a, cy * W + nx, 1);
        else if (airOk(nx, cy)) {
          // walk off the edge and fall
          let fy = cy;
          while (fy < Hh + 2 && airOk(nx, fy) && !stand(nx, fy)) fy++;
          if (stand(nx, fy)) edge(a, fy * W + nx, 1.5 + (fy - cy) * 0.4);
          else if (fy >= Hh) edge(a, a, 0);
        }
      }
      if (inWater) {
        for (const [dx, dy] of [
          [0, -1],
          [0, 1],
        ] as const)
          if (stand(cx + dx, cy + dy) || airOk(cx + dx, cy + dy)) {
            const t = stand(cx + dx, cy + dy) ? (cy + dy) * W + cx + dx : -1;
            if (t >= 0) edge(a, t, 1);
          }
      }
      // jumps
      const spring = springs.has(a);
      const maxUp = spring ? 12 : 3;
      const maxDx = spring ? 6 : 7;
      for (let ty = cy - maxUp; ty <= cy + 8; ty++) {
        for (let tx = cx - maxDx; tx <= cx + maxDx; tx++) {
          if ((tx === cx && ty === cy) || !stand(tx, ty)) continue;
          const rise = spring ? Math.max(0, cy - ty) + 1.5 : Math.max(2.5, cy - ty + 1.2);
          if (!clear(cx + 0.5, cy + 0.5, tx + 0.5, ty + 0.5, Math.min(rise, spring ? 13 : 3.6)))
            continue;
          edge(a, ty * W + tx, 2 + Math.abs(tx - cx) * 0.4 + Math.max(0, cy - ty) * 0.5);
        }
      }
    }
  }
  const dist = new Float64Array(n).fill(Infinity);
  const ty = Math.floor(target.y - 0.01);
  const tx = Math.floor(target.x);
  let seed = -1;
  for (let y = ty; y < Math.min(Hh, ty + 30) && seed < 0; y++) if (stand(tx, y)) seed = y * W + tx;
  if (seed >= 0) {
    // a simple Dijkstra over the reverse edges
    const heap: [number, number][] = [[0, seed]];
    dist[seed] = 0;
    while (heap.length) {
      let bi = 0;
      for (let i = 1; i < heap.length; i++) if (heap[i]![0] < heap[bi]![0]) bi = i;
      const [d, u] = heap.splice(bi, 1)[0]!;
      if (d > dist[u]!) continue;
      for (const v of rev[u]!) {
        const nd = d + cost[u]!.get(v)!;
        if (nd < dist[v]!) {
          dist[v] = nd;
          heap.push([nd, v]);
        }
      }
    }
  }
  return {
    h(x, y) {
      const cx = Math.floor(x);
      const cy0 = Math.floor(y - 0.02);
      for (let cy = cy0; cy < Math.min(Hh, cy0 + 30); cy++) {
        const d = dist[cy * W + cx];
        if (cx >= 0 && cx < W && d !== undefined && Number.isFinite(d) && stand(cx, cy))
          return d + (cy - cy0) * 0.3;
      }
      // not above any standing place we know of: fall back to straight distance
      return 40 + Math.abs(x - target.x) * 0.5 + Math.abs(y - target.y) * 0.5;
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
  let field = distanceField(sim, targetOf());
  let fieldKey = `${Math.round(targetOf().x)},${Math.round(targetOf().y)}`;
  const queue: Phase[] = [];
  let left = 0;
  let current: PadState = NO_BUTTONS;

  const key = (s: SimState): string =>
    `${Math.round(s.p.x * 3)},${Math.round(s.p.y * 3)},${s.p.grounded ? 1 : 0},${Math.round(s.p.vx / 3)},${Math.round(s.p.vy / 8)},${s.p.fainted > 0 ? 1 : 0}`;

  const plan = (): Macro[] => {
    const t = targetOf();
    const tk = `${Math.round(t.x)},${Math.round(t.y)}`;
    const boss = sim.data.boss !== undefined;
    if (tk !== fieldKey && !boss) {
      field = distanceField(sim, t);
      fieldKey = tk;
    }
    const hOf = (s: SimState): number => {
      if (boss) return Math.abs(s.p.x - t.x) * 0.4 + Math.abs(s.p.y - t.y) * 0.3;
      if (options.until) {
        return (
          field.h(s.p.x, s.p.y) * 0.5 +
          Math.abs(s.p.y - 0.45 - t.y) * 0.5 +
          Math.abs(s.p.x - t.x) * 0.3
        );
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
        const won = snap.outcome === "won" || (options.until?.(snap) ?? false);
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
