/** Grid search shared by game families: A* over walkable cells, flood fills and sight lines. */

export interface GridView {
  readonly width: number;
  readonly height: number;
  /** Cost of stepping onto a cell: Infinity (or less than 0) for blocked, 1 for plain ground. */
  cost(x: number, y: number): number;
}

const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** The cheapest path of cells from `from` to `to` (inclusive), 4-connected, or null. */
export function findPath(
  grid: GridView,
  from: readonly [number, number],
  to: readonly [number, number],
  limit = 40000,
): [number, number][] | null {
  const W = grid.width;
  const H = grid.height;
  const key = (x: number, y: number) => y * W + x;
  if (from[0] === to[0] && from[1] === to[1]) return [[from[0], from[1]]];
  const g = new Map<number, number>();
  const prev = new Map<number, number>();
  const open: { k: number; f: number }[] = [];
  const start = key(from[0], from[1]);
  g.set(start, 0);
  open.push({ k: start, f: Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]) });
  const goal = key(to[0], to[1]);
  let expanded = 0;
  while (open.length && expanded < limit) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i]!.f < open[bi]!.f) bi = i;
    const cur = open[bi]!;
    open[bi] = open[open.length - 1]!;
    open.pop();
    if (cur.k === goal) {
      const out: [number, number][] = [];
      let k = goal;
      for (;;) {
        out.push([k % W, Math.floor(k / W)]);
        if (k === start) break;
        k = prev.get(k)!;
      }
      return out.reverse();
    }
    expanded++;
    const cx = cur.k % W;
    const cy = Math.floor(cur.k / W);
    const cg = g.get(cur.k)!;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const c = grid.cost(nx, ny);
      if (!(c >= 0) || c === Infinity) {
        if (!(nx === to[0] && ny === to[1])) continue;
        if (!(c >= 0)) continue;
      }
      const nk = key(nx, ny);
      const ng = cg + (c === Infinity ? 1 : c);
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        prev.set(nk, cur.k);
        open.push({ k: nk, f: ng + Math.abs(nx - to[0]) + Math.abs(ny - to[1]) });
      }
    }
  }
  return null;
}

/** Every cell reachable from `from` (4-connected) through cells `passable` allows. */
export function floodFill(
  width: number,
  height: number,
  from: readonly [number, number],
  passable: (x: number, y: number, fromX: number, fromY: number) => boolean,
): Uint8Array {
  const seen = new Uint8Array(width * height);
  const stack = [from[1] * width + from[0]];
  seen[stack[0]!] = 1;
  while (stack.length) {
    const k = stack.pop()!;
    const x = k % width;
    const y = Math.floor(k / width);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nk = ny * width + nx;
      if (seen[nk] || !passable(nx, ny, x, y)) continue;
      seen[nk] = 1;
      stack.push(nk);
    }
  }
  return seen;
}

/** True when no blocking cell lies on the straight line between two points (tile units). */
export function lineClear(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  blocked: (cx: number, cy: number) => boolean,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 3));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (blocked(Math.floor(x0 + dx * t), Math.floor(y0 + dy * t))) return false;
  }
  return true;
}
