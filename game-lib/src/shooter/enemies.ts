/**
 * Enemies: spawned from the stage's timeline (waves, in formations on shared paths), from
 * ground parts as they scroll into view, riding movers, or launched by a boss. Each has hit
 * points, maybe a shell only a bomb cracks, the patterns it fires, and what it drops.
 */
import { formationSlots, type Slot, slotAt } from "./formations.ts";
import { moveAt, newSteer, type Steer, steer } from "./motion.ts";
import { type Emitter, newEmitter } from "./patterns.ts";
import type { EnemySpec, MoveSpec, PatternSpec, WaveSpec } from "./data.ts";
import type { MoverState, Terrain } from "./terrain.ts";

export type Anchor = "air" | "ground" | "ride";

export interface Enemy {
  readonly uid: number;
  readonly kind: string;
  readonly spec: EnemySpec;
  hp: number;
  readonly maxHp: number;
  readonly anchor: Anchor;
  /** Playfield position now. */
  x: number;
  y: number;
  /** Ground things: world position; riders: offset on their mover. */
  wx: number;
  wy: number;
  readonly mover: MoverState | null;
  readonly move: MoveSpec | null;
  readonly from: number;
  readonly slot: Slot | null;
  steer: Steer | null;
  /** Seconds since it spawned. */
  t: number;
  /** Its formation (an index in the stage's formation list), or -1. */
  readonly formation: number;
  readonly emitters: Emitter[];
  /** Seconds of white hit flash left. */
  flash: number;
  /** A shell cracked by a bomb (only for `armour: "shell"`). */
  cracked: boolean;
  /** Has been inside the playfield. */
  seen: boolean;
  gone: boolean;
  /** Turn for the look (radians), when it faces the way it flies. */
  rot: number;
  readonly beat: string | undefined;
  readonly fork: readonly [number, number] | undefined;
  readonly feather: boolean;
  /** Which wave (index) it came from, or -1. */
  readonly wave: number;
  /** Launched by the boss (its formations knock plates off). */
  readonly fromBoss: boolean;
}

export interface Formation {
  readonly kind: string;
  readonly members: number[];
  /** Members beaten by the craft, and members gone any way. */
  beaten: number;
  gone: number;
  bonus: boolean;
  readonly fromBoss: boolean;
  readonly wave: number;
}

export interface SpawnHost {
  readonly enemies: Readonly<Record<string, EnemySpec>>;
  readonly patterns: Readonly<Record<string, PatternSpec>>;
  nextUid(): number;
}

function emittersFor(host: SpawnHost, fire: readonly string[], stagger: number): Emitter[] {
  const out: Emitter[] = [];
  for (const p of fire) {
    const spec = host.patterns[p];
    if (spec) out.push(newEmitter(p, spec, stagger));
  }
  return out;
}

/** The members of a wave (and its mirror), ready to fly; adds the formations to `formations`. */
export function spawnWave(
  host: SpawnHost,
  w: WaveSpec,
  waveIndex: number,
  formations: Formation[],
  terrain: Terrain,
  movers: readonly MoverState[],
  fromBoss = false,
  origin?: { x: number; y: number },
): Enemy[] {
  const out: Enemy[] = [];
  const copies = w.mirror ? [false, true] : [false];
  for (const mirrored of copies) {
    const slots = formationSlots(w.formation, w.count, w.spacing);
    const fIndex = formations.length;
    const f: Formation = {
      kind: w.formation,
      members: [],
      beaten: 0,
      gone: 0,
      bonus: false,
      fromBoss,
      wave: waveIndex,
    };
    formations.push(f);
    slots.forEach((s0, i) => {
      const s: Slot = mirrored ? { ...s0, flip: !s0.flip } : s0;
      const kind = i === 0 && w.leader ? w.leader : w.enemy;
      const spec = host.enemies[kind];
      if (!spec) return;
      const mover = w.ride ? (movers.find((m) => m.spec.id === w.ride) ?? null) : null;
      const anchor: "air" | "ground" | "ride" = mover
        ? "ride"
        : w.move.kind === "ground"
          ? "ground"
          : "air";
      const move: MoveSpec =
        origin && w.move.x === undefined ? { ...w.move, x: origin.x, y: origin.y } : w.move;
      const e: Enemy = {
        uid: host.nextUid(),
        kind,
        spec,
        hp: spec.hp,
        maxHp: spec.hp,
        anchor,
        x: w.from,
        y: -2,
        // ground: placed at its column in the row the view's top is at; riders: at their slot
        wx: terrain.wx(w.from + s.dx),
        wy: terrain.top + (w.move.y ?? 1) + s.dy,
        mover,
        move: anchor === "air" ? move : null,
        from: w.from,
        slot: anchor === "air" ? s : null,
        steer:
          anchor === "air" && (move.kind === "dive" || move.kind === "turn")
            ? newSteer(move, w.from + (mirrored ? 0 : 0))
            : null,
        t: 0,
        formation: fIndex,
        emitters: emittersFor(host, w.fire ?? spec.fire, i * 0.13),
        flash: 0,
        cracked: false,
        seen: false,
        gone: false,
        rot: 0,
        beat: w.beat,
        fork: w.fork,
        feather: false,
        wave: waveIndex,
        fromBoss,
      };
      if (anchor === "ride") {
        e.wx = s.dx;
        e.wy = s.dy;
      }
      if (e.steer && s.flip) e.steer.x = 24 - e.steer.x;
      f.members.push(e.uid);
      out.push(e);
    });
  }
  return out;
}

/** A ground part (a turret, a boat, a bell) placed in the world. */
export function spawnPart(
  host: SpawnHost,
  part: {
    enemy: string;
    x: number;
    y: number;
    fire?: readonly string[] | undefined;
    beat?: string | undefined;
    fork?: readonly [number, number] | undefined;
    feather?: boolean | undefined;
  },
): Enemy | null {
  const spec = host.enemies[part.enemy];
  if (!spec) return null;
  return {
    uid: host.nextUid(),
    kind: part.enemy,
    spec,
    hp: spec.hp,
    maxHp: spec.hp,
    anchor: "ground",
    x: 0,
    y: 0,
    wx: part.x,
    wy: part.y,
    mover: null,
    move: null,
    from: 0,
    slot: null,
    steer: null,
    t: 0,
    formation: -1,
    emitters: emittersFor(host, part.fire ?? spec.fire, 0),
    flash: 0,
    cracked: false,
    seen: false,
    gone: false,
    rot: 0,
    beat: part.beat,
    fork: part.fork,
    feather: part.feather === true,
    wave: -1,
    fromBoss: false,
  };
}

/** An enemy a mover carries. */
export function spawnRider(
  host: SpawnHost,
  mover: MoverState,
  enemy: string,
  dx: number,
  dy: number,
  fire?: readonly string[],
): Enemy | null {
  const e = spawnPart(host, { enemy, x: dx, y: dy, fire });
  if (!e) return null;
  return { ...e, anchor: "ride", mover };
}

const tmp = { x: 0, y: 0 };

/** Moves an enemy one step; works out its playfield position. */
export function moveEnemy(
  e: Enemy,
  dt: number,
  terrain: Terrain,
  craftX: number,
  craftY: number,
): void {
  e.t += dt;
  e.flash = Math.max(0, e.flash - dt);
  const px = e.x;
  const py = e.y;
  if (e.anchor === "ground") {
    e.x = terrain.fx(e.wx);
    e.y = terrain.fy(e.wy);
  } else if (e.anchor === "ride" && e.mover) {
    e.x = terrain.fx(e.mover.x + e.wx);
    e.y = terrain.fy(e.mover.y + e.wy);
  } else if (e.steer && e.move) {
    steer(e.move, e.steer, dt, craftX, craftY);
    e.x = e.steer.x;
    e.y = e.steer.y;
  } else if (e.move && e.slot) {
    const lt = e.t - e.slot.delay;
    if (lt < 0) {
      // not set off yet: wait above the top edge
      moveAt(e.move, e.from, 0, tmp);
      slotAt(e.slot, tmp.x, tmp.y, 0, tmp);
      e.x = tmp.x;
      e.y = Math.min(tmp.y, -2);
    } else {
      moveAt(e.move, e.from, lt, tmp);
      slotAt(e.slot, tmp.x, tmp.y, lt, tmp);
      e.x = tmp.x;
      e.y = tmp.y;
    }
  }
  if (e.spec.face && (e.x !== px || e.y !== py) && e.t > dt)
    e.rot = Math.atan2(e.y - py, e.x - px) - Math.PI / 2;
  const inside = e.x > -0.5 && e.x < 24.5 && e.y > -0.5 && e.y < 18.5;
  if (inside) e.seen = true;
  // gone once it has left, or has hung about off screen for too long
  const far = e.x < -5 || e.x > 29 || e.y < -7 || e.y > 21;
  if ((e.seen && far) || (e.anchor === "air" && e.t > 40) || (e.anchor !== "air" && e.y > 20))
    e.gone = true;
}
