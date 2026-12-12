/**
 * The reach graph of a level: every place a player can stand, and the walks, falls, jumps,
 * swims, spring bounces, rides and doors between them. Rough on purpose (jump arcs are tested
 * against tiles, not simulated): the pilot uses it to steer a search that runs the real
 * simulation, and the depth report uses it to count routes and measure height.
 */
import type { LevelData } from "./data.ts";
import type { ParsedLevel } from "./parse.ts";
import {
  SWITCH_CODES,
  SWITCH_COLORS,
  type SwitchColor,
  TILE,
  isBlocking,
  isSlope,
} from "./tiles.ts";

export interface Reach {
  readonly width: number;
  readonly height: number;
  /** Is the cell (x, y) somewhere a player stands (feet at y + 1)? */
  stand(cx: number, cy: number): boolean;
  /** Edges out of a cell as flat pairs: target, cost (rough seconds), target, cost… */
  readonly out: readonly number[][];
  /** Edges into a cell, the same way. */
  readonly into: readonly number[][];
}

export type SwitchState = Readonly<Record<SwitchColor, boolean>>;
export const ALL_ON: SwitchState = { red: true, blue: true, green: true };

/**
 * The level's tiles with the switch colours set as given. `merged` makes every switch block
 * both something to stand on and something to pass through: the hopeful view for beat blocks.
 */
export function buildReach(
  level: ParsedLevel,
  data: LevelData,
  state: SwitchState = ALL_ON,
  merged = false,
): Reach {
  const { width: W, height: H } = level;
  const tiles = Uint8Array.from(level.tiles);
  for (const color of SWITCH_COLORS) {
    if (state[color]) continue;
    const [on, off] = SWITCH_CODES[color];
    for (let i = 0; i < tiles.length; i++)
      if (tiles[i] === on) tiles[i] = off;
      else if (tiles[i] === off) tiles[i] = on;
  }
  const isSwitch = (c: number) => c >= TILE.RED_ON && c <= TILE.GREEN_OFF;
  const code = (cx: number, cy: number): number =>
    cx < 0 || cx >= W || cy < 0 || cy >= H ? 0 : tiles[cy * W + cx]!;
  const solid = (cx: number, cy: number): boolean => {
    if (cx < 0 || cx >= W) return true;
    if (cy < 0 || cy >= H) return false;
    const c = tiles[cy * W + cx]!;
    if (merged && isSwitch(c)) return false;
    return isBlocking(c);
  };
  const plat = new Set<number>();
  const mark = (mx: number, my: number, w: number) => {
    for (let x = Math.floor(mx); x <= Math.floor(mx + w - 0.01); x++)
      if (x >= 0 && x < W && my >= 0 && my < H) plat.add(Math.floor(my) * W + x);
  };
  for (const m of data.movers ?? []) {
    const path = m.path ?? "line";
    if (path === "loop") {
      const r = m.r ?? 3;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        mark(m.x + Math.cos(a) * r - m.w / 2, m.y + Math.sin(a) * r, m.w);
      }
    } else if (path === "fall") mark(m.x, m.y, m.w);
    else
      for (let t = 0; t <= 8; t++)
        mark(m.x + ((m.dx ?? 0) * t) / 8, m.y + ((m.dy ?? 0) * t) / 8, m.w);
  }
  const floorTile = (cx: number, cy: number): boolean => {
    const c = code(cx, cy);
    if (merged && isSwitch(c)) return true;
    return (
      isBlocking(c) ||
      c === TILE.ONEWAY ||
      isSlope(c) ||
      (c === TILE.FAKE && code(cx, cy - 1) !== TILE.FAKE)
    );
  };
  const airOk = (cx: number, cy: number): boolean =>
    cx >= 0 && cx < W && cy >= 0 && cy < H && !solid(cx, cy) && code(cx, cy) !== TILE.SPIKE;
  const standAt = new Uint8Array(W * H);
  for (let cy = 0; cy < H; cy++)
    for (let cx = 0; cx < W; cx++) {
      const here = code(cx, cy);
      if (
        airOk(cx, cy) &&
        (floorTile(cx, cy + 1) ||
          plat.has((cy + 1) * W + cx) ||
          here === TILE.WATER ||
          (isSlope(here) && !isSlope(code(cx, cy - 1))))
      )
        standAt[cy * W + cx] = 1;
    }
  const stand = (cx: number, cy: number): boolean =>
    cx >= 0 && cx < W && cy >= 0 && cy < H && standAt[cy * W + cx] === 1;
  const springs = new Set<number>();
  for (const k of level.pickups)
    if (k.kind === "spring") springs.add(Math.floor(k.y - 0.01) * W + Math.floor(k.x));

  const n = W * H;
  const out: number[][] = Array.from({ length: n }, () => []);
  const into: number[][] = Array.from({ length: n }, () => []);
  const edge = (a: number, b: number, c: number) => {
    if (a === b) return;
    out[a]!.push(b, c);
    into[b]!.push(a, c);
  };
  // a jump lands at the end of a floor (the rest is a walk), which keeps the graph small
  const landing = (cx: number, cy: number): boolean =>
    stand(cx, cy) &&
    (!stand(cx - 1, cy) ||
      !stand(cx + 1, cy) ||
      springs.has(cy * W + cx) ||
      code(cx, cy) === TILE.WATER);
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
  for (let cy = 0; cy < H; cy++) {
    for (let cx = 0; cx < W; cx++) {
      if (!stand(cx, cy)) continue;
      const a = cy * W + cx;
      const inWater = code(cx, cy) === TILE.WATER;
      for (const dx of [-1, 1]) {
        const nx = cx + dx;
        // walking, also a step up or down a slope
        if (stand(nx, cy)) edge(a, cy * W + nx, 1);
        else if (stand(nx, cy - 1) && (isSlope(code(nx, cy - 1)) || isSlope(code(cx, cy))))
          edge(a, (cy - 1) * W + nx, 1.2);
        else if (airOk(nx, cy)) {
          // walk off the edge and fall
          let fy = cy;
          while (fy < H + 2 && airOk(nx, fy) && !stand(nx, fy)) fy++;
          if (stand(nx, fy)) edge(a, fy * W + nx, 1.5 + (fy - cy) * 0.4);
        }
      }
      if (inWater) {
        for (const dy of [-1, 1]) if (stand(cx, cy + dy)) edge(a, (cy + dy) * W + cx, 1);
      }
      // a crumbling floor gives way: wait on it and fall to whatever is below
      if (code(cx, cy + 1) === TILE.CRUMBLE) {
        let fy = cy + 2;
        while (fy < H && !stand(cx, fy) && (airOk(cx, fy) || code(cx, fy) === TILE.CRUMBLE)) fy++;
        if (stand(cx, fy)) edge(a, fy * W + cx, 2.5 + (fy - cy) * 0.3);
      }
      // jumps
      const spring = springs.has(a);
      const maxUp = spring ? 12 : 3;
      // a running jump with a flutter carries about 9 tiles to the same height, less going up
      for (let ty = cy - maxUp; ty <= cy + 8; ty++) {
        const maxDx = spring ? 6 : ty >= cy - 1 ? 9 : 7;
        for (let tx = cx - maxDx; tx <= cx + maxDx; tx++) {
          if ((tx === cx && ty === cy) || !landing(tx, ty)) continue;
          // the arc's height over the middle of the line between the two places: a spring
          // always throws you about 6 tiles up, a jump goes as high as it has to
          const rise = spring
            ? Math.max(1, 6 - (cy - ty) / 2)
            : Math.min(3.6, Math.max(2.5, cy - ty + 1.2));
          if (!clear(cx + 0.5, cy + 0.5, tx + 0.5, ty + 0.5, rise)) continue;
          edge(a, ty * W + tx, 2 + Math.abs(tx - cx) * 0.4 + Math.max(0, cy - ty) * 0.5);
        }
      }
    }
  }
  // moving platforms that travel up carry you: from each place along a vertical path, to its top
  for (const m of data.movers ?? []) {
    const dy = m.path === "loop" ? -2 * (m.r ?? 3) : (m.dy ?? 0);
    if (dy >= -3 || m.path === "fall") continue;
    const x0 = Math.floor(m.path === "loop" ? m.x - (m.r ?? 3) : m.x);
    const yLow = Math.floor(m.path === "loop" ? m.y + (m.r ?? 3) : m.y) - 1;
    const yTop = Math.floor(yLow + dy);
    for (let x = x0; x < x0 + m.w + 1; x++)
      for (let y = yLow; y > yTop; y--)
        for (let tx = x - 4; tx <= x + 4; tx++)
          for (let ty = yTop - 3; ty <= yTop + 1; ty++)
            if (stand(x, y) && stand(tx, ty)) edge(y * W + x, ty * W + tx, 3 + (y - ty) * 0.3);
  }
  // doors
  for (const d of data.doors ?? []) {
    const a = Math.floor(d.y) * W + Math.floor(d.x);
    const b = Math.floor(d.to[1]) * W + Math.floor(d.to[0]);
    if (a >= 0 && a < n && b >= 0 && b < n) edge(a, b, 1.5);
  }
  return { width: W, height: H, stand, out, into };
}

/** A small binary heap of [priority, value]. */
function heapPush(h: [number, number][], item: [number, number]): void {
  h.push(item);
  let i = h.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p]![0] <= h[i]![0]) break;
    [h[p], h[i]] = [h[i]!, h[p]!];
    i = p;
  }
}
function heapPop(h: [number, number][]): [number, number] {
  const top = h[0]!;
  const last = h.pop()!;
  if (h.length) {
    h[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < h.length && h[l]![0] < h[m]![0]) m = l;
      if (r < h.length && h[r]![0] < h[m]![0]) m = r;
      if (m === i) break;
      [h[m], h[i]] = [h[i]!, h[m]!];
      i = m;
    }
  }
  return top;
}

/** Shortest costs over the graph from `seeds`, forwards (from them) or backwards (to them). */
export function distances(reach: Reach, seeds: readonly number[], toSeeds: boolean): Float64Array {
  const dist = new Float64Array(reach.width * reach.height).fill(Infinity);
  const heap: [number, number][] = [];
  for (const s of seeds) {
    dist[s] = 0;
    heapPush(heap, [0, s]);
  }
  const edges = toSeeds ? reach.into : reach.out;
  while (heap.length) {
    const [d, u] = heapPop(heap);
    if (d > dist[u]!) continue;
    const list = edges[u]!;
    for (let i = 0; i < list.length; i += 2) {
      const v = list[i]!;
      const nd = d + list[i + 1]!;
      if (nd < dist[v]!) {
        dist[v] = nd;
        heapPush(heap, [nd, v]);
      }
    }
  }
  return dist;
}

/** The standing cell at or under a point (feet at y), or -1. */
export function cellAt(reach: Reach, x: number, y: number, depth = 30): number {
  const cx = Math.floor(x);
  const cy0 = Math.floor(y - 0.02);
  for (let cy = cy0; cy < Math.min(reach.height, cy0 + depth); cy++)
    if (reach.stand(cx, cy)) return cy * reach.width + cx;
  return -1;
}
