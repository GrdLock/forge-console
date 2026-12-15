/**
 * Frost Slide: a sliding puzzle on ice. The penguin slides until something stops it (a wall, a
 * snowdrift or a crate); collect every fish, then reach the hole. Crates slide too when pushed
 * into open ice. Undo any move. A sample of the general route (session 14b): the board, the
 * clock's tweens, undo kept in plain state, and a pilot that solves the level by search.
 */
import { board, clock, defineGame, type Board, type Ctx } from "forge:lib";

/** Tile codes on the board (the level's `rows`). */
const WALL = 1;
const ICE = 2;
const SNOW = 3;

interface Crate {
  x: number;
  y: number;
}

interface Frame {
  px: number;
  py: number;
  fish: number[];
  crates: Crate[];
}

interface S {
  b: Board;
  px: number;
  py: number;
  /** Where the penguin is drawn while it slides. */
  sx: number;
  sy: number;
  slide: { fx: number; fy: number; tx: number; ty: number; t: number; d: number } | null;
  face: number;
  fish: number[];
  crates: Crate[];
  exitX: number;
  exitY: number;
  moves: number;
  undo: Frame[];
  won: boolean;
  wonAt: number;
  bump: number;
  total: number;
}

const DIRS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

function parse(g: Ctx): S {
  const rows = (g.data.rows as string[] | undefined) ?? ["wwwww", "ws.ew", "wwwww"];
  const w = Math.max(...rows.map((r) => r.length));
  const b = board.makeBoard(w, rows.length, WALL);
  const s: S = {
    b,
    px: 1,
    py: 1,
    sx: 1,
    sy: 1,
    slide: null,
    face: 2,
    fish: [],
    crates: [],
    exitX: 0,
    exitY: 0,
    moves: 0,
    undo: [],
    won: false,
    wonAt: 0,
    bump: 0,
    total: 0,
  };
  rows.forEach((row, y) => {
    for (let x = 0; x < w; x++) {
      const c = row[x] ?? "w";
      const code = c === "w" ? WALL : c === "n" ? SNOW : ICE;
      board.setCell(b, x, y, code);
      if (c === "s") {
        s.px = s.sx = x;
        s.py = s.sy = y;
      } else if (c === "f") s.fish.push(y * w + x);
      else if (c === "c") s.crates.push({ x, y });
      else if (c === "e") {
        s.exitX = x;
        s.exitY = y;
      }
    }
  });
  s.total = s.fish.length;
  return s;
}

const crateAt = (crates: readonly Crate[], x: number, y: number): number =>
  crates.findIndex((c) => c.x === x && c.y === y);

/** Where something sliding from (x, y) in direction d stops. */
function slideEnd(
  b: Board,
  crates: readonly Crate[],
  x: number,
  y: number,
  dx: number,
  dy: number,
): [number, number] {
  let cx = x;
  let cy = y;
  for (let i = 0; i < 64; i++) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (board.cell(b, nx, ny, WALL) === WALL || crateAt(crates, nx, ny) >= 0) break;
    cx = nx;
    cy = ny;
    if (board.cell(b, cx, cy) === SNOW) break;
  }
  return [cx, cy];
}

/**
 * One move as pure data: the penguin's end, the fish it passed and the crates after it. A crate
 * right in front is pushed and slides on its own; the penguin then stays put.
 */
function moveResult(
  b: Board,
  px: number,
  py: number,
  fish: readonly number[],
  crates: readonly Crate[],
  d: number,
): { x: number; y: number; fish: number[]; crates: Crate[] } | null {
  const [dx, dy] = DIRS[d]!;
  const front = crateAt(crates, px + dx, py + dy);
  if (front >= 0) {
    const c = crates[front]!;
    const [ex, ey] = slideEnd(b, crates, c.x, c.y, dx, dy);
    if (ex === c.x && ey === c.y) return null;
    const moved = crates.map((k, i) => (i === front ? { x: ex, y: ey } : { x: k.x, y: k.y }));
    return { x: px, y: py, fish: [...fish], crates: moved };
  }
  const [ex, ey] = slideEnd(b, crates, px, py, dx, dy);
  if (ex === px && ey === py) return null;
  const left: number[] = [];
  for (const f of fish) {
    const fx = f % b.w;
    const fy = Math.floor(f / b.w);
    const onPath =
      dx !== 0
        ? fy === py && (fx - px) * dx >= 0 && (fx - ex) * dx <= 0
        : fx === px && (fy - py) * dy >= 0 && (fy - ey) * dy <= 0;
    if (!onPath) left.push(f);
  }
  return { x: ex, y: ey, fish: left, crates: crates.map((k) => ({ x: k.x, y: k.y })) };
}

/** The shortest list of moves that wins from here (a breadth-first search), or null. */
function solve(s: S): number[] | null {
  const key = (x: number, y: number, fish: readonly number[], crates: readonly Crate[]): string =>
    [
      y * s.b.w + x,
      ...fish,
      -1,
      ...crates.map((c) => c.y * s.b.w + c.x).sort((a, b) => a - b),
    ].join(":");
  type Node = { x: number; y: number; fish: number[]; crates: Crate[]; path: number[] };
  const seen = new Set<string>();
  const queue: Node[] = [
    {
      x: s.px,
      y: s.py,
      fish: [...s.fish],
      crates: s.crates.map((c) => ({ x: c.x, y: c.y })),
      path: [],
    },
  ];
  seen.add(key(s.px, s.py, s.fish, s.crates));
  for (let head = 0; head < queue.length && head < 20000; head++) {
    const n = queue[head]!;
    for (let d = 0; d < 4; d++) {
      const r = moveResult(s.b, n.x, n.y, n.fish, n.crates, d);
      if (!r) continue;
      const path = [...n.path, d];
      if (!r.fish.length && passesExit(s, n.x, n.y, r.x, r.y)) return path;
      const k = key(r.x, r.y, r.fish, r.crates);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push({ ...r, path });
    }
  }
  return null;
}

/** The hole catches a penguin that slides over it once every fish is eaten. */
function passesExit(s: S, fx: number, fy: number, tx: number, ty: number): boolean {
  if (fx === tx) return s.exitX === fx && (s.exitY - fy) * (s.exitY - ty) <= 0;
  if (fy === ty) return s.exitY === fy && (s.exitX - fx) * (s.exitX - tx) <= 0;
  return false;
}

function tryMove(s: S, d: number, g: Ctx): void {
  const r = moveResult(s.b, s.px, s.py, s.fish, s.crates, d);
  s.face = d;
  if (!r) {
    s.bump = 0.2;
    g.sound("thud");
    return;
  }
  s.undo.push({
    px: s.px,
    py: s.py,
    fish: [...s.fish],
    crates: s.crates.map((c) => ({ x: c.x, y: c.y })),
  });
  if (s.undo.length > 60) s.undo.shift();
  const ate = s.fish.length - r.fish.length;
  const pushed = r.x === s.px && r.y === s.py;
  // the hole stops the slide once it is open
  let tx = r.x;
  let ty = r.y;
  if (!r.fish.length && !pushed && passesExit(s, s.px, s.py, r.x, r.y)) {
    tx = s.exitX;
    ty = s.exitY;
  }
  s.slide = {
    fx: s.px,
    fy: s.py,
    tx,
    ty,
    t: 0,
    d: Math.max(0.08, (Math.abs(tx - s.px) + Math.abs(ty - s.py)) / 16),
  };
  s.px = tx;
  s.py = ty;
  s.fish = r.fish;
  s.crates = r.crates;
  s.moves++;
  g.sound(pushed ? "swoosh" : "roll");
  if (ate > 0) {
    g.sound("pickup");
    g.float("hud.yum", tx + 0.5, ty, [], "#fff3a8");
  }
}

export default defineGame<S>({
  dimension: "2d",
  controls: {
    up: "ctl.slide",
    down: "ctl.slide",
    left: "ctl.slide",
    right: "ctl.slide",
    b: "ctl.undo",
    y: "ctl.restart",
  },
  levels: ["first-ice", "crate-stop", "snowdrifts", "fish-row", "the-long-way", "frozen-yard"],
  start: (g) => parse(g),
  update: (s, g) => {
    if (s.bump > 0) s.bump = Math.max(0, s.bump - g.dt);
    if (s.slide) {
      s.slide.t += g.dt;
      const k = clock.tweenValue({
        from: 0,
        to: 1,
        t: Math.min(s.slide.t, s.slide.d),
        seconds: s.slide.d,
        ease: "out",
      });
      s.sx = s.slide.fx + (s.slide.tx - s.slide.fx) * k;
      s.sy = s.slide.fy + (s.slide.ty - s.slide.fy) * k;
      if (s.slide.t >= s.slide.d) {
        s.slide = null;
        s.sx = s.px;
        s.sy = s.py;
        if (!s.fish.length && s.px === s.exitX && s.py === s.exitY) {
          s.won = true;
          s.wonAt = g.time;
          g.sound("win");
          g.effect("confetti", s.px + 0.5, s.py + 0.5);
        }
      }
      return;
    }
    if (s.won) return;
    if (g.pad.pressed("b") && s.undo.length) {
      const f = s.undo.pop()!;
      s.px = s.sx = f.px;
      s.py = s.sy = f.py;
      s.fish = f.fish;
      s.crates = f.crates;
      s.moves++;
      g.sound("blip");
      return;
    }
    if (g.pad.pressed("y")) {
      const fresh = parse(g);
      Object.assign(s, fresh, { moves: s.moves + 1 });
      g.sound("swoosh");
      return;
    }
    for (let d = 0; d < 4; d++) {
      const b = (["up", "right", "down", "left"] as const)[d]!;
      if (g.pad.repeat(b, 18, 10)) {
        tryMove(s, d, g);
        return;
      }
    }
  },
  world: (s) => ({
    width: s.b.w,
    height: s.b.h,
    tiles: s.b.cells,
    theme: "ice",
    background: "night-sky",
    view: "flat",
    music: "ww-ice",
  }),
  draw: (s, d, g) => {
    const zoom = Math.min(1.6, (32 / (s.b.w + 2)) * 0.98, 18 / (s.b.h + 3.2));
    d.camera(s.b.w / 2, s.b.h / 2 + 0.6, zoom);
    const open = !s.fish.length;
    d.sprite(open ? "hole-open" : "hole", s.exitX + 0.5, s.exitY + 0.95, { id: "hole", t: g.time });
    for (const f of s.fish)
      d.sprite("fish", (f % s.b.w) + 0.5, Math.floor(f / s.b.w) + 0.85, {
        id: "fish-" + String(f),
        t: g.time,
      });
    s.crates.forEach((c, i) =>
      d.sprite("crate", c.x + 0.5, c.y + 0.95, { id: "crate-" + String(i) }),
    );
    const wobble = s.bump > 0 ? Math.sin(s.bump * 60) * 0.06 : 0;
    d.sprite("penguin", s.sx + 0.5 + wobble, s.sy + 0.95, {
      id: "me",
      flip: s.face === 3,
      state: s.won ? "happy" : s.slide ? "run" : "idle",
      t: g.time,
      alpha: s.won ? Math.max(0, 1 - (g.time - s.wonAt) * 2) : 1,
    });
    d.panel(0, 0, 1280, 64, "#0b1830", { alpha: 0.75 });
    d.text("level." + g.level, 24, 32, { anchor: "l", size: 30, role: "heading" });
    d.text("hud.moves", 1256, 32, { anchor: "r", size: 28, args: [s.moves], role: "hud" });
    d.text("hud.fish", 760, 32, {
      anchor: "r",
      size: 28,
      args: [s.fish.length],
      role: "hud",
      color: open ? "#9df5a4" : "#ffffff",
    });
    if (g.time < 6 && g.index === 0)
      d.text("hint.first", 640, 690, { size: 24, role: "small", alpha: Math.min(1, 6 - g.time) });
    if (open && !s.won)
      d.text("hint.open", 640, 690, { size: 24, role: "small", color: "#9df5a4" });
  },
  status: (s, g) => {
    const eaten = s.total - s.fish.length;
    return {
      outcome: s.won && g.time - s.wonAt > 0.6 ? "won" : "playing",
      progress: s.won ? 1 : (eaten + (s.fish.length ? 0 : 0.5)) / (s.total + 1),
      score: Math.max(0, 1000 - s.moves * 25),
    };
  },
  pilot: (s, g) => {
    if (s.slide || s.won) return null;
    const path = solve(s);
    if (!path?.length) return { b: g.tick % 20 === 0 && s.undo.length > 0 };
    const b = (["up", "right", "down", "left"] as const)[path[0]!]!;
    // a fresh press each move: let go between moves
    return g.tick % 2 === 0 ? { [b]: true } : null;
  },
  facts: (s) => ({ fish: s.fish.length, moves: s.moves, crates: s.crates.length, won: s.won }),
});
