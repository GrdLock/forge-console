/**
 * One level of a platformer, simulated at a fixed 1/60 s. The whole state is plain data
 * (`snapshot` / `restore` copy it), so the bot can look ahead by running the real code.
 * Y is down, one unit is one tile; things stand on `y` (their feet).
 */
import { STEP, clamp } from "../core/math.ts";
import type { PadState } from "../core/input.ts";
import type { LookState } from "../looks/schema.ts";
import type { EffectName, SceneEffect, SceneSprite } from "../scene/protocol.ts";
import type { HazardData, LevelData, Mechanic, Tuning } from "./data.ts";
import {
  SWITCH_CODES,
  SWITCH_COLORS,
  type SwitchColor,
  TILE,
  isBlocking,
  isSlope,
  slopeSurface,
} from "./tiles.ts";
import { type EnemyKind, type ParsedLevel, parseLevel } from "./parse.ts";

export const HW = 0.34;
export const BODY_H = 0.92;

interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: number;
  hx: number;
  hy: number;
  /** walk, squashed, hide (a shell standing still), slide (a shell kicked), dead */
  mode: string;
  t: number;
  /** A flyer circling its home: the radius (0 for the usual swing) and where it starts. */
  orbit: number;
  phase: number;
}
interface Pickup {
  id: number;
  kind: string;
  x: number;
  y: number;
  index: number;
  taken: boolean;
  t: number;
}
interface Mover {
  x: number;
  y: number;
  px: number;
  py: number;
  w: number;
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  speed: number;
  phase: number;
  look: string;
  path: "line" | "loop" | "fall" | "ride";
  r: number;
  /** fall: idle, shake, drop, gone; ride: wait, go, end, back. */
  mode: string;
  t: number;
}
interface Hazard {
  data: HazardData;
  /** Crusher: idle, warn, drop, rest, rise; and how far down it is. */
  mode: string;
  t: number;
  off: number;
}
interface Switch {
  x: number;
  y: number;
  color: SwitchColor;
  mode: "toggle" | "timed";
  seconds: number;
  cool: number;
  pressed: number;
}
interface Crumble {
  idx: number;
  t: number;
  /** 1 shaking, 2 gone */
  state: number;
}
interface Boss {
  look: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  mode: string;
  t: number;
  dir: number;
  rounds: number;
  baseY: number;
  left: number;
  right: number;
  targetX: number;
}
interface Shot {
  kind: "drop" | "wave";
  x: number;
  y: number;
  vx: number;
  vy: number;
}
interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  grounded: boolean;
  coyote: number;
  buffer: number;
  aWas: boolean;
  jumping: boolean;
  flutter: number;
  invuln: number;
  hearts: number;
  hurtT: number;
  ride: number;
  dropT: number;
  inWater: boolean;
  onIce: boolean;
  squash: number;
  landT: number;
  spawnX: number;
  spawnY: number;
  safeX: number;
  safeY: number;
  safeT: number;
  fadeIn: number;
  fainted: number;
  /** The slope tile under the feet, or 0. */
  slope: number;
  doorCool: number;
  upWas: boolean;
}

export interface SimState {
  tick: number;
  time: number;
  rng: number;
  p: Player;
  enemies: Enemy[];
  pickups: Pickup[];
  movers: Mover[];
  crumble: Crumble[];
  dyn: Record<number, number>;
  shots: Shot[];
  boss: Boss | null;
  lanterns: number;
  coins: number;
  hurt: number;
  outcome: "playing" | "won";
  wonT: number;
  cam: { x: number; y: number };
  shake: number;
  idleT: number;
  idleX: number;
  nextId: number;
  effects: SceneEffect[];
  sounds: string[];
  /** Events of this step for the game's own code and tests. */
  events: string[];
  hazards: Hazard[];
  switches: Switch[];
  /** Which switch colours are on (their `[` `(` `{` blocks solid). */
  on: Record<SwitchColor, boolean>;
  /** Seconds left on a timed switch, per colour. */
  timers: Record<SwitchColor, number>;
  beatT: number;
  /** The auto-scroll stretch running now: its index and the screen's edge. */
  scroll: { i: number; s: number } | null;
  /** Stretches finished since the last checkpoint. */
  scrolled: number[];
  /** Mechanics the player has met, for the depth report. */
  met: Mechanic[];
}

export interface SimOptions {
  readonly tuning: Tuning;
  readonly assist: { readonly invulnerable: boolean };
  readonly helper: boolean;
  /** Bits of lanterns already collected on earlier plays (shown as ghosts). */
  readonly oldLanterns: number;
  readonly seed: number;
}

export interface Sim {
  readonly level: ParsedLevel;
  readonly data: LevelData;
  readonly state: SimState;
  step(pad: PadState): void;
  snapshot(): SimState;
  restore(s: SimState): void;
  tileAt(tx: number, ty: number): number;
  sprites(): SceneSprite[];
  /** Effects and sounds made since the last call. */
  drain(): { effects: SceneEffect[]; sounds: string[]; events: string[] };
  /** Where the pilot should head now. */
  target(): { x: number; y: number };
  camera(): { x: number; y: number; shake: number };
  light(): { x: number; y: number; r: number };
  showSign(): string | null;
  readonly hearts: number;
  readonly maxHearts: number;
}

/** Deep copy of plain data (numbers, strings, arrays, objects). */
function clone<T>(v: T): T {
  if (typeof v !== "object" || v === null) return v;
  if (Array.isArray(v)) return v.map(clone) as T;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v)) out[k] = clone((v as Record<string, unknown>)[k]);
  return out as T;
}

interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hw: number;
  h: number;
}

export function createSim(data: LevelData, options: SimOptions): Sim {
  const level = parseLevel(data);
  const T = options.tuning;
  const W = level.width;
  const H = level.height;
  const maxHearts = options.helper ? T.helperHearts : T.maxHearts;
  const jumpV = Math.sqrt(2 * T.gravity * T.jumpHeight);
  /** The view, in tiles: 32 by 18 at zoom 1. */
  const VW = 32 / T.zoom;
  const VH = 18 / T.zoom;

  const state: SimState = {
    tick: 0,
    time: 0,
    rng: options.seed >>> 0 || 1,
    p: {
      x: level.start.x,
      y: level.start.y,
      vx: 0,
      vy: 0,
      face: 1,
      grounded: false,
      coyote: 0,
      buffer: 0,
      aWas: false,
      jumping: false,
      flutter: 0,
      invuln: 0,
      hearts: maxHearts,
      hurtT: 0,
      ride: -1,
      dropT: 0,
      inWater: false,
      onIce: false,
      squash: 0,
      landT: 0,
      spawnX: level.start.x,
      spawnY: level.start.y,
      safeX: level.start.x,
      safeY: level.start.y,
      safeT: 0,
      fadeIn: 0.5,
      fainted: 0,
      slope: 0,
      doorCool: 0,
      upWas: false,
    },
    enemies: [],
    pickups: [],
    movers: [],
    crumble: [],
    dyn: {},
    shots: [],
    boss: null,
    lanterns: 0,
    coins: 0,
    hurt: 0,
    outcome: "playing",
    wonT: 0,
    cam: { x: 0, y: 0 },
    shake: 0,
    idleT: 0,
    idleX: level.start.x,
    nextId: 1,
    effects: [],
    sounds: [],
    events: [],
    hazards: [],
    switches: [],
    on: { red: true, blue: true, green: true },
    timers: { red: 0, blue: 0, green: 0 },
    beatT: 0,
    scroll: null,
    scrolled: [],
    met: [],
  };
  const s = state;
  const slow = options.helper ? T.helperEnemySlow : 1;

  for (const e of level.enemies) {
    s.enemies.push({
      id: s.nextId++,
      kind: e.kind,
      x: e.x,
      y: e.y,
      vx: 0,
      vy: 0,
      dir: -1,
      hx: e.x,
      hy: e.y,
      mode: "walk",
      t: 0,
      orbit: 0,
      phase: 0,
    });
  }
  for (const f of data.formations ?? []) {
    for (let i = 0; i < f.count; i++) {
      const circle = f.pattern === "circle";
      const x = circle ? f.x : f.x + i * f.gap;
      s.enemies.push({
        id: s.nextId++,
        kind: f.kind,
        x,
        y: f.y,
        vx: 0,
        vy: 0,
        dir: -1,
        hx: x,
        hy: f.y,
        mode: "walk",
        // a wave of flyers or a line of hoppers moves in turn, not all at once
        t: f.pattern === "wave" ? i * 0.55 : f.pattern === "hop" ? i * 0.3 : 0,
        orbit: circle ? f.gap : 0,
        phase: circle ? (i / f.count) * Math.PI * 2 : 0,
      });
    }
  }
  for (const p of level.pickups) {
    s.pickups.push({
      id: s.nextId++,
      kind: p.kind,
      x: p.x,
      y: p.y,
      index: p.index,
      taken: false,
      t: 0,
    });
  }
  for (const m of data.movers ?? []) {
    const path = m.path ?? "line";
    const a0 = ((m.start ?? 0) * Math.PI) / 180;
    const r = m.r ?? 3;
    const x = path === "loop" ? m.x + Math.cos(a0) * r - m.w / 2 : m.x;
    const y = path === "loop" ? m.y + Math.sin(a0) * r : m.y;
    s.movers.push({
      x,
      y,
      px: x,
      py: y,
      w: m.w,
      ox: m.x,
      oy: m.y,
      dx: m.dx ?? 0,
      dy: m.dy ?? 0,
      speed: m.speed ?? 2,
      phase: path === "loop" ? a0 : 0,
      look: m.look ?? "mover",
      path,
      r,
      mode: path === "ride" ? "wait" : "idle",
      t: 0,
    });
  }
  for (const h of data.hazards ?? []) s.hazards.push({ data: h, mode: "idle", t: 0, off: 0 });
  for (const sw of data.switches ?? [])
    s.switches.push({
      x: sw.x + 0.5,
      y: sw.y + 1,
      color: sw.color,
      mode: sw.mode,
      seconds: (sw.seconds ?? 8) * (options.helper ? 1.5 : 1),
      cool: 0,
      pressed: 0,
    });
  /** Tiles of each switch colour, for flipping. */
  const colorTiles: Record<SwitchColor, number[]> = { red: [], blue: [], green: [] };
  for (let i = 0; i < level.tiles.length; i++) {
    const c = level.tiles[i]!;
    for (const color of SWITCH_COLORS)
      if (c === SWITCH_CODES[color][0] || c === SWITCH_CODES[color][1]) colorTiles[color].push(i);
  }
  const beats = (data.beats ?? []).map((b) => ({
    color: b.color,
    every: b.seconds * (options.helper ? 1.3 : 1),
  }));
  const hazardSlow = options.helper ? T.helperEnemySlow : 1;
  const scrollSlow = options.helper ? 0.75 : 1;
  if (data.boss) {
    const b = data.boss;
    s.boss = {
      look: b.look,
      x: b.x,
      y: b.y - 4,
      hp: b.hearts,
      maxHp: b.hearts,
      mode: "enter",
      t: 0,
      dir: 1,
      rounds: 0,
      baseY: b.y,
      left: b.left,
      right: b.right,
      targetX: b.x,
    };
  }

  const rnd = (): number => {
    s.rng = (s.rng + 0x6d2b79f5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const sound = (name: string) => {
    if (s.sounds.length < 12 && !s.sounds.includes(name)) s.sounds.push(name);
  };
  const fx = (name: EffectName, x: number, y: number, color?: string) => {
    if (s.effects.length < 30) s.effects.push(color ? { name, x, y, color } : { name, x, y });
  };
  const event = (name: string) => {
    if (s.events.length < 20) s.events.push(name);
  };

  // ---- tiles ----------------------------------------------------------------------------------
  const tileAt = (tx: number, ty: number): number => {
    if (tx < 0 || tx >= W) return TILE.SOLID;
    if (ty < 0 || ty >= H) return TILE.EMPTY;
    const i = ty * W + tx;
    const over = s.dyn[i];
    return over !== undefined ? over : level.tiles[i]!;
  };
  const solidTile = isBlocking;
  /** A top you land on from above but pass through otherwise: one-way planks and secret walls. */
  const topOnly = (c: number, tx: number, ty: number): boolean =>
    c === TILE.ONEWAY || (c === TILE.FAKE && tileAt(tx, ty - 1) !== TILE.FAKE);

  /**
   * Moves a body with its velocity, stopping on tiles. Returns what it touched. Slopes: the feet
   * follow a slope's surface; a body that stood on ground last step (`stick`) stays on a slope
   * going down instead of flying off it, and the slope's own low edge never blocks it.
   */
  function moveBody(
    b: Body,
    allowOneWay: boolean,
    stick = false,
    onSlope = false,
  ): { hitX: boolean; landed: boolean; hitHead: boolean; slope: number } {
    let hitX = false;
    let landed = false;
    let hitHead = false;
    let slope = 0;
    // horizontal: on a slope the row at the feet is the slope's own, so only rows above count
    b.x += b.vx * STEP;
    const top = Math.floor(b.y - b.h + 0.02);
    const bottom = Math.floor(b.y - (onSlope ? 0.55 : 0.02));
    if (b.vx > 0) {
      const tx = Math.floor(b.x + b.hw);
      for (let ty = top; ty <= bottom; ty++) {
        if (solidTile(tileAt(tx, ty))) {
          b.x = tx - b.hw - 0.001;
          b.vx = 0;
          hitX = true;
          break;
        }
      }
    } else if (b.vx < 0) {
      const tx = Math.floor(b.x - b.hw);
      for (let ty = top; ty <= bottom; ty++) {
        if (solidTile(tileAt(tx, ty))) {
          b.x = tx + 1 + b.hw + 0.001;
          b.vx = 0;
          hitX = true;
          break;
        }
      }
    }
    // vertical
    const prevY = b.y;
    b.y += b.vy * STEP;
    const l = Math.floor(b.x - b.hw + 0.01);
    const r = Math.floor(b.x + b.hw - 0.01);
    if (b.vy >= 0) {
      const ty = Math.floor(b.y);
      for (let tx = l; tx <= r; tx++) {
        const c = tileAt(tx, ty);
        const one = allowOneWay && topOnly(c, tx, ty) && prevY <= ty + 0.001;
        if (solidTile(c) || one) {
          // a slope next to this tile is what the feet stand on, if it's higher
          b.y = ty;
          b.vy = 0;
          landed = true;
          break;
        }
      }
    } else {
      const ty = Math.floor(b.y - b.h);
      for (let tx = l; tx <= r; tx++) {
        const c = tileAt(tx, ty);
        if (solidTile(c) || isSlope(c)) {
          b.y = ty + 1 + b.h;
          b.vy = 0;
          hitHead = true;
          break;
        }
      }
    }
    // slopes: the tile under the middle of the feet
    if (b.vy >= 0) {
      const sx = Math.floor(b.x);
      const fx = b.x - sx;
      for (const ry of [Math.floor(b.y - 0.001), Math.floor(b.y + 0.999)]) {
        const c = tileAt(sx, ry);
        if (!isSlope(c)) continue;
        const surface = ry + slopeSurface(c, fx);
        if (b.y >= surface - (stick ? 0.6 : 0.05) && b.y <= ry + 1.05) {
          b.y = surface;
          b.vy = 0;
          landed = true;
          slope = c;
          break;
        }
      }
    }
    return { hitX, landed, hitHead, slope };
  }

  // ---- hurting and fainting --------------------------------------------------------------------
  function respawn(): void {
    const p = s.p;
    // an auto-scroll stretch after the checkpoint starts again from the beginning
    s.scroll = null;
    s.scrolled = s.scrolled.filter((i) => {
      const sc = (data.scroll ?? [])[i]!;
      return sc.axis === "x" ? sc.to < p.spawnX : sc.to > p.spawnY;
    });
    p.x = p.spawnX;
    p.y = p.spawnY;
    p.vx = 0;
    p.vy = 0;
    p.invuln = 1.2;
    p.fadeIn = 0.5;
    p.ride = -1;
    p.flutter = 0;
  }
  function hurtPlayer(fromX: number): void {
    const p = s.p;
    if (options.assist.invulnerable || p.invuln > 0 || s.outcome !== "playing") return;
    s.hurt++;
    event("hurt");
    sound("hurt");
    fx("pop", p.x, p.y - 0.5);
    s.shake = Math.max(s.shake, 0.25);
    p.hearts--;
    p.hurtT = 0.45;
    p.invuln = T.invulnSeconds;
    p.vx = (p.x < fromX ? -1 : 1) * 6;
    p.vy = -9;
    p.grounded = false;
    p.ride = -1;
    if (p.hearts <= 0) {
      p.hearts = maxHearts;
      p.fainted = 0.9;
      event("faint");
    }
  }
  function fall(): void {
    const p = s.p;
    sound("fall");
    event("fall");
    if (options.helper) {
      p.x = p.safeX;
      p.y = p.safeY;
      p.vx = 0;
      p.vy = 0;
      p.invuln = 1;
      p.fadeIn = 0.4;
      return;
    }
    if (options.assist.invulnerable) {
      respawn();
      return;
    }
    s.hurt++;
    p.hearts--;
    if (p.hearts <= 0) p.hearts = maxHearts;
    respawn();
  }

  function bounce(jumpHeld: boolean): void {
    s.p.vy = -(jumpHeld ? T.stompBounce * 1.15 : T.stompBounce);
    s.p.jumping = true;
    s.p.flutter = T.flutterTime;
    s.p.grounded = false;
  }

  // ---- the step --------------------------------------------------------------------------------
  function updateMovers(): void {
    for (let i = 0; i < s.movers.length; i++) {
      const m = s.movers[i]!;
      m.px = m.x;
      m.py = m.y;
      m.t += STEP;
      const ridden = s.p.ride === i && s.p.grounded;
      if (m.path === "loop") {
        m.phase += (m.speed * STEP) / m.r;
        m.x = m.ox + Math.cos(m.phase) * m.r - m.w / 2;
        m.y = m.oy + Math.sin(m.phase) * m.r;
      } else if (m.path === "fall") {
        // stands still; shakes for half a second once stood on, drops, and comes back later
        if (m.mode === "idle" && ridden) {
          m.mode = "shake";
          m.t = 0;
        } else if (m.mode === "shake" && m.t > 0.5) {
          m.mode = "drop";
          m.t = 0;
          sound("pop");
        } else if (m.mode === "drop") {
          m.y += Math.min(14, m.t * 30) * STEP;
          if (m.y > H + 4) {
            m.mode = "gone";
            m.t = 0;
          }
        } else if (m.mode === "gone" && m.t > 3) {
          m.mode = "idle";
          m.x = m.ox;
          m.y = m.oy;
          m.px = m.x;
          m.py = m.y;
          fx("puff", m.x + m.w / 2, m.y);
        }
      } else if (m.path === "ride") {
        // waits for the player, travels its line once, and goes home when left alone at the end
        const len = Math.hypot(m.dx, m.dy) || 1;
        if (m.mode === "wait" && ridden) {
          m.mode = "go";
          sound("go");
        } else if (m.mode === "go") {
          m.phase = Math.min(1, m.phase + (m.speed * STEP) / len);
          if (m.phase >= 1) {
            m.mode = "end";
            m.t = 0;
          }
        } else if (m.mode === "end") {
          if (ridden) m.t = 0;
          else if (m.t > 2.5) m.mode = "back";
        } else if (m.mode === "back") {
          m.phase = Math.max(0, m.phase - (m.speed * STEP) / len);
          if (ridden) m.mode = "go";
          else if (m.phase <= 0) m.mode = "wait";
        }
        m.x = m.ox + m.dx * m.phase;
        m.y = m.oy + m.dy * m.phase;
      } else {
        const len = Math.hypot(m.dx, m.dy) || 1;
        m.phase += (m.speed * STEP) / len;
        const ph = m.phase % 2;
        const f = ph < 1 ? ph : 2 - ph;
        const e = f * f * (3 - 2 * f);
        m.x = m.ox + m.dx * e;
        m.y = m.oy + m.dy * e;
      }
    }
  }

  // ---- switches and switch blocks --------------------------------------------------------------
  /** Flips a colour: its solid blocks become see-through and the other way round. */
  function flip(color: SwitchColor): void {
    s.on[color] = !s.on[color];
    const [solid, ghost] = SWITCH_CODES[color];
    for (const idx of colorTiles[color]) {
      const now = s.dyn[idx] ?? level.tiles[idx]!;
      const next = now === solid ? ghost : solid;
      if (next === level.tiles[idx]) delete s.dyn[idx];
      else s.dyn[idx] = next;
    }
    sound("gate-open");
    met("switches");
    unstick();
  }
  /** A block that turned solid where the player stands lifts them out (never traps them). */
  function unstick(): void {
    const p = s.p;
    const inside = (x: number, y: number) => {
      for (let ty = Math.floor(y - BODY_H + 0.05); ty <= Math.floor(y - 0.05); ty++)
        for (let tx = Math.floor(x - HW + 0.05); tx <= Math.floor(x + HW - 0.05); tx++)
          if (solidTile(tileAt(tx, ty))) return true;
      return false;
    };
    if (!inside(p.x, p.y)) return;
    for (let k = 1; k <= 4; k++) {
      for (const [dx, dy] of [
        [0, -k],
        [k, 0],
        [-k, 0],
        [0, k],
      ] as const) {
        const ny = dy < 0 ? Math.floor(p.y) + dy : p.y + dy;
        if (!inside(p.x + dx, ny)) {
          p.x += dx;
          p.y = ny;
          p.vy = 0;
          return;
        }
      }
    }
    p.x = p.safeX;
    p.y = p.safeY;
    p.vx = 0;
    p.vy = 0;
  }
  function switchesStep(): void {
    const p = s.p;
    for (const color of SWITCH_COLORS) {
      if (s.timers[color] > 0) {
        const before = s.timers[color];
        s.timers[color] = Math.max(0, before - STEP);
        if (
          before > 3
            ? Math.floor(before) !== Math.floor(s.timers[color])
            : Math.floor(before * 2) !== Math.floor(s.timers[color] * 2)
        )
          sound("lap-bell");
        if (s.timers[color] === 0) flip(color);
      }
    }
    for (const b of beats) {
      const was = Math.floor(s.beatT / b.every);
      const now = Math.floor((s.beatT + STEP) / b.every);
      if (now !== was) {
        flip(b.color);
        met("beat-blocks");
      }
    }
    s.beatT += STEP;
    for (const w of s.switches) {
      w.cool = Math.max(0, w.cool - STEP);
      w.pressed = Math.max(0, w.pressed - STEP);
      if (w.cool > 0 || p.fainted > 0) continue;
      const overlapX = Math.abs(p.x - w.x) < HW + 0.4;
      const fromAbove = p.vy > 0.5 && p.y > w.y - 0.7 && p.y < w.y - 0.2;
      const fromBelow = p.vy < 0 && p.y - BODY_H < w.y && p.y - BODY_H > w.y - 0.6;
      if (!overlapX || !(fromAbove || fromBelow)) continue;
      if (w.mode === "timed" && s.timers[w.color] > 0) continue;
      w.cool = 0.5;
      w.pressed = 0.3;
      if (fromAbove) bounce(p.aWas);
      else p.vy = 1;
      if (w.mode === "timed") s.timers[w.color] = w.seconds;
      flip(w.color);
      fx("sparkle", w.x, w.y - 0.5);
    }
  }

  // ---- hazards ---------------------------------------------------------------------------------
  /** Where each part of a hazard is now: circles that hurt (x, y, radius). */
  function hazardParts(h: Hazard): { x: number; y: number; r: number }[] {
    const d = h.data;
    const t = s.time * hazardSlow;
    switch (d.kind) {
      case "spinner": {
        const out: { x: number; y: number; r: number }[] = [];
        const a = ((d.start ?? 0) * Math.PI) / 180 + t * d.speed * Math.PI * 2;
        for (const arm of d.double ? [0, Math.PI] : [0])
          for (let i = 1; i < d.balls; i++)
            out.push({
              x: d.x + Math.cos(a + arm) * i * 0.75,
              y: d.y + Math.sin(a + arm) * i * 0.75,
              r: 0.32,
            });
        return out;
      }
      case "swing": {
        const a = Math.PI / 2 + ((d.arc * Math.PI) / 180) * Math.sin(t * d.speed * Math.PI * 2);
        return [{ x: d.x + Math.cos(a) * d.len, y: d.y + Math.sin(a) * d.len, r: 0.55 }];
      }
      case "saw": {
        const len = Math.hypot(d.dx, d.dy) || 1;
        const ph = ((t * d.speed) / len) % 2;
        const f = ph < 1 ? ph : 2 - ph;
        return [{ x: d.x + d.dx * f, y: d.y + d.dy * f, r: 0.5 }];
      }
      case "crusher":
        return Array.from({ length: d.w }, (_, i) => ({
          x: d.x + i + 0.5,
          y: d.y + 0.5 + h.off,
          r: 0.55,
        }));
      case "geyser": {
        const cycle = d.on + d.off;
        const ph = (t + (d.offset ?? 0)) % cycle;
        if (ph < d.off) return [];
        const rise = Math.min(1, (ph - d.off) * 3);
        const out: { x: number; y: number; r: number }[] = [];
        for (let k = 0; k < d.h * rise; k += 0.8)
          out.push({ x: d.x + 0.5, y: d.y + 0.6 - k, r: 0.42 });
        return out;
      }
    }
  }
  function hazardsStep(): void {
    const p = s.p;
    for (const h of s.hazards) {
      h.t += STEP;
      const d = h.data;
      if (d.kind === "crusher") {
        const under =
          p.x > d.x - 0.3 && p.x < d.x + d.w + 0.3 && p.y > d.y && p.y < d.y + d.drop + 2;
        if (h.mode === "idle" && under) {
          h.mode = "warn";
          h.t = 0;
        } else if (h.mode === "warn" && h.t > 0.6 / hazardSlow) {
          h.mode = "drop";
          h.t = 0;
        } else if (h.mode === "drop") {
          h.off = Math.min(d.drop, h.off + 18 * STEP);
          if (h.off >= d.drop) {
            h.mode = "rest";
            h.t = 0;
            s.shake = Math.max(s.shake, 0.3);
            sound("fall");
            fx("puff", d.x + d.w / 2, d.y + 1 + h.off);
          }
        } else if (h.mode === "rest" && h.t > 1.2) h.mode = "rise";
        else if (h.mode === "rise") {
          h.off = Math.max(0, h.off - 2.5 * hazardSlow * STEP);
          if (h.off <= 0) {
            h.mode = "idle";
            h.t = 0;
          }
        }
      }
      if (p.fainted > 0 || s.outcome !== "playing") continue;
      if (Math.abs(p.x - (d.x + 2)) > 14) continue;
      for (const c of hazardParts(h)) {
        const nx = clamp(c.x, p.x - HW, p.x + HW);
        const ny = clamp(c.y, p.y - BODY_H, p.y);
        if (Math.hypot(nx - c.x, ny - c.y) < c.r * 0.85) {
          met("hazards");
          hurtPlayer(c.x);
          break;
        }
      }
    }
  }

  // ---- wind, doors, rooms, auto-scroll ---------------------------------------------------------
  /** The wind's push on the player this step (tiles a second it adds to where their speed settles). */
  let windX = 0;
  function windStep(): void {
    const p = s.p;
    windX = 0;
    for (const w of data.wind ?? []) {
      if (p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y - 0.5 <= w.y + w.h) {
        windX += w.force * 0.3;
        met("wind");
        if (s.tick % 9 === 0) fx("puff", p.x - Math.sign(w.force) * 3, p.y - 1 - rnd() * 2);
      }
    }
  }
  function doorsStep(pad: PadState, upPressed: boolean): void {
    const p = s.p;
    p.doorCool = Math.max(0, p.doorCool - STEP);
    if (!upPressed || !p.grounded || p.doorCool > 0) return;
    for (const d of data.doors ?? []) {
      if (Math.abs(p.x - (d.x + 0.5)) < 0.6 && Math.abs(p.y - (d.y + 1)) < 0.6) {
        p.x = d.to[0] + 0.5;
        p.y = d.to[1] + 1;
        p.vx = 0;
        p.vy = 0;
        p.doorCool = 0.6;
        p.fadeIn = 0.35;
        p.safeX = p.x;
        p.safeY = p.y;
        s.cam.x = clamp(p.x - VW / 2, 0, Math.max(0, W - VW));
        s.cam.y = clamp(p.y - VH * 0.55, 0, Math.max(0, H - VH));
        snapRoomCamera();
        sound("swoosh");
        met("doors");
        event("door");
        void pad;
        return;
      }
    }
  }
  function roomAt(x: number, y: number) {
    return (data.rooms ?? []).find(
      (r) => x >= r.x && x <= r.x + r.w && y - 0.5 >= r.y && y - 0.5 <= r.y + r.h,
    );
  }
  function snapRoomCamera(): void {
    const room = roomAt(s.p.x, s.p.y);
    if (!room) return;
    s.cam.x =
      room.w <= VW ? room.x + (room.w - VW) / 2 : clamp(s.cam.x, room.x, room.x + room.w - VW);
    s.cam.y =
      room.h <= VH ? room.y + (room.h - VH) / 2 : clamp(s.cam.y, room.y, room.y + room.h - VH);
    if (W > VW) s.cam.x = clamp(s.cam.x, 0, W - VW);
    if (H > VH) s.cam.y = clamp(s.cam.y, 0, H - VH);
  }
  /** Auto-scroll: starts when the player passes a stretch's start, keeps them on the screen. */
  function scrollStep(): void {
    const p = s.p;
    const list = data.scroll ?? [];
    if (!s.scroll) {
      list.forEach((sc, i) => {
        if (s.scroll || s.scrolled.includes(i)) return;
        const started =
          sc.axis === "x" ? p.x >= sc.from + 6 && p.x < sc.to : p.y <= sc.from - 4 && p.y > sc.to;
        if (started) {
          s.scroll = {
            i,
            s: sc.axis === "x" ? clamp(s.cam.x, 0, W - VW) : clamp(s.cam.y, 0, H - VH),
          };
          met(sc.axis === "x" ? "chase" : "rise");
          event("scroll");
        }
      });
      return;
    }
    const sc = list[s.scroll.i]!;
    const speed = sc.speed * scrollSlow;
    if (sc.axis === "x") {
      s.scroll.s = Math.min(sc.to - VW, s.scroll.s + speed * STEP);
      const left = s.scroll.s + 0.4;
      if (p.x < left) {
        p.x = left;
        if (p.vx < 0) p.vx = 0;
        // pushed against a wall by the screen's edge: too slow, back to the checkpoint
        const tx = Math.floor(p.x + HW + 0.05);
        for (let ty = Math.floor(p.y - BODY_H + 0.05); ty <= Math.floor(p.y - 0.05); ty++)
          if (solidTile(tileAt(tx, ty))) return tooSlow();
      }
      p.x = Math.min(p.x, s.scroll.s + VW - 0.4);
      if (s.scroll.s >= sc.to - VW) endScroll();
    } else {
      // rises at its own pace, and faster with a player who climbs ahead, who stays on screen
      const lead = p.y - 1 - VH * 0.28;
      s.scroll.s = Math.max(sc.to, Math.min(s.scroll.s - speed * STEP, lead));
      if (p.y - BODY_H > s.scroll.s + VH + 0.3) return tooSlow();
      if (s.scroll.s <= sc.to) endScroll();
    }
  }
  function endScroll(): void {
    if (!s.scroll) return;
    s.scrolled.push(s.scroll.i);
    s.scroll = null;
    sound("ding");
  }
  function tooSlow(): void {
    sound("fall");
    event("too-slow");
    respawn();
  }

  function met(what: Mechanic): void {
    if (!s.met.includes(what)) s.met.push(what);
  }

  function playerStep(pad: PadState): void {
    const p = s.p;
    if (p.fainted > 0) {
      p.fainted -= STEP;
      if (p.fainted <= 0) respawn();
      return;
    }
    p.invuln = Math.max(0, p.invuln - STEP);
    p.hurtT = Math.max(0, p.hurtT - STEP);
    p.dropT = Math.max(0, p.dropT - STEP);
    p.fadeIn = Math.max(0, p.fadeIn - STEP);
    p.squash = Math.max(0, p.squash - STEP);
    p.landT = Math.max(0, p.landT - STEP);

    // carried by a moving platform
    if (p.ride >= 0) {
      const m = s.movers[p.ride];
      if (m) {
        p.x += m.x - m.px;
        p.y += m.y - m.py;
      }
    }

    const axis = (pad.right ? 1 : 0) - (pad.left ? 1 : 0);
    const run = pad.b;
    const inWater = tileAt(Math.floor(p.x), Math.floor(p.y - 0.5)) === TILE.WATER;
    if (inWater !== p.inWater) {
      fx("splash", p.x, p.y);
      sound("pop");
    }
    p.inWater = inWater;
    const below = tileAt(Math.floor(p.x), Math.floor(p.y + 0.1));
    // a slope is icy when ice is under it
    const icySlope =
      p.slope !== 0 && tileAt(Math.floor(p.x), Math.floor(p.y - 0.001) + 1) === TILE.ICE;
    p.onIce = p.grounded && (below === TILE.ICE || icySlope);
    // on a slope, which way is down
    const downhill = p.slope === TILE.SLOPE_R ? -1 : p.slope === TILE.SLOPE_L ? 1 : 0;

    if (p.hurtT <= 0.2) {
      let top = (run ? T.runSpeed : T.walkSpeed) * (inWater ? 0.65 : 1);
      if (p.grounded && downhill !== 0 && axis !== 0)
        top = axis === downhill ? Math.max(top, T.slopeSpeed * (run ? 1 : 0.8)) : top * 0.8;
      const want = axis * top + windX * (p.inWater ? 0.4 : 1);
      let acc: number;
      if (axis === 0 && windX !== 0) acc = p.grounded ? T.accel * 0.5 : T.accel * T.airControl;
      else if (axis === 0)
        acc = p.onIce ? T.iceFriction : p.grounded ? T.friction : T.friction * 0.25;
      else acc = p.onIce ? T.iceAccel : p.grounded ? T.accel : T.accel * T.airControl;
      if (axis !== 0 && Math.sign(p.vx) !== axis && p.vx !== 0 && !p.onIce) acc *= 1.4;
      // momentum: faster than you could run (off a slope, say) wears off slowly, and not in the air
      if (axis !== 0 && Math.sign(p.vx) === axis && Math.abs(p.vx) > top)
        acc = p.grounded && downhill === 0 ? T.friction * 0.15 : 0;
      const dv = want - p.vx;
      p.vx += clamp(dv, -acc * STEP, acc * STEP);
      // going down a slope gathers speed (an icy one even when you stand still)
      if (p.grounded && downhill !== 0 && (axis === downhill || (axis === 0 && p.onIce)))
        p.vx = clamp(p.vx + downhill * T.slopeAccel * STEP, -T.slopeSpeed, T.slopeSpeed);
      if (axis !== 0) p.face = axis;
    }

    // jump
    const aDown = pad.a;
    const aPressed = aDown && !p.aWas;
    if (aPressed) p.buffer = T.jumpBuffer;
    else p.buffer = Math.max(0, p.buffer - STEP);
    p.coyote = p.grounded ? T.coyote : Math.max(0, p.coyote - STEP);
    if (pad.down && aPressed && p.grounded && (below === TILE.ONEWAY || below === TILE.FAKE)) {
      p.dropT = 0.25;
      p.buffer = 0;
    }
    if (inWater) {
      if (aPressed) {
        p.vy = -9;
        sound("pop");
        fx("splash", p.x, p.y - 0.3);
      }
      p.vy += T.gravity * 0.3 * STEP;
      p.vy = clamp(p.vy, -12, 4);
      p.flutter = T.flutterTime;
    } else {
      if (p.buffer > 0 && p.coyote > 0 && p.hurtT <= 0) {
        p.vy = -jumpV;
        p.buffer = 0;
        p.coyote = 0;
        p.grounded = false;
        p.jumping = true;
        p.squash = 0.12;
        sound("jump");
        fx("dust", p.x, p.y);
        event("jump");
      }
      if (p.jumping && p.vy < 0 && !aDown) {
        p.vy *= T.jumpCut;
        p.jumping = false;
      }
      p.vy += T.gravity * STEP;
      if (!p.grounded && p.vy > 0 && aDown && p.flutter > 0 && p.hurtT <= 0) {
        p.flutter -= STEP;
        if (p.vy > T.flutterFall) p.vy = T.flutterFall;
        if (s.tick % 14 === 0) fx("sparkle", p.x, p.y - 0.6);
      }
      p.vy = Math.min(p.vy, T.maxFall);
    }
    p.aWas = aDown;

    const wasGrounded = p.grounded;
    const prevFeet = p.y;
    const body: Body = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, hw: HW, h: BODY_H };
    const hit = moveBody(body, p.dropT <= 0, wasGrounded && p.vy >= 0, p.slope !== 0);
    p.slope = hit.slope;
    p.x = body.x;
    p.y = body.y;
    p.vx = body.vx;
    p.vy = body.vy;
    p.grounded = hit.landed;
    p.ride = -1;

    // moving platforms: land on the top of one
    if (p.vy >= 0 || hit.landed) {
      for (let i = 0; i < s.movers.length; i++) {
        const m = s.movers[i]!;
        const overlapX = p.x + HW > m.x && p.x - HW < m.x + m.w;
        if (
          overlapX &&
          p.y >= m.y - 0.02 &&
          p.y <= m.y + 0.6 &&
          prevFeet <= m.py + 0.12 + Math.max(0, m.y - m.py)
        ) {
          if (p.dropT > 0) continue;
          p.y = m.y;
          p.vy = 0;
          p.grounded = true;
          p.ride = i;
          break;
        }
      }
    }
    if (hit.hitHead) p.jumping = false;

    if (p.grounded) {
      if (!wasGrounded) {
        p.landT = 0.1;
        p.squash = 0.14;
        fx("dust", p.x, p.y);
      }
      p.flutter = T.flutterTime;
      p.jumping = false;
      const under = tileAt(Math.floor(p.x), Math.floor(p.y + 0.1));
      if (under === TILE.CLOUD && !wasGrounded) {
        p.vy = -T.cloudBounce * (aDown ? 1.1 : 1);
        met("clouds");
        p.grounded = false;
        sound("boing");
        fx("puff", p.x, p.y);
      }
      if (under === TILE.CRUMBLE) {
        const idx = Math.floor(p.y + 0.1) * W + Math.floor(p.x);
        if (!s.crumble.some((c) => c.idx === idx)) s.crumble.push({ idx, t: 0.5, state: 1 });
        met("crumble");
      }
      if (
        p.ride < 0 &&
        (under === TILE.SOLID ||
          under === TILE.ICE ||
          under === TILE.ONEWAY ||
          under === TILE.FAKE ||
          p.slope !== 0)
      ) {
        p.safeT += STEP;
        if (p.safeT > 0.4) {
          p.safeX = p.x;
          p.safeY = p.y;
        }
      } else p.safeT = 0;
    } else p.safeT = 0;

    // spikes: the lower half of a spike tile hurts
    const sx0 = Math.floor(p.x - HW + 0.1);
    const sx1 = Math.floor(p.x + HW - 0.1);
    const sy0 = Math.floor(p.y - BODY_H + 0.1);
    const sy1 = Math.floor(p.y - 0.05);
    for (let ty = sy0; ty <= sy1; ty++) {
      for (let tx = sx0; tx <= sx1; tx++) {
        if (tileAt(tx, ty) === TILE.SPIKE && p.y - 0.05 > ty + 0.45) {
          if (options.helper) {
            if (p.invuln <= 0) {
              p.x = p.safeX;
              p.y = p.safeY;
              p.vx = 0;
              p.vy = 0;
              p.invuln = 1;
              p.fadeIn = 0.4;
              sound("hurt");
            }
          } else hurtPlayer(tx + 0.5);
        }
      }
    }
    if (p.y > H + 3) fall();
    noteMet();
  }
  /** What the player is using now, for the depth report. */
  function noteMet(): void {
    const p = s.p;
    if (p.inWater) met("water");
    if (p.onIce) met("ice");
    if (p.slope) met("slopes");
    if (p.ride >= 0) {
      const path = s.movers[p.ride]?.path ?? "line";
      met(
        path === "loop"
          ? "wheels"
          : path === "fall"
            ? "falling-platforms"
            : path === "ride"
              ? "lifts"
              : "movers",
      );
    }
    if (tileAt(Math.floor(p.x), Math.floor(p.y - 0.5)) === TILE.FAKE) met("secrets");
  }

  function crumbleStep(): void {
    for (const c of s.crumble) {
      c.t -= STEP;
      if (c.t <= 0) {
        if (c.state === 1) {
          c.state = 2;
          c.t = 3;
          s.dyn[c.idx] = TILE.EMPTY;
          fx("puff", (c.idx % W) + 0.5, Math.floor(c.idx / W) + 0.5);
          sound("pop");
        } else {
          c.state = 0;
          s.dyn[c.idx] = TILE.CRUMBLE;
        }
      }
    }
    s.crumble = s.crumble.filter((c) => c.state !== 0);
  }

  function pickupsStep(): void {
    const p = s.p;
    for (const k of s.pickups) {
      if (k.taken && k.kind !== "checkpoint") continue;
      k.t += STEP;
      const dx = Math.abs(p.x - k.x);
      if (k.kind === "coin" || k.kind === "lantern" || k.kind === "heart") {
        if (dx < 0.6 && Math.abs(p.y - 0.45 - k.y) < 0.85) {
          if (k.kind === "heart" && p.hearts >= maxHearts) continue;
          k.taken = true;
          if (k.kind === "coin") {
            s.coins++;
            sound("pickup");
            fx("sparkle", k.x, k.y);
          } else if (k.kind === "lantern") {
            s.lanterns |= 1 << k.index;
            sound("ding");
            fx("confetti", k.x, k.y);
            event("lantern");
          } else {
            p.hearts++;
            sound("sparkle");
            fx("sparkle", k.x, k.y);
          }
        }
      } else if (k.kind === "checkpoint") {
        if (!k.taken && dx < 0.8 && Math.abs(p.y - k.y) < 1.4) {
          k.taken = true;
          p.spawnX = k.x;
          p.spawnY = k.y;
          p.hearts = maxHearts;
          sound("gate-open");
          fx("confetti", k.x, k.y - 1);
          event("checkpoint");
        }
      } else if (k.kind === "spring") {
        if (dx < 0.7 && p.vy >= 0 && p.y > k.y - 0.5 && p.y < k.y + 0.3) {
          p.vy = -T.springBounce;
          p.grounded = false;
          p.jumping = false;
          p.flutter = T.flutterTime;
          k.t = 0;
          sound("boing");
          fx("puff", k.x, k.y);
          met("springs");
        }
      }
    }
    // the goal
    if (level.goal && !data.boss && s.outcome === "playing") {
      if (Math.abs(p.x - level.goal.x) < 0.9 && Math.abs(p.y - level.goal.y) < 1.6) win();
    }
  }

  function win(): void {
    if (s.outcome !== "playing") return;
    s.outcome = "won";
    s.wonT = 0;
    sound("win");
    fx("confetti", s.p.x, s.p.y - 1);
    event("won");
  }

  // ---- enemies ---------------------------------------------------------------------------------
  function enemyHeight(e: Enemy): number {
    if (e.kind === "roller") return 0.9;
    if (e.mode === "hide" || e.mode === "slide") return 0.6;
    return 0.8;
  }
  function enemiesStep(): void {
    const p = s.p;
    for (const e of s.enemies) {
      if (e.mode === "dead") continue;
      e.t += STEP;
      if (Math.abs(e.x - p.x) > 22) continue;
      const spd = 1.8 * T.enemySpeed * slow;
      if (e.mode === "squashed") {
        if (e.t > 0.35) e.mode = "dead";
        continue;
      }
      if (e.kind === "flyer" && e.orbit > 0) {
        const a = e.phase + e.t * 0.8 * slow;
        e.x = e.hx + Math.cos(a) * e.orbit;
        e.y = e.hy + Math.sin(a) * e.orbit;
        e.dir = -Math.sin(a) >= 0 ? 1 : -1;
      } else if (e.kind === "flyer") {
        e.x = e.hx + Math.sin(e.t * 0.9 * slow) * 3;
        e.y = e.hy + Math.sin(e.t * 2.2) * 0.4;
        e.dir = Math.cos(e.t * 0.9 * slow) >= 0 ? 1 : -1;
      } else {
        const b: Body = { x: e.x, y: e.y, vx: e.vx, vy: e.vy, hw: 0.36, h: enemyHeight(e) };
        if (e.mode === "walk" && e.kind !== "hopper") {
          b.vx = e.dir * (e.kind === "roller" ? 3.2 * slow : spd);
        } else if (e.mode === "slide") {
          b.vx = e.dir * 11;
        } else if (e.mode === "hide") b.vx = 0;
        if (e.kind === "hopper" && e.mode === "walk") {
          if (e.vy === 0 && b.vy === 0) {
            b.vx = 0;
            if (e.t > 1.1 && Math.abs(p.x - e.x) < 12) {
              e.t = 0;
              b.vy = -13;
              b.vx = Math.sign(p.x - e.x) * 3.2 * slow;
              e.dir = Math.sign(p.x - e.x) || e.dir;
            }
          } else b.vx = e.vx;
        }
        b.vy += T.gravity * STEP;
        b.vy = Math.min(b.vy, T.maxFall);
        const hit = moveBody(b, true, e.vy === 0 && e.kind !== "hopper");
        e.x = b.x;
        e.y = b.y;
        e.vx = hit.landed && e.kind === "hopper" ? 0 : b.vx;
        e.vy = b.vy;
        if (hit.hitX && (e.mode === "walk" || e.mode === "slide")) {
          e.dir = -e.dir;
          if (e.kind === "hopper") e.vx = e.dir * 3;
          if (e.mode === "slide") sound("pop");
        }
        if (e.mode === "walk" && hit.landed && e.kind !== "hopper" && e.kind !== "roller") {
          const ahead = Math.floor(e.x + e.dir * 0.55);
          const t = tileAt(ahead, Math.floor(e.y + 0.2));
          if (t === TILE.EMPTY || t === TILE.WATER || t === TILE.SPIKE) e.dir = -e.dir;
        }
        if (e.y > H + 3) e.mode = "dead";
        if (e.mode === "hide" && e.t > 6) {
          e.mode = "walk";
          e.t = 0;
        }
        // a sliding shell hits other enemies
        if (e.mode === "slide") {
          for (const o of s.enemies) {
            if (o === e || o.mode === "dead" || o.mode === "squashed") continue;
            if (Math.abs(o.x - e.x) < 0.8 && Math.abs(o.y - e.y) < 0.8) {
              o.mode = "dead";
              fx("pop", o.x, o.y - 0.4);
              sound("pop");
            }
          }
        }
      }

      // against the player
      if (e.mode === "dead" || s.outcome !== "playing" || p.fainted > 0) continue;
      const h = enemyHeight(e);
      const overlapX = Math.abs(p.x - e.x) < HW + 0.38;
      const overlapY = p.y > e.y - h && p.y - BODY_H < e.y;
      if (!(overlapX && overlapY)) continue;
      const stomping = p.vy > 1 && p.y - p.vy * STEP * 2 < e.y - h * 0.4;
      if (e.kind === "roller" || e.kind === "spiny") {
        hurtPlayer(e.x);
      } else if (stomping) {
        sound("pop");
        fx("pop", e.x, e.y - 0.4);
        if (e.kind === "shell") {
          if (e.mode === "walk" || e.mode === "slide") {
            e.mode = "hide";
            e.t = 0;
          } else if (e.mode === "hide") {
            e.mode = "slide";
            e.dir = p.x < e.x ? 1 : -1;
          }
        } else {
          e.mode = "squashed";
          e.t = 0;
        }
        event("stomp");
        bounce(p.aWas);
      } else if (e.kind === "shell" && e.mode === "hide") {
        e.mode = "slide";
        e.dir = p.x < e.x ? 1 : -1;
        e.t = 0;
        sound("swoosh");
        p.invuln = Math.max(p.invuln, 0.3);
      } else if (e.kind === "shell" && e.mode === "slide" && e.t < 0.3) {
        // just kicked: harmless for a moment
      } else hurtPlayer(e.x);
    }
  }

  // ---- the boss --------------------------------------------------------------------------------
  function bossStep(): void {
    const b = s.boss;
    const p = s.p;
    if (!b) return;
    b.t += STEP;
    const lowHp = b.hp <= Math.ceil(b.maxHp / 2);
    const speed = (lowHp ? 5 : 3.5) * slow;
    const hover = b.baseY - 4.2;
    switch (b.mode) {
      case "enter":
        b.y += (hover - b.y) * 0.04;
        if (b.t > 2) {
          b.mode = "patrol";
          b.t = 0;
        }
        break;
      case "patrol": {
        b.y += (hover - b.y) * 0.08;
        const goal = clamp(p.x, b.left, b.right);
        b.x += clamp(goal - b.x, -speed * STEP, speed * STEP);
        b.dir = goal >= b.x ? 1 : -1;
        if (b.t > (lowHp ? 2.2 : 3)) {
          b.t = 0;
          b.rounds++;
          b.mode = b.rounds % 3 === 0 ? "aim" : "rain";
          b.targetX = clamp(p.x, b.left, b.right);
        }
        break;
      }
      case "rain": {
        b.x += Math.sin(b.t * 3) * 0.05;
        const every = lowHp ? 0.22 : 0.32;
        if (Math.floor(b.t / every) !== Math.floor((b.t - STEP) / every)) {
          const dx = (rnd() - 0.5) * 9;
          s.shots.push({
            kind: "drop",
            x: clamp(b.x + dx, b.left - 2, b.right + 2),
            y: b.y,
            vx: 0,
            vy: 6,
          });
          sound("pop");
        }
        if (b.t > 2.6) {
          b.mode = "patrol";
          b.t = 0;
        }
        break;
      }
      case "aim": {
        b.x += clamp(b.targetX - b.x, -9 * STEP, 9 * STEP);
        b.y += (hover - 0.5 - b.y) * 0.1;
        if (b.t > 0.9) {
          b.mode = "slam";
          b.t = 0;
        }
        break;
      }
      case "slam": {
        b.y += 24 * STEP;
        if (b.y >= b.baseY) {
          b.y = b.baseY;
          b.mode = "dizzy";
          b.t = 0;
          s.shake = 0.6;
          sound("fall");
          fx("puff", b.x, b.baseY);
          s.shots.push({ kind: "wave", x: b.x, y: b.baseY, vx: 7, vy: 0 });
          s.shots.push({ kind: "wave", x: b.x, y: b.baseY, vx: -7, vy: 0 });
        }
        break;
      }
      case "dizzy":
        if (b.t > 4.5) {
          b.mode = "patrol";
          b.t = 0;
        }
        break;
      case "hurt":
        b.y += (hover - b.y) * 0.06;
        if (b.t > 1.3) {
          b.mode = "patrol";
          b.t = 0;
        }
        break;
      case "defeated":
        b.y += 1.5 * STEP;
        if (s.tick % 6 === 0) fx("confetti", b.x + (rnd() - 0.5) * 3, b.y - 1 + (rnd() - 0.5) * 2);
        if (b.t > 2.6) win();
        break;
    }
    // against the player
    if (s.outcome !== "playing" || p.fainted > 0) return;
    const bw = 1.5;
    const bh = 1.5;
    const inside = Math.abs(p.x - b.x) < HW + bw && p.y > b.y - bh && p.y - BODY_H < b.y;
    if (inside && b.mode !== "defeated") {
      const stomping = p.vy > 1 && p.y - p.vy * STEP * 2 < b.y - bh * 0.5;
      if (stomping && b.mode === "dizzy") {
        b.hp--;
        sound("pop");
        fx("pop", b.x, b.y - 1);
        s.shake = 0.5;
        bounce(true);
        event("boss-hit");
        met("boss");
        if (b.hp <= 0) {
          b.mode = "defeated";
          sound("win");
          s.shots = [];
        } else {
          b.mode = "hurt";
        }
        b.t = 0;
      } else if (stomping) {
        sound("boing");
        bounce(false);
      } else if (b.mode !== "hurt") hurtPlayer(b.x);
    }
    // shots
    for (const sh of s.shots) {
      sh.x += sh.vx * STEP;
      sh.y += sh.vy * STEP;
      if (sh.kind === "drop") {
        sh.vy += 8 * STEP;
        const t = tileAt(Math.floor(sh.x), Math.floor(sh.y));
        if (solidTile(t) || sh.y > H + 1) {
          fx("splash", sh.x, Math.min(sh.y, H));
          sh.y = 9999;
        } else if (
          Math.abs(p.x - sh.x) < HW + 0.25 &&
          p.y > sh.y - 0.2 &&
          p.y - BODY_H < sh.y + 0.25
        ) {
          hurtPlayer(sh.x);
          sh.y = 9999;
        }
      } else {
        if (
          Math.abs(p.x - sh.x) < HW + 0.4 &&
          p.y > sh.y - 0.8 &&
          p.y - BODY_H < sh.y &&
          p.grounded
        ) {
          hurtPlayer(sh.x);
        }
        if (sh.x < b.left - 6 || sh.x > b.right + 6) sh.y = 9999;
      }
    }
    s.shots = s.shots.filter((sh) => sh.y < 9000);
  }

  // ---- camera ----------------------------------------------------------------------------------
  function cameraStep(snap = false): void {
    const p = s.p;
    let tx = W <= VW ? (W - VW) / 2 : clamp(p.x + p.face * 1.5 - VW / 2, 0, W - VW);
    let ty = s.cam.y;
    const centre = p.y - 1;
    const upper = VH * 0.28;
    const lower = VH * 0.67;
    if (centre < s.cam.y + upper) ty = centre - upper;
    else if (centre > s.cam.y + lower) ty = centre - lower;
    ty = H <= VH ? (H - VH) / 2 : clamp(ty, 0, H - VH);
    // a room holds the camera inside it
    const room = roomAt(p.x, p.y);
    if (room) {
      tx = room.w <= VW ? room.x + (room.w - VW) / 2 : clamp(tx, room.x, room.x + room.w - VW);
      ty = room.h <= VH ? room.y + (room.h - VH) / 2 : clamp(ty, room.y, room.y + room.h - VH);
      // never past the level's own edges
      if (W > VW) tx = clamp(tx, 0, W - VW);
      if (H > VH) ty = clamp(ty, 0, H - VH);
    }
    let kx = 0.14;
    let ky = 0.18;
    // auto-scroll moves the camera itself along its axis
    if (s.scroll) {
      const sc = (data.scroll ?? [])[s.scroll.i]!;
      if (sc.axis === "x") {
        tx = s.scroll.s;
        kx = 1;
      } else {
        ty = s.scroll.s;
        ky = 1;
      }
    }
    if (snap) kx = ky = 1;
    s.cam.x += (tx - s.cam.x) * kx;
    s.cam.y += (ty - s.cam.y) * ky;
    s.shake = Math.max(0, s.shake - STEP * 1.2);
  }

  // ---- public ----------------------------------------------------------------------------------
  function step(pad: PadState): void {
    s.tick++;
    if (s.outcome === "won") {
      s.wonT += STEP;
      s.p.vx *= 0.9;
      cameraStep();
      return;
    }
    s.time += STEP;
    updateMovers();
    switchesStep();
    windStep();
    playerStep(pad);
    doorsStep(pad, pad.up && !s.p.upWas);
    s.p.upWas = pad.up;
    scrollStep();
    crumbleStep();
    pickupsStep();
    enemiesStep();
    hazardsStep();
    bossStep();
    cameraStep();
    if (Math.abs(s.p.x - s.idleX) > 3) {
      s.idleX = s.p.x;
      s.idleT = 0;
    } else s.idleT += STEP;
  }

  function sprites(): SceneSprite[] {
    const out: SceneSprite[] = [];
    const p = s.p;
    const inView = (x: number, y: number) =>
      x > s.cam.x - 3 && x < s.cam.x + VW + 3 && y > s.cam.y - 3 && y < s.cam.y + VH + 3;
    for (const d of level.deco) {
      if (inView(d.x, d.y))
        out.push({ id: `d${d.x}_${d.y}`, look: d.look, x: d.x, y: d.y, z: -2, t: s.time });
    }
    for (const sign of level.signs) {
      if (inView(sign.x, sign.y))
        out.push({ id: `sg${sign.x}`, look: "sign", x: sign.x, y: sign.y, z: -1 });
    }
    for (const k of s.pickups) {
      if (!inView(k.x, k.y)) continue;
      if (k.kind === "coin" && !k.taken)
        out.push({ id: `k${k.id}`, look: "coin", x: k.x, y: k.y + 0.4, t: k.t + k.id * 0.37 });
      else if (k.kind === "heart" && !k.taken)
        out.push({ id: `k${k.id}`, look: "heart-pickup", x: k.x, y: k.y + 0.4, t: k.t });
      else if (k.kind === "lantern") {
        const had = (options.oldLanterns >> k.index) & 1;
        if (!k.taken)
          out.push({
            id: `k${k.id}`,
            look: had ? "lantern-dim" : "lantern",
            x: k.x,
            y: k.y + 0.5,
            t: k.t,
          });
      } else if (k.kind === "checkpoint")
        out.push({
          id: `k${k.id}`,
          look: k.taken ? "checkpoint-on" : "checkpoint",
          x: k.x,
          y: k.y,
          t: k.t,
          z: -1,
        });
      else if (k.kind === "spring")
        out.push({
          id: `k${k.id}`,
          look: "spring",
          x: k.x,
          y: k.y,
          sy: k.t < 0.2 ? 0.6 + k.t * 2 : 1,
          sx: k.t < 0.2 ? 1.3 - k.t : 1,
        });
    }
    if (level.goal && !data.boss) {
      out.push({ id: "goal", look: "goal", x: level.goal.x, y: level.goal.y, t: s.time, z: -1 });
    }
    s.movers.forEach((m, i) => {
      if (m.mode === "gone" || !inView(m.x, m.y)) return;
      const shake = m.mode === "shake" ? Math.sin(m.t * 60) * 0.06 : 0;
      out.push({
        id: `m${i}`,
        look: m.look,
        x: m.x + m.w / 2 + shake,
        y: m.y + 0.5,
        sx: m.w,
        z: -1,
      });
    });
    const tints: Record<SwitchColor, string> = {
      red: "#ff5d5d",
      blue: "#4f9dff",
      green: "#53d36b",
    };
    s.switches.forEach((w, i) => {
      if (!inView(w.x, w.y)) return;
      out.push({
        id: `sw${i}`,
        look: "switch",
        x: w.x,
        y: w.y,
        tint: tints[w.color],
        sy: w.pressed > 0 ? 0.55 : 1,
        state: s.on[w.color] ? "idle" : "special",
        t: s.time,
        z: -1,
      });
    });
    for (const d of data.doors ?? [])
      if (inView(d.x, d.y))
        out.push({
          id: `door${d.x}_${d.y}`,
          look: d.look ?? "door",
          x: d.x + 0.5,
          y: d.y + 1,
          z: -2,
        });
    s.hazards.forEach((h, i) => {
      const d = h.data;
      if (!inView(d.x, d.y) && !inView(d.x + 6, d.y + 6) && !inView(d.x - 6, d.y - 6)) return;
      const parts = hazardParts(h);
      if (d.kind === "spinner" || d.kind === "swing") {
        out.push({ id: `hz${i}p`, look: "hazard-pivot", x: d.x, y: d.y + 0.3, z: 1 });
        if (d.kind === "swing") {
          const c = parts[0]!;
          for (let k = 1; k < 5; k++)
            out.push({
              id: `hz${i}c${k}`,
              look: "hazard-chain",
              x: d.x + ((c.x - d.x) * k) / 5,
              y: d.y + ((c.y - d.y) * k) / 5 + 0.1,
              z: 1,
            });
        }
        parts.forEach((c, k) =>
          out.push({
            id: `hz${i}b${k}`,
            look: d.look ?? "hazard-ball",
            x: c.x,
            y: c.y + c.r,
            sx: c.r / 0.32,
            sy: c.r / 0.32,
            t: s.time,
            z: 1,
          }),
        );
      } else if (d.kind === "saw") {
        const c = parts[0]!;
        out.push({
          id: `hz${i}`,
          look: d.look ?? "hazard-saw",
          // a saw turns round its middle, so its look is drawn round (0, 0), not on its feet
          x: c.x,
          y: c.y,
          rot: (s.time * 9) % (Math.PI * 2),
          z: 1,
        });
      } else if (d.kind === "crusher") {
        const shake = h.mode === "warn" ? Math.sin(h.t * 70) * 0.07 : 0;
        out.push({
          id: `hz${i}`,
          look: d.look ?? "hazard-crusher",
          x: d.x + d.w / 2 + shake,
          y: d.y + 1 + h.off,
          sx: d.w,
          state: h.mode === "warn" || h.mode === "drop" ? "attack" : "idle",
          t: s.time,
          z: 1,
        });
      } else {
        out.push({ id: `hz${i}`, look: "hazard-geyser", x: d.x + 0.5, y: d.y + 1, z: 1 });
        parts.forEach((c, k) =>
          out.push({
            id: `hz${i}j${k}`,
            look: d.look ?? "hazard-jet",
            x: c.x,
            y: c.y + c.r,
            t: s.time + k * 0.3,
            z: 0,
          }),
        );
      }
    });
    if (s.scroll) {
      const sc = (data.scroll ?? [])[s.scroll.i]!;
      if (sc.chase) {
        out.push(
          sc.axis === "x"
            ? {
                id: "chase",
                look: sc.chase,
                x: s.scroll.s - 1.2,
                y: s.cam.y + VH * 0.83,
                sx: 3,
                sy: 3,
                rot: (s.time * 3) % (Math.PI * 2),
                t: s.time,
                z: 2,
              }
            : {
                id: "chase",
                look: sc.chase,
                x: s.cam.x + VW / 2,
                y: s.scroll.s + VH + 0.6,
                sx: VW + 2,
                sy: 1,
                t: s.time,
                z: 2,
              },
        );
      }
    }
    for (const e of s.enemies) {
      if (e.mode === "dead" || !inView(e.x, e.y)) continue;
      const look =
        e.kind === "shell"
          ? e.mode === "hide" || e.mode === "slide"
            ? "enemy-shell-hide"
            : "enemy-shell"
          : `enemy-${e.kind}`;
      out.push({
        id: `e${e.id}`,
        look,
        x: e.x,
        y: e.y,
        flip: e.dir > 0,
        sy: e.mode === "squashed" ? 0.3 : 1,
        sx: e.mode === "squashed" ? 1.3 : 1,
        rot:
          (e.kind === "roller"
            ? e.t * 4 * Math.sign(e.dir || 1)
            : e.mode === "slide"
              ? e.t * 12
              : 0) %
          (Math.PI * 2),
        t: e.t,
        state: e.mode === "walk" ? "run" : "idle",
      });
    }
    const b = s.boss;
    if (b) {
      const st: LookState =
        b.mode === "dizzy"
          ? "hurt"
          : b.mode === "hurt"
            ? "hit"
            : b.mode === "rain" || b.mode === "aim"
              ? "attack"
              : "idle";
      const blink = b.mode === "hurt" && Math.floor(b.t * 12) % 2 === 0;
      out.push({
        id: "boss",
        look: b.look,
        x: b.x,
        y: b.y + 1.5,
        flip: b.dir < 0,
        state: st,
        alpha: blink ? 0.5 : 1,
        t: s.time,
        z: 2,
      });
    }
    for (const sh of s.shots) {
      out.push({
        id: `sh${Math.round(sh.x * 4)}${sh.kind}${Math.round(sh.y * 4)}`,
        look: sh.kind === "drop" ? "drop" : "wave",
        x: sh.x,
        y: sh.y,
        t: s.time,
        flip: sh.vx < 0,
      });
    }
    // the player
    const blinkOut = p.invuln > 0 && p.hurtT <= 0 && Math.floor(s.time * 14) % 2 === 0;
    const state: LookState =
      p.fainted > 0
        ? "sleep"
        : p.hurtT > 0
          ? "hurt"
          : s.outcome === "won"
            ? "happy"
            : !p.grounded
              ? p.vy < 0
                ? "jump"
                : "fall"
              : Math.abs(p.vx) > 0.5
                ? "run"
                : "idle";
    const stretch = !p.grounded ? clamp(Math.abs(p.vy) / 60, 0, 0.18) : 0;
    const squash = p.squash > 0 ? p.squash * 1.2 : 0;
    out.push({
      id: "player",
      look: "$player",
      x: p.x,
      y: p.y,
      flip: p.face < 0,
      state,
      sx: 1 - stretch * 0.6 + squash,
      sy: 1 + stretch - squash,
      alpha: blinkOut ? 0.45 : p.fadeIn > 0 ? 1 - p.fadeIn : 1,
      t: s.time,
      z: 3,
    });
    return out;
  }

  function showSign(): string | null {
    for (const sign of level.signs) {
      if (Math.abs(s.p.x - sign.x) < 1.6 && Math.abs(s.p.y - sign.y) < 2) return sign.key;
    }
    return null;
  }

  // the first view is already where the player is (a tall level starts at its bottom)
  for (let i = 0; i < 3; i++) cameraStep(true);

  function target(): { x: number; y: number } {
    const b = s.boss;
    if (b) {
      if (b.mode === "dizzy") return { x: b.x, y: b.baseY - 1.6 };
      return { x: (b.left + b.right) / 2, y: b.baseY };
    }
    return level.goal ?? level.start;
  }

  return {
    level,
    data,
    state,
    step,
    snapshot: () => clone(state),
    restore(snap) {
      Object.assign(state, clone(snap));
    },
    tileAt,
    sprites,
    drain() {
      const out = { effects: s.effects, sounds: s.sounds, events: s.events };
      s.effects = [];
      s.sounds = [];
      s.events = [];
      return out;
    },
    target,
    camera: () => ({
      x: s.cam.x + (s.shake > 0 ? (rnd() - 0.5) * s.shake * 0.5 : 0),
      y: s.cam.y + (s.shake > 0 ? (rnd() - 0.5) * s.shake * 0.5 : 0),
      shake: s.shake,
    }),
    light: () => ({ x: s.p.x, y: s.p.y - 0.8, r: 5.5 }),
    showSign,
    get hearts() {
      return s.p.hearts;
    },
    maxHearts,
  };
}
