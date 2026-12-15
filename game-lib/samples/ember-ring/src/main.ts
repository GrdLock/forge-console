/**
 * Ember Ring: stay alive in a ring of stone while embers rain in. Grab glow-seeds for points,
 * dash through a gap (the dash can't be hurt), and last until dawn. A sample of the general
 * route (session 14b): bodies, a spawn schedule, a chain, and the library's search pilot.
 */
import {
  body2d,
  defineGame,
  score,
  waves,
  type Body,
  type Combo,
  type Ctx,
  type Schedule,
} from "forge:lib";

interface Ember {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  kind: string;
  /** Seconds before it can hurt (it glows in place first). */
  wake: number;
  life: number;
}

interface Seed {
  id: number;
  x: number;
  y: number;
  left: number;
}

interface S {
  me: Body;
  hearts: number;
  safe: number;
  dash: number;
  rest: number;
  dx: number;
  dy: number;
  embers: Ember[];
  seeds: Seed[];
  plan: Schedule;
  next: number;
  points: number;
  chain: Combo;
  hurt: number;
}

const W = 32;
const H = 18;
const LEFT = 2;
const TOP = 2.6;
const RIGHT = W - 2;
const BOTTOM = H - 1;
const R = 0.38;

function spawn(s: S, kind: string, g: Ctx): void {
  const speed = waves.ramp(
    Number(g.data.slow ?? 3),
    Number(g.data.fast ?? 5),
    Number(g.data.seconds ?? 40),
    g.time,
  );
  const side = g.int(0, 3);
  const x =
    side === 0 ? LEFT + 1 : side === 1 ? RIGHT - 1 : LEFT + 1 + g.rand() * (RIGHT - LEFT - 2);
  const y =
    side === 2 ? TOP + 1 : side === 3 ? BOTTOM - 1 : TOP + 1 + g.rand() * (BOTTOM - TOP - 2);
  // aimed a little off the player, so standing still is never safe and moving usually is
  const a = Math.atan2(s.me.y - y, s.me.x - x) + (g.rand() - 0.5) * 0.7;
  const big = kind === "boulder";
  const v = big ? speed * 0.6 : kind === "seeker" ? speed * 0.7 : speed;
  s.embers.push({
    id: s.next++,
    x,
    y,
    vx: Math.cos(a) * v,
    vy: Math.sin(a) * v,
    r: big ? 0.9 : 0.42,
    kind,
    wake: 0.8,
    life: kind === "seeker" ? 7 : 11,
  });
  g.sound("warn");
}

function stepEmbers(s: S, g: Ctx): void {
  for (const e of s.embers) {
    if (e.wake > 0) {
      e.wake -= g.dt;
      continue;
    }
    e.life -= g.dt;
    if (e.kind === "seeker") {
      const want = Math.atan2(s.me.y - e.y, s.me.x - e.x);
      const v = Math.hypot(e.vx, e.vy);
      const now = Math.atan2(e.vy, e.vx);
      const turn = Math.atan2(Math.sin(want - now), Math.cos(want - now));
      const a = now + Math.max(-1.3 * g.dt, Math.min(1.3 * g.dt, turn));
      e.vx = Math.cos(a) * v;
      e.vy = Math.sin(a) * v;
    }
    e.x += e.vx * g.dt;
    e.y += e.vy * g.dt;
    body2d.keepInside(e, e.r, LEFT, TOP, RIGHT, BOTTOM, 1);
    if (e.life <= 0) g.effect("smoke", e.x, e.y);
  }
  s.embers = s.embers.filter((e) => e.life > 0);
}

const danger = (s: S): number => {
  let d = 0;
  for (const e of s.embers) {
    const gap = body2d.distance(s.me.x, s.me.y, e.x, e.y) - e.r - R;
    if (gap < 3) d += (3 - gap) * (3 - gap);
  }
  return d;
};

export default defineGame<S>({
  dimension: "2d",
  controls: {
    up: "ctl.move",
    down: "ctl.move",
    left: "ctl.move",
    right: "ctl.move",
    a: "ctl.dash",
  },
  levels: ["dusk", "midnight", "storm", "before-dawn"],
  goal: "survive",
  start: (g) => ({
    me: body2d.body(W / 2, H / 2, R * 2, R * 2),
    hearts: g.gentle ? 5 : 3,
    safe: 1,
    dash: 0,
    rest: 0,
    dx: 1,
    dy: 0,
    embers: [],
    seeds: [{ id: 0, x: W / 2 + 5, y: H / 2, left: 8 }],
    plan: waves.schedule(
      (g.data.waves as { at: number; what: string; count?: number; gap?: number }[] | undefined) ??
        [],
    ),
    next: 1,
    points: 0,
    chain: score.combo(),
    hurt: 0,
  }),
  update: (s, g) => {
    for (const d of waves.dueSpawns(s.plan, g.dt)) spawn(s, d.what, g);
    // the pad: eight ways, with a short dash that nothing can hurt
    const len = Math.hypot(g.pad.x, g.pad.y) || 1;
    if (g.pad.x || g.pad.y) {
      s.dx = g.pad.x / len;
      s.dy = g.pad.y / len;
    }
    s.rest = Math.max(0, s.rest - g.dt);
    if (g.pad.buffered("a") && s.rest === 0) {
      g.pad.use("a");
      s.dash = 0.18;
      s.rest = 0.9;
      g.sound("swoosh");
      g.effect("dust", s.me.x, s.me.y);
    }
    const speed = s.dash > 0 ? 20 : 6.5;
    const going = s.dash > 0 || g.pad.x !== 0 || g.pad.y !== 0;
    s.me.vx = going ? s.dx * speed : 0;
    s.me.vy = going ? s.dy * speed : 0;
    s.dash = Math.max(0, s.dash - g.dt);
    body2d.move(s.me, null, g.dt);
    body2d.keepInside(s.me, R, LEFT, TOP, RIGHT, BOTTOM, 0);

    stepEmbers(s, g);
    s.safe = Math.max(0, s.safe - g.dt);
    if (s.safe === 0 && s.dash === 0)
      for (const e of s.embers)
        if (e.wake <= 0 && body2d.touching(s.me.x, s.me.y, R * 0.8, e.x, e.y, e.r * 0.85)) {
          s.safe = 1.6;
          score.breakCombo(s.chain);
          g.sound("hurt");
          g.shake(1.5);
          g.hitstop(5);
          g.effect("pop", s.me.x, s.me.y);
          if (!g.assist) {
            s.hearts--;
            s.hurt++;
          }
          break;
        }

    score.stepCombo(s.chain, g.dt);
    for (const c of s.seeds) {
      c.left -= g.dt;
      if (body2d.touching(s.me.x, s.me.y, R, c.x, c.y, 0.5)) {
        c.left = 0;
        score.hit(s.chain, 4);
        const won = 50 * score.multiplier(s.chain);
        s.points += won;
        g.sound("pickup");
        g.effect("sparkle", c.x, c.y);
        g.float("hud.plus", c.x, c.y - 0.6, [won], "#ffe08a");
      }
    }
    s.seeds = s.seeds.filter((c) => c.left > 0);
    if (s.seeds.length < 2 && g.tick % 70 === 0)
      s.seeds.push({
        id: s.next++,
        x: LEFT + 1.5 + g.rand() * (RIGHT - LEFT - 3),
        y: TOP + 1.5 + g.rand() * (BOTTOM - TOP - 3),
        left: 8,
      });
  },
  world: (_s, g) => {
    const tiles: number[] = [];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const edge = x < LEFT || x >= RIGHT || y < 2 || y >= BOTTOM;
        tiles.push(edge ? 1 : (x * 7 + y * 13) % 11 === 0 ? 3 : 2);
      }
    return {
      width: W,
      height: H,
      tiles,
      theme: String(g.data.theme ?? "dusk"),
      view: "flat",
      music: String(g.data.music ?? "sky-storm"),
    };
  },
  draw: (s, d, g) => {
    d.camera(W / 2, H / 2);
    for (const c of s.seeds)
      d.sprite("seed", c.x, c.y + 0.4, {
        id: "c" + String(c.id),
        t: g.time,
        alpha: c.left < 2 ? 0.4 + 0.6 * Math.abs(Math.sin(c.left * 8)) : 1,
      });
    for (const e of s.embers) {
      const waking = e.wake > 0;
      d.sprite(waking ? "spark-warning" : e.kind, e.x, e.y + e.r, {
        id: "e" + String(e.id),
        t: g.time,
        rot: waking ? 0 : Math.atan2(e.vy, e.vx),
        scale: waking ? 0.6 + (0.8 - e.wake) * 0.7 : 1,
      });
    }
    if (s.safe === 0 || g.tick % 8 < 5 || g.time < 1)
      d.sprite("runner", s.me.x, s.me.y + R, {
        id: "me",
        flip: s.dx < 0,
        state: s.dash > 0 ? "attack" : s.me.vx || s.me.vy ? "run" : "idle",
        t: g.time,
      });
    const total = Math.max(1, Number(g.data.seconds ?? 40));
    d.panel(0, 0, 1280, 70, "#120f1e", { alpha: 0.85 });
    for (let i = 0; i < s.hearts; i++) d.hud("heart", 46 + i * 44, 50);
    d.bar(400, 26, 480, 18, g.time / total, "#ffb35c", { back: "#332b45" });
    d.text("hud.dawn", 640, 54, { size: 16, role: "small" });
    d.text("hud.points", 1250, 24, { anchor: "r", size: 26, args: [s.points], role: "hud" });
    if (score.multiplier(s.chain) > 1)
      d.text("hud.chain", 1250, 52, {
        anchor: "r",
        size: 18,
        args: [score.multiplier(s.chain)],
        color: "#ffe08a",
        role: "hud",
      });
    if (g.index === 0 && g.time < 5)
      d.text("hint.first", 640, 690, { size: 24, args: [{ button: "a" }], role: "small" });
  },
  status: (s) => ({ outcome: s.hearts <= 0 ? "lost" : "playing", score: s.points, hurt: s.hurt }),
  pilot: {
    search: {
      value: (s) => {
        let near = 40;
        for (const c of s.seeds) near = Math.min(near, body2d.distance(s.me.x, s.me.y, c.x, c.y));
        const middle = body2d.distance(s.me.x, s.me.y, W / 2, H / 2);
        return (
          s.points * 0.4 +
          s.hearts * 1000 -
          danger(s) * 8 -
          near -
          middle * 0.15 -
          (s.safe > 1 ? 400 : 0)
        );
      },
      every: 6,
      depth: 30,
    },
  },
  facts: (s) => ({ hearts: s.hearts, embers: s.embers.length, seeds: s.seeds.length }),
});
