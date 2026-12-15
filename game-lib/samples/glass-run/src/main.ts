/**
 * Glass Run: roll a glass marble along courses of wood and stone hung in the sky, over ramps,
 * gaps, lifts and swinging logs, to the bell at the end. A sample of the general route (session
 * 14b): a 3D world of blocks from data, a rolling ball, a chase camera, sounds and a tune made
 * from numbers, and an autopilot that follows the course.
 */
import {
  body3d,
  camera,
  defineGame,
  type Body3D,
  type Camera3D,
  type Ctx,
  type PadState,
  type Solid,
} from "forge:lib";

interface Block {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  kind: string;
  ramp?: "east" | "west" | "north" | "south";
}
interface Mover {
  x: number;
  y: number;
  z: number;
  /** How far it travels each way, and how long there and back takes. */
  dx: number;
  dy: number;
  dz: number;
  period: number;
  kind: string;
}
interface Course {
  blocks: Block[];
  movers: Mover[];
  gems: number[][];
  flags: number[][];
  /** The way through: x, z, and 1 to hop there. The autopilot follows it. */
  path: number[][];
  bell: number[];
  fall: number;
}
interface S {
  b: Body3D;
  gems: number[];
  flag: number;
  falls: number;
  out: number;
  won: number;
  air: number;
  cam: Camera3D;
  step: number;
  wait: number;
}

const PLATFORM = { w: 4, h: 0.5, d: 4 };
const LOG = { w: 5, h: 1.2, d: 1.2 };
const course = (g: Ctx): Course => g.data as unknown as Course;

/** Where a mover is at a time, and how fast it is going: its place comes from the clock alone. */
function moverAt(m: Mover, t: number): Solid {
  const a = (t / m.period) * Math.PI * 2;
  const k = Math.sin(a);
  const v = (Math.cos(a) * Math.PI * 2) / m.period;
  const size = m.kind === "log" ? LOG : PLATFORM;
  return {
    x: m.x + m.dx * k,
    y: m.y + m.dy * k,
    z: m.z + m.dz * k,
    ...size,
    vx: m.dx * v,
    vy: m.dy * v,
    vz: m.dz * v,
  };
}

const solids = (g: Ctx): Solid[] => [
  ...course(g).blocks,
  ...course(g).movers.map((m) => moverAt(m, g.time)),
];

/** Banks of cloud below and beside the course: x, y, z, turn and size of each. */
function clouds(g: Ctx): number[] {
  const path = course(g).path;
  const out: number[] = [];
  for (let i = 0; i < 46; i++) {
    const p = path[(i * 7) % path.length]!;
    const a = i * 2.4;
    const far = 12 + ((i * 37) % 70);
    out.push(
      p[0]! + Math.sin(a) * far,
      -15 - ((i * 13) % 9) - far * 0.06,
      p[1]! + Math.cos(a) * far,
      a,
      1.4 + ((i * 11) % 10) / 6,
    );
  }
  return out;
}

/** The camera stands south of the marble and above it, so the stick always means the same thing. */
const eye = (b: Body3D): Camera3D => camera.chase(b.x, b.y, b.z, 0, 8.5, 6.2, 3, 58);

function place(s: S, g: Ctx): void {
  const f = course(g).flags[s.flag] ?? [0, 1, 0];
  s.b = body3d.ball(f[0] ?? 0, (f[1] ?? 0) + 0.9, f[2] ?? 0, 0.5);
  s.out = 0;
  // the autopilot carries on from the nearest part of the way
  let best = Infinity;
  course(g).path.forEach((p, i) => {
    const d = Math.hypot(p[0]! - s.b.x, p[1]! - s.b.z);
    if (d < best) {
      best = d;
      s.step = i;
    }
  });
}

export default defineGame<S>({
  dimension: "3d",
  controls: {
    up: "ctl.roll",
    down: "ctl.roll",
    left: "ctl.roll",
    right: "ctl.roll",
    a: "ctl.hop",
    b: "ctl.brake",
  },
  levels: ["first-roll", "up-and-over", "mind-the-gap", "the-lifts", "ice-and-moss", "bell-tower"],
  goal: "win",
  start: (g) => {
    const s: S = {
      b: body3d.ball(0, 1, 0),
      gems: [],
      flag: 0,
      falls: 0,
      out: 0,
      won: 0,
      air: 0,
      cam: eye(body3d.ball(0, 1, 0)),
      step: 0,
      wait: 0,
    };
    place(s, g);
    s.cam = eye(s.b);
    return s;
  },
  update: (s, g) => {
    const c = course(g);
    const b = s.b;
    if (s.won > 0) {
      s.won += g.dt;
      b.y += g.dt * 1.5;
      return;
    }
    if (s.out > 0) {
      s.out += g.dt;
      if (s.out > 0.9) place(s, g);
      return;
    }
    const all = solids(g);
    const kind = b.on >= 0 ? (c.blocks[b.on]?.kind ?? "") : "";
    const grip = !b.ground ? 5 : kind === "ice" ? 4 : kind === "moss" ? 9 : 13;
    const x = g.pad.x;
    const z = -g.pad.y;
    const k = x !== 0 && z !== 0 ? 0.71 : 1;
    b.vx += x * k * grip * g.dt;
    b.vz += z * k * grip * g.dt;
    if (g.pad.held("b") && b.ground) {
      const slow = Math.max(0, 1 - (kind === "ice" ? 1.2 : 5) * g.dt);
      b.vx *= slow;
      b.vz *= slow;
    }
    const top = 9;
    const v = Math.hypot(b.vx, b.vz);
    if (v > top) {
      b.vx *= top / v;
      b.vz *= top / v;
    }
    if (g.pad.buffered("a", 8) && s.air < 0.1) {
      g.pad.use("a");
      b.vy = 7.2;
      s.air = 1;
      g.sound("hop");
      g.effect("puff", b.x, b.y - 0.4, b.z);
    }
    const fell = b.vy;
    body3d.moveBall(b, all, g.dt, {
      bounce: 0.35,
      drag: kind === "ice" ? 0.05 : kind === "moss" ? 2.2 : 0.5,
    });
    if (b.ground) {
      if (fell < -5) {
        g.sound("clack");
        g.effect("dust", b.x, b.y - 0.4, b.z);
        g.shake(Math.min(0.6, -fell / 20));
      }
      s.air = 0;
      if (kind === "spring") {
        b.vy = 12;
        s.air = 1;
        g.sound("spring");
        g.effect("stars", b.x, b.y, b.z);
      }
    } else s.air += g.dt;
    if (b.wall && Math.hypot(b.vx, b.vz) > 3) g.sound("clack");
    c.gems.forEach((p, i) => {
      if (s.gems.includes(i) || Math.hypot(p[0]! - b.x, p[1]! - b.y, p[2]! - b.z) > 1.1) return;
      s.gems.push(i);
      g.sound("gem");
      g.effect("sparks", p[0]!, p[1]!, p[2]!, "#8ef0ff");
    });
    c.flags.forEach((p, i) => {
      if (i <= s.flag || Math.hypot(p[0]! - b.x, p[2]! - b.z) > 2 || Math.abs(p[1]! - b.y) > 3)
        return;
      s.flag = i;
      g.sound("flag");
      g.effect("confetti", p[0]!, p[1]! + 1, p[2]!);
    });
    if (Math.hypot(c.bell[0]! - b.x, c.bell[2]! - b.z) < 1.6 && Math.abs(c.bell[1]! - b.y) < 3) {
      s.won = 0.01;
      g.sound("bell");
      g.effect("confetti", c.bell[0]!, c.bell[1]! + 1, c.bell[2]!);
    } else if (b.y < c.fall) {
      s.falls++;
      s.out = 0.01;
      g.sound("drop");
    }
    camera.blendCamera(s.cam, eye(b), 0.12);
    // the autopilot's place on the way
    const p = c.path[s.step];
    if (p && Math.hypot(p[0]! - b.x, p[1]! - b.z) < 0.9)
      s.step = Math.min(c.path.length - 1, s.step + 1);
  },
  world: (_s, g) => ({
    environment: String(g.data.sky ?? "morning"),
    music: "rolling",
    scenery: [{ model: "cloud", t: clouds(g) }],
    blocks: course(g).blocks.map((b) => {
      const look: Record<string, [string, string]> = {
        wood: ["wood", "#c08a55"],
        stone: ["cobble", "#a9b2c4"],
        ice: ["glass", "#a6e4ff"],
        moss: ["grass", "#69a84a"],
        pillar: ["rock", "#8d93a8"],
        rail: ["wood", "#7d4f32"],
        spring: ["painted", "#ffb02e"],
      };
      const [surface, tint] = look[b.kind] ?? ["stone", "#a9b2c4"];
      return {
        x: b.x,
        y: b.y,
        z: b.z,
        w: b.w,
        h: b.h,
        d: b.d,
        surface,
        tint,
        ...(b.ramp ? { ramp: b.ramp } : {}),
      };
    }),
  }),
  draw: (s, d, g) => {
    const c = course(g);
    d.camera(s.cam);
    if (s.out === 0) d.object("marble", s.b.x, s.b.y, s.b.z, { id: "marble", f: s.b.f, u: s.b.u });
    c.movers.forEach((m, i) => {
      const at = moverAt(m, g.time);
      d.object(m.kind === "log" ? "log" : "platform", at.x, at.y, at.z, { id: "m" + String(i) });
    });
    c.gems.forEach((p, i) => {
      if (!s.gems.includes(i))
        d.object("gem", p[0]!, p[1]! + Math.sin(g.time * 3 + i) * 0.12, p[2]!, {
          id: "g" + String(i),
          yaw: g.time * 2 + i,
        });
    });
    c.flags.forEach((p, i) => {
      if (i > 0)
        d.object(i <= s.flag ? "flag-lit" : "flag", p[0]! + 1.5, p[1]!, p[2]!, {
          id: "f" + String(i),
          t: g.time,
        });
    });
    d.object("bell", c.bell[0]!, c.bell[1]!, c.bell[2]!, { id: "bell", t: g.time });
    d.panel(24, 20, 190, 58, "#13233f", { alpha: 0.7, radius: 16 });
    d.text("hud.gems", 119, 58, { size: 28, args: [s.gems.length, c.gems.length], role: "hud" });
    d.panel(1066, 20, 190, 58, "#13233f", { alpha: 0.7, radius: 16 });
    d.text("hud.time", 1161, 58, { size: 28, args: [Math.floor(g.time)], role: "hud" });
    const whole = c.path.length - 1;
    d.bar(440, 34, 400, 14, s.won > 0 ? 1 : s.step / Math.max(1, whole), "#8ef0ff", {
      back: "#13233f",
    });
    if (g.time < 7 && g.index === 0)
      d.text("hint.roll", 640, 670, {
        size: 24,
        args: [{ button: "a" }, { button: "b" }],
        role: "small",
      });
  },
  status: (s, g) => ({
    outcome: s.won > 1.2 ? "won" : "playing",
    progress: s.won > 0 ? 1 : s.step / course(g).path.length,
    score:
      s.gems.length * 100 +
      (s.won > 0 ? Math.max(0, 500 - s.falls * 50 - Math.floor(g.time) * 2) : 0),
    hurt: s.falls,
  }),
  pilot: (s, g) => {
    const c = course(g);
    const b = s.b;
    let p = c.path[s.step];
    if (!p || s.out > 0 || s.won > 0) return null;
    const pad: { -readonly [K in keyof PadState]?: boolean } = {};
    // riding: stay in the middle until it has come level with the way on
    const under = c.movers[b.on - c.blocks.length];
    const lift = under ? moverAt(under, g.time) : undefined;
    if (lift && p[2] === 4 && Math.hypot(lift.x - p[0]!, lift.z - p[1]!) > 0.5)
      p = [lift.x, lift.z, 0];
    if (lift && p[2] === 5) {
      const way = body3d.surfaceBelow(c.blocks, p[0]!, b.y + 20, p[1]!);
      if (way === null || Math.abs(way - (b.y - 0.5)) > 0.2) p = [lift.x, lift.z, 0];
    }
    const dx = p[0]! - b.x;
    const dz = p[1]! - b.z;
    const far = Math.hypot(dx, dz);
    // a lift or a log ahead: wait until it is where it needs to be
    const riding = b.on >= c.blocks.length;
    if (p[2] === 2 && !riding) {
      const m = c.movers
        .map((it) => moverAt(it, g.time))
        .find((it) => Math.hypot(it.x - p[0]!, it.z - p[1]!) < 1.4);
      const here = m !== undefined && Math.abs(m.y + m.h / 2 - (b.y - 0.5)) < 0.4;
      if (!here) {
        if (Math.hypot(b.vx, b.vz) > 0.2) pad.b = true;
        return pad;
      }
    }
    if (p[2] === 3) {
      // only go past a swinging log while it is well to one side
      const m = c.movers
        .filter((it) => it.kind === "log")
        .map((it) => moverAt(it, g.time + 0.5))
        .find((it) => Math.abs(it.z - p[1]!) < 3);
      if (m && Math.abs(m.x - p[0]!) < 4 && far > 2) {
        if (Math.hypot(b.vx, b.vz) > 0.2) pad.b = true;
        return pad;
      }
    }
    const want = p[2] === 1 ? 6.5 : Math.min(5.5, 1.6 + far * 1.2);
    const ex = (dx / Math.max(0.01, far)) * want - b.vx;
    const ez = (dz / Math.max(0.01, far)) * want - b.vz;
    if (ex > 0.25) pad.right = true;
    else if (ex < -0.25) pad.left = true;
    if (ez > 0.25) pad.up = true;
    else if (ez < -0.25) pad.down = true;
    // hop when the floor ahead runs out on the way to a place across a gap
    if (p[2] === 1 && b.ground) {
      const ahead = body3d.surfaceBelow(
        c.blocks,
        b.x + (dx / far) * 0.6,
        b.y,
        b.z + (dz / far) * 0.6,
      );
      if (ahead === null || b.y - 0.5 - ahead > 1) pad.a = true;
    }
    return pad;
  },
  facts: (s, g) => ({
    gems: course(g).gems.length,
    moving: course(g).movers.length,
    blocks: course(g).blocks.length,
    got: s.gems.length,
  }),
});
