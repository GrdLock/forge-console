/**
 * Moss and Stone: a duel for a garden. Grow into a cell beside you, or leap two cells and leave
 * your old one behind; every rival piece you land next to joins you. Most pieces when the garden
 * is full wins. A sample of the general route (session 14b): a turn game whose rules are pure
 * functions, an opponent that looks ahead, and moves shown one at a time.
 */
import { board, brain, defineGame, type Board, type Ctx, type PadState } from "forge:lib";
import {
  EMPTY,
  MOSS,
  STONE,
  WATER,
  allMoves,
  count,
  duel,
  movesFrom,
  other,
  play,
  type Move,
} from "./rules.ts";

interface Show {
  from: number;
  to: number;
  side: number;
  won: number[];
  t: number;
}

interface S {
  b: Board;
  side: number;
  cx: number;
  cy: number;
  /** The piece picked up, or -1. */
  held: number;
  show: Show | null;
  think: number;
  over: number;
  passed: number;
  turn: number;
}

const FLY = 0.28;
const TURN = 0.22;

function begin(g: Ctx): S {
  const rows = (g.data.rows as string[] | undefined) ?? ["m.s", "...", "s.m"];
  const b = board.boardFromRows(rows, { m: MOSS, s: STONE, w: WATER });
  const at = Math.max(0, b.cells.indexOf(MOSS));
  return {
    b,
    side: MOSS,
    cx: at % b.w,
    cy: Math.floor(at / b.w),
    held: -1,
    show: null,
    think: 0,
    over: 0,
    passed: 0,
    turn: 1,
  };
}

function make(s: S, m: Move, g: Ctx): void {
  const side = s.side;
  const won = play(s.b, m, side);
  s.show = { from: m.from, to: m.to, side, won, t: 0 };
  s.held = -1;
  s.passed = 0;
  g.sound(side === MOSS ? "pop" : "thud");
}

function endTurn(s: S, g: Ctx): void {
  s.side = other(s.side);
  s.turn++;
  s.think = 0.45;
  if (allMoves(s.b, s.side).length) return;
  // no move: the other side carries on, and when neither can move the garden is settled
  s.passed++;
  if (s.passed >= 2 || !s.b.cells.includes(EMPTY) || count(s.b, s.side) === 0) {
    s.over = 0.01;
    g.sound(count(s.b, MOSS) > count(s.b, STONE) ? "win" : "lose");
    return;
  }
  g.float(s.side === MOSS ? "hud.you-pass" : "hud.they-pass", s.b.w / 2, s.b.h / 2, [], "#ffffff");
  endTurn(s, g);
}

const share = (s: S): number =>
  count(s.b, MOSS) / Math.max(1, count(s.b, MOSS) + count(s.b, STONE));

export default defineGame<S>({
  dimension: "2d",
  controls: {
    up: "ctl.move",
    down: "ctl.move",
    left: "ctl.move",
    right: "ctl.move",
    a: "ctl.pick",
    b: "ctl.drop",
  },
  levels: ["seedling", "stepping-stones", "the-pond", "old-wall", "the-gardener"],
  goal: "versus",
  start: (g) => begin(g),
  update: (s, g) => {
    if (s.over > 0) {
      s.over += g.dt;
      return;
    }
    if (s.show) {
      const before = s.show.t;
      s.show.t += g.dt;
      if (before < FLY && s.show.t >= FLY) {
        if (s.show.won.length) {
          g.sound("chime");
          g.shake(Math.min(1.2, s.show.won.length * 0.2));
          if (s.show.won.length > 2)
            g.float(
              "hud.plus",
              (s.show.to % s.b.w) + 0.5,
              Math.floor(s.show.to / s.b.w),
              [s.show.won.length],
              "#fff3a8",
            );
        }
        g.effect(
          s.show.side === MOSS ? "leaves" : "dust",
          (s.show.to % s.b.w) + 0.5,
          Math.floor(s.show.to / s.b.w) + 0.5,
        );
      }
      if (s.show.t >= FLY + TURN) {
        s.show = null;
        endTurn(s, g);
      }
      return;
    }
    if (s.side === STONE) {
      s.think -= g.dt;
      if (s.think > 0) return;
      const skill = g.assist ? 0 : Number(g.data.skill ?? 1) * (g.gentle ? 0.7 : 1);
      const moves = allMoves(s.b, STONE);
      const best =
        skill >= 1
          ? brain.bestMove(
              duel,
              { b: s.b, side: STONE, root: STONE },
              Number(g.data.depth ?? 2),
              1500,
            ).move
          : brain.choose(
              s,
              moves,
              (m) => {
                const b = board.copyBoard(s.b);
                return play(b, m, STONE).length + count(b, STONE);
              },
              skill,
            );
      const m = best ?? moves[0];
      if (m) make(s, m, g);
      else endTurn(s, g);
      return;
    }
    let moved = false;
    if (g.pad.repeat("left")) {
      s.cx = (s.cx - 1 + s.b.w) % s.b.w;
      moved = true;
    }
    if (g.pad.repeat("right")) {
      s.cx = (s.cx + 1) % s.b.w;
      moved = true;
    }
    if (g.pad.repeat("up")) {
      s.cy = (s.cy - 1 + s.b.h) % s.b.h;
      moved = true;
    }
    if (g.pad.repeat("down")) {
      s.cy = (s.cy + 1) % s.b.h;
      moved = true;
    }
    if (moved) g.sound("blip");
    const at = s.cy * s.b.w + s.cx;
    if (g.pad.pressed("b") && s.held >= 0) {
      s.held = -1;
      g.sound("swoosh");
    } else if (g.pad.pressed("a")) {
      if (s.b.cells[at] === MOSS) {
        s.held = s.held === at ? -1 : at;
        g.sound("pickup");
      } else {
        const m = s.held >= 0 ? movesFrom(s.b, s.held).find((k) => k.to === at) : undefined;
        if (m) make(s, m, g);
        else {
          g.sound("thud");
          g.shake(0.3);
        }
      }
    }
  },
  world: (s, g) => ({
    width: s.b.w,
    height: s.b.h,
    tiles: s.b.cells.map((c, i) =>
      c === WATER ? 3 : ((i % s.b.w) + Math.floor(i / s.b.w)) % 2 ? 1 : 2,
    ),
    theme: "garden",
    background: String(g.data.background ?? "morning"),
    view: "flat",
    music: "forest-walk",
  }),
  draw: (s, d, g) => {
    const zoom = Math.min(2, 15.2 / s.b.h);
    d.camera(s.b.w / 2, s.b.h / 2 - 0.2, zoom);
    const show = s.show;
    const flying = show !== null && show.t < FLY;
    if (s.held >= 0)
      for (const m of movesFrom(s.b, s.held)) {
        const x = m.to % s.b.w;
        const y = Math.floor(m.to / s.b.w);
        const near =
          Math.max(Math.abs(x - (s.held % s.b.w)), Math.abs(y - Math.floor(s.held / s.b.w))) === 1;
        d.panel(x + 0.14, y + 0.14, 0.72, 0.72, near ? "#f7e27a" : "#8fd0ff", {
          world: true,
          alpha: 0.42,
          radius: 8,
        });
      }
    for (let i = 0; i < s.b.cells.length; i++) {
      const c = s.b.cells[i]!;
      if (c !== MOSS && c !== STONE) continue;
      if (flying && i === show.to) continue;
      const x = (i % s.b.w) + 0.5;
      const y = Math.floor(i / s.b.w) + 0.92;
      let side = c;
      let sx = 1;
      if (show?.won.includes(i)) {
        // a won piece turns over once the flyer has landed
        const k = Math.max(0, Math.min(1, (show.t - FLY) / TURN));
        side = k < 0.5 ? other(c) : c;
        sx = Math.max(0.08, Math.abs(1 - k * 2));
      }
      d.sprite(side === MOSS ? "moss" : "stone", x, y - (i === s.held ? 0.14 : 0), {
        id: "p" + String(i),
        sx,
        t: g.time + i * 0.37,
        state: s.over > 0 && side === MOSS && share(s) > 0.5 ? "happy" : "idle",
      });
    }
    if (flying) {
      const k = show.t / FLY;
      const fx = (show.from % s.b.w) + 0.5;
      const fy = Math.floor(show.from / s.b.w) + 0.92;
      const tx = (show.to % s.b.w) + 0.5;
      const ty = Math.floor(show.to / s.b.w) + 0.92;
      d.sprite(
        show.side === MOSS ? "moss" : "stone",
        fx + (tx - fx) * k,
        fy + (ty - fy) * k - Math.sin(k * Math.PI) * 0.6,
        { id: "fly", z: 5, t: g.time },
      );
    }
    if (s.side === MOSS && !show && s.over === 0)
      d.sprite(s.held >= 0 ? "cursor-held" : "cursor", s.cx + 0.5, s.cy + 1, {
        id: "cursor",
        z: 6,
        t: g.time,
      });
    // both sides' counts down the two edges, and who is ahead along the top
    const mine = count(s.b, MOSS);
    const theirs = count(s.b, STONE);
    d.panel(30, 150, 210, 210, "#20331f", {
      alpha: 0.82,
      radius: 20,
      ...(s.side === MOSS && s.over === 0 ? { border: "#c7f08a", borderWidth: 4 } : {}),
    });
    d.text("hud.you", 135, 185, { size: 26, role: "heading" });
    d.hud("moss", 90, 300, 1.5);
    d.text("hud.n", 180, 270, { size: 56, args: [mine], role: "hud" });
    d.panel(1040, 150, 210, 210, "#2b2e3a", {
      alpha: 0.82,
      radius: 20,
      ...(s.side === STONE && s.over === 0 ? { border: "#c9d2ea", borderWidth: 4 } : {}),
    });
    d.text("rival." + g.level, 1145, 185, { size: 24, role: "heading", wrap: 200 });
    d.hud("stone", 1100, 300, 1.5);
    d.text("hud.n", 1190, 270, { size: 56, args: [theirs], role: "hud" });
    d.bar(390, 14, 500, 16, share(s), "#8ed15a", { back: "#8a90a6" });
    d.text(
      s.over > 0
        ? mine > theirs
          ? "hud.yours"
          : mine === theirs
            ? "hud.even"
            : "hud.theirs"
        : s.side === STONE
          ? "hud.thinking"
          : s.held >= 0
            ? "hint.place"
            : "hint.pick",
      640,
      700,
      { size: 22, role: "small", args: [{ button: "a" }, { button: "b" }] },
    );
  },
  status: (s) => ({
    outcome: s.over > 1.4 ? (count(s.b, MOSS) > count(s.b, STONE) ? "won" : "lost") : "playing",
    progress: s.over > 0 ? 1 : (count(s.b, MOSS) + count(s.b, STONE)) / (s.b.cells.length + 1),
    // cells the stones do not hold, so winning them all early is the best result
    score: s.over > 0 ? (count(s.b, MOSS) + count(s.b, EMPTY)) * 10 : count(s.b, MOSS) * 10,
  }),
  pilot: (s, g) => {
    if (s.side !== MOSS || s.show || s.over > 0 || g.tick % 4) return null;
    const m = brain.bestMove(duel, { b: s.b, side: MOSS, root: MOSS }, 2, 1500).move;
    if (!m) return null;
    const want = s.held === m.from ? m.to : m.from;
    const wx = want % s.b.w;
    const wy = Math.floor(want / s.b.w);
    const pad: { -readonly [K in keyof PadState]?: boolean } = {};
    if (s.cx < wx) pad.right = true;
    else if (s.cx > wx) pad.left = true;
    else if (s.cy < wy) pad.down = true;
    else if (s.cy > wy) pad.up = true;
    else pad.a = true;
    return pad;
  },
  facts: (s) => ({ moss: count(s.b, MOSS), stone: count(s.b, STONE), turn: s.turn }),
});
