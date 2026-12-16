/**
 * The general route's runtime (session 14b, `family: "custom"`). A game's code says what its
 * state is and how it starts, steps, draws and ends (`defineGame`); this runs it at 60 Hz, adds
 * the standard screens (title, levels, how to play, pause, results), keeps best scores and stars
 * in the save, and gives the bot its interface. Game code gets nothing a family runtime doesn't:
 * everything it returns is cleaned, and everything it draws goes through the scene builder and
 * then the page's check.
 */
import { BUTTONS, type Button, NO_BUTTONS, type PadState, cleanPad } from "../core/input.ts";
import type { GameInstance, RuntimeContext, StepOutput } from "../core/runtime.ts";
import type { GameStatus, GameUnderTest, Outcome, StartOptions } from "../bot/interface.ts";
import type { LevelScene, Scene } from "../scene/protocol.ts";
import type {
  LevelScene3D,
  Scene3D,
  SceneBlock,
  SceneGround,
  SceneryBatch,
} from "../scene/protocol3d.ts";
import type { LevelLook } from "../world3d/surfaces.ts";
import type { Camera3D } from "./camera.ts";
import { after, due, every, left, stopTimer, tickTimers } from "./clock.ts";
import {
  type Builder2D,
  type Builder3D,
  type Draw2D,
  type Draw3D,
  builder2d,
  builder3d,
} from "./draw.ts";
import {
  type Plain,
  checkPlain,
  copyState,
  hashState,
  pick,
  rand,
  randInt,
  shuffle,
} from "./state.ts";
import { type MetaScreens, createScreens } from "./screens.ts";

export const GOALS = ["win", "score", "survive", "versus"] as const;
export type Goal = (typeof GOALS)[number];

/** What a game says about itself each step. */
export interface Status {
  readonly outcome: Outcome;
  /** 0 to 1 toward winning (needed for `win` and `versus` goals). */
  readonly progress?: number;
  readonly score?: number;
  /** Times the player was hurt this level. */
  readonly hurt?: number;
}

/** The pad as a game reads it. */
export interface PadView {
  held(b: Button): boolean;
  /** True on the step the button went down. */
  pressed(b: Button): boolean;
  released(b: Button): boolean;
  /** True when pressed, then again every `rate` steps after it has been held `delay` steps (menus, sliding pieces). */
  repeat(b: Button, delay?: number, rate?: number): boolean;
  /** True if the button went down within the last `frames` steps and wasn't used yet (fighting moves, jumps). */
  buffered(b: Button, frames?: number): boolean;
  /** Marks a buffered press as used. */
  use(b: Button): void;
  /** -1, 0 or 1. */
  readonly x: number;
  readonly y: number;
}

/** What `start`, `update`, `draw` and the rest are given. */
export interface Ctx {
  /** The level's id, its place (0 first) and how many there are. */
  readonly level: string;
  readonly index: number;
  readonly count: number;
  /** The level's data (`data/levels/<id>.json`), or an empty object. */
  readonly data: Readonly<Record<string, unknown>>;
  /** Another data file of the package by its name: `g.file("cards")` is `data/cards.json`. */
  file(name: string): unknown;
  /** Seconds and steps since the level started. */
  readonly time: number;
  readonly tick: number;
  readonly dt: number;
  readonly pad: PadView;
  /** 0 to 1, from the state's own seed. */
  rand(): number;
  int(lo: number, hi: number): number;
  pick<T>(items: readonly T[]): T | undefined;
  shuffle<T>(items: T[]): T[];
  chance(p: number): boolean;
  /** Timers kept in the state: `due(id)` is true once when one runs out. */
  after(id: string, seconds: number): void;
  every(id: string, seconds: number): void;
  due(id: string): boolean;
  left(id: string): number;
  stop(id: string): void;
  sound(name: string): void;
  music(name: string | null): void;
  /** Keeps the music in step with the game's song clock: call it every step with the clock's seconds (rhythm games). */
  songTime(seconds: number): void;
  /** 2D: `effect(name, x, y, color?)`; 3D: `effect(name, x, y, z, color?)`. */
  effect(name: string, x: number, y: number, zOrColor?: number | string, color?: string): void;
  /** Shakes the camera (0 to 5, fading). */
  shake(amount: number): void;
  /** Freezes the game for a few steps (a heavy hit). */
  hitstop(steps: number): void;
  /** A word or number that rises and fades at a world place (+100, "Nice!"). */
  float(key: string, x: number, y: number, args?: readonly number[], color?: string): void;
  /** Sends the level's world again (after the game changed what `world` returns). */
  rebuild(): void;
  /** The bot's assist: nothing should hurt the player. */
  readonly assist: boolean;
  /** Play gently (kid mode always does). */
  readonly gentle: boolean;
  /** The best score saved for this level. */
  readonly best: number;
}

/** What `world` returns for a 2D game: the level's tiles and surroundings. */
export interface World2D {
  readonly width?: number;
  readonly height?: number;
  readonly tiles?: readonly number[];
  readonly theme?: string;
  readonly background?: string;
  readonly view?: "side" | "top" | "aerial" | "flat";
  readonly dark?: boolean;
  readonly music?: string | null;
  readonly decals?: NonNullable<LevelScene["decals"]>;
}

/** A box in a 3D world (session 14b): its centre, size, surface and colour. */
export interface Block3D {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly h: number;
  readonly d: number;
  readonly surface?: string;
  readonly tint?: string;
  readonly glow?: boolean;
  /** A wedge rising toward this side. */
  readonly ramp?: "east" | "west" | "north" | "south";
}

/** What `world` returns for a 3D game. */
export interface World3D {
  readonly environment: string;
  readonly look?: LevelLook;
  readonly music?: string | null;
  readonly scenery?: readonly SceneryBatch[];
  readonly blocks?: readonly Block3D[];
  readonly ground?: SceneGround;
}

/** The library's search pilot: tries button macros on copies of the state and plays the best. */
export interface SearchPilot<S> {
  /** How good a state is for the player (bigger is better). Winning and losing are added. */
  readonly value: (s: S) => number;
  /** Buttons to try, each a list held together (`[]` is no button). Default: from `controls`. */
  readonly macros?: readonly (readonly Button[])[];
  /** Steps between decisions (default 8) and how far ahead each try looks (default 24). */
  readonly every?: number;
  readonly depth?: number;
}

export type PilotSpec<S> =
  | ((s: S, g: Ctx) => Partial<PadState> | null | undefined)
  | { readonly search: SearchPilot<S> }
  | { readonly plan: string };

export interface GameSpec<S extends object> {
  readonly dimension: "2d" | "3d";
  /** Every button the game uses, with the text key that says what it does (the how-to-play screen and the input check). */
  readonly controls: Partial<Record<Button, string>>;
  /** Level ids in play order; each may have `data/levels/<id>.json`. */
  readonly levels: readonly string[];
  /** The goal of a level unless its data says `goal`. Default `win`. */
  readonly goal?: Goal;
  readonly start: (g: Ctx) => S;
  readonly update: (s: S, g: Ctx) => void;
  readonly draw: (s: S, d: Draw2D & Draw3D, g: Ctx) => void;
  readonly world?: (s: S, g: Ctx) => World2D | World3D;
  readonly status: (s: S, g: Ctx) => Status;
  readonly pilot?: PilotSpec<S>;
  readonly facts?: (s: S, g: Ctx) => Record<string, number | string | boolean>;
}

/** What `defineGame` returns: the definition the worker hands the custom runtime. */
export interface CustomDefinition {
  readonly family: "custom";
  readonly spec: GameSpec<object>;
}

/** Declares a game of its own on the library's building blocks (session 14b). */
export function defineGame<S extends object>(spec: GameSpec<S>): CustomDefinition {
  return Object.freeze({ family: "custom", spec: spec as unknown as GameSpec<object> });
}

/** The bot's extra calls for a general game. */
export interface GeneralUnderTest extends GameUnderTest {
  /** A copy of everything needed to carry on from here, and putting it back. */
  snapshot(): unknown;
  restore(snap: unknown): void;
  hash(): string;
  controls(): Button[];
  goal(): Goal;
  score(): number;
  /** Seconds a `survive` level must last (0 when not set). */
  surviveSeconds(): number;
  /** Things drawn over a cap, and other drawing problems, since the level started. */
  drawProblems(): string[];
  /** The facts a game reports (its own, without the library's). */
  ownFacts(): Record<string, number | string | boolean>;
  /** The level's world as the page would get it now. */
  levelScene(): LevelScene | LevelScene3D;
}

const BUTTON_BIT: Readonly<Record<Button, number>> = Object.fromEntries(
  BUTTONS.map((b, i) => [b, 1 << i]),
) as Record<Button, number>;

interface InputState {
  prev: number;
  /** Steps each button has been held. */
  h: number[];
  /** Steps since each button went down (99 once old), and whether that press was used. */
  p: number[];
  u: number[];
}

interface FxState {
  shake: number;
  stop: number;
  floats: [string, number, number, number, string, number[]][];
  rebuild: boolean;
}

interface Internal {
  $time?: number;
  $tick?: number;
  $in?: InputState;
  $fx?: FxState;
  $rng?: number;
}

const bits = (pad: PadState): number => {
  let n = 0;
  for (const b of BUTTONS) if (pad[b]) n |= BUTTON_BIT[b];
  return n;
};

const isGoal = (v: unknown): v is Goal =>
  typeof v === "string" && (GOALS as readonly string[]).includes(v);

const LEVEL_FOLDER = "data/levels/";

/** The runtime's save: levels done, best scores and stars, by level id. */
export interface GeneralSave {
  done: Record<string, number>;
  best: Record<string, number>;
  stars: Record<string, number>;
}

const SHORT_ID = /^[a-z0-9._:-]{1,40}$/;

export function cleanGeneralSave(raw: unknown, levels: readonly string[]): GeneralSave {
  const out: GeneralSave = { done: {}, best: {}, stars: {} };
  if (typeof raw !== "object" || raw === null) return out;
  const r = raw as Record<string, unknown>;
  for (const part of ["done", "best", "stars"] as const) {
    const v = r[part];
    if (typeof v !== "object" || v === null) continue;
    for (const [k, n] of Object.entries(v as Record<string, unknown>))
      if (SHORT_ID.test(k) && levels.includes(k) && typeof n === "number" && Number.isFinite(n))
        out[part][k] = Math.max(0, Math.min(1e9, Math.round(n)));
  }
  return out;
}

function freezeData(v: unknown): void {
  if (typeof v !== "object" || v === null || Object.isFrozen(v)) return;
  Object.freeze(v);
  for (const inner of Object.values(v)) freezeData(inner);
}

export function createCustomRuntime(ctx: RuntimeContext): GameInstance {
  const def = ctx.definition as Partial<CustomDefinition> | null;
  const spec =
    def && typeof def === "object" ? (def.spec as GameSpec<object> | undefined) : undefined;
  if (!spec || typeof spec.start !== "function" || typeof spec.update !== "function")
    throw new Error("not a game made with defineGame");
  const dim3 = spec.dimension === "3d";
  // the game reads its data files and can never change them (a second start must be the same)
  freezeData(ctx.data);
  const named = (Array.isArray(spec.levels) ? spec.levels : [])
    .filter((l): l is string => typeof l === "string" && SHORT_ID.test(l))
    .slice(0, 40);
  if (!named.length) throw new Error("a game needs at least one level");
  // a level whose data file isn't in the package yet (a game still being made) or any more (one
  // that was left out) is not in the game; a game with no level files at all keeps its list
  const withData = named.filter((l) => `${LEVEL_FOLDER}${l}.json` in ctx.data);
  const levels = withData.length ? withData : named;
  const controls = BUTTONS.filter(
    (b) => typeof spec.controls?.[b] === "string" && ctx.textKeys.has(spec.controls[b]!),
  );
  const levelData = (id: string): Readonly<Record<string, unknown>> => {
    const v = ctx.data[`${LEVEL_FOLDER}${id}.json`];
    return typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  };
  const goalOf = (id: string): Goal => {
    const g = levelData(id).goal;
    return isGoal(g) ? g : isGoal(spec.goal) ? spec.goal : "win";
  };
  const surviveOf = (id: string): number => {
    const s = levelData(id).seconds;
    return typeof s === "number" && s > 0 ? Math.min(3600, s) : 0;
  };
  let save = cleanGeneralSave(ctx.save, levels);
  let pendingSave: GeneralSave | null = null;
  const firstOf = (schema: string): string => {
    for (const [path, name] of Object.entries(ctx.schemas))
      if (name === schema) {
        const v = ctx.data[path];
        if (v && typeof v === "object") {
          const k = Object.keys(v)[0];
          if (k) return k;
        }
      }
    return "";
  };

  // ---- the running level ---------------------------------------------------------------------
  let index = 0;
  let state: (object & Internal) | null = null;
  let outcome: Outcome = "playing";
  let lastStatus: Status = { outcome: "playing" };
  let assist = ctx.assist?.invulnerable === true;
  let seed = ctx.seed >>> 0 || 1;
  let silent = false;
  let queuedSounds: string[] = [];
  let queuedEffects: [string, number, number, number | undefined, string | undefined][] = [];
  let wantMusic: string | null | undefined;
  let wantSongTime: number | undefined;
  let problems: string[] = [];
  let lastScene: Scene | Scene3D | null = null;
  let tick = 0;

  const cur = (): object & Internal => {
    if (!state) throw new Error("no level is running");
    return state;
  };
  const input = (): InputState => {
    const s = cur();
    if (!s.$in)
      s.$in = {
        prev: 0,
        h: BUTTONS.map(() => 0),
        p: BUTTONS.map(() => 99),
        u: BUTTONS.map(() => 0),
      };
    return s.$in;
  };
  const fx = (): FxState => {
    const s = cur();
    if (!s.$fx) s.$fx = { shake: 0, stop: 0, floats: [], rebuild: false };
    return s.$fx;
  };
  let nowBits = 0;
  const bi = (b: Button) => BUTTONS.indexOf(b);
  const pad: PadView = Object.freeze({
    held: (b: Button) => (nowBits & (BUTTON_BIT[b] ?? 0)) !== 0,
    pressed: (b: Button) =>
      (nowBits & (BUTTON_BIT[b] ?? 0)) !== 0 && (input().prev & (BUTTON_BIT[b] ?? 0)) === 0,
    released: (b: Button) =>
      (nowBits & (BUTTON_BIT[b] ?? 0)) === 0 && (input().prev & (BUTTON_BIT[b] ?? 0)) !== 0,
    repeat: (b: Button, delay = 14, rate = 5) => {
      const i = bi(b);
      if (i < 0) return false;
      const h = input().h[i]!;
      if (h === 1) return true;
      return h > delay && (h - delay) % Math.max(1, rate) === 0;
    },
    buffered: (b: Button, frames = 6) => {
      const i = bi(b);
      if (i < 0) return false;
      const inp = input();
      return inp.p[i]! <= frames && inp.u[i] === 0;
    },
    use: (b: Button) => {
      const i = bi(b);
      if (i >= 0) input().u[i] = 1;
    },
    get x() {
      return (
        ((nowBits & BUTTON_BIT.right) !== 0 ? 1 : 0) - ((nowBits & BUTTON_BIT.left) !== 0 ? 1 : 0)
      );
    },
    get y() {
      return (
        ((nowBits & BUTTON_BIT.down) !== 0 ? 1 : 0) - ((nowBits & BUTTON_BIT.up) !== 0 ? 1 : 0)
      );
    },
  });

  const g: Ctx = Object.freeze({
    get level() {
      return levels[index]!;
    },
    get index() {
      return index;
    },
    count: levels.length,
    get data() {
      return levelData(levels[index]!);
    },
    file: (name: string) => {
      const found = ctx.data[name] ?? ctx.data["data/" + String(name) + ".json"];
      if (found === undefined) throw new Error('there is no data file "' + String(name) + '"');
      return found;
    },
    get time() {
      return state?.$time ?? 0;
    },
    get tick() {
      return state?.$tick ?? 0;
    },
    dt: 1 / 60,
    pad,
    rand: () => rand(cur()),
    int: (lo: number, hi: number) => randInt(cur(), lo, hi),
    pick: <T>(items: readonly T[]) => pick(cur(), items),
    shuffle: <T>(items: T[]) => shuffle(cur(), items),
    chance: (p: number) => rand(cur()) < p,
    after: (id: string, s: number) => after(cur(), String(id), s),
    every: (id: string, s: number) => every(cur(), String(id), s),
    due: (id: string) => due(cur(), String(id)),
    left: (id: string) => left(cur(), String(id)),
    stop: (id: string) => stopTimer(cur(), String(id)),
    sound: (name: string) => {
      if (!silent && typeof name === "string" && queuedSounds.length < 16) queuedSounds.push(name);
    },
    music: (name: string | null) => {
      if (!silent && (name === null || typeof name === "string")) wantMusic = name;
    },
    songTime: (seconds: number) => {
      if (!silent && Number.isFinite(seconds)) wantSongTime = Math.max(0, Math.min(3600, seconds));
    },
    effect: (name: string, x: number, y: number, zOrColor?: number | string, color?: string) => {
      if (silent || queuedEffects.length >= 32) return;
      if (typeof zOrColor === "number") queuedEffects.push([String(name), x, y, zOrColor, color]);
      else queuedEffects.push([String(name), x, y, undefined, zOrColor]);
    },
    shake: (amount: number) => {
      const f = fx();
      f.shake = Math.min(5, Math.max(f.shake, Number(amount) || 0));
    },
    hitstop: (steps: number) => {
      const f = fx();
      f.stop = Math.min(30, Math.max(f.stop, Math.floor(Number(steps) || 0)));
    },
    float: (key: string, x: number, y: number, args: readonly number[] = [], color = "#ffffff") => {
      const f = fx();
      if (f.floats.length >= 24) f.floats.shift();
      f.floats.push([
        String(key),
        x,
        y,
        0,
        String(color),
        args.filter((a) => Number.isFinite(a)).slice(0, 4),
      ]);
    },
    rebuild: () => {
      fx().rebuild = true;
    },
    get assist() {
      return assist;
    },
    gentle: ctx.gentle === true,
    get best() {
      return save.best[levels[index]!] ?? 0;
    },
  });

  // ---- calling the game (everything it returns is cleaned) -----------------------------------
  const callStatus = (): Status => {
    const raw = spec.status(cur(), g) as unknown;
    if (typeof raw !== "object" || raw === null) return { outcome: "playing" };
    const r = raw as Record<string, unknown>;
    const o = r.outcome === "won" || r.outcome === "lost" ? r.outcome : "playing";
    const n = (v: unknown, lo: number, hi: number) =>
      typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined;
    const progress = n(r.progress, 0, 1);
    const score = n(r.score, -1e9, 1e9);
    const hurt = n(r.hurt, 0, 1e6);
    return {
      outcome: o,
      ...(progress !== undefined ? { progress } : {}),
      ...(score !== undefined ? { score } : {}),
      ...(hurt !== undefined ? { hurt } : {}),
    };
  };

  const startLevel = (i: number, opts: { seed?: number; assist?: boolean } = {}): void => {
    index = Math.max(0, Math.min(levels.length - 1, i));
    if (opts.seed !== undefined) seed = opts.seed >>> 0 || 1;
    if (opts.assist !== undefined) assist = opts.assist;
    outcome = "playing";
    problems = [];
    // the state is made with a fresh seed in place, so `start` can draw random numbers too
    state = { $rng: (seed + index * 7919) >>> 0, $time: 0, $tick: 0 } as object & Internal;
    const made = spec.start(g) as unknown;
    if (typeof made !== "object" || made === null || Array.isArray(made))
      throw new Error("start must return the state, an object");
    checkPlain(made);
    // a copy: nothing the code or the data files still hold is part of the running state
    const s = copyState(made) as object & Internal;
    // keep what `start` did through `g`: the seed it advanced, the timers it set, its sounds
    const before = state as unknown as Record<string, unknown>;
    for (const k of Object.keys(before))
      if (k.startsWith("$")) (s as unknown as Record<string, unknown>)[k] = before[k];
    s.$rng = state.$rng ?? 1;
    s.$time = 0;
    s.$tick = 0;
    state = s;
    nowBits = 0;
    lastStatus = callStatus();
    cachedPlan = null;
    planStep = 0;
    needLevel = true;
  };

  const stepGame = (padState: PadState): void => {
    const s = cur();
    nowBits = bits(padState);
    const inp = input();
    for (let i = 0; i < BUTTONS.length; i++) {
      const down = (nowBits & (1 << i)) !== 0;
      const was = (inp.prev & (1 << i)) !== 0;
      inp.h[i] = down ? Math.min(100000, inp.h[i]! + 1) : 0;
      if (down && !was) {
        inp.p[i] = 0;
        inp.u[i] = 0;
      } else inp.p[i] = Math.min(99, inp.p[i]! + 1);
    }
    const f = fx();
    f.shake = Math.max(0, f.shake - 6 / 60);
    for (const fl of f.floats) fl[3] += 1 / 60;
    f.floats = f.floats.filter((fl) => fl[3] < 1.2);
    if (outcome === "playing") {
      if (f.stop > 0) f.stop--;
      else {
        tickTimers(s);
        spec.update(s, g);
        s.$time = (s.$time ?? 0) + 1 / 60;
        s.$tick = (s.$tick ?? 0) + 1;
      }
      lastStatus = callStatus();
      const goal = goalOf(levels[index]!);
      const surv = surviveOf(levels[index]!);
      let o = lastStatus.outcome;
      if (o === "playing" && goal === "survive" && surv > 0 && (s.$time ?? 0) >= surv) o = "won";
      if (o !== "playing") {
        outcome = o;
        if (!silent) recordResult();
      }
    }
    inp.prev = nowBits;
  };

  const recordResult = (): void => {
    const id = levels[index]!;
    const score = Math.round(lastStatus.score ?? 0);
    const next: GeneralSave = {
      done: { ...save.done },
      best: { ...save.best },
      stars: { ...save.stars },
    };
    if (outcome === "won") next.done[id] = 1;
    if (score > (next.best[id] ?? 0)) next.best[id] = score;
    const st = starsFor(id, score, state?.$time ?? 0);
    if (outcome === "won" && st > (next.stars[id] ?? 0)) next.stars[id] = st;
    save = next;
    pendingSave = next;
  };

  const starsFor = (id: string, score: number, seconds: number): number => {
    const d = levelData(id);
    const t = Array.isArray(d.stars)
      ? d.stars.filter((v): v is number => typeof v === "number").slice(0, 3)
      : [];
    if (!t.length) return outcome === "won" ? 1 : 0;
    const byTime = d.starsBy === "time";
    let n = 0;
    for (const v of t) if (byTime ? seconds <= v : score >= v) n++;
    return n;
  };

  // ---- scenes ----------------------------------------------------------------------------------
  let needLevel = true;
  /** The blocks of the level as it was last sent: what a camera keeps clear of. */
  let solids: readonly SceneBlock[] = [];
  const levelScene = (): LevelScene | LevelScene3D => {
    const raw = (spec.world ? (spec.world(cur(), g) as unknown) : {}) as Record<string, unknown>;
    const w = typeof raw === "object" && raw !== null ? raw : {};
    const music =
      w.music === null || typeof w.music === "string" ? (w.music as string | null) : null;
    if (dim3) {
      const blocks = Array.isArray(w.blocks) ? (w.blocks as readonly SceneBlock[]) : undefined;
      solids = blocks ?? [];
      return {
        type: "level3d",
        environment: typeof w.environment === "string" ? w.environment : firstOf("environments"),
        roads: [],
        parts: [],
        scenery: Array.isArray(w.scenery) ? (w.scenery as SceneryBatch[]) : [],
        music,
        ...(typeof w.look === "object" && w.look !== null ? { look: w.look as LevelLook } : {}),
        ...(blocks ? { blocks } : {}),
        ...(typeof w.ground === "object" && w.ground !== null
          ? { ground: w.ground as SceneGround }
          : {}),
      };
    }
    const width = typeof w.width === "number" ? Math.max(1, Math.floor(w.width)) : 32;
    const height = typeof w.height === "number" ? Math.max(1, Math.floor(w.height)) : 18;
    const tiles =
      Array.isArray(w.tiles) && w.tiles.length === width * height
        ? (w.tiles as number[])
        : new Array<number>(width * height).fill(0);
    const view = w.view === "side" || w.view === "top" || w.view === "aerial" ? w.view : "flat";
    return {
      type: "level",
      width,
      height,
      tiles,
      theme: typeof w.theme === "string" ? w.theme : firstOf("tiles"),
      background: typeof w.background === "string" ? w.background : firstOf("backgrounds"),
      music,
      dark: w.dark === true,
      ...(view !== "side" ? { view } : {}),
      ...(Array.isArray(w.decals) ? { decals: w.decals as NonNullable<LevelScene["decals"]> } : {}),
    };
  };

  /** The game's own frame, with the queued sounds and effects, the floats and the shake. */
  const gameFrame = (overlay?: (b: Builder2D | Builder3D) => void): Scene | Scene3D => {
    const s = cur();
    const f = fx();
    const b = dim3 ? builder3d(problems, solids) : builder2d(problems);
    // behind the title, pause and result screens the game's own HUD is left out
    b.quiet(overlay !== undefined && !screens.playing());
    spec.draw(s, b.d as Draw2D & Draw3D, g);
    b.quiet(false);
    for (const name of queuedSounds) b.d.sound(name);
    for (const [name, x, y, z, color] of queuedEffects) {
      if (dim3) (b.d as Draw3D).effect(name as never, x, y, z ?? 0, color);
      else (b.d as Draw2D).effect(name as never, x, y, color);
    }
    for (const [key, x, y, t, color, args] of f.floats) {
      if (!ctx.textKeys.has(key)) continue;
      const rise = dim3 ? 0 : t * 1.2;
      b.d.text(key, x, y - rise, {
        world: !dim3,
        args,
        size: 26,
        color,
        alpha: Math.max(0, Math.min(1, 1.6 - t * 1.4)),
        role: "hud",
      });
    }
    queuedSounds = [];
    queuedEffects = [];
    overlay?.(b);
    const extra: Record<string, unknown> = {};
    if (wantSongTime !== undefined) {
      extra.musicTime = wantSongTime;
      wantSongTime = undefined;
    }
    if (wantMusic !== undefined) {
      extra.music = wantMusic;
      wantMusic = undefined;
    }
    return (b as Builder2D).finish(tick, f.shake, extra);
  };

  // ---- the standard screens --------------------------------------------------------------------
  const screens: MetaScreens = createScreens({
    levels,
    controls: controls.map((b) => [b, spec.controls[b]!] as const),
    has: (key) => ctx.textKeys.has(key),
    save: () => save,
    dim3,
  });

  // ---- the pilot -------------------------------------------------------------------------------
  let cachedPlan: { pad: PadState; left: number } | null = null;
  let planStep = 0;
  const macrosOf = (sp: SearchPilot<object>): Button[][] => {
    if (Array.isArray(sp.macros) && sp.macros.length)
      return sp.macros
        .slice(0, 24)
        .map((m) =>
          Array.isArray(m)
            ? m.filter((b): b is Button => (BUTTONS as readonly string[]).includes(b))
            : [],
        );
    const dirs = controls.filter(
      (b) => b === "up" || b === "down" || b === "left" || b === "right",
    );
    const acts = controls.filter((b) => !(dirs as Button[]).includes(b) && b !== "start");
    const out: Button[][] = [[]];
    for (const b of [...dirs, ...acts]) out.push([b]);
    for (const d of dirs) for (const a of acts) out.push([d, a]);
    return out.slice(0, 24);
  };
  const padOf = (buttons: readonly string[]): PadState => {
    const p: Record<string, boolean> = { ...NO_BUTTONS };
    for (const b of buttons) if ((BUTTONS as readonly string[]).includes(b)) p[b] = true;
    return p as unknown as PadState;
  };
  const searchPilot = (sp: SearchPilot<object>): PadState => {
    if (cachedPlan && cachedPlan.left > 0) {
      cachedPlan.left--;
      return cachedPlan.pad;
    }
    const every = Math.max(1, Math.min(60, Math.floor(sp.every ?? 8)));
    const depth = Math.max(every, Math.min(240, Math.floor(sp.depth ?? 24)));
    const start = snapshot();
    let best: { pad: PadState; v: number } | null = null;
    silent = true;
    try {
      for (const m of macrosOf(sp)) {
        for (const holdAll of [false, true]) {
          if (!holdAll && m.length === 0) continue;
          restore(start, true);
          const p = padOf(m);
          let v = 0;
          for (let i = 0; i < depth; i++) {
            const pressNow = holdAll || i < every;
            stepGame(pressNow ? p : NO_BUTTONS);
            if (outcome !== "playing") break;
          }
          const valueNow = Number(sp.value(cur())) || 0;
          v = valueNow + (outcome === "won" ? 1e9 : outcome === "lost" ? -1e9 : 0);
          // a small lean toward doing something over standing still, so ties move the game
          if (m.length) v += 1e-6;
          if (!best || v > best.v) best = { pad: p, v };
        }
      }
    } finally {
      restore(start, true);
      silent = false;
    }
    const chosen = best?.pad ?? NO_BUTTONS;
    cachedPlan = { pad: chosen, left: every - 1 };
    return chosen;
  };
  const planPilot = (path: string): PadState => {
    const file = ctx.data[path];
    const rows =
      typeof file === "object" && file !== null
        ? ((file as Record<string, unknown>)[levels[index]!] as unknown)
        : undefined;
    if (!Array.isArray(rows)) return NO_BUTTONS;
    let n = planStep++;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const frames = Math.max(1, Math.floor(Number(row[1]) || 1));
      if (n < frames) return padOf(Array.isArray(row[0]) ? (row[0] as string[]) : []);
      n -= frames;
    }
    return NO_BUTTONS;
  };
  const pilotPad = (): PadState => {
    const p = spec.pilot;
    if (!p || outcome !== "playing") return NO_BUTTONS;
    if (typeof p === "function") {
      const copy = copyState(cur());
      const was = state;
      state = copy;
      silent = true;
      try {
        return cleanPad(p(copy, g));
      } finally {
        state = was;
        silent = false;
      }
    }
    if ("search" in p && p.search && typeof p.search.value === "function")
      return searchPilot(p.search);
    if ("plan" in p && typeof p.plan === "string") return planPilot(p.plan);
    return NO_BUTTONS;
  };

  // ---- snapshots (the bot) ---------------------------------------------------------------------
  interface Snap {
    readonly state: Plain;
    readonly outcome: Outcome;
    readonly status: Status;
    readonly index: number;
    readonly planStep: number;
  }
  function snapshot(): Snap {
    return {
      state: copyState(cur()) as unknown as Plain,
      outcome,
      status: lastStatus,
      index,
      planStep,
    };
  }
  function restore(raw: unknown, keepPlan = false): void {
    const s = raw as Snap;
    state = copyState(s.state) as unknown as object & Internal;
    outcome = s.outcome;
    lastStatus = s.status;
    index = s.index;
    planStep = s.planStep;
    nowBits = state.$in?.prev ?? 0;
    if (!keepPlan) cachedPlan = null;
  }

  const progressNow = (): number => {
    const goal = goalOf(levels[index]!);
    if (outcome === "won") return 1;
    if (goal === "survive") {
      const surv = surviveOf(levels[index]!);
      if (surv > 0) return Math.min(1, (state?.$time ?? 0) / surv);
    }
    if (goal === "score") {
      const sc = Math.max(0, lastStatus.score ?? 0);
      return Math.min(0.999, Math.log10(1 + sc) / 7);
    }
    return lastStatus.progress ?? 0;
  };

  const ownFacts = (): Record<string, number | string | boolean> => {
    if (!spec.facts || !state) return {};
    const copy = copyState(state);
    const was = state;
    state = copy;
    silent = true;
    try {
      const raw = spec.facts(copy, g) as unknown;
      const out: Record<string, number | string | boolean> = {};
      if (typeof raw !== "object" || raw === null) return out;
      for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
        if (!SHORT_ID.test(k)) continue;
        if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
        else if (typeof v === "boolean") out[k] = v;
        else if (typeof v === "string" && SHORT_ID.test(v)) out[k] = v;
      }
      return out;
    } finally {
      state = was;
      silent = false;
    }
  };

  const test: GeneralUnderTest = {
    levels: () => [...levels],
    start(level: string, options: StartOptions) {
      const i = levels.indexOf(level);
      if (i < 0) throw new Error("no such level");
      startLevel(i, { seed: options.seed, assist: options.assist?.invulnerable === true });
      screens.play();
      lastScene = null;
    },
    step(p: PadState) {
      stepGame(cleanPad(p));
      tick++;
      lastScene = null;
    },
    status(): GameStatus {
      return {
        outcome,
        level: levels[index]!,
        time: state?.$time ?? 0,
        progress: progressNow(),
        hurt: lastStatus.hurt ?? 0,
      };
    },
    pilot: pilotPad,
    facts: () => ({ ...ownFacts(), levels: levels.length }),
    scene() {
      lastScene ??= gameFrame();
      return lastScene;
    },
    levelScene,
    depth: () => null,
    snapshot,
    restore: (snap: unknown) => restore(snap),
    // the game's own state: the pad's record, the clock and the effects are left out, so a
    // button the game ignores, or time passing in a game that is stuck, is not a change
    hash: () => {
      const { $in: _pad, $time: _time, $tick: _tick, $fx: _fx, ...rest } = cur();
      void [_pad, _time, _tick, _fx];
      return hashState(rest);
    },
    controls: () => [...controls],
    goal: () => goalOf(levels[index]!),
    score: () => lastStatus.score ?? 0,
    surviveSeconds: () => surviveOf(levels[index]!),
    drawProblems: () => [...problems],
    ownFacts,
  };

  // ---- the play loop (the page) ----------------------------------------------------------------
  startLevel(Math.min(levels.length - 1, firstUnfinished()));
  function firstUnfinished(): number {
    const i = levels.findIndex((l) => !save.done[l]);
    return i < 0 ? 0 : i;
  }

  return {
    test,
    step(raw: PadState): StepOutput {
      tick++;
      const scenes: (Scene | Scene3D)[] = [];
      const p = cleanPad(raw);
      const action = screens.step(p, { outcome, index, time: state?.$time ?? 0 });
      if (action) {
        switch (action.kind) {
          case "start":
            startLevel(action.level);
            break;
          case "restart":
            startLevel(index);
            break;
          case "next":
            startLevel(Math.min(levels.length - 1, index + 1));
            break;
          case "exit":
            return { scenes: [], exit: true };
        }
      }
      if (screens.playing()) stepGame(p);
      else nowBits = 0;
      if (fx().rebuild) {
        fx().rebuild = false;
        needLevel = true;
      }
      if (needLevel) {
        needLevel = false;
        scenes.push(levelScene());
      }
      scenes.push(
        gameFrame((b) =>
          screens.draw(b.d, {
            outcome,
            index,
            score: Math.round(lastStatus.score ?? 0),
            time: state?.$time ?? 0,
          }),
        ),
      );
      const out: StepOutput = { scenes };
      if (pendingSave) {
        const sv = pendingSave;
        pendingSave = null;
        return { ...out, save: sv };
      }
      return out;
    },
  };
}

export type { Camera3D };
