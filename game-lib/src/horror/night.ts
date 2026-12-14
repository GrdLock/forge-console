/**
 * One night in motion: the keeper (tank movement, sneak and run, the torch, hiding), the
 * threats (one brain, traits from data), the director (the clock, tasks, flags, events, wake
 * rules, scares and checkpoints), lights and circuits, doors, puzzles, and the Last Hour at the
 * lodge. Fixed 1/60 s steps and the library's seeded random: a night replays exactly.
 *
 * It knows nothing of screens or the page; `runtime.ts` turns its state into scenes.
 */
import { clamp } from "../core/math.ts";
import { type Random, createRandom } from "../core/random.ts";
import type { ObjectState } from "../scene/protocol3d.ts";
import { type Building, type Place } from "./building.ts";
import {
  CELL,
  type Cond,
  type Effect,
  type InteractData,
  type NightData,
  type PuzzleData,
  type ThreatData,
  type ThreatsFile,
  type Tuning,
} from "./data.ts";
import {
  type DoorView,
  KEEPER,
  type Mover,
  blocksBody,
  cellOf,
  pathOn,
  sightClear,
  slide,
  slideSolids,
} from "./grid.ts";

export const DT = 1 / 60;
const DEG = Math.PI / 180;
const BODY = 0.32;
/** A threat's body against furniture: a little slimmer than the keeper, so it squeezes past. */
const THREAT_BODY = 0.25;
/** Half the keeper's view, and of the torch's beam (radians). */
const VIEW_HALF = 38 * DEG;
const BEAM_HALF = 22 * DEG;
const BEAM_RANGE = 14;
/** Seconds of quiet at the start of a night (and after a checkpoint) before anything can catch you. */
export const GRACE = 5;
/** Lodge views, left to right. */
export const LODGE_VIEWS = ["left", "desk", "right"] as const;
export type LodgeView = "left" | "desk" | "right" | "hatch" | "monitor";

export interface Intent {
  /** -1 back, 1 forward. */
  readonly move: number;
  /** -1 left, 1 right. */
  readonly turn: number;
  /** A step sideways: -1 left, 1 right. */
  readonly strafe?: number;
  readonly sneak: boolean;
  readonly run: boolean;
  /** Pressed this step. */
  readonly act: boolean;
  readonly torch: boolean;
  readonly back: boolean;
  /** Lodge and panel moves (pressed this step). */
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

export const NO_INTENT: Intent = {
  move: 0,
  turn: 0,
  sneak: false,
  run: false,
  act: false,
  torch: false,
  back: false,
  up: false,
  down: false,
  left: false,
  right: false,
};

export type ThreatMode =
  "asleep" | "patrol" | "hunt" | "chase" | "search" | "visit" | "leave" | "gone";

export interface Threat {
  readonly id: string;
  readonly data: ThreatData;
  readonly home: Place;
  readonly zones: readonly string[];
  readonly aggro: number;
  readonly wake: NightData["threats"][number]["wake"];
  awake: boolean;
  f: number;
  x: number;
  z: number;
  yaw: number;
  mode: ThreatMode;
  path: [number, number][];
  pathAt: number;
  goalX: number;
  goalZ: number;
  repath: number;
  pause: number;
  lastX: number;
  lastZ: number;
  lostFor: number;
  searchFor: number;
  pingIn: number;
  /** Seconds of the current override of a heavy door. */
  override: number;
  /** Seen by the keeper this step (lit, in view): a statue holds still. */
  seen: boolean;
  /** It saw the keeper slip into a hide spot. */
  sawHide: boolean;
  spotted: boolean;
  moving: number;
  anim: number;
  /** The Last Hour: which door it is at, and the seconds left of its wait. */
  door: "left" | "right" | "hatch" | null;
  waitLeft: number;
}

export interface Panel {
  readonly puzzle: PuzzleData;
  sel: number;
  values: number[];
  /** Seconds the "wrong" mark shows. */
  wrong: number;
}

export interface Reading {
  readonly key: string;
  readonly args: readonly number[];
}

export interface Sub {
  readonly key: string;
  until: number;
}

export interface Noise {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface Glimpse {
  readonly who: string;
  readonly x: number;
  readonly z: number;
  readonly f: number;
  until: number;
}

/** What a player could know right now: the pilot's only input (decision 9). */
export interface Cues {
  /** Threats in view and lit, with distance and bearing (radians, 0 ahead, positive right). */
  readonly seen: readonly { id: string; d: number; bearing: number; statue: boolean }[];
  /** Threats heard (their loop within earshot): distance and bearing, roughly. */
  readonly heard: readonly { id: string; d: number; bearing: number }[];
  /** Lodge door lamps that are lit. */
  readonly lamps: readonly ("left" | "right" | "hatch")[];
  readonly power: number;
  readonly battery: number;
}

export interface Checkpoint {
  readonly flags: string[];
  readonly items: [string, number][];
  readonly used: string[];
  readonly solved: string[];
  readonly fired: string[];
  readonly clock: number;
  readonly battery: number;
  readonly torch: boolean;
  readonly at: Place;
  readonly yaw: number;
  readonly doors: { open: number; locked: boolean }[];
  readonly circuits: string[];
  readonly awake: string[];
  readonly lastHour: boolean;
}

export interface NightOptions {
  readonly building: Building;
  readonly night: NightData;
  readonly threats: ThreatsFile;
  readonly tuning: Tuning;
  readonly seed: number;
  /** The seed the puzzles' answers come from (kept for the whole game). */
  readonly puzzleSeed: number;
  /** Helper mode: slower threats, longer waits, hints at once, more power. */
  readonly helper: boolean;
  readonly gentle: boolean;
  /** The bot's assist: nothing can catch you. */
  readonly invulnerable: boolean;
  readonly checkpoint?: Checkpoint | null;
}

export interface LastHour {
  t: number;
  view: LodgeView;
  shut: { left: boolean; right: boolean; hatch: boolean };
  power: number;
  /** Visits not yet started, in time order. */
  queue: NightData extends { lastHour: infer L }
    ? L extends { plan: infer P }
      ? P
      : never
    : never;
  cam: number;
  dead: boolean;
  bangs: number;
}

/** Answers for a game's puzzles, from its puzzle seed: the same seed, the same answers. */
export function puzzleAnswer(p: PuzzleData, seed: number): number[] {
  let h = seed >>> 0;
  for (const ch of p.id) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  const rng = createRandom(h);
  const out: number[] = [];
  if (p.kind === "keypad") for (let i = 0; i < p.length; i++) out.push(rng.int(0, 9));
  else if (p.kind === "diagram") {
    for (let i = 0; i < p.length; i++) out.push(rng.int(0, 1));
    // never all down (that is how the board starts)
    if (!out.some((v) => v !== 0)) out[rng.int(0, p.length - 1)] = 1;
  } else {
    const order = [...Array(p.length).keys()];
    for (let i = order.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    out.push(...order);
  }
  return out;
}

export class NightSim implements DoorView {
  readonly b: Building;
  readonly night: NightData;
  readonly tuning: Tuning;
  readonly opts: NightOptions;
  private rng: Random;
  t = 0;
  /** Hours since midnight. */
  clock = 0;
  phase: "rounds" | "lasthour" | "dawn" | "caught" = "rounds";
  caughtBy: string | null = null;
  /** Seconds since the catch (the scare plays, then the screen). */
  caughtFor = 0;
  // the keeper
  f = 0;
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  speed = 0;
  /** Sideways speed (a step left or right, L and R). */
  side = 0;
  stamina = 1;
  bob = 0;
  hidden: string | null = null;
  torchOn = false;
  battery = 1;
  /** Seated at the lodge monitor in the rounds. */
  monitor = false;
  monitorCam = 0;
  readonly flags = new Set<string>();
  readonly items = new Map<string, number>();
  readonly used = new Set<string>();
  readonly solved = new Set<string>();
  readonly fired = new Set<string>();
  readonly doorOpen: number[];
  readonly doorTarget: number[];
  readonly doorLocked: boolean[];
  readonly circuitsOff = new Set<string>();
  blackout = 0;
  flickerFor = 0;
  readonly threats: Threat[] = [];
  readonly answers = new Map<string, number[]>();
  panel: Panel | null = null;
  reading: Reading | null = null;
  readonly subs: Sub[] = [];
  /** One-shot sounds this step (by name), and the noises made. */
  sounds: string[] = [];
  noises: Noise[] = [];
  glimpse: Glimpse | null = null;
  scareLevel = 0;
  lastScare = -999;
  scareCount = 0;
  lastHour: LastHour | null = null;
  /** Seconds the current task has gone without progress (the hint shows after 60). */
  stuck = 0;
  /** Counters for the depth report and the dawn screen. */
  readonly stats = {
    catches: 0,
    repelled: 0,
    hides: 0,
    bangs: 0,
    torchSecs: 0,
    chases: 0,
    notes: 0,
    seenSecs: 0,
  };
  private zonesVisited = new Set<string>();
  /** Rooms walked into, in order (the map lights them; the HUD names a room on the way in). */
  get visited(): ReadonlySet<string> {
    return this.zonesVisited;
  }
  /** The room the keeper is in now, and for how long (seconds), for the name shown on entry. */
  roomNow: string | null = null;
  roomFor = 0;
  /** How long a turn has been held: a pad turn starts gentle and builds up. */
  private turnHeld = 0;
  private lastHourStart: Checkpoint | null = null;
  checkpoint: Checkpoint | null = null;

  constructor(opts: NightOptions) {
    this.opts = opts;
    this.b = opts.building;
    this.night = opts.night;
    this.tuning = opts.tuning;
    this.rng = createRandom(opts.seed);
    this.doorOpen = this.b.doors.map((d): number => {
      if (d.open || d.kind === "shutter") return 1;
      return d.kind === "plain" && !d.locked && !this.namedShut(d.id) ? 1 : 0;
    });
    this.doorTarget = [...this.doorOpen];
    this.doorLocked = this.b.doors.map((d) => d.locked);
    for (const p of this.night.puzzles) this.answers.set(p.id, puzzleAnswer(p, opts.puzzleSeed));
    for (const t of this.night.threats) {
      const data = opts.threats[t.id];
      const home = this.b.points[t.at];
      if (!data || !home) continue;
      this.threats.push({
        id: t.id,
        data,
        home,
        zones: t.zones ?? [],
        aggro: t.aggro ?? 0,
        wake: t.wake,
        awake: false,
        f: home.f,
        x: home.x,
        z: home.z,
        yaw: 0,
        mode: "asleep",
        path: [],
        pathAt: 0,
        goalX: home.x,
        goalZ: home.z,
        repath: 0,
        pause: 0,
        lastX: home.x,
        lastZ: home.z,
        lostFor: 0,
        searchFor: 0,
        pingIn: data.traits.ping ?? 0,
        override: 0,
        seen: false,
        sawHide: false,
        spotted: false,
        moving: 0,
        anim: 0,
        door: null,
        waitLeft: 0,
      });
    }
    const start = this.b.points[this.night.start.at] ?? { f: 0, x: 2, z: 2 };
    this.f = start.f;
    this.x = start.x;
    this.z = start.z;
    this.yaw = this.night.start.facing * DEG;
    this.battery = this.night.start.battery;
    this.torchOn = this.night.start.torch;
    for (const i of this.night.start.items) this.give(i);
    for (const fl of this.night.start.flags) this.flags.add(fl);
    if (opts.checkpoint) this.restore(opts.checkpoint);
    this.checkpoint = this.snapshot();
  }

  private namedShut(id: string): boolean {
    return this.b.data.doors.some((d) => d.id === id && d.open === false);
  }

  // ---- doors (DoorView) ----

  open(index: number): number {
    return this.doorOpen[index] ?? 1;
  }

  // ---- conditions and effects ----

  has(item: string): boolean {
    return (this.items.get(item) ?? 0) > 0;
  }

  private give(item: string): void {
    this.items.set(item, (this.items.get(item) ?? 0) + 1);
  }

  taskDone(id: string): boolean {
    const task = this.night.tasks.find((t) => t.id === id);
    return task ? this.cond(task.done ?? { flag: task.id }) : this.flags.has(id);
  }

  cond(c: Cond | undefined): boolean {
    if (!c) return true;
    if ("flag" in c) return this.flags.has(c.flag);
    if ("has" in c) return this.has(c.has);
    if ("done" in c) return this.taskDone(c.done);
    if ("hour" in c) return this.clock >= c.hour;
    if ("all" in c) return c.all.every((x) => this.cond(x));
    if ("any" in c) return c.any.some((x) => this.cond(x));
    return !this.cond(c.not);
  }

  /** The task to do now (the first not done), or null when the work order is finished. */
  currentTask(): NightData["tasks"][number] | null {
    return this.night.tasks.find((t) => !this.taskDone(t.id)) ?? null;
  }

  sub(key: string, secs = 4): void {
    const until = this.t + secs;
    const old = this.subs.find((s) => s.key === key);
    if (old) old.until = until;
    else this.subs.push({ key, until });
  }

  apply(effects: readonly Effect[]): void {
    for (const e of effects) this.applyOne(e);
  }

  private applyOne(e: Effect): void {
    if ("flag" in e) {
      if (!this.flags.has(e.flag)) {
        this.flags.add(e.flag);
        this.stuck = 0;
        this.fire((on) => "flag" in on && on.flag === e.flag, `flag:${e.flag}`);
      }
    } else if ("clear" in e) this.flags.delete(e.clear);
    else if ("give" in e) this.give(e.give);
    else if ("take" in e) this.items.set(e.take, Math.max(0, (this.items.get(e.take) ?? 0) - 1));
    else if ("sub" in e) this.sub(e.sub, e.secs ?? 4);
    else if ("read" in e) this.reading = { key: e.read, args: [] };
    else if ("blackout" in e) {
      this.blackout = Math.max(this.blackout, e.blackout);
      this.sounds.push("power-down");
    } else if ("flicker" in e) this.flickerFor = Math.max(this.flickerFor, e.flicker);
    else if ("light" in e) {
      if (e.light[1]) this.circuitsOff.delete(e.light[0]);
      else this.circuitsOff.add(e.light[0]);
      this.sounds.push("breaker");
    } else if ("door" in e) {
      const i = this.b.door(e.door[0]);
      if (i < 0) return;
      const act = e.door[1];
      if (act === "open") this.doorTarget[i] = 1;
      else if (act === "shut") this.doorTarget[i] = 0;
      else this.doorLocked[i] = act === "lock";
    } else if ("wake" in e) {
      const th = this.threats.find((t) => t.id === e.wake);
      if (th) this.wakeUp(th);
    } else if ("sleep" in e) {
      const th = this.threats.find((t) => t.id === e.sleep);
      if (th) {
        th.awake = false;
        th.mode = "asleep";
      }
    } else if ("sound" in e) this.sounds.push(e.sound);
    else if ("noise" in e) {
      const p = this.b.points[e.noise[0]];
      if (p) this.noises.push({ x: p.x, z: p.z, r: e.noise[1] });
    } else if ("scare" in e) this.scare(e.scare);
    else if ("checkpoint" in e) this.checkpoint = this.snapshot();
    else if ("battery" in e) this.battery = clamp(this.battery + e.battery, 0, 1);
    else if ("power" in e) {
      if (this.lastHour) this.lastHour.power = clamp(this.lastHour.power + e.power, 0, 1);
    } else if ("hide" in e) {
      // handled by the interact that carries it
    } else if ("monitor" in e) {
      this.monitor = true;
      this.sounds.push("cam-switch");
    }
  }

  private fire(match: (on: NightData["events"][number]["on"]) => boolean, key: string): void {
    this.night.events.forEach((ev, i) => {
      const k = `${i}`;
      if (this.fired.has(k) || !match(ev.on)) return;
      this.fired.add(k);
      this.apply(ev.do);
    });
    void key;
  }

  private scare(id: string): void {
    const s = this.night.scares.find((x) => x.id === id);
    if (!s) return;
    // spaced: at most 4 a night, never two within 45 s
    if (this.scareCount >= 4 || this.t - this.lastScare < 45) return;
    this.scareCount++;
    this.lastScare = this.t;
    const at = s.at ? this.b.points[s.at] : null;
    if (s.kind === "sting") this.sounds.push(s.sound ?? "sting-1");
    else if (s.kind === "flicker") this.flickerFor = Math.max(this.flickerFor, 2.5);
    else if (s.kind === "bang") this.sounds.push(s.sound ?? "bang");
    else if (s.kind === "glimpse" && at && s.who) {
      this.glimpse = { who: s.who, x: at.x, z: at.z, f: at.f, until: this.t + 2.5 };
      if (s.sound) this.sounds.push(s.sound);
    }
    this.scareLevel = Math.max(this.scareLevel, s.kind === "glimpse" || s.kind === "bang" ? 2 : 1);
  }

  private wakeUp(th: Threat): void {
    if (th.awake) return;
    th.awake = true;
    th.mode = "patrol";
    th.pause = 1.5;
  }

  // ---- checkpoints ----

  snapshot(): Checkpoint {
    return {
      flags: [...this.flags],
      items: [...this.items],
      used: [...this.used],
      solved: [...this.solved],
      fired: [...this.fired],
      clock: this.clock,
      battery: Math.max(this.battery, 0.35),
      torch: this.torchOn,
      at: { f: this.f, x: this.x, z: this.z },
      yaw: this.yaw,
      doors: this.doorTarget.map((o, i) => ({ open: o, locked: this.doorLocked[i]! })),
      circuits: [...this.circuitsOff],
      awake: this.threats.filter((t) => t.awake).map((t) => t.id),
      lastHour: this.phase === "lasthour",
    };
  }

  private restore(c: Checkpoint): void {
    this.flags.clear();
    for (const f of c.flags) this.flags.add(f);
    this.items.clear();
    for (const [k, v] of c.items) this.items.set(k, v);
    for (const u of c.used) this.used.add(u);
    for (const s of c.solved) this.solved.add(s);
    for (const s of c.fired) this.fired.add(s);
    this.clock = c.clock;
    this.battery = c.battery;
    this.torchOn = c.torch;
    this.f = c.at.f;
    this.x = c.at.x;
    this.z = c.at.z;
    this.yaw = c.yaw;
    c.doors.forEach((d, i) => {
      if (i >= this.doorOpen.length) return;
      this.doorOpen[i] = d.open;
      this.doorTarget[i] = d.open;
      this.doorLocked[i] = d.locked;
    });
    for (const k of c.circuits) this.circuitsOff.add(k);
    for (const th of this.threats) if (c.awake.includes(th.id)) this.wakeUp(th);
    // nothing is waiting for you round the corner after a retry: awake threats start at home
    this.t = 0;
    if (c.lastHour) this.startLastHour();
  }

  // ---- lights ----

  /** Whether a fixture is lit now (its circuit on, no blackout, the power not dead). */
  lit(i: number): boolean {
    const fx = this.b.fixtures[i]!;
    if (this.circuitsOff.has(fx.circuit)) return false;
    if (this.blackout > 0 && fx.kind !== "exit-sign") return false;
    if (this.lastHour?.dead && fx.kind !== "exit-sign") return false;
    return true;
  }

  /** Whether a place on the keeper's floor stands in a lamp's light (with a clear line to it). */
  inLight(f: number, x: number, z: number): boolean {
    for (const fx of this.b.fixtures) {
      if (fx.f !== f || fx.kind === "exit-sign") continue;
      const d = Math.hypot(fx.x - x, fx.z - z);
      if (d > fx.range * 0.55) continue;
      if (!this.lit(fx.index)) continue;
      if (sightClear(this.b, this, f, fx.x, fx.z, x, z)) return true;
    }
    return false;
  }

  // ---- what the keeper sees ----

  private bearing(x: number, z: number): number {
    const a = Math.atan2(x - this.x, z - this.z) - this.yaw;
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  /** Is this threat in view and lit (by the torch or a lamp)? A statue holds still while it is. */
  sees(th: { f: number; x: number; z: number }): boolean {
    if (th.f !== this.f || this.hidden) return false;
    const d = Math.hypot(th.x - this.x, th.z - this.z);
    if (d > 26) return false;
    const a = Math.abs(this.bearing(th.x, th.z));
    if (a > VIEW_HALF + Math.min(0.6, 0.5 / Math.max(0.5, d))) return false;
    if (!sightClear(this.b, this, this.f, this.x, this.z, th.x, th.z)) return false;
    if (this.torchLit() && a < BEAM_HALF && d < BEAM_RANGE) return true;
    if (d < 1.4) return true;
    return this.inLight(th.f, th.x, th.z);
  }

  torchLit(): boolean {
    return this.torchOn && this.battery > 0 && !this.hidden;
  }

  /** The cues a player could have (decision 9): what is lit in view, what is heard, the lamps. */
  cues(): Cues {
    const seen: { id: string; d: number; bearing: number; statue: boolean }[] = [];
    const heard: { id: string; d: number; bearing: number }[] = [];
    for (const th of this.threats) {
      if (!th.awake || th.mode === "gone") continue;
      const d = Math.hypot(th.x - this.x, th.z - this.z);
      if (this.sees(th))
        seen.push({
          id: th.id,
          d,
          bearing: this.bearing(th.x, th.z),
          statue: th.data.traits.statue === true,
        });
      else if (th.f === this.f && d < 12 && (th.moving > 0.05 || th.data.loop)) {
        // heard roughly: the bearing to a quarter turn
        const b = Math.round(this.bearing(th.x, th.z) / (Math.PI / 4)) * (Math.PI / 4);
        heard.push({ id: th.id, d: Math.round(d / 2) * 2, bearing: b });
      }
    }
    const lamps: ("left" | "right" | "hatch")[] = [];
    for (const th of this.threats)
      if (th.door && th.mode === "visit" && th.moving < 0.05) lamps.push(th.door);
    return { seen, heard, lamps, power: this.lastHour?.power ?? 1, battery: this.battery };
  }

  // ---- the step ----

  /** Whether the world waits (a note, a puzzle panel, or after a catch). */
  get paused(): boolean {
    return this.reading !== null || this.panel !== null;
  }

  step(intent: Intent): void {
    this.sounds = [];
    this.noises = [];
    this.scareLevel = Math.max(0, this.scareLevel - DT * 1.5);
    if (this.phase === "dawn") return;
    if (this.phase === "caught") {
      this.caughtFor += DT;
      return;
    }
    if (this.reading) {
      if (intent.act || intent.back) this.reading = null;
      return;
    }
    if (this.panel) {
      this.stepPanel(intent);
      return;
    }
    if (this.t === 0) this.fire((on) => "start" in on, "start");
    this.t += DT;
    this.subs.splice(0, this.subs.length, ...this.subs.filter((s) => s.until > this.t));
    this.blackout = Math.max(0, this.blackout - DT);
    this.flickerFor = Math.max(0, this.flickerFor - DT);
    if (this.glimpse && (this.t > this.glimpse.until || this.sees(this.glimpse)))
      this.glimpse = null;
    this.stepDoors();
    if (this.phase === "lasthour") this.stepLastHour(intent);
    else this.stepRounds(intent);
    for (const th of this.threats) this.stepThreat(th);
    this.checkCatch();
  }

  private stepRounds(intent: Intent): void {
    const before = Math.floor(this.clock);
    this.clock = Math.min(6, this.clock + DT / this.night.hourSeconds);
    const hour = Math.floor(this.clock);
    if (hour > before) {
      this.fire((on) => "hour" in on && on.hour <= hour, `hour:${hour}`);
      this.sounds.push("clock-chime");
      if (hour >= this.night.rounds) this.sub(this.currentTask() ? "ui.late" : "ui.go-lodge", 6);
    }
    for (const th of this.threats) {
      if (th.awake) continue;
      const w = th.wake;
      if (
        ("start" in w && this.t > 0) ||
        ("flag" in w && this.flags.has(w.flag)) ||
        ("hour" in w && this.clock >= w.hour)
      )
        this.wakeUp(th);
    }
    this.stuck += DT;
    if (this.monitor) {
      this.stepMonitor(intent);
      return;
    }
    if (this.hidden) {
      if (intent.act || intent.back) {
        this.hidden = null;
        this.sounds.push("cupboard");
      }
      return;
    }
    this.stepKeeper(intent);
    if (intent.torch && (this.torchOn || this.has("torch"))) {
      this.torchOn = !this.torchOn;
      this.sounds.push("torch");
    } else if (intent.torch) this.sub("ui.no-torch", 2.5);
    if (intent.act) this.useFocus();
    const zone = this.b.zoneAt(this.f, cellOf(this.x), cellOf(this.z));
    if (zone && zone.id !== this.roomNow) {
      this.roomNow = zone.id;
      this.roomFor = 0;
    } else this.roomFor += DT;
    if (zone && !this.zonesVisited.has(zone.id)) {
      this.zonesVisited.add(zone.id);
      this.fire((on) => "zone" in on && on.zone === zone.id, `zone:${zone.id}`);
    }
  }

  private stepMonitor(intent: Intent): void {
    const n = this.b.cameras.length;
    if (intent.back || intent.act) {
      this.monitor = false;
      this.sounds.push("cam-switch");
      return;
    }
    if (n && (intent.left || intent.right)) {
      this.monitorCam = (this.monitorCam + (intent.right ? 1 : n - 1)) % n;
      this.sounds.push("cam-switch");
    }
  }

  private stepKeeper(intent: Intent): void {
    const tu = this.tuning;
    const running = intent.run && intent.move > 0 && this.stamina > 0.05;
    const sneaking = intent.sneak && !running;
    const top = running ? tu.run : sneaking ? tu.sneak : tu.walk;
    const want = intent.move * (intent.move < 0 ? Math.min(top, tu.walk * 0.75) : top);
    this.speed += clamp(want - this.speed, -DT * 14, DT * 10);
    const strafe = intent.strafe ?? 0;
    this.side += clamp(strafe * Math.min(top, tu.walk * 0.85) - this.side, -DT * 14, DT * 10);
    this.stamina = clamp(
      this.stamina + (running ? -DT / tu.stamina : DT / (tu.stamina * 2.2)),
      0,
      1,
    );
    // a pad turn starts gentle (for aiming) and builds to full speed in a third of a second
    this.turnHeld = intent.turn ? Math.min(1, this.turnHeld + DT * 3) : 0;
    const ramp = 0.45 + 0.55 * this.turnHeld;
    this.yaw += intent.turn * tu.turn * ramp * DEG * DT * (running ? 0.85 : 1);
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    this.pitch += (0 - this.pitch) * DT * 3;
    const pace = Math.hypot(this.speed, this.side);
    if (pace > 0.01) {
      // forward along the yaw, sideways along its right (x = cos, z = -sin)
      const dx = (Math.sin(this.yaw) * this.speed + Math.cos(this.yaw) * this.side) * DT;
      const dz = (Math.cos(this.yaw) * this.speed - Math.sin(this.yaw) * this.side) * DT;
      [this.x, this.z] = slide(this.b, this, this.f, this.x, this.z, dx, dz, BODY, KEEPER);
      this.bob += pace * DT * 2.1;
      // noise
      const cell = this.b.cell(this.f, cellOf(this.x), cellOf(this.z));
      const base = running ? tu.noise.run : sneaking ? tu.noise.sneak : tu.noise.walk;
      const r = cell === "~" ? Math.max(base, tu.noise.water) : base;
      if (Math.floor(this.bob) !== Math.floor(this.bob - pace * DT * 2.1)) {
        this.noises.push({ x: this.x, z: this.z, r });
        this.sounds.push(cell === "~" ? "step-water" : running ? "step-run" : "step");
      }
    }
    // stairs carry you to the floor they lead to
    for (const s of this.b.stairs) {
      for (const [from, to] of [
        [s.a, s.b],
        [s.b, s.a],
      ] as const) {
        if (
          from.f === this.f &&
          Math.hypot(from.x - this.x, from.z - this.z) < 0.6 &&
          Math.abs(this.speed) > 0.2
        ) {
          this.f = to.f;
          // out the other end, a step clear: on the way you were going, or else the open side
          const ways = [
            this.yaw,
            ...[0, Math.PI / 2, Math.PI, -Math.PI / 2].sort(
              (p, q) =>
                Math.abs(Math.atan2(Math.sin(p - this.yaw), Math.cos(p - this.yaw))) -
                Math.abs(Math.atan2(Math.sin(q - this.yaw), Math.cos(q - this.yaw))),
            ),
          ];
          const open = (a: number) =>
            !blocksBody(
              this.b,
              this,
              to.f,
              cellOf(to.x + Math.sin(a) * 1.1),
              cellOf(to.z + Math.cos(a) * 1.1),
              KEEPER,
            );
          const way = ways.find(open) ?? this.yaw;
          this.yaw = way;
          this.x = to.x + Math.sin(way) * 1.1;
          this.z = to.z + Math.cos(way) * 1.1;
          this.sounds.push("stairs");
          return;
        }
      }
    }
    if (this.torchLit()) {
      this.battery = Math.max(0, this.battery - DT / tu.battery);
      this.stats.torchSecs += DT;
      if (this.battery === 0) this.sounds.push("torch");
    }
  }

  // ---- what the keeper can use ----

  /** The thing in front of the keeper that A would use: an interactable or a door. */
  focus(): { kind: "interact"; it: InteractData } | { kind: "door"; index: number } | null {
    if (this.hidden || this.phase !== "rounds" || this.monitor) return null;
    let best: { kind: "interact"; it: InteractData } | { kind: "door"; index: number } | null =
      null;
    let bestScore = Infinity;
    for (const it of this.night.interact) {
      if ((it.once !== false && this.used.has(it.id)) || !this.cond(it.if)) continue;
      const p = { f: it.at[2] ?? 0, x: (it.at[0] + 0.5) * CELL, z: (it.at[1] + 0.5) * CELL };
      if (p.f !== this.f) continue;
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d > 2.1) continue;
      const a = Math.abs(this.bearing(p.x, p.z));
      if (a > 0.9 && d > 0.8) continue;
      const score = d + a * 1.5;
      if (score < bestScore) {
        bestScore = score;
        best = { kind: "interact", it };
      }
    }
    for (const door of this.b.doors) {
      if (door.floor !== this.f || door.kind === "shutter") continue;
      const dx = (door.x + 0.5) * CELL;
      const dz = (door.y + 0.5) * CELL;
      const d = Math.hypot(dx - this.x, dz - this.z);
      if (d > 2.2) continue;
      const a = Math.abs(this.bearing(dx, dz));
      if (a > 0.8) continue;
      const score = d + a * 1.5 + 0.6;
      if (score < bestScore) {
        bestScore = score;
        best = { kind: "door", index: door.index };
      }
    }
    return best;
  }

  /** Where an interactable is, in world metres. */
  placeOf(it: InteractData): Place {
    return { f: it.at[2] ?? 0, x: (it.at[0] + 0.5) * CELL, z: (it.at[1] + 0.5) * CELL };
  }

  private useFocus(): void {
    const fo = this.focus();
    if (!fo) return;
    if (fo.kind === "door") {
      const d = this.b.doors[fo.index]!;
      if (this.doorLocked[fo.index]) {
        this.sub("ui.locked", 2.5);
        this.sounds.push("locked");
        return;
      }
      if (d.key && !this.has(d.key) && this.doorTarget[fo.index]! < 0.5) {
        this.sub("ui.needs-key", 2.5);
        this.sounds.push("locked");
        return;
      }
      const opening = this.doorTarget[fo.index]! < 0.5;
      // a door can't shut on a threat standing in it
      if (
        !opening &&
        this.threats.some(
          (t) => t.awake && t.f === d.floor && cellOf(t.x) === d.x && cellOf(t.z) === d.y,
        )
      )
        return;
      if (!opening) this.clearDoorway(fo.index);
      this.doorTarget[fo.index] = opening ? 1 : 0;
      this.sounds.push(opening ? "door-open" : "door-shut");
      this.noises.push({ x: (d.x + 0.5) * CELL, z: (d.y + 0.5) * CELL, r: this.tuning.noise.door });
      return;
    }
    const it = fo.it;
    if (it.kind === "desk") {
      if (this.currentTask()) {
        this.sub("ui.finish-first", 3);
        return;
      }
      this.startLastHour();
      return;
    }
    if (it.kind === "hide") {
      this.hidden = it.id;
      this.stats.hides++;
      this.sounds.push("cupboard");
      // a threat that saw you go in knows where you are
      for (const th of this.threats)
        if (th.awake && th.mode === "chase" && this.threatSees(th)) th.sawHide = true;
      return;
    }
    if (it.puzzle) {
      if (this.solved.has(it.puzzle)) return;
      const p = this.night.puzzles.find((x) => x.id === it.puzzle);
      if (p) {
        this.panel = {
          puzzle: p,
          sel: 0,
          values: new Array<number>(p.kind === "sequence" ? 0 : p.length).fill(0),
          wrong: 0,
        };
        this.sounds.push("panel");
      }
      return;
    }
    if (it.once !== false) this.used.add(it.id);
    if (it.kind === "note" || it.kind === "card" || it.kind === "recording") this.stats.notes++;
    if (it.kind === "pickup") this.sounds.push("take");
    this.apply(it.do);
    if (it.clue && this.reading) {
      // a sequence's parts are numbered from 1 on the panel, so its clue counts from 1 too
      const seq = this.night.puzzles.find((p) => p.id === it.clue)?.kind === "sequence";
      const ans = this.answers.get(it.clue) ?? [];
      this.reading = { key: this.reading.key, args: seq ? ans.map((v) => v + 1) : ans };
    }
  }

  private stepPanel(intent: Intent): void {
    const pn = this.panel!;
    const p = pn.puzzle;
    pn.wrong = Math.max(0, pn.wrong - DT);
    if (intent.back) {
      this.panel = null;
      return;
    }
    const answer = this.answers.get(p.id) ?? [];
    if (p.kind === "sequence") {
      const parts = p.parts?.length ?? p.length;
      if (intent.left) pn.sel = (pn.sel + parts - 1) % parts;
      if (intent.right) pn.sel = (pn.sel + 1) % parts;
      if (intent.act && !pn.values.includes(pn.sel)) {
        pn.values.push(pn.sel);
        this.sounds.push("click");
        const k = pn.values.length - 1;
        if (pn.values[k] !== answer[k]) {
          pn.values = [];
          pn.wrong = 1;
          this.sounds.push("wrong");
        } else if (pn.values.length === answer.length) this.solve(p);
      }
      return;
    }
    if (intent.left) pn.sel = (pn.sel + p.length - 1) % p.length;
    if (intent.right) pn.sel = (pn.sel + 1) % p.length;
    const max = p.kind === "keypad" ? 10 : 2;
    if (intent.up || intent.down) {
      pn.values[pn.sel] = (pn.values[pn.sel]! + (intent.up ? 1 : max - 1)) % max;
      this.sounds.push("click");
    }
    if (intent.act) {
      if (pn.values.every((v, i) => v === answer[i])) this.solve(p);
      else {
        pn.wrong = 1;
        this.sounds.push("wrong");
      }
    }
  }

  private solve(p: PuzzleData): void {
    this.solved.add(p.id);
    this.panel = null;
    this.sounds.push("solved");
    this.apply(p.do);
  }

  // ---- the Last Hour ----

  startLastHour(): void {
    const lh = this.night.lastHour;
    const lodge = this.b.lodge;
    if (!lh || !lodge) {
      this.phase = "dawn";
      return;
    }
    this.phase = "lasthour";
    this.clock = 5;
    this.monitor = false;
    this.hidden = null;
    this.f = lodge.seat.f;
    this.x = lodge.seat.x;
    this.z = lodge.seat.z;
    this.yaw = lodge.facing;
    this.torchOn = false;
    for (const th of this.threats) {
      th.awake = false;
      th.mode = "gone";
      th.door = null;
    }
    const helper = this.opts.helper;
    this.lastHour = {
      t: 0,
      view: "desk",
      shut: { left: false, right: false, hatch: false },
      power: Math.min(1, lh.power + (helper ? 0.15 : 0)),
      queue: [...lh.plan].sort((a, b) => a.t - b.t) as LastHour["queue"],
      cam: 0,
      dead: false,
      bangs: 0,
    };
    for (const i of [lodge.left, lodge.right, lodge.hatch ?? -1]) {
      if (i >= 0) {
        this.doorTarget[i] = 1;
        this.doorOpen[i] = 1;
      }
    }
    this.sounds.push("clock-chime");
    this.checkpoint = this.snapshot();
    this.lastHourStart = this.checkpoint;
  }

  private doorOf(side: "left" | "right" | "hatch"): number {
    const l = this.b.lodge!;
    return side === "left" ? l.left : side === "right" ? l.right : (l.hatch ?? -1);
  }

  private waitPlace(side: "left" | "right" | "hatch"): Place {
    const l = this.b.lodge!;
    return side === "left"
      ? l.leftWait
      : side === "right"
        ? l.rightWait
        : (l.hatchWait ?? l.leftWait);
  }

  private stepLastHour(intent: Intent): void {
    const lh = this.lastHour!;
    const lodge = this.b.lodge!;
    const spec = this.night.lastHour!;
    lh.t += DT;
    this.clock = 5 + lh.t / spec.seconds;
    if (lh.t >= spec.seconds) {
      this.phase = "dawn";
      this.sounds.push("dawn-chime");
      return;
    }
    // looking about the lodge
    const views: LodgeView[] = ["left", "desk", "right"];
    if (lh.view === "monitor") {
      const n = this.b.cameras.length;
      if (intent.down || intent.back) lh.view = "desk";
      else if (n && (intent.left || intent.right)) {
        lh.cam = (lh.cam + (intent.right ? 1 : n - 1)) % n;
        this.sounds.push("cam-switch");
      }
    } else if (lh.view === "hatch") {
      if (intent.up || intent.back) lh.view = "desk";
      else if (intent.act) this.toggleShutter("hatch");
    } else {
      const at = views.indexOf(lh.view);
      if (intent.left && at > 0) lh.view = views[at - 1]!;
      else if (intent.right && at < 2) lh.view = views[at + 1]!;
      else if (intent.up && lh.view === "desk" && !lh.dead) {
        lh.view = "monitor";
        this.sounds.push("cam-switch");
      } else if (intent.down && lh.view === "desk" && lodge.hatch !== null) lh.view = "hatch";
      else if (intent.act && (lh.view === "left" || lh.view === "right"))
        this.toggleShutter(lh.view);
    }
    const target =
      lodge.facing + (lh.view === "left" ? -75 * DEG : lh.view === "right" ? 75 * DEG : 0);
    let dy = target - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, DT * 10);
    const pt = lh.view === "hatch" ? -48 * DEG : lh.view === "monitor" ? -12 * DEG : 0;
    this.pitch += (pt - this.pitch) * Math.min(1, DT * 10);
    // power
    if (!lh.dead) {
      const d = this.tuning.drain;
      let use = d.base;
      if (lh.shut.left) use += d.shutter;
      if (lh.shut.right) use += d.shutter;
      if (lh.shut.hatch) use += d.hatch;
      if (lh.view === "monitor") use += d.monitor;
      lh.power = Math.max(0, lh.power - use * DT * (this.opts.helper ? 0.75 : 1));
      if (lh.power === 0) {
        lh.dead = true;
        lh.view = lh.view === "monitor" ? "desk" : lh.view;
        lh.shut = { left: false, right: false, hatch: false };
        for (const side of ["left", "right", "hatch"] as const) {
          const i = this.doorOf(side);
          if (i >= 0) this.doorTarget[i] = 1;
        }
        this.sounds.push("power-down");
      }
    }
    // visits begin
    while (lh.queue.length && lh.queue[0]!.t <= lh.t) {
      const v = lh.queue.shift()!;
      const th = this.threats.find((t) => t.id === v.who);
      if (!th) continue;
      const wait = this.waitPlace(v.door);
      // it comes from four metres further out, along the line from the seat through the door
      const ox = wait.x - lodge.seat.x;
      const oz = wait.z - lodge.seat.z;
      const ol = Math.hypot(ox, oz) || 1;
      th.awake = true;
      th.mode = "visit";
      th.door = v.door;
      th.f = wait.f;
      th.x = wait.x + (ox / ol) * 4;
      th.z = wait.z + (oz / ol) * 4;
      th.goalX = wait.x;
      th.goalZ = wait.z;
      th.yaw = Math.atan2(-ox, -oz);
      th.waitLeft =
        (v.wait ?? spec.wait) * (this.opts.helper ? 1.4 : 1) * (this.opts.gentle ? 1.15 : 1);
    }
  }

  /**
   * A door shutting on the keeper steps them back out of its doorway, to the side they are on:
   * a shut door is solid, and a body left inside it could never move again.
   */
  private clearDoorway(i: number): void {
    const d = this.b.doors[i]!;
    if (d.floor !== this.f) return;
    const x0 = d.x * CELL;
    const z0 = d.y * CELL;
    const nx = Math.max(x0, Math.min(this.x, x0 + CELL));
    const nz = Math.max(z0, Math.min(this.z, z0 + CELL));
    if ((this.x - nx) ** 2 + (this.z - nz) ** 2 >= BODY * BODY) return;
    const out = BODY + 0.02;
    // the passage runs across the door's axis: an "x" door (walls left and right) is crossed along z
    if (d.axis === "x") this.z = this.z < z0 + CELL / 2 ? z0 - out : z0 + CELL + out;
    else this.x = this.x < x0 + CELL / 2 ? x0 - out : x0 + CELL + out;
  }

  private toggleShutter(side: "left" | "right" | "hatch"): void {
    const lh = this.lastHour!;
    if (lh.dead) return;
    const i = this.doorOf(side);
    if (i < 0) return;
    lh.shut[side] = !lh.shut[side];
    if (lh.shut[side]) this.clearDoorway(i);
    this.doorTarget[i] = lh.shut[side] ? 0 : 1;
    this.sounds.push(lh.shut[side] ? "shutter-down" : "shutter-up");
  }

  // ---- doors move ----

  private stepDoors(): void {
    for (let i = 0; i < this.doorOpen.length; i++) {
      const d = this.b.doors[i]!;
      const speed = d.kind === "shutter" ? 2.2 : d.kind === "heavy" ? 0.8 : 2.5;
      const o = this.doorOpen[i]!;
      const t = this.doorTarget[i]!;
      if (o !== t)
        this.doorOpen[i] = o < t ? Math.min(t, o + speed * DT) : Math.max(t, o - speed * DT);
    }
  }

  // ---- threats ----

  /** The threat's own sight of the keeper. */
  threatSees(th: Threat): boolean {
    if (th.f !== this.f || this.phase !== "rounds") return false;
    const tr = th.data.traits;
    const d = Math.hypot(this.x - th.x, this.z - th.z);
    if (this.hidden) return false;
    const torch = this.torchLit();
    let range: number;
    if (tr.drawnToLight) range = torch ? th.data.seeLit : 0;
    else {
      const lit = torch || this.inLight(this.f, this.x, this.z);
      range = lit ? th.data.seeLit : th.data.seeDark;
      if (this.speed < 0.9 && !torch) range *= 0.6;
    }
    range *= 1 + 0.2 * th.aggro + 0.03 * this.clock;
    if (this.opts.helper) range *= 0.8;
    if (d > range) return false;
    if (th.data.fov < 360) {
      const a = Math.atan2(this.x - th.x, this.z - th.z) - th.yaw;
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > (th.data.fov * DEG) / 2) return false;
    }
    return sightClear(this.b, this, this.f, th.x, th.z, this.x, this.z);
  }

  private mover(th: Threat): Mover {
    const tr = th.data.traits;
    return {
      vents: tr.vents === true,
      opensDoors: !tr.noDoors,
      heavy: tr.override !== undefined,
      avoidSafe: this.phase === "rounds",
    };
  }

  private speedOf(th: Threat, chase: boolean): number {
    const s = chase ? th.data.speed.chase : th.data.speed.patrol;
    const k =
      (1 + 0.15 * th.aggro + 0.04 * Math.min(6, this.clock)) *
      (this.opts.helper ? 0.8 : 1) *
      (this.opts.gentle ? 0.92 : 1);
    return s * k;
  }

  private pickPatrol(th: Threat): void {
    const fl = this.b.floors[th.f]!;
    const zones = th.zones.length
      ? fl.zones.filter((z) => th.zones.includes(z.id))
      : fl.zones.filter((z) => !z.safe);
    for (let tries = 0; tries < 12 && zones.length; tries++) {
      const z = this.rng.pick(zones);
      const cx = z.x + this.rng.int(0, z.w - 1);
      const cy = z.y + this.rng.int(0, z.h - 1);
      if (blocksBody(this.b, this, th.f, cx, cy, this.mover(th))) continue;
      this.goTo(th, (cx + 0.5) * CELL, (cy + 0.5) * CELL);
      return;
    }
    th.pause = 2;
  }

  private goTo(th: Threat, x: number, z: number): void {
    th.goalX = x;
    th.goalZ = z;
    th.path = pathOn(this.b, this, th.f, th.x, th.z, x, z, this.mover(th)) ?? [];
    th.pathAt = 0;
    th.repath = 0.6;
  }

  private stepThreat(th: Threat): void {
    th.anim += DT;
    th.seen = false;
    if (!th.awake || th.mode === "gone") {
      th.moving = 0;
      return;
    }
    if (this.phase === "lasthour") {
      this.stepVisitor(th);
      return;
    }
    const tr = th.data.traits;
    th.seen = this.sees(th);
    if (th.seen) this.stats.seenSecs += DT;
    // senses, ten times a second
    if (Math.round(this.t * 60) % 6 === 0) {
      if (this.threatSees(th)) {
        if (th.mode !== "chase") {
          if (th.data.alert) this.sounds.push(th.data.alert);
          this.stats.chases++;
        }
        th.mode = "chase";
        th.lastX = this.x;
        th.lastZ = this.z;
        th.lostFor = 0;
      } else if (th.mode === "chase") {
        th.lostFor += 0.1;
        if (th.lostFor > th.data.lose) {
          th.mode = "search";
          th.searchFor = 8;
          this.goTo(th, th.lastX, th.lastZ);
        }
      }
      if (th.mode !== "chase" && th.data.hear > 0) {
        for (const n of this.noises) {
          if (
            Math.hypot(n.x - th.x, n.z - th.z) <
            n.r * th.data.hear * (this.opts.helper ? 0.8 : 1)
          ) {
            th.mode = "hunt";
            this.goTo(th, n.x, n.z);
          }
        }
      }
      if (th.sawHide && this.hidden) {
        th.mode = "chase";
        th.lastX = this.x;
        th.lastZ = this.z;
      } else if (!this.hidden) th.sawHide = false;
    }
    if (tr.ping) {
      th.pingIn -= DT;
      if (th.pingIn <= 0) {
        th.pingIn = tr.ping;
        this.sounds.push("ping");
        if (!this.hidden && th.f === this.f && th.mode !== "chase") {
          th.mode = "hunt";
          this.goTo(th, this.x + this.rng.range(-3, 3), this.z + this.rng.range(-3, 3));
        }
      }
    }
    // a statue holds still while it is watched
    if (tr.statue && th.seen) {
      th.moving = 0;
      return;
    }
    const chasing = th.mode === "chase";
    if (chasing) {
      th.repath -= DT;
      if (th.repath <= 0)
        this.goTo(
          th,
          this.hidden && th.sawHide ? this.x : th.lastX,
          this.hidden && th.sawHide ? this.z : th.lastZ,
        );
    }
    if (th.pause > 0) {
      th.pause -= DT;
      th.moving = 0;
      return;
    }
    const next = th.path[th.pathAt];
    if (!next) {
      th.moving = 0;
      if (th.mode === "search") {
        th.searchFor -= 1.5;
        if (th.searchFor <= 0) th.mode = "patrol";
        else this.goTo(th, th.lastX + this.rng.range(-5, 5), th.lastZ + this.rng.range(-5, 5));
        th.pause = 0.8;
      } else if (th.mode === "hunt") {
        th.mode = "search";
        th.searchFor = 6;
        th.pause = 1.2;
      } else if (th.mode === "patrol") {
        th.pause = this.rng.range(0.8, 2.5);
        this.pickPatrol(th);
      }
      return;
    }
    // doors on the way: open them (a heavy one takes its override time)
    const cx = cellOf(next[0]);
    const cy = cellOf(next[1]);
    const di = this.b.doorAt(th.f, cx, cy);
    if (di >= 0 && this.doorOpen[di]! < 0.7) {
      const kind = this.b.doors[di]!.kind;
      if (kind === "heavy") {
        th.override += DT;
        th.moving = 0;
        if (th.override >= (tr.override ?? 99)) {
          this.doorTarget[di] = 1;
          this.sounds.push("override");
        }
        return;
      }
      if (!tr.noDoors && kind !== "shutter") {
        if (this.doorTarget[di] !== 1) this.sounds.push("door-open");
        this.doorTarget[di] = 1;
        th.moving = 0;
        return;
      }
      th.path = [];
      return;
    }
    th.override = 0;
    const sp = this.speedOf(th, chasing) * (tr.statue && !chasing ? 1.4 : 1);
    const dx = next[0] - th.x;
    const dz = next[1] - th.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.25) {
      th.pathAt++;
      return;
    }
    const step = Math.min(d, sp * DT);
    const [mx, mz] = slideSolids(
      this.b,
      th.f,
      th.x,
      th.z,
      (dx / d) * step,
      (dz / d) * step,
      THREAT_BODY,
    );
    // a waypoint a piece of furniture stands on: close enough, take the next
    if (Math.hypot(mx - th.x, mz - th.z) < step * 0.3 && d < 1.6) th.pathAt++;
    th.x = mx;
    th.z = mz;
    const want = Math.atan2(dx, dz);
    let dy = want - th.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    th.yaw += dy * Math.min(1, DT * 8);
    th.moving = sp;
  }

  private stepVisitor(th: Threat): void {
    if (th.mode === "visit") {
      const dx = th.goalX - th.x;
      const dz = th.goalZ - th.z;
      const d = Math.hypot(dx, dz);
      const statueHeld = th.data.traits.statue === true && this.sees(th);
      if (d > 0.1 && !statueHeld) {
        const step = Math.min(d, th.data.speed.patrol * 1.2 * DT);
        th.x += (dx / d) * step;
        th.z += (dz / d) * step;
        th.moving = th.data.speed.patrol;
        return;
      }
      th.moving = 0;
      if (d > 0.1) return;
      th.waitLeft -= DT;
      if (th.waitLeft > 0) return;
      const lh = this.lastHour!;
      if (th.door && lh.shut[th.door] && !lh.dead) {
        // it bangs on the shutter and goes away
        lh.bangs++;
        this.stats.bangs++;
        lh.power = Math.max(0, lh.power - 0.02);
        this.sounds.push("bang");
        th.mode = "leave";
        th.goalX = th.x + (th.x - this.x) * 0.8;
        th.goalZ = th.z + (th.z - this.z) * 0.8;
        th.pause = 0.8;
        return;
      }
      // the way was open: it comes in
      this.catchBy(th);
      return;
    }
    if (th.mode === "leave") {
      if (th.pause > 0) {
        th.pause -= DT;
        return;
      }
      const dx = th.goalX - th.x;
      const dz = th.goalZ - th.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.2) {
        th.mode = "gone";
        th.awake = false;
        th.door = null;
        return;
      }
      th.yaw = Math.atan2(dx, dz);
      const step = Math.min(d, th.data.speed.patrol * 1.5 * DT);
      th.x += (dx / d) * step;
      th.z += (dz / d) * step;
      th.moving = th.data.speed.patrol;
    }
  }

  private checkCatch(): void {
    if (this.phase !== "rounds" || this.t < GRACE) return;
    for (const th of this.threats) {
      if (!th.awake || th.f !== this.f || th.mode === "gone") continue;
      if (this.hidden && !th.sawHide) continue;
      const d = Math.hypot(th.x - this.x, th.z - this.z);
      if (d < th.data.reach) {
        this.catchBy(th);
        return;
      }
    }
  }

  private catchBy(th: Threat): void {
    if (this.opts.invulnerable) {
      // the bot's assist: it goes back to where it came from, and you carry on
      this.stats.repelled++;
      th.x = th.home.x;
      th.z = th.home.z;
      th.f = th.home.f;
      th.mode = this.phase === "lasthour" ? "gone" : "patrol";
      if (this.phase === "lasthour") {
        th.awake = false;
        th.door = null;
      }
      th.path = [];
      th.sawHide = false;
      return;
    }
    this.phase = "caught";
    this.caughtBy = th.id;
    this.caughtFor = 0;
    this.stats.catches++;
    this.scareLevel = 3;
    this.sounds.push("catch");
    // the threat comes to the keeper's face
    th.x = this.x + Math.sin(this.yaw) * 0.85;
    th.z = this.z + Math.cos(this.yaw) * 0.85;
    th.yaw = this.yaw + Math.PI;
    th.f = this.f;
  }

  /** Back to the last checkpoint after a catch. */
  retry(): NightSim {
    const cp =
      this.phase === "caught" && this.lastHourStart && this.lastHour
        ? this.lastHourStart
        : this.checkpoint;
    return new NightSim({ ...this.opts, checkpoint: cp, seed: this.opts.seed + 1 });
  }

  /** How far the night has gone, 0 to 1 (tasks, then the Last Hour). */
  progress(): number {
    const tasks = this.night.tasks.length;
    const done = this.night.tasks.filter((t) => this.taskDone(t.id)).length;
    if (this.phase === "dawn") return 1;
    const lh = this.lastHour;
    if (lh && this.night.lastHour) return 0.7 + 0.3 * (lh.t / this.night.lastHour.seconds);
    return (0.7 * done) / Math.max(1, tasks);
  }

  /** The keeper's eye in the world. */
  eye(): { x: number; y: number; z: number } {
    const level = this.b.floors[this.f]?.level ?? 0;
    const bob = Math.sin(this.bob * Math.PI) * 0.035 * Math.min(1, Math.abs(this.speed) / 2);
    const crouch = this.hidden ? -0.2 : 0;
    return { x: this.x, y: level + this.tuning.eye + bob + crouch, z: this.z };
  }

  /** The state a threat's model shows. */
  stateOf(th: Threat): ObjectState {
    if (this.phase === "caught" && this.caughtBy === th.id) return "scare";
    if (th.moving <= 0.01) return "idle";
    const walk = th.data.walk;
    if (walk === "fly") return "fly";
    if (walk === "crawl") return "crawl";
    return th.mode === "chase" && th.moving > th.data.speed.patrol * 1.2 ? "run" : "walk";
  }
}
