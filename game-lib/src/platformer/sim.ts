/**
 * One level of a platformer, simulated at a fixed 1/60 s. The whole state is plain data
 * (`snapshot` / `restore` copy it), so the bot can look ahead by running the real code.
 * Y is down, one unit is one tile; things stand on `y` (their feet).
 */
import { STEP, clamp } from "../core/math.ts";
import type { PadState } from "../core/input.ts";
import type { LookState } from "../looks/schema.ts";
import type { EffectName, SceneEffect, SceneSprite } from "../scene/protocol.ts";
import type { LevelData, Tuning } from "./data.ts";
import { TILE, isBlocking } from "./tiles.ts";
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
    });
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
    s.movers.push({
      x: m.x,
      y: m.y,
      px: m.x,
      py: m.y,
      w: m.w,
      ox: m.x,
      oy: m.y,
      dx: m.dx,
      dy: m.dy,
      speed: m.speed,
      phase: 0,
      look: m.look ?? "mover",
    });
  }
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

  /** Moves a body with its velocity, stopping on tiles. Returns what it touched. */
  function moveBody(
    b: Body,
    allowOneWay: boolean,
  ): { hitX: boolean; landed: boolean; hitHead: boolean } {
    let hitX = false;
    let landed = false;
    let hitHead = false;
    // horizontal
    b.x += b.vx * STEP;
    const top = Math.floor(b.y - b.h + 0.02);
    const bottom = Math.floor(b.y - 0.02);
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
          b.y = ty;
          b.vy = 0;
          landed = true;
          break;
        }
      }
    } else {
      const ty = Math.floor(b.y - b.h);
      for (let tx = l; tx <= r; tx++) {
        if (solidTile(tileAt(tx, ty))) {
          b.y = ty + 1 + b.h;
          b.vy = 0;
          hitHead = true;
          break;
        }
      }
    }
    return { hitX, landed, hitHead };
  }

  // ---- hurting and fainting --------------------------------------------------------------------
  function respawn(): void {
    const p = s.p;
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
    for (const m of s.movers) {
      m.px = m.x;
      m.py = m.y;
      const len = Math.hypot(m.dx, m.dy) || 1;
      m.phase += (m.speed * STEP) / len;
      const ph = m.phase % 2;
      const f = ph < 1 ? ph : 2 - ph;
      const e = f * f * (3 - 2 * f);
      m.x = m.ox + m.dx * e;
      m.y = m.oy + m.dy * e;
    }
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
    p.onIce = p.grounded && below === TILE.ICE;

    if (p.hurtT <= 0.2) {
      const top = (run ? T.runSpeed : T.walkSpeed) * (inWater ? 0.65 : 1);
      const want = axis * top;
      let acc: number;
      if (axis === 0) acc = p.onIce ? T.iceFriction : p.grounded ? T.friction : T.friction * 0.25;
      else acc = p.onIce ? T.iceAccel : p.grounded ? T.accel : T.accel * T.airControl;
      if (axis !== 0 && Math.sign(p.vx) !== axis && p.vx !== 0 && !p.onIce) acc *= 1.4;
      const dv = want - p.vx;
      p.vx += clamp(dv, -acc * STEP, acc * STEP);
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
    const hit = moveBody(body, p.dropT <= 0);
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
        p.grounded = false;
        sound("boing");
        fx("puff", p.x, p.y);
      }
      if (under === TILE.CRUMBLE) {
        const idx = Math.floor(p.y + 0.1) * W + Math.floor(p.x);
        if (!s.crumble.some((c) => c.idx === idx)) s.crumble.push({ idx, t: 0.5, state: 1 });
      }
      if (
        p.ride < 0 &&
        (under === TILE.SOLID || under === TILE.ICE || under === TILE.ONEWAY || under === TILE.FAKE)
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
      if (e.kind === "flyer") {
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
        const hit = moveBody(b, true);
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
  function cameraStep(): void {
    const p = s.p;
    const vw = 32;
    const vh = 18;
    const tx = W <= vw ? (W - vw) / 2 : clamp(p.x + p.face * 1.5 - vw / 2, 0, W - vw);
    let ty = s.cam.y;
    const centre = p.y - 1;
    if (centre < s.cam.y + 5) ty = centre - 5;
    else if (centre > s.cam.y + 12) ty = centre - 12;
    ty = H <= vh ? (H - vh) / 2 : clamp(ty, 0, H - vh);
    s.cam.x += (tx - s.cam.x) * 0.14;
    s.cam.y += (ty - s.cam.y) * 0.18;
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
    playerStep(pad);
    crumbleStep();
    pickupsStep();
    enemiesStep();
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
      x > s.cam.x - 3 && x < s.cam.x + 35 && y > s.cam.y - 3 && y < s.cam.y + 21;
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
    for (const m of s.movers) {
      out.push({
        id: `m${m.ox}_${m.oy}`,
        look: m.look,
        x: m.x + m.w / 2,
        y: m.y + 0.5,
        sx: m.w,
        z: -1,
      });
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
