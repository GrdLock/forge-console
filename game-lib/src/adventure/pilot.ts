/**
 * The adventure's autopilot: a solver and a walker. It reads the world through the same
 * simulation and `Progress` the game runs on, lists what is left to do in the area (pick things
 * up, open chests, press plates, push blocks onto heavy plates, water sprouts, pop cracked
 * walls, ring bells, talk, fight), walks there with real button presses and, when an area is
 * done, takes the exit toward somewhere that is not. Walking is a search over tiles whose edges
 * are steps, ice slides and burr-line pulls, so the same search finds routes a player would.
 */
import { type PadState, NO_BUTTONS } from "../core/input.ts";
import type { Cond, ToolKind } from "./data.ts";
import { type Progress, evalCond, isOpened, worldTiles } from "./logic.ts";
import type { Sim } from "./sim.ts";
import { DX, DY } from "./sim.ts";
import { T, isBlocking, isHarmful, isLedge, LEDGE_DIR, lineSees } from "./tiles.ts";

export interface TalkView {
  readonly done: boolean;
  readonly choices: number;
  readonly pick: number;
  readonly cursor: number;
}

export interface Pilot {
  pad(): PadState;
  /** The tile of the thing the pilot is working on, for the helper's hint. */
  objective(): { x: number; y: number } | null;
  toolsUsed(): string[];
  stats(): Record<string, number>;
  /** One line on what the pilot is doing, for diagnostics. */
  describe(): string;
}

type Dir4 = 0 | 1 | 2 | 3;
interface Goal {
  /** The tile to stand on. */
  x: number;
  y: number;
  face: number;
  act: "none" | "a" | "b" | "x" | "hold";
  tool?: ToolKind;
  /** Frames to wait after the act before trying again. */
  wait?: number;
}
interface Obj {
  key: string;
  kind: string;
  weight: number;
  /** Where the thing is (tile), for the helper's sparkle. */
  tx: number;
  ty: number;
  goals: Goal[];
  /** Fighting: follow a moving target instead of a fixed tile. */
  chase?: () => { x: number; y: number } | null;
}
interface Edge {
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  d: Dir4;
  kind: "walk" | "slide" | "line";
}
interface Reach {
  readonly w: number;
  readonly h: number;
  readonly dist: Float64Array;
  readonly from: Int32Array;
  readonly kind: Uint8Array;
  readonly dir: Uint8Array;
}

const BUTTONS_OFF = NO_BUTTONS;
const mk = (held: Partial<Record<keyof PadState, boolean>>): PadState => ({
  ...BUTTONS_OFF,
  ...held,
});
const DIRKEY = ["up", "right", "down", "left"] as const;
const dk = (d: number): "up" | "right" | "down" | "left" =>
  DIRKEY[d & 3] as "up" | "right" | "down" | "left";

export function createPilot(sim: Sim, progress: Progress, talkView: () => TalkView | null): Pilot {
  const cat = sim.catalog;
  const stats: Record<string, number> = {};
  // areas a chapter starts with already visited are not its own: their mechanics do not count
  const before = new Set([...progress.visited].filter((a) => a !== sim.area.id));
  const toolsUsed = new Set<string>();
  const bump = (k: string, n = 1) => {
    stats[k] = (stats[k] ?? 0) + n;
  };

  let sliding = false;
  let prev: PadState = NO_BUTTONS;
  let frame = 0;
  let route: Edge[] = [];
  let routeGoal: Goal | null = null;
  let current: Obj | null = null;
  let actCooldown = 0;
  const blacklist = new Map<string, number>();
  const attempts = new Map<string, number>();
  const talked = new Set<string>();
  const exhausted = new Map<string, string>();
  let lastKey = "";
  const lastCount = 0;
  let objCache: Obj | null = null;
  let lastExit: { area: string; x: number; y: number } | null = null;
  let waitTide = 0;
  let sokoCache: { key: string; at: number; pushes: { bx: number; by: number; d: Dir4 }[] } | null =
    null;
  let boredFrames = 0;
  let lastScore = -1;

  // ---- the world as the pilot walks it -------------------------------------------------------
  const W = () => sim.area.width;
  const H = () => sim.area.height;
  const inB = (x: number, y: number) => x >= 0 && y >= 0 && x < W() && y < H();

  function solidCells(): Set<number> {
    const s = new Set<number>();
    for (const st of sim.statics) s.add(Math.floor(st.y) * W() + Math.floor(st.x));
    for (const b of sim.blocks) s.add(b.y * W() + b.x);
    const b = sim.boss;
    if (b && !b.defeated)
      for (let y = Math.floor(b.y - 1); y <= Math.floor(b.y + 0.9); y++)
        for (let x = Math.floor(b.x - 1.2); x <= Math.floor(b.x + 1.1); x++) s.add(y * W() + x);
    return s;
  }

  const standOk = (tiles: Uint8Array, solid: Set<number>, x: number, y: number): boolean => {
    if (!inB(x, y)) return false;
    const c = tiles[y * W() + x]!;
    return !isBlocking(c) && !isHarmful(c) && !solid.has(y * W() + x);
  };
  const canEnter = (
    tiles: Uint8Array,
    solid: Set<number>,
    x: number,
    y: number,
    d: Dir4,
  ): boolean => {
    if (!standOk(tiles, solid, x, y)) return false;
    const c = tiles[y * W() + x]!;
    if (isLedge(c)) {
      const ld = LEDGE_DIR[c]!;
      return ld[0] === DX[d] && ld[1] === DY[d];
    }
    return true;
  };

  function reach(tiles: Uint8Array, sx: number, sy: number): Reach {
    const w = W();
    const h = H();
    const n = w * h;
    const dist = new Float64Array(n).fill(Infinity);
    const from = new Int32Array(n).fill(-1);
    const kind = new Uint8Array(n);
    const dir = new Uint8Array(n);
    const solid = solidCells();
    const lineItem = Object.keys(cat.items).find(
      (id) => cat.items[id]!.kind === "line" && progress.items.has(id),
    );
    const range = lineItem ? (cat.items[lineItem]!.range ?? 7) : 0;
    const posts = new Set<number>();
    if (lineItem)
      for (const rp of sim.runParts)
        if (rp.part.def.kind === "post" && evalCond(progress, rp.part.def.when))
          posts.add(rp.part.y * w + rp.part.x);
    // a plain binary heap on (cost, node)
    const heap: number[] = [];
    const push = (c: number, node: number) => {
      heap.push(c, node);
      let i = heap.length / 2 - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p * 2]! <= heap[i * 2]!) break;
        [heap[p * 2], heap[i * 2]] = [heap[i * 2]!, heap[p * 2]!];
        [heap[p * 2 + 1], heap[i * 2 + 1]] = [heap[i * 2 + 1]!, heap[p * 2 + 1]!];
        i = p;
      }
    };
    const pop = (): [number, number] => {
      const c = heap[0]!;
      const node = heap[1]!;
      const lc = heap.pop()!;
      const ln = heap.pop()!;
      const size = heap.length / 2;
      if (size > 0) {
        heap[0] = ln;
        heap[1] = lc;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < size && heap[l * 2]! < heap[m * 2]!) m = l;
          if (r < size && heap[r * 2]! < heap[m * 2]!) m = r;
          if (m === i) break;
          [heap[m * 2], heap[i * 2]] = [heap[i * 2]!, heap[m * 2]!];
          [heap[m * 2 + 1], heap[i * 2 + 1]] = [heap[i * 2 + 1]!, heap[m * 2 + 1]!];
          i = m;
        }
      }
      return [c, node];
    };
    const start = sy * w + sx;
    dist[start] = 0;
    push(0, start);
    while (heap.length) {
      const [c, u] = pop();
      if (c > dist[u]!) continue;
      const ux = u % w;
      const uy = (u / w) | 0;
      for (let d = 0 as Dir4; d < 4; d = (d + 1) as Dir4) {
        const vx = ux + DX[d]!;
        const vy = uy + DY[d]!;
        if (!canEnter(tiles, solid, vx, vy, d)) continue;
        let nx = vx;
        let ny = vy;
        let cost = 1;
        let k = 0;
        if (tiles[vy * w + vx] === T.ICE) {
          k = 1;
          for (;;) {
            const ax = nx + DX[d]!;
            const ay = ny + DY[d]!;
            if (!canEnter(tiles, solid, ax, ay, d)) break;
            nx = ax;
            ny = ay;
            cost++;
            if (tiles[ny * w + nx] !== T.ICE) break;
          }
        }
        const v = ny * w + nx;
        if (c + cost < dist[v]!) {
          dist[v] = c + cost;
          from[v] = u;
          kind[v] = k;
          dir[v] = d;
          push(c + cost, v);
        }
      }
      // a burr-line pull: aim along a lane at a post
      if (range > 0)
        for (let d = 0 as Dir4; d < 4; d = (d + 1) as Dir4) {
          for (let i = 1; i <= range + 1; i++) {
            const cx = ux + DX[d]! * i;
            const cy = uy + DY[d]! * i;
            if (!inB(cx, cy) || !lineSees(tiles[cy * w + cx]!)) break;
            if (posts.has(cy * w + cx)) {
              const lx = cx - DX[d]!;
              const ly = cy - DY[d]!;
              if (i >= 2 && standOk(tiles, solid, lx, ly)) {
                const v = ly * w + lx;
                const cost = i + 2;
                if (c + cost < dist[v]!) {
                  dist[v] = c + cost;
                  from[v] = u;
                  kind[v] = 2;
                  dir[v] = d;
                  push(c + cost, v);
                }
              }
              break;
            }
          }
        }
    }
    return { w, h, dist, from, kind, dir };
  }

  function routeTo(r: Reach, gx: number, gy: number): Edge[] | null {
    const target = gy * r.w + gx;
    if (!Number.isFinite(r.dist[target]!)) return null;
    const out: Edge[] = [];
    let at = target;
    let guard = 0;
    while (r.from[at]! >= 0 && guard++ < 4000) {
      const f = r.from[at]!;
      out.push({
        fx: f % r.w,
        fy: (f / r.w) | 0,
        tx: at % r.w,
        ty: (at / r.w) | 0,
        d: r.dir[at]! as Dir4,
        kind: r.kind[at] === 1 ? "slide" : r.kind[at] === 2 ? "line" : "walk",
      });
      at = f;
    }
    return out.reverse();
  }

  // ---- what is left to do --------------------------------------------------------------------
  const here = () => ({ x: Math.floor(sim.hero.x), y: Math.floor(sim.hero.y) });
  const toolOf = (kind: ToolKind): string | undefined =>
    Object.keys(cat.items).find((id) => cat.items[id]!.kind === kind && progress.items.has(id));
  const hasTool = (kind: ToolKind) => toolOf(kind) !== undefined;
  const adjGoals = (
    tiles: Uint8Array,
    solid: Set<number>,
    tx: number,
    ty: number,
    act: Goal["act"],
    extra: Partial<Goal> = {},
  ): Goal[] => {
    const out: Goal[] = [];
    for (let d = 0 as Dir4; d < 4; d = (d + 1) as Dir4) {
      const sx = tx - DX[d]!;
      const sy = ty - DY[d]!;
      if (standOk(tiles, solid, sx, sy)) out.push({ x: sx, y: sy, face: d, act, ...extra });
    }
    return out;
  };
  /** Stand anywhere on a cardinal line with a target, between `lo` and `hi` tiles away, facing it. */
  const lineGoals = (
    tiles: Uint8Array,
    solid: Set<number>,
    tx: number,
    ty: number,
    lo: number,
    hi: number,
    act: Goal["act"],
    extra: Partial<Goal> = {},
  ): Goal[] => {
    const out: Goal[] = [];
    for (let d = 0 as Dir4; d < 4; d = (d + 1) as Dir4) {
      for (let i = lo; i <= hi; i++) {
        const sx = tx - DX[d]! * i;
        const sy = ty - DY[d]! * i;
        if (standOk(tiles, solid, sx, sy)) out.push({ x: sx, y: sy, face: d, act, ...extra });
      }
    }
    return out;
  };

  function soko(
    tiles: Uint8Array,
    solid: Set<number>,
    blockIdx: number,
    plate: { x: number; y: number },
  ): { bx: number; by: number; d: Dir4 }[] | null {
    const b = sim.blocks.find((q) => q.idx === blockIdx);
    if (!b) return null;
    const w = W();
    const others = new Set<number>(solid);
    others.delete(b.y * w + b.x);
    const free = (x: number, y: number) => {
      if (!inB(x, y)) return false;
      const c = tiles[y * w + x]!;
      return !isBlocking(c) && !isLedge(c) && !isHarmful(c) && !others.has(y * w + x);
    };
    const hx = Math.floor(sim.hero.x);
    const hy = Math.floor(sim.hero.y);
    const region = (bx: number, by: number, sx: number, sy: number): Set<number> => {
      const seen = new Set<number>([sy * w + sx]);
      const q = [sy * w + sx];
      while (q.length) {
        const u = q.pop()!;
        const ux = u % w;
        const uy = (u / w) | 0;
        for (let d = 0; d < 4; d++) {
          const vx = ux + DX[d]!;
          const vy = uy + DY[d]!;
          if (!free(vx, vy) || (vx === bx && vy === by) || seen.has(vy * w + vx)) continue;
          seen.add(vy * w + vx);
          q.push(vy * w + vx);
        }
      }
      return seen;
    };
    const keyOf = (bx: number, by: number, reg: Set<number>) => {
      let m = Infinity;
      for (const c of reg) if (c < m) m = c;
      return `${bx},${by},${m}`;
    };
    interface St {
      bx: number;
      by: number;
      reg: Set<number>;
      prev: St | null;
      d: Dir4 | -1;
    }
    const start: St = { bx: b.x, by: b.y, reg: region(b.x, b.y, hx, hy), prev: null, d: -1 };
    const seen = new Set<string>([keyOf(start.bx, start.by, start.reg)]);
    let frontier: St[] = [start];
    let guard = 0;
    while (frontier.length && guard++ < 30000) {
      const next: St[] = [];
      for (const s of frontier) {
        if (s.bx === plate.x && s.by === plate.y) {
          const seq: { bx: number; by: number; d: Dir4 }[] = [];
          for (let at: St | null = s; at && at.prev; at = at.prev)
            seq.push({ bx: at.prev.bx, by: at.prev.by, d: at.d as Dir4 });
          return seq.reverse();
        }
        for (let d = 0 as Dir4; d < 4; d = (d + 1) as Dir4) {
          const px = s.bx - DX[d]!;
          const py = s.by - DY[d]!;
          const nx = s.bx + DX[d]!;
          const ny = s.by + DY[d]!;
          if (!s.reg.has(py * w + px) || !free(nx, ny)) continue;
          const reg = region(nx, ny, s.bx, s.by);
          const k = keyOf(nx, ny, reg);
          if (seen.has(k)) continue;
          seen.add(k);
          next.push({ bx: nx, by: ny, reg, prev: s, d });
        }
      }
      frontier = next;
    }
    return null;
  }

  function objectives(tiles: Uint8Array): Obj[] {
    const out: Obj[] = [];
    const area = sim.area;
    const solid = solidCells();
    const id = area.id;
    const hasKey = (progress.keys[id] ?? 0) > 0;
    const h = here();
    for (const rp of sim.runParts) {
      const d = rp.part.def;
      if (!evalCond(progress, d.when)) continue;
      const done = isOpened(progress, id, rp.part.idx);
      const key = `${id}:${rp.part.idx}`;
      const tx = rp.part.x;
      const ty = rp.part.y;
      switch (d.kind) {
        case "key":
        case "petal":
        case "corner":
        case "berries":
        case "item":
          if (!done)
            out.push({
              key,
              kind: "pick",
              weight: 0,
              tx,
              ty,
              goals: [{ x: tx, y: ty, face: -1, act: "none" }],
            });
          break;
        case "chest":
          if (!done)
            out.push({
              key,
              kind: "chest",
              weight: 1,
              tx,
              ty,
              goals: adjGoals(tiles, solid, tx, ty, "a", { wait: 40 }),
            });
          break;
        case "plate":
          if (!done && !d.heavy)
            out.push({
              key,
              kind: "plate",
              weight: 2,
              tx,
              ty,
              goals: [{ x: tx, y: ty, face: -1, act: "none" }],
            });
          else if (!done && d.heavy) {
            for (const b of sim.blocks) {
              const sk = `${id}:${b.idx}->${rp.part.idx}`;
              if (
                sokoCache?.key !== sk ||
                (!sokoCache.pushes.length && frame - sokoCache.at > 180)
              ) {
                const seq = soko(tiles, solid, b.idx, { x: tx, y: ty });
                sokoCache = { key: sk, at: frame, pushes: seq ?? [] };
              }
              // pushes already made drop off the front of the plan
              const bnow = sim.blocks.find((q) => q.idx === b.idx)!;
              while (
                sokoCache.pushes.length &&
                bnow.x === sokoCache.pushes[0]!.bx + DX[sokoCache.pushes[0]!.d]! &&
                bnow.y === sokoCache.pushes[0]!.by + DY[sokoCache.pushes[0]!.d]!
              )
                sokoCache.pushes.shift();
              const first = sokoCache.pushes[0];
              if (!first) continue;
              if (first.bx !== bnow.x || first.by !== bnow.y) {
                sokoCache = null;
                continue;
              }
              const g: Goal = {
                x: first.bx - DX[first.d]!,
                y: first.by - DY[first.d]!,
                face: first.d,
                act: "hold",
              };
              out.push({
                key: `${key}:push`,
                kind: "block",
                weight: 3,
                tx: first.bx,
                ty: first.by,
                goals: [g],
              });
              break;
            }
          }
          break;
        case "switch":
          if (d.seconds) {
            if (
              rp.n > 0 &&
              d.race &&
              Math.hypot(sim.hero.x - (d.race[0] + 0.5), sim.hero.y - (d.race[1] + 0.5)) < 0.9
            )
              timedWon.add(key);
            if (rp.n > 0 && d.race)
              out.push({
                key: `${key}:race`,
                kind: "race",
                weight: -100,
                tx: d.race[0],
                ty: d.race[1],
                goals: [{ x: d.race[0], y: d.race[1], face: -1, act: "none" }],
              });
            else if (rp.n <= 0 && !done && !timedWon.has(key))
              out.push({
                key,
                kind: "timed",
                weight: 60,
                tx,
                ty,
                goals: adjGoals(tiles, solid, tx, ty, "a", { wait: 30 }),
              });
          } else if (!done)
            out.push({
              key,
              kind: "switch",
              weight: 2,
              tx,
              ty,
              goals: adjGoals(tiles, solid, tx, ty, "a", { wait: 30 }),
            });
          break;
        case "sequence":
          if (!done && rp.hit <= 0) {
            const k = d.order[rp.n];
            const bell = k !== undefined ? d.bells[k] : undefined;
            if (bell)
              out.push({
                key: `${key}:${rp.n}`,
                kind: "sequence",
                weight: 2,
                tx: bell[0],
                ty: bell[1],
                goals: adjGoals(tiles, solid, bell[0], bell[1], "a", { wait: 24 }),
              });
          }
          break;
        case "pinwheel":
          if (!done && hasTool("gust"))
            out.push({
              key,
              kind: "pinwheel",
              weight: 2,
              tx,
              ty,
              goals: lineGoals(tiles, solid, tx, ty, 1, 4, "x", { tool: "gust", wait: 40 }),
            });
          break;
        case "sprout":
          if (!done && !d.boss && hasTool("grow"))
            out.push({
              key,
              kind: "sprout",
              weight: 2,
              tx,
              ty,
              goals: adjGoals(tiles, solid, tx, ty, "x", { tool: "grow", wait: 40 }),
            });
          break;
        case "gate":
          if (!done && (d.style === "lock" || d.style === "biglock")) {
            const have = d.needs
              ? progress.items.has(d.needs)
              : d.style === "biglock"
                ? progress.items.has("big-key")
                : hasKey;
            if (have) {
              const goals: Goal[] = [];
              for (let yy = d.y; yy < d.y + d.h; yy++)
                for (let xx = d.x; xx < d.x + d.w; xx++)
                  goals.push(...adjGoals(tiles, solid, xx, yy, "hold"));
              out.push({ key, kind: "lock", weight: 3, tx: d.x, ty: d.y, goals });
            }
          }
          break;
        case "scrap":
          if (!done)
            out.push({
              key,
              kind: "chase",
              weight: 1,
              tx,
              ty,
              goals: [],
              chase: () => ({ x: Math.floor(rp.x), y: Math.floor(rp.y) }),
            });
          break;
        case "challenge":
          if (!done) {
            const cx = d.x + (d.w >> 1);
            const cy = d.y + (d.h >> 1);
            if (sim.challengeActive === rp.part.idx) {
              out.push({
                key: `${key}:fight`,
                kind: "fight",
                weight: -50,
                tx: cx,
                ty: cy,
                goals: [],
                chase: nearestEnemy,
              });
            } else
              out.push({
                key,
                kind: "challenge",
                weight: 3,
                tx: cx,
                ty: cy,
                goals: [{ x: cx, y: cy, face: -1, act: "none" }],
              });
          }
          break;
        case "npc": {
          const n = cat.npcs[d.npc];
          const t = n?.talk.find((q) => evalCond(progress, q.if));
          if (n && t && !talked.has(`${d.npc}:${t.start}`))
            out.push({
              key: `${key}:${t.start}`,
              kind: "talk",
              weight: 5,
              tx,
              ty,
              goals: adjGoals(tiles, solid, tx, ty, "a", { wait: 20 }),
            });
          break;
        }
        default:
          break;
      }
    }
    // cracked walls and clods; and a bush between where the hero can go and open ground it cannot
    // reach (a secret behind a bush out of line in a hedge)
    const r0 = reach(tiles, h.x, h.y);
    const reached = (x: number, y: number) => Number.isFinite(r0.dist[y * r0.w + x]!);
    const openFloor = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < W() && y < H() && !isBlocking(tiles[y * W() + x]!);
    // the tiles of things to collect that the hero cannot reach yet
    const wanted = new Set<number>();
    for (const o of out)
      if (o.kind === "pick" || o.kind === "chest")
        for (const g of o.goals) if (!reached(g.x, g.y)) wanted.add(g.y * W() + g.x);
    const leadsToWanted = (sx: number, sy: number): boolean => {
      if (!wanted.size) return false;
      const seen = new Set<number>([sy * W() + sx]);
      const todo = [sy * W() + sx];
      while (todo.length && seen.size < 240) {
        const i = todo.pop()!;
        if (wanted.has(i)) return true;
        const x = i % W();
        const y = (i - x) / W();
        for (let d = 0; d < 4; d++) {
          const nx = x + DX[d]!;
          const ny = y + DY[d]!;
          const j = ny * W() + nx;
          if (!openFloor(nx, ny) || reached(nx, ny) || seen.has(j)) continue;
          seen.add(j);
          todo.push(j);
        }
      }
      return false;
    };
    for (let y = 0; y < H(); y++)
      for (let x = 0; x < W(); x++) {
        const c = tiles[y * W() + x]!;
        if (c === T.BUSH) {
          let near = false;
          let beyond = false;
          for (let d = 0; d < 4; d++) {
            const nx = x + DX[d]!;
            const ny = y + DY[d]!;
            if (!openFloor(nx, ny)) continue;
            if (reached(nx, ny)) near = true;
            else if (leadsToWanted(nx, ny)) beyond = true;
          }
          if (near && beyond)
            out.push({
              key: `${id}:b${x},${y}`,
              kind: "bush",
              weight: 3,
              tx: x,
              ty: y,
              goals: adjGoals(tiles, solid, x, y, "a", { wait: 20 }),
            });
          continue;
        }
        if (c === T.CRACKED && hasTool("pop"))
          out.push({
            key: `${id}:c${x},${y}`,
            kind: "crack",
            weight: 2,
            tx: x,
            ty: y,
            goals: adjGoals(tiles, solid, x, y, "x", { tool: "pop", wait: 90 }),
          });
        else if (c === T.CLOD && hasTool("dash"))
          out.push({
            key: `${id}:c${x},${y}`,
            kind: "clod",
            weight: 2,
            tx: x,
            ty: y,
            goals: adjGoals(tiles, solid, x, y, "b", { wait: 30 }),
          });
      }
    void h;
    // boss
    const b = sim.boss;
    const bd = area.data.boss;
    if (b && bd && !b.defeated) out.push(...bossObjectives(tiles, solid, b, bd));
    return out;
  }

  function nearestEnemy(): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null;
    let bd = Infinity;
    for (const e of sim.enemies) {
      if (e.state === "dead" || e.state === "under") continue;
      const d = Math.hypot(e.x - sim.hero.x, e.y - sim.hero.y);
      if (d < bd) {
        bd = d;
        best = { x: Math.floor(e.x), y: Math.floor(e.y) };
      }
    }
    return best;
  }

  function bossObjectives(
    tiles: Uint8Array,
    solid: Set<number>,
    b: NonNullable<Sim["boss"]>,
    bd: NonNullable<Sim["area"]["data"]["boss"]>,
  ): Obj[] {
    const out: Obj[] = [];
    const key = `boss:${bd.id}`;
    const need = bd.phases[b.phase]?.need;
    const [ax, ay, aw, ah] = bd.arena;
    const inArena = (x: number, y: number) =>
      x > ax && x < ax + aw - 1 && y > ay && y < ay + ah - 1;
    const bx = Math.floor(b.x);
    const by = Math.floor(b.y);
    const mk2 = (goals: Goal[], tag: string): Obj => ({
      key: `${key}:${tag}`,
      kind: "boss",
      weight: 40,
      tx: bx,
      ty: by,
      goals: goals.filter((g) => inArena(g.x, g.y)),
    });
    if (bd.kind === "bud") {
      if (b.mode === "open") {
        out.push(mk2(adjGoals(tiles, solid, bx, by, "a", { wait: 14 }), "hit"));
        const g2: Goal[] = [];
        for (const dx of [-2, 2])
          for (const dy of [-1, 0, 1])
            g2.push(
              ...adjGoals(tiles, solid, bx + dx, by + dy, "a", { wait: 14 }).filter(
                (g) => Math.hypot(g.x + 0.5 - b.x, g.y + 0.5 - b.y) < 2,
              ),
            );
        out[out.length - 1]!.goals.push(...g2);
      } else if (hasTool("grow")) {
        for (const rp of sim.runParts)
          if (
            rp.part.def.kind === "sprout" &&
            rp.part.def.boss === true &&
            !isOpened(progress, sim.area.id, rp.part.idx)
          )
            out.push({
              key: `${key}:w${rp.part.idx}`,
              kind: "boss",
              weight: 40,
              tx: rp.part.x,
              ty: rp.part.y,
              goals: adjGoals(tiles, solid, rp.part.x, rp.part.y, "x", { tool: "grow", wait: 40 }),
            });
        if (!out.length)
          out.push(
            mk2(
              [{ x: Math.floor(sim.hero.x), y: Math.floor(sim.hero.y), face: -1, act: "none" }],
              "wait",
            ),
          );
      }
      return out;
    }
    if (!need) return out;
    if (need === "pop") {
      out.push(mk2(lineGoals(tiles, solid, bx, by, 2, 3, "x", { tool: "pop", wait: 80 }), "pop"));
    } else {
      out.push(
        mk2(lineGoals(tiles, solid, bx, by, 2, 5, "x", { tool: need, wait: 30 }), `t-${need}`),
      );
    }
    return out;
  }

  // ---- choosing ------------------------------------------------------------------------------
  const timedWon = new Set<string>();

  function choose(): Obj | null {
    const tiles = sim.tiles;
    const h = here();
    const r = reach(tiles, h.x, h.y);
    const list = objectives(tiles);
    let best: { o: Obj; g: Goal | null; cost: number } | null = null;
    const now = frame;
    for (const o of list) {
      if ((blacklist.get(o.key) ?? 0) > now) continue;
      if (o.chase) {
        const t = o.chase();
        if (!t) continue;
        const g = bestAdjacent(tiles, r, t.x, t.y);
        if (!g) continue;
        const cost = (r.dist[g.y * r.w + g.x] ?? Infinity) + o.weight * 10;
        if (!best || cost < best.cost) best = { o, g, cost };
        continue;
      }
      for (const g of o.goals) {
        const dd = r.dist[g.y * r.w + g.x]!;
        if (!Number.isFinite(dd)) continue;
        const cost = dd + o.weight * 10;
        if (!best || cost < best.cost) best = { o, g, cost };
      }
    }
    if (best) {
      objCache = best.o;
      routeGoal = best.g;
      route = (best.g ? routeTo(r, best.g.x, best.g.y) : null) ?? [];
      return best.o;
    }
    // nothing reachable: a crystal flip or a turn of the tide might open something
    const alt = altWorld(list, r);
    if (alt) return alt;
    return exitObjective(tiles, r);
  }

  function bestAdjacent(tiles: Uint8Array, r: Reach, tx: number, ty: number): Goal | null {
    let best: Goal | null = null;
    let bd = Infinity;
    for (let d = 0 as Dir4; d < 4; d = (d + 1) as Dir4) {
      const sx = tx - DX[d]!;
      const sy = ty - DY[d]!;
      if (!inB(sx, sy)) continue;
      const dd = r.dist[sy * r.w + sx]!;
      if (dd < bd) {
        bd = dd;
        best = { x: sx, y: sy, face: d, act: "none" };
      }
    }
    void tiles;
    return best;
  }

  /** Something is out of reach now but would not be if a crystal flipped or the tide turned. */
  function altWorld(list: Obj[], r: Reach): Obj | null {
    // a way out that is open now needs no waiting for the tide or a crystal
    const exitNow = (sim.area.data.exits ?? []).some(
      (ex) =>
        evalCond(progress, ex.when) &&
        Number.isFinite(r.dist[ex.y * r.w + ex.x]!) &&
        !exhausted.has(ex.to[0]),
    );
    const area = sim.area;
    const crystalPart = sim.runParts.find((q) => q.part.def.kind === "crystal");
    const variants: { crystal: 0 | 1; tideLow: boolean; what: string }[] = [];
    if (crystalPart)
      variants.push({ crystal: sim.crystal === 0 ? 1 : 0, tideLow: sim.tideLow, what: "crystal" });
    if (area.data.tide)
      variants.push({ crystal: sim.crystal, tideLow: !sim.tideLow, what: "tide" });
    for (const v of variants) {
      const tiles = worldTiles(area, progress, { crystal: v.crystal, tideLow: v.tideLow });
      const h = here();
      const rr = reach(tiles, h.x, h.y);
      const reachable = list.some(
        (o) =>
          (blacklist.get(o.key) ?? 0) <= frame &&
          o.goals.some((g) => Number.isFinite(rr.dist[g.y * rr.w + g.x]!)),
      );
      const exits = (area.data.exits ?? []).some(
        (ex) =>
          evalCond(progress, ex.when) &&
          Number.isFinite(rr.dist[ex.y * rr.w + ex.x]!) &&
          !exhausted.has(ex.to[0]),
      );
      if (!reachable && (!exits || exitNow)) continue;
      if (v.what === "tide") {
        waitTide = frame + 60;
        bump("tide");
        return { key: "wait-tide", kind: "wait", weight: 0, tx: h.x, ty: h.y, goals: [] };
      }
      if (crystalPart) {
        const solid = solidCells();
        const cp = crystalPart.part;
        const goals = adjGoals(sim.tiles, solid, cp.x, cp.y, "a", { wait: 30 });
        const r0 = reach(sim.tiles, h.x, h.y);
        let bestG: Goal | null = null;
        let bd = Infinity;
        for (const g of goals) {
          const dd = r0.dist[g.y * r0.w + g.x]!;
          if (dd < bd) {
            bd = dd;
            bestG = g;
          }
        }
        if (bestG) {
          routeGoal = bestG;
          route = routeTo(r0, bestG.x, bestG.y) ?? [];
          return {
            key: `${area.id}:crystal${sim.crystal}`,
            kind: "crystal",
            weight: 4,
            tx: cp.x,
            ty: cp.y,
            goals: [bestG],
          };
        }
      }
    }
    return null;
  }

  function exitObjective(tiles: Uint8Array, r: Reach): Obj | null {
    const area = sim.area;
    // mark this area done for now, until the player's progress changes
    const sig = progressSig();
    if (!exhausted.has(area.id) || exhausted.get(area.id) !== sig) exhausted.set(area.id, sig);
    for (const [k, v] of exhausted) if (v !== sig) exhausted.delete(k);
    // area graph: from here to the nearest area not yet exhausted
    const skip = new Set<string>();
    let best = null as { x: number; y: number; d: number } | null;
    let next: { hop: string } | null = null;
    for (let tries = 0; tries < 12; tries++) {
      next = nextArea(area.id, skip);
      if (!next) return null;
      for (const ex of area.data.exits ?? []) {
        if (ex.to[0] !== next.hop || !evalCond(progress, ex.when)) continue;
        for (let yy = ex.y; yy < ex.y + ex.h; yy++)
          for (let xx = ex.x; xx < ex.x + ex.w; xx++) {
            const dd = r.dist[yy * r.w + xx]!;
            if (Number.isFinite(dd) && (!best || dd < best.d)) best = { x: xx, y: yy, d: dd };
          }
      }
      if (best) break;
      skip.add(next.hop);
    }
    void tiles;
    if (!best || !next) return null;
    routeGoal = { x: best.x, y: best.y, face: -1, act: "none" };
    route = routeTo(r, best.x, best.y) ?? [];
    lastExit = { area: next.hop, x: best.x, y: best.y };
    return {
      key: `exit:${area.id}->${next.hop}`,
      kind: "exit",
      weight: 100,
      tx: best.x,
      ty: best.y,
      goals: [routeGoal],
    };
  }

  /** The first hop toward the nearest area that is unvisited or not yet exhausted. */
  function nextArea(from: string, skip: ReadonlySet<string> = new Set()): { hop: string } | null {
    // the nearest area never visited comes first, then the nearest one not yet searched through
    for (const pass of [0, 1]) {
      const seen = new Map<string, string>([[from, ""]]);
      let frontier = [from];
      while (frontier.length) {
        const nxt: string[] = [];
        for (const a of frontier) {
          const ad = cat.areas.get(a);
          for (const ex of ad?.data.exits ?? []) {
            if (!evalCond(progress, ex.when)) continue;
            const to = ex.to[0];
            if (seen.has(to) || !cat.areas.has(to)) continue;
            const hop = a === from ? to : seen.get(a)!;
            if (skip.has(hop)) continue;
            seen.set(to, hop);
            const wanted =
              pass === 0
                ? !progress.visited.has(to)
                : !progress.visited.has(to) || !exhausted.has(to);
            if (wanted) return { hop };
            nxt.push(to);
          }
        }
        frontier = nxt;
      }
    }
    return null;
  }

  const progressSig = (): string => {
    let c = 0;
    for (const v of Object.values(progress.counters)) c += v;
    return [
      progress.items.size,
      progress.flags.size,
      progress.bosses.size,
      c,
      Object.values(progress.quests).join(""),
      progress.petals,
    ].join("|");
  };

  // ---- acting --------------------------------------------------------------------------------
  const tap = (b: keyof PadState, held: Partial<Record<keyof PadState, boolean>> = {}): PadState =>
    prev[b] ? mk(held) : mk({ ...held, [b]: true });

  function selectTool(kind: ToolKind): PadState | null {
    const id = toolOf(kind);
    if (!id) return null;
    if (sim.tool === id) return null;
    return tap("r");
  }

  function steer(tx: number, ty: number, d: Dir4): PadState {
    const hx = sim.hero.x;
    const hy = sim.hero.y;
    const cx = tx + 0.5;
    const cy = ty + 0.5;
    const held: Partial<Record<keyof PadState, boolean>> = {};
    held[dk(d)] = true;
    // keep the lane's centre line
    if (d === 0 || d === 2) {
      if (hx < cx - 0.1) held.right = true;
      else if (hx > cx + 0.1) held.left = true;
    } else {
      if (hy < cy - 0.1) held.down = true;
      else if (hy > cy + 0.1) held.up = true;
    }
    return mk(held);
  }

  function goTo(cx: number, cy: number): PadState {
    const dx = cx + 0.5 - sim.hero.x;
    const dy = cy + 0.5 - sim.hero.y;
    const held: Partial<Record<keyof PadState, boolean>> = {};
    if (dx > 0.08) held.right = true;
    else if (dx < -0.08) held.left = true;
    if (dy > 0.08) held.down = true;
    else if (dy < -0.08) held.up = true;
    return mk(held);
  }

  function combat(): PadState | null {
    if (sim.hero.mode !== "walk") return null;
    let target: (typeof sim.enemies)[number] | null = null;
    let td = 1.45;
    for (const e of sim.enemies) {
      if (e.state === "dead" || e.state === "under") continue;
      const d = Math.hypot(e.x - sim.hero.x, e.y - sim.hero.y);
      if (d < td) {
        td = d;
        target = e;
      }
    }
    if (!target) return null;
    // standing on top of it (nothing hurts in an assisted run): a swing still reaches it
    if (td < 0.4) return tap("a");
    const dx = target.x - sim.hero.x;
    const dy = target.y - sim.hero.y;
    const want: Dir4 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    const def = cat.enemies[target.kind];
    if (def?.brain === "guard") {
      // face it and the shell turns the stick: use a tool it is weak to, or go round the back
      const weak = (def.weak ?? []).find((k) => hasTool(k));
      if (weak) {
        const sel = selectTool(weak);
        if (sel) return sel;
        toolsUsed.add(weak);
        return sim.hero.face === want ? tap("x") : mk({ [dk(want)]: true });
      }
      const side: Dir4 = want === 1 || want === 3 ? (dy >= 0 ? 2 : 0) : dx >= 0 ? 1 : 3;
      return mk({ [dk(side)]: true });
    }
    if (sim.hero.face !== want) return mk({ [dk(want)]: true });
    // off to one side (a flyer hovering on a diagonal): line up with it first, or the swing misses
    const side = want === 1 || want === 3 ? dy : dx;
    if (td > 0.9 && Math.abs(side) > 0.6) {
      const step: Dir4 = want === 1 || want === 3 ? (dy > 0 ? 2 : 0) : dx > 0 ? 1 : 3;
      return mk({ [dk(step)]: true });
    }
    return tap("a");
  }

  function atGoal(g: Goal): boolean {
    return (
      sim.hero.mode === "walk" &&
      Math.abs(sim.hero.x - (g.x + 0.5)) < 0.2 &&
      Math.abs(sim.hero.y - (g.y + 0.5)) < 0.2
    );
  }

  function follow(): PadState {
    const hr = sim.hero;
    if (
      hr.mode === "slide" ||
      hr.mode === "pulled" ||
      hr.mode === "roll" ||
      hr.mode === "swing" ||
      hr.mode === "hold" ||
      hr.mode === "dizzy" ||
      hr.mode === "fall"
    )
      return mk({});
    const h = here();
    // drop the edges behind us
    while (route.length && !(route[0]!.fx === h.x && route[0]!.fy === h.y)) {
      const e = route[0]!;
      if (e.tx === h.x && e.ty === h.y) route.shift();
      else break;
    }
    const e = route[0];
    if (!e) return mk({});
    if (e.fx !== h.x || e.fy !== h.y) {
      route = [];
      return mk({});
    }
    if (e.kind === "line") {
      if (Math.abs(hr.x - (e.fx + 0.5)) > 0.2 || Math.abs(hr.y - (e.fy + 0.5)) > 0.2)
        return goTo(e.fx, e.fy);
      const sel = selectTool("line");
      if (sel) return sel;
      if (hr.face !== e.d) return mk({ [dk(e.d)]: true });
      toolsUsed.add("line");
      bump("line");
      route.shift();
      return tap("x");
    }
    if (e.kind === "slide") bump("ice", 0);
    return steer(e.tx, e.ty, e.d);
  }

  function actAtGoal(g: Goal): PadState {
    const hr = sim.hero;
    if (actCooldown > 0) {
      actCooldown--;
      return mk({});
    }
    if (g.tool) {
      const sel = selectTool(g.tool);
      if (sel) return sel;
    }
    if (g.face >= 0 && hr.face !== g.face) return mk({ [dk(g.face)]: true });
    if (g.act === "none") return mk({});
    if (g.act === "hold") return mk({ [dk(g.face as Dir4)]: true });
    if (g.tool) {
      toolsUsed.add(g.tool);
      if (g.tool === "pop") bump("pop", 0);
    }
    actCooldown = g.wait ?? 20;
    return tap(g.act);
  }

  function pad(): PadState {
    frame++;
    const out = decide();
    prev = out;
    return out;
  }

  function decide(): PadState {
    const talk = talkView();
    if (talk) {
      if (!talk.done) return tap("a");
      if (talk.choices > 0) {
        if (talk.cursor < talk.pick) return tap("down");
        if (talk.cursor > talk.pick) return tap("up");
      }
      return tap("a");
    }
    const hr = sim.hero;
    if (hr.mode === "slide") {
      if (!sliding) bump("ice");
      sliding = true;
    } else sliding = false;
    if (sim.pending) return mk({});
    if (
      hr.mode === "hold" ||
      hr.mode === "dizzy" ||
      hr.mode === "fall" ||
      hr.mode === "pulled" ||
      hr.mode === "slide"
    ) {
      if (hr.mode === "slide") bump("ice", 0);
      return mk({});
    }
    if (hr.mode === "walk") {
      const c = combat();
      if (c && sim.challengeActive < 0 && !objIsFight()) {
        route = [];
        return c;
      }
      if (c && (objIsFight() || sim.challengeActive >= 0)) return c;
    }
    if (waitTide > frame) return mk({});
    // re-plan now and then, or when there is nothing to follow
    const replan =
      frame % 12 === 1 || !current || (route.length === 0 && !(routeGoal && atGoal(routeGoal)));
    if (replan) {
      const before = current?.key ?? "";
      current = choose();
      if (current && current.key !== before) {
        attempts.set(current.key, 0);
        lastKey = current.key;
        boredFrames = 0;
      }
      // an objective that has vanished counts as done
      if (before && before !== current?.key && lastCount) void 0;
    }
    if (!current) return mk({});
    // bored: the same objective for too long gets set aside
    boredFrames++;
    const score = progressSig() + `|${sim.area.id}`;
    if (score !== String(lastScore)) {
      lastScore = score as unknown as number;
    }
    if (boredFrames > 60 * 45 && current.kind !== "wait") {
      blacklist.set(current.key, frame + 60 * 90);
      current = null;
      boredFrames = 0;
      return mk({});
    }
    if (current.kind === "wait") return mk({});
    const g = routeGoal;
    if (!g) return mk({});
    if (current.chase) {
      const t = current.chase();
      if (!t) return mk({});
      const dist = Math.hypot(t.x + 0.5 - hr.x, t.y + 0.5 - hr.y);
      if (current.kind === "fight") {
        if (dist < 1.4) return combat() ?? mk({});
      }
      if (route.length) return follow();
      return goTo(t.x, t.y);
    }
    if (route.length) return follow();
    if (atGoal(g)) {
      if (current.kind === "talk" && (attempts.get(current.key) ?? 0) >= 30) {
        const m = current.key.split(":");
        const npcPart = sim.runParts.find(
          (q) => `${sim.area.id}:${q.part.idx}` === `${m[0]}:${m[1]}`,
        );
        if (npcPart && npcPart.part.def.kind === "npc") {
          const nn = cat.npcs[npcPart.part.def.npc];
          const t = nn?.talk.find((q) => evalCond(progress, q.if));
          if (t) talked.add(`${npcPart.part.def.npc}:${t.start}`);
        }
        bump("dialogue");
      }
      const n = (attempts.get(current.key) ?? 0) + 1;
      attempts.set(current.key, n);
      if (
        n > 80 &&
        current.kind !== "block" &&
        current.kind !== "lock" &&
        current.kind !== "boss"
      ) {
        blacklist.set(current.key, frame + 60 * 60);
        current = null;
        return mk({});
      }
      if (n % 4 === 1) countKind(current);
      return actAtGoal(g);
    }
    // off the plan: walk straight to the goal tile
    return goTo(g.x, g.y);
  }
  const objIsFight = () => current?.kind === "fight";

  const counted = new Set<string>();
  function countKind(o: Obj): void {
    if (counted.has(o.key)) return;
    counted.add(o.key);
    const map: Record<string, string> = {
      switch: "switch",
      timed: "race",
      crack: "pop",
      clod: "roll",
      sprout: "grow",
      pinwheel: "gust",
      sequence: "sequence",
      block: "block",
      plate: "plate",
      chase: "chase",
      challenge: "challenge",
      boss: "boss",
      crystal: "crystal",
    };
    const k = map[o.kind];
    if (k) bump(k);
  }

  function summary(): Record<string, number> {
    const s = { ...stats };
    for (const a of progress.visited) {
      if (before.has(a)) continue;
      const ad = cat.areas.get(a);
      if (ad?.data.dark) s.dark = (s.dark ?? 0) + 1;
      if (ad?.data.tide) s.tide = Math.max(s.tide ?? 0, 1);
      for (const q of ad?.parts ?? []) {
        if (q.def.kind === "roller") s.roller = (s.roller ?? 0) + 1;
        if (q.def.kind === "plate" && isOpened(progress, a, q.idx))
          s.plate = Math.max(s.plate ?? 0, 1);
        if (q.def.kind === "crystal") s.crystal = Math.max(s.crystal ?? 0, 1);
        if (q.def.kind === "sprout" && isOpened(progress, a, q.idx)) s.grow = (s.grow ?? 0) + 1;
        if (q.def.kind === "post") s.line = Math.max(s.line ?? 0, stats.line ?? 0);
      }
      if (ad && [...ad.tiles].some((c) => c === T.ICE)) s.ice = Math.max(s.ice ?? 0, 1);
    }
    return s;
  }

  void lastKey;
  void lastCount;
  void objCache;
  void lastExit;
  void (null as unknown as Cond);

  return {
    pad,
    objective() {
      if (!current) return null;
      return { x: current.tx, y: current.ty };
    },
    describe: () =>
      `${current?.kind ?? "-"}:${current?.key ?? "-"} route=${route.length} goal=${routeGoal ? `${routeGoal.x},${routeGoal.y}` : "-"} mode=${sim.hero.mode}`,
    toolsUsed: () => [...toolsUsed],
    stats: summary,
  };
}
