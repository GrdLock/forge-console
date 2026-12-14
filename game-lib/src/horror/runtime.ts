/**
 * The horror family: everything between "the game's data" and "a scene each step". Screens
 * (title, story, the night card, the night, pause, the catch, "found you", dawn and the end), the
 * save, helper mode, the gentle setting and the bot's test interface live here; the night itself
 * is `night.ts`. A game supplies data and a one-line `defineHorror` module (see GUIDE.md).
 *
 * The camera is the keeper's eye; the CCTV monitor and the lodge's views move it. The frame's
 * `room` says what is lit, what is open, where the torch points, what is heard and how the
 * picture should look (grain, vignette, the camera's lines). Text only by key.
 */
import type { GameStatus, GameUnderTest, LevelDepth, StartOptions } from "../bot/interface.ts";
import { type PadState, NO_BUTTONS, createPadReader } from "../core/input.ts";
import { clamp } from "../core/math.ts";
import type { GameInstance, RuntimeContext, RuntimeFactory, StepOutput } from "../core/runtime.ts";
import { DATA_SCHEMAS } from "../package/data-schemas.ts";
import type { HudIcon, SceneText } from "../scene/protocol.ts";
import type {
  FrameScene3D,
  LevelScene3D,
  Object3D,
  RoomFrame,
  Sound3D,
} from "../scene/protocol3d.ts";
import type { TextArg } from "../text/table.ts";
import { type Building, interiorScene, parseBuilding } from "./building.ts";

type Camera3D = FrameScene3D["camera"];
import {
  CELL,
  DEFAULT_TUNING,
  type BuildingData,
  type NightData,
  type StoryFile,
  type ThreatsFile,
  type Tuning,
} from "./data.ts";
import { KEEPER, cellOf, pathOn, walkClear } from "./grid.ts";
import { type Intent, NO_INTENT, NightSim, puzzleAnswer } from "./night.ts";
import { nightDepth } from "./depth.ts";

export interface HorrorDefinition {
  readonly family: "horror";
  /** Story sequences (in `story.json`) shown before the first night and after the last. */
  readonly intro?: string;
  readonly ending?: string;
}

type Screen = "title" | "story" | "card" | "night" | "pause" | "caught" | "found" | "dawn" | "end";

const stem = (path: string): string => (path.split("/").pop() ?? path).replace(/\.json$/, "");
const DEG = Math.PI / 180;
const W = 1280;
const H = 720;

export interface HorrorSave {
  /** The furthest night reached (index into the story's nights). */
  night: number;
  /** Nights finished. */
  done: number[];
  seen: string[];
  helper: boolean;
  /** The seed the puzzles' answers come from, for the whole game. */
  puzzles: number;
}

function cleanSave(raw: unknown, nights: number, seed: number): HorrorSave {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<HorrorSave>;
  const int = (v: unknown, lo: number, hi: number, d: number): number =>
    typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  return {
    night: int(r.night, 0, nights - 1, 0),
    done: Array.isArray(r.done)
      ? r.done.filter((n) => Number.isInteger(n) && n >= 0 && n < nights).slice(0, 12)
      : [],
    seen: Array.isArray(r.seen)
      ? r.seen.filter((s) => typeof s === "string" && s.length < 40).slice(0, 12)
      : [],
    helper: r.helper === true,
    puzzles: int(r.puzzles, 1, 2 ** 31 - 1, (seed % 100000) + 1),
  };
}

interface Canvas {
  texts: SceneText[];
  hud: HudIcon[];
}

/** The runtime reads the page's gentle setting from the context (the shell forces it in kid mode). */
interface HorrorContext extends RuntimeContext {
  readonly gentle?: boolean;
}

export const createHorrorRuntime: RuntimeFactory = (rawCtx: RuntimeContext): GameInstance => {
  const ctx = rawCtx as HorrorContext;
  const def = ctx.definition as HorrorDefinition;
  if (!def || def.family !== "horror") throw new Error("not a horror game");
  const gentle = ctx.gentle === true;

  // ---- data ----------------------------------------------------------------------------------
  let buildingData: BuildingData | null = null;
  const nights = new Map<string, NightData>();
  let threats: ThreatsFile = {};
  let tuning: Tuning = DEFAULT_TUNING;
  let story: StoryFile | null = null;
  for (const [path, schema] of Object.entries(ctx.schemas)) {
    const checked = DATA_SCHEMAS[schema]?.safeParse(ctx.data[path]);
    const data = checked ? (checked.success ? checked.data : null) : ctx.data[path];
    if (data === null) throw new Error(`${path} does not match ${schema}`);
    if (schema === "horror.building") buildingData = data as BuildingData;
    else if (schema === "horror.night") nights.set(stem(path), data as NightData);
    else if (schema === "horror.threats") threats = { ...threats, ...(data as ThreatsFile) };
    else if (schema === "horror.tuning") tuning = data as Tuning;
    else if (schema === "horror.story") story = data as StoryFile;
  }
  if (!buildingData) throw new Error("no building");
  if (!story) throw new Error("no story");
  const storyFile: StoryFile = story;
  const building: Building = parseBuilding(buildingData);
  const order = storyFile.nights.filter((n) => nights.has(n));
  if (!order.length) throw new Error("no nights");
  const save = cleanSave(ctx.save, order.length, ctx.seed);
  let saveDirty = ctx.save === null;

  /** The props that are a threat's own model: hidden on a night when that threat is out. */
  const exhibitProps = new Map<string, number[]>();
  building.data.props.forEach((p, i) => {
    const list = exhibitProps.get(p.model) ?? [];
    list.push(i);
    exhibitProps.set(p.model, list);
  });

  const levelScene: LevelScene3D = {
    type: "level3d",
    environment: building.environment,
    roads: [],
    parts: [],
    scenery: [],
    music: null,
    interior: interiorScene(building),
  };

  // ---- state ---------------------------------------------------------------------------------
  const pad = createPadReader();
  let padNow: PadState = NO_BUTTONS;
  let screen: Screen = "title";
  let tick = 0;
  let fade = 1;
  let cursor = 0;
  let leave = false;
  let bot = false;
  let botAssist = ctx.assist.invulnerable;
  let seedCounter = ctx.seed;
  let sim: NightSim | null = null;
  let nightIndex = save.night;
  let pendingLevel: LevelScene3D | null = levelScene;
  let lastFrame: FrameScene3D | null = null;
  let sounds: string[] = [];
  let storyPanels: readonly string[] = [];
  let storyIndex = 0;
  let storyNext: () => void = () => undefined;
  const glance = 0;
  /** X toggles sneaking; Y held runs. */
  let sneakOn = false;
  /** Seconds left of the "task done" flash. */
  let taskFlash = 0;
  /** The compass's waypoint, worked out four times a second. */
  let guideCache: { tick: number; guide: RoomFrame["guide"] } = { tick: -99, guide: undefined };
  let foundFor = 0;
  let pilotWait = 0;

  const nightId = (): string => order[nightIndex]!;
  const night = (): NightData => nights.get(nightId())!;
  const changed = (): void => {
    saveDirty = true;
  };
  const sound = (s: string): void => {
    sounds.push(s);
  };

  function playStory(name: string | undefined, then: () => void): void {
    const seq = name ? storyFile.sequences[name] : undefined;
    if (!name || !seq || !seq.length) {
      then();
      return;
    }
    if (!save.seen.includes(name)) {
      save.seen.push(name);
      changed();
    }
    storyPanels = seq;
    storyIndex = 0;
    storyNext = then;
    screen = "story";
    fade = 0.6;
  }

  function startNight(index: number, seed: number): void {
    nightIndex = clamp(index, 0, order.length - 1);
    sneakOn = false;
    taskFlash = 0;
    guideCache = { tick: -99, guide: undefined };
    sim = new NightSim({
      building,
      night: night(),
      threats,
      tuning,
      seed,
      puzzleSeed: save.puzzles,
      helper: save.helper,
      gentle,
      invulnerable: botAssist,
    });
    screen = "night";
    fade = 1;
  }

  function finishNight(): void {
    if (!save.done.includes(nightIndex)) save.done.push(nightIndex);
    if (nightIndex + 1 < order.length) save.night = Math.max(save.night, nightIndex + 1);
    changed();
    screen = "dawn";
    cursor = 0;
    fade = 0.8;
  }

  // ---- input --------------------------------------------------------------------------------
  function intent(): Intent {
    // up and down walk, left and right turn, L and R step sideways, Y held runs, X sneaks (a toggle)
    return {
      move: padNow.up ? 1 : padNow.down ? -1 : 0,
      turn: padNow.right ? 1 : padNow.left ? -1 : 0,
      strafe: padNow.r && !padNow.l ? 1 : padNow.l && !padNow.r ? -1 : 0,
      sneak: sneakOn && !padNow.y,
      run: padNow.y,
      act: pad.pressed("a"),
      torch: pad.pressed("b"),
      back: pad.pressed("b"),
      up: pad.pressed("up"),
      down: pad.pressed("down"),
      left: pad.pressed("left"),
      right: pad.pressed("right"),
    };
  }

  /** In the open the B button is the torch; on a note, a panel or the monitor it is "back". */
  function nightIntent(s: NightSim): Intent {
    const i = intent();
    const menuish = s.paused || s.monitor || s.hidden !== null || s.phase === "lasthour";
    return { ...i, torch: menuish ? false : i.torch, back: menuish ? i.back : false };
  }

  function stepNight(i: Intent): void {
    const s = sim!;
    if (pad.pressed("x") && s.phase === "rounds" && !s.monitor && !s.hidden && !s.paused) {
      sneakOn = !sneakOn;
      sound("click");
    }
    const taskBefore = s.currentTask()?.id ?? null;
    s.step(i);
    for (const n of s.sounds) sound(n);
    // a task done: its line flashes and a chime says so
    if ((s.currentTask()?.id ?? null) !== taskBefore && taskBefore !== null) {
      taskFlash = 1.6;
      sound("solved");
    }
    taskFlash = Math.max(0, taskFlash - 1 / 60);
    if (s.phase === "dawn") finishNight();
    else if (s.phase === "caught" && s.caughtFor > (gentle ? 1.6 : 1.1)) {
      screen = "found";
      foundFor = 0;
      cursor = 0;
    }
  }

  function updateScreen(): void {
    const a = pad.pressed("a");
    const dy = pad.pressed("down") ? 1 : pad.pressed("up") ? -1 : 0;
    const dx = pad.pressed("right") ? 1 : pad.pressed("left") ? -1 : 0;
    switch (screen) {
      case "title": {
        const rows = 4;
        if (dy) {
          cursor = (cursor + dy + rows) % rows;
          sound("click");
        }
        if (cursor === 1 && dx) {
          nightIndex = clamp(nightIndex + dx, 0, save.night);
          sound("click");
        }
        if (a || (cursor === 2 && dx)) {
          if (cursor === 0) {
            const go = (): void => {
              screen = "card";
              fade = 0.6;
            };
            nightIndex = save.night;
            if (nightIndex === 0 && !save.seen.includes(def.intro ?? "")) playStory(def.intro, go);
            else go();
          } else if (cursor === 1) {
            screen = "card";
            fade = 0.6;
          } else if (cursor === 2) {
            save.helper = !save.helper;
            changed();
            sound("click");
          } else leave = true;
        }
        break;
      }
      case "story":
        if (a) {
          storyIndex++;
          sound("click");
          fade = 0.3;
          if (storyIndex >= storyPanels.length) storyNext();
        } else if (pad.pressed("b")) storyNext();
        break;
      case "card":
        if (a) startNight(nightIndex, seedCounter++);
        else if (pad.pressed("b")) {
          screen = "title";
          cursor = 0;
        }
        break;
      case "night":
        if (pad.pressed("start") && !sim!.paused) {
          screen = "pause";
          cursor = 0;
          sound("click");
          break;
        }
        stepNight(nightIntent(sim!));
        break;
      case "pause": {
        const rows = 4;
        if (dy) {
          cursor = (cursor + dy + rows) % rows;
          sound("click");
        }
        if (pad.pressed("start") || pad.pressed("b")) {
          screen = "night";
          break;
        }
        if (a || (cursor === 2 && dx)) {
          if (cursor === 0) screen = "night";
          else if (cursor === 1) {
            sim = sim!.retry();
            screen = "night";
            fade = 1;
          } else if (cursor === 2) {
            save.helper = !save.helper;
            changed();
          } else {
            sim = null;
            screen = "title";
            cursor = 0;
            fade = 1;
          }
        }
        break;
      }
      case "caught":
        break;
      case "found":
        foundFor += 1 / 60;
        if (a && foundFor > 0.8) {
          sim = sim!.retry();
          screen = "night";
          fade = 1;
        } else if (pad.pressed("b") && foundFor > 0.8) {
          sim = null;
          screen = "title";
          cursor = 0;
        }
        break;
      case "dawn":
        if (a) {
          sim = null;
          if (nightIndex + 1 >= order.length)
            playStory(def.ending, () => ((screen = "end"), (fade = 1)));
          else {
            nightIndex++;
            screen = "card";
            fade = 0.6;
          }
        }
        break;
      case "end":
        if (a) {
          screen = "title";
          cursor = 0;
        }
        break;
    }
  }

  // ---- drawing -----------------------------------------------------------------------------------
  const has = (key: string): boolean => ctx.textKeys.has(key);
  function text(
    c: Canvas,
    key: string,
    x: number,
    y: number,
    size: number,
    opts: {
      anchor?: "l" | "c" | "r";
      args?: TextArg[];
      color?: string;
      alpha?: number;
      wrap?: number;
      role?: SceneText["role"];
    } = {},
  ): void {
    if (!has(key)) return;
    c.texts.push({
      key,
      x,
      y,
      space: "screen",
      anchor: opts.anchor ?? "c",
      size,
      ...(opts.args ? { args: opts.args } : {}),
      ...(opts.color ? { color: opts.color } : {}),
      ...(opts.alpha !== undefined ? { alpha: opts.alpha } : {}),
      ...(opts.wrap ? { wrap: opts.wrap } : {}),
      ...(opts.role ? { role: opts.role } : {}),
    });
  }
  const pulse = (): number => 0.6 + 0.4 * Math.sin(tick / 18);
  const INK = "#d9d2c3";
  const DIM = "#8f877a";
  const WARN = "#d8a25a";

  function eyeCamera(s: NightSim): Camera3D {
    const e = s.eye();
    let yaw = s.yaw + glance * Math.PI;
    let pitch = s.pitch;
    let fov = 72;
    let shake = 0;
    if (s.hidden) {
      // a slit between cupboard doors
      fov = 50;
      pitch = 0;
    }
    if (s.phase === "caught" && s.caughtBy) {
      const th = s.threats.find((t) => t.id === s.caughtBy);
      if (th) {
        yaw = Math.atan2(th.x - e.x, th.z - e.z);
        const level = building.floors[th.f]?.level ?? 0;
        const face = level + th.data.height * 0.9;
        pitch = Math.atan2(face - e.y, Math.max(0.3, Math.hypot(th.x - e.x, th.z - e.z)));
        fov = gentle ? 68 : 60 - Math.min(10, s.caughtFor * 12);
        shake = gentle ? 0.2 : Math.max(0, 1.2 - s.caughtFor);
      }
    }
    const dx = Math.sin(yaw) * Math.cos(pitch);
    const dy = Math.sin(pitch);
    const dz = Math.cos(yaw) * Math.cos(pitch);
    return {
      x: e.x,
      y: e.y,
      z: e.z,
      tx: e.x + dx,
      ty: e.y + dy,
      tz: e.z + dz,
      fov,
      roll: 0,
      shake,
    };
  }

  function cctvCamera(index: number): Camera3D {
    const c = building.cameras[index];
    if (!c) return { x: 0, y: 2, z: 0, tx: 0, ty: 2, tz: 1, fov: 70, roll: 0, shake: 0 };
    const dx = Math.sin(c.yaw) * Math.cos(c.pitch);
    const dy = Math.sin(c.pitch);
    const dz = Math.cos(c.yaw) * Math.cos(c.pitch);
    // a slow pan, as a security camera does
    const pan = Math.sin(tick / 240) * 0.12;
    const px = dx * Math.cos(pan) + dz * Math.sin(pan);
    const pz = dz * Math.cos(pan) - dx * Math.sin(pan);
    return {
      x: c.x,
      y: c.y,
      z: c.z,
      tx: c.x + px,
      ty: c.y + dy,
      tz: c.z + pz,
      fov: c.fov,
      roll: 0,
      shake: 0,
    };
  }

  function titleCamera(): Camera3D {
    const t = storyFile.title;
    const from = { f: t.from[2] ?? 0, x: (t.from[0] + 0.5) * CELL, z: (t.from[1] + 0.5) * CELL };
    const to = { x: (t.to[0] + 0.5) * CELL, z: (t.to[1] + 0.5) * CELL };
    const level = building.floors[from.f]?.level ?? 0;
    const sway = Math.sin(tick / 300) * 0.4;
    return {
      x: from.x + sway,
      y: level + t.h,
      z: from.z,
      tx: to.x,
      ty: level + t.th,
      tz: to.z,
      fov: 60,
      roll: 0,
      shake: 0,
    };
  }

  function objectsFor(s: NightSim, camFloor: number): Object3D[] {
    const out: Object3D[] = [];
    for (const th of s.threats) {
      if (th.f !== camFloor || th.mode === "gone") continue;
      const level = building.floors[th.f]?.level ?? 0;
      out.push({
        id: `t-${th.id}`,
        model: th.data.model,
        x: th.x,
        y: level,
        z: th.z,
        f: [Math.sin(th.yaw), 0, Math.cos(th.yaw)],
        u: [0, 1, 0],
        state: s.stateOf(th),
        t: th.anim,
      });
    }
    const g = s.glimpse;
    if (g && g.f === camFloor) {
      const data = threats[g.who];
      if (data && !s.threats.some((t) => t.id === g.who && t.awake)) {
        const yaw = Math.atan2(s.x - g.x, s.z - g.z);
        out.push({
          id: `g-${g.who}`,
          model: data.model,
          x: g.x,
          y: building.floors[g.f]?.level ?? 0,
          z: g.z,
          f: [Math.sin(yaw), 0, Math.cos(yaw)],
          u: [0, 1, 0],
          state: "idle",
          t: tick / 60,
        });
      }
    }
    for (const it of s.night.interact) {
      if (!it.model || (it.once !== false && s.used.has(it.id)) || !s.cond(it.if)) continue;
      const p = s.placeOf(it);
      if (p.f !== camFloor) continue;
      out.push({
        id: `i-${it.id}`,
        model: it.model,
        x: p.x,
        y: (building.floors[p.f]?.level ?? 0) + (it.h ?? 0),
        z: p.z,
        f: [0, 0, 1],
        u: [0, 1, 0],
      });
    }
    return out;
  }

  function roomFor(s: NightSim, camFloor: number, cctv: boolean, cam: Camera3D): RoomFrame {
    const off: number[] = [];
    const flicker: number[] = [];
    for (const fx of building.fixtures) {
      if (!s.lit(fx.index)) off.push(fx.index);
      else if (s.flickerFor > 0 || fx.flicker > 0) flicker.push(fx.index);
    }
    const e = s.eye();
    const torchOn = s.torchLit() && !cctv && s.phase === "rounds";
    const yaw = s.yaw + glance * Math.PI;
    let tension = 0;
    const sounds3d: Sound3D[] = [];
    for (const th of s.threats) {
      if (!th.awake || th.mode === "gone") continue;
      const d = th.f === s.f ? Math.hypot(th.x - s.x, th.z - s.z) : 99;
      tension = Math.max(tension, th.mode === "chase" ? 1 : clamp(1 - d / 16, 0, 0.8));
      if (th.data.loop && d < 18 && sounds3d.length < 16 && th.f === camFloor) {
        sounds3d.push({
          name: th.data.loop,
          x: th.x,
          y: (building.floors[th.f]?.level ?? 0) + th.data.height * 0.6,
          z: th.z,
          vol: clamp(1 - d / 18, 0, 1) * (th.moving > 0.05 ? 1 : 0.4),
        });
      }
    }
    const zone = building.zoneAt(camFloor, cellOf(cam.x), cellOf(cam.z));
    const scare = Math.round(clamp(s.scareLevel, 0, 3));
    return {
      floor: camFloor,
      off,
      flicker,
      doors: building.doors.map((_, i) => Math.round(s.open(i) * 100) / 100),
      alarm: [],
      torch: {
        on: torchOn,
        x: e.x + Math.cos(yaw) * 0.18,
        y: e.y - 0.25,
        z: e.z - Math.sin(yaw) * 0.18,
        dx: Math.sin(yaw) * Math.cos(s.pitch - 0.05),
        dy: Math.sin(s.pitch - 0.05),
        dz: Math.cos(yaw) * Math.cos(s.pitch - 0.05),
        power: s.battery,
      },
      view: cctv ? "cctv" : "eye",
      static: cctv ? 0.25 + 0.5 * tension : 0,
      grain: 0.35 + 0.3 * tension,
      vignette: 0.55 + 0.25 * tension,
      chroma: gentle ? 0 : clamp(s.scareLevel / 3, 0, 1) * 0.8,
      sounds3d,
      ambience: zone?.ambience ?? null,
      tension: gentle ? tension * 0.6 : tension,
      scare: gentle ? Math.min(1, scare) : scare,
      ...(cctv ? {} : guideFor(s)),
      ...hiddenFor(s),
      ...(screen === "pause" ? { map: mapFor(s) } : {}),
    };
  }

  /** The compass: the next point on the way to the current task, and the metres left. */
  /** The sleeping exhibits that are tonight's threats: they are out of their places. */
  function hiddenFor(s: NightSim): Pick<RoomFrame, "hiddenProps"> {
    const hidden: number[] = [];
    for (const th of s.threats) hidden.push(...(exhibitProps.get(th.data.model) ?? []));
    return hidden.length ? { hiddenProps: [...new Set(hidden)].slice(0, 64) } : {};
  }

  function guideFor(s: NightSim): Pick<RoomFrame, "guide"> {
    if (s.phase !== "rounds" || s.monitor || s.hidden || s.reading || s.panel) return {};
    if (tick - guideCache.tick >= 15) {
      const target = pilotTarget(s);
      if (!target) guideCache = { tick, guide: undefined };
      else {
        const leg = legToward(s, target);
        const way = waypointTo(s, leg);
        const dist = Math.round(Math.hypot(leg.x - s.x, leg.z - s.z));
        guideCache = { tick, guide: { x: way.gx, z: way.gz, dist } };
      }
    }
    return guideCache.guide ? { guide: guideCache.guide } : {};
  }

  /** The journal's map: the rooms walked into, the keeper, and where the task is. */
  function mapFor(s: NightSim): NonNullable<RoomFrame["map"]> {
    const fl = building.floors[s.f]!;
    const seen: number[] = [];
    fl.zones.forEach((z, i) => {
      if (s.visited.has(z.id)) seen.push(i);
    });
    const target = pilotTarget(s);
    return {
      floor: s.f,
      seen,
      x: s.x,
      z: s.z,
      yaw: s.yaw,
      marks: target ? [(({ x, z }) => ({ x, z }))(legToward(s, target))] : [],
    };
  }

  function nightHud(c: Canvas, s: NightSim): void {
    const hour = Math.floor(s.clock);
    text(c, `ui.hour.${hour}`, W - 40, 44, 30, { anchor: "r", color: INK, role: "hud" });
    if (s.phase === "lasthour" && s.lastHour) {
      const lh = s.lastHour;
      text(c, "ui.power", 40, 44, 26, {
        anchor: "l",
        args: [Math.round(lh.power * 100)],
        color: lh.power < 0.2 ? WARN : INK,
        role: "hud",
      });
      const hints: Record<string, string> = {
        desk: "ui.lodge.desk",
        left: "ui.lodge.left",
        right: "ui.lodge.right",
        hatch: "ui.lodge.hatch",
        monitor: "ui.lodge.monitor",
      };
      text(c, hints[lh.view]!, W / 2, H - 46, 24, { color: DIM, role: "hud" });
      if (lh.view === "left" || lh.view === "right" || lh.view === "hatch")
        text(c, lh.shut[lh.view] ? "ui.shutter.down" : "ui.shutter.up", W / 2, H - 90, 26, {
          color: lh.shut[lh.view] ? WARN : INK,
          role: "hud",
        });
      if (lh.view === "monitor") {
        const cam = building.cameras[lh.cam];
        if (cam) text(c, cam.name, 60, 92, 26, { anchor: "l", color: "#cfe8cf", role: "hud" });
        text(c, "ui.cam.rec", W - 60, 92, 24, {
          anchor: "r",
          color: "#e05050",
          alpha: tick % 60 < 30 ? 1 : 0.2,
          role: "hud",
        });
      }
      if (lh.dead) text(c, "ui.power.out", W / 2, H / 2 + 120, 30, { color: WARN, role: "hud" });
      for (const lamp of s.cues().lamps)
        text(
          c,
          `ui.lamp.${lamp}`,
          lamp === "left" ? 40 : lamp === "right" ? W - 40 : W / 2,
          H / 2,
          28,
          {
            anchor: lamp === "left" ? "l" : lamp === "right" ? "r" : "c",
            color: "#ff4a3a",
            alpha: tick % 30 < 20 ? 1 : 0.35,
            role: "hud",
          },
        );
      return;
    }
    const task = s.currentTask();
    const flash = taskFlash > 0 && tick % 20 < 14;
    text(c, task ? task.text : "ui.go-lodge", 40, 44, 24, {
      anchor: "l",
      color: flash ? "#9be8a8" : INK,
      role: "hud",
    });
    // the room's name, for a moment, on the way in
    const zone = s.roomNow ? building.zoneById(s.roomNow) : null;
    const open = !s.monitor && !s.hidden;
    if (open && zone && s.roomFor < 2.6)
      text(c, zone.name, W / 2, 130, 30, {
        color: "#efe2c2",
        alpha: Math.min(1, (2.6 - s.roomFor) * 2, s.roomFor * 4),
        role: "heading",
      });
    if (open && sneakOn)
      text(c, "ui.sneaking", 40, H - 30, 18, { anchor: "l", color: DIM, role: "small" });
    // what every button does, always at the foot of the screen
    if (open)
      text(c, "ui.keys", W - 40, H - 30, 16, {
        anchor: "r",
        color: DIM,
        alpha: 0.75,
        role: "small",
      });
    if (task && (s.stuck > 60 || save.helper))
      text(c, task.hint, 40, 78, 20, { anchor: "l", color: DIM, role: "small" });
    if (s.has("torch")) {
      text(c, "ui.battery", W - 40, 80, 20, {
        anchor: "r",
        args: [Math.round(s.battery * 100)],
        color: s.battery < 0.15 ? WARN : DIM,
        role: "small",
      });
      // the torch's button, always in sight while there is a torch to switch
      text(c, s.torchOn ? "ui.torch-off" : "ui.torch-on", W - 40, 110, 18, {
        anchor: "r",
        color: DIM,
        role: "small",
      });
    }
    if (s.monitor) {
      const cam = building.cameras[s.monitorCam];
      if (cam) text(c, cam.name, 60, 92, 26, { anchor: "l", color: "#cfe8cf", role: "hud" });
      text(c, "ui.monitor.hint", W / 2, H - 46, 22, { color: DIM, role: "hud" });
      return;
    }
    if (s.hidden) {
      text(c, "ui.hidden", W / 2, H - 46, 22, { color: DIM, role: "hud" });
      return;
    }
    const fo = s.focus();
    if (fo) {
      if (fo.kind === "door") {
        const open = s.open(fo.index) > 0.5;
        text(c, open ? "ui.door.shut" : "ui.door.open", W / 2, H - 70, 24, {
          color: INK,
          role: "hud",
        });
      } else text(c, fo.it.prompt, W / 2, H - 70, 24, { color: INK, role: "hud" });
    }
    s.subs.forEach((sub, i) =>
      text(c, sub.key, W / 2, H - 140 - i * 36, 24, { color: "#efe6d2", role: "story" }),
    );
  }

  function readingView(c: Canvas, s: NightSim): void {
    const r = s.reading!;
    text(c, r.key, W / 2, H / 2 - 30, 28, {
      args: [...r.args],
      color: "#e9dfca",
      wrap: 820,
      role: "body",
    });
    text(c, "ui.close", W / 2, H - 50, 22, { color: DIM, role: "hud" });
  }

  function panelView(c: Canvas, s: NightSim): void {
    const pn = s.panel!;
    const p = pn.puzzle;
    text(c, p.title, W / 2, 150, 34, { color: INK, role: "heading" });
    if (p.kind === "sequence") {
      const parts = p.parts ?? [];
      parts.forEach((key, i) => {
        const x = W / 2 + (i - (parts.length - 1) / 2) * 200;
        const chosen = pn.values.indexOf(i);
        text(c, key, x, 360, 24, {
          color: i === pn.sel ? "#ffe9b0" : chosen >= 0 ? DIM : INK,
          role: "menu",
        });
        if (chosen >= 0) text(c, "ui.digit", x, 410, 28, { args: [chosen + 1], color: WARN });
      });
    } else {
      for (let i = 0; i < p.length; i++) {
        const x = W / 2 + (i - (p.length - 1) / 2) * 90;
        const v = pn.values[i]!;
        const key = p.kind === "keypad" ? "ui.digit" : v ? "ui.switch.up" : "ui.switch.down";
        text(c, key, x, 360, p.kind === "keypad" ? 64 : 40, {
          args: [v],
          color: i === pn.sel ? "#ffe9b0" : INK,
          role: "title",
        });
        if (i === pn.sel) text(c, "ui.caret", x, 420, 28, { color: "#ffe9b0" });
      }
    }
    if (pn.wrong > 0) text(c, "ui.wrong", W / 2, 480, 26, { color: "#e07a5a", alpha: pn.wrong });
    text(c, p.kind === "sequence" ? "ui.panel.sequence" : "ui.panel.hint", W / 2, H - 50, 22, {
      color: DIM,
      role: "hud",
    });
  }

  function menuRows(
    c: Canvas,
    rows: { key: string; args?: TextArg[] }[],
    top: number,
    step: number,
  ): void {
    rows.forEach((row, i) => {
      const on = i === cursor;
      text(c, row.key, W / 2, top + i * step, on ? 34 : 30, {
        ...(row.args ? { args: row.args } : {}),
        color: on ? "#f3e3bd" : DIM,
        alpha: on ? 1 : 0.8,
        role: "menu",
      });
    });
  }

  function buildFrame(): FrameScene3D {
    const c: Canvas = { texts: [], hud: [] };
    let camera: Camera3D = titleCamera();
    let objects: Object3D[] = [];
    let room: RoomFrame | undefined;
    let dim = 0;
    const s = sim;
    const inNight =
      s && (screen === "night" || screen === "pause" || screen === "caught" || screen === "found");
    if (s && inNight) {
      const lh = s.lastHour;
      const cctv = s.monitor || lh?.view === "monitor";
      camera = cctv ? cctvCamera(s.monitor ? s.monitorCam : (lh?.cam ?? 0)) : eyeCamera(s);
      const camFloor = cctv
        ? (building.cameras[s.monitor ? s.monitorCam : (lh?.cam ?? 0)]?.f ?? s.f)
        : s.f;
      objects = objectsFor(s, camFloor);
      room = roomFor(s, camFloor, cctv, camera);
      if (screen === "night") {
        if (s.reading) {
          dim = 0.75;
          readingView(c, s);
        } else if (s.panel) {
          dim = 0.7;
          panelView(c, s);
        } else nightHud(c, s);
      }
    } else {
      // the menus look at the building, lamps on
      room = {
        floor: storyFile.title.from[2] ?? 0,
        off: [],
        flicker: building.fixtures.filter((f) => f.flicker > 0).map((f) => f.index),
        doors: building.doors.map((d) => (d.open || d.kind === "plain" ? 1 : 0)),
        alarm: [],
        torch: { on: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, power: 1 },
        view: "eye",
        static: 0,
        grain: 0.4,
        vignette: 0.7,
        chroma: 0,
        sounds3d: [],
        ambience: null,
        tension: 0,
        scare: 0,
      };
    }
    switch (screen) {
      case "title":
        dim = 0.35;
        text(c, "game.title", W / 2, 170, 72, { color: "#efe2c2", role: "title" });
        text(c, "ui.subtitle", W / 2, 240, 24, { color: DIM, role: "story" });
        menuRows(
          c,
          [
            {
              key: save.night === 0 && !save.done.length ? "ui.menu.begin" : "ui.menu.continue",
              args: [save.night + 1],
            },
            { key: "ui.menu.night", args: [nightIndex + 1] },
            { key: save.helper ? "ui.menu.helper.on" : "ui.menu.helper.off" },
            { key: "ui.menu.leave" },
          ],
          380,
          62,
        );
        text(c, "ui.choose", W / 2, H - 46, 22, { color: DIM, role: "hud" });
        if (gentle)
          text(c, "ui.gentle", W - 40, H - 46, 20, { anchor: "r", color: DIM, role: "small" });
        break;
      case "story":
        dim = 0.85;
        text(c, storyPanels[storyIndex] ?? "", W / 2, H / 2 - 40, 30, {
          color: "#e9dfca",
          wrap: 860,
          role: "story",
        });
        text(c, "ui.next", W / 2, H - 50, 22, { color: DIM, alpha: pulse(), role: "hud" });
        break;
      case "card": {
        dim = 0.88;
        const n = night();
        text(c, "ui.card.night", W / 2, 150, 28, {
          args: [nightIndex + 1],
          color: DIM,
          role: "heading",
        });
        text(c, n.title, W / 2, 230, 60, { color: "#efe2c2", role: "title" });
        text(c, n.subtitle, W / 2, 300, 26, { color: INK, role: "story" });
        text(c, n.adds, W / 2, 380, 24, { color: WARN, wrap: 760, role: "body" });
        text(c, "ui.card.controls", W / 2, 520, 20, { color: DIM, wrap: 900, role: "small" });
        text(c, "ui.card.go", W / 2, H - 50, 24, { color: INK, alpha: pulse(), role: "hud" });
        break;
      }
      case "pause": {
        // the journal: the menu on the left, the night's tasks under it, the map on the right
        dim = 0.8;
        text(c, "ui.paused", 250, 90, 48, { color: "#efe2c2", role: "title" });
        const rows = [
          "ui.menu.resume",
          "ui.menu.retry",
          save.helper ? "ui.menu.helper.on" : "ui.menu.helper.off",
          "ui.menu.quit",
        ];
        rows.forEach((key, i) => {
          const on = i === cursor;
          text(c, key, 250, 170 + i * 48, on ? 30 : 26, {
            color: on ? "#f3e3bd" : DIM,
            role: "menu",
          });
        });
        if (s) {
          text(c, "ui.journal.tasks", 60, 390, 22, { anchor: "l", color: DIM, role: "heading" });
          const now = s.currentTask()?.id ?? null;
          s.night.tasks.forEach((t, i) => {
            const done = s.taskDone(t.id);
            text(c, t.text, 60, 428 + i * 32, 19, {
              anchor: "l",
              color: t.id === now ? "#f3e3bd" : done ? "#6f8a6f" : DIM,
              alpha: done || t.id === now ? 1 : 0.6,
              wrap: 440,
              role: "small",
            });
          });
          const now2 = s.currentTask();
          if (now2)
            text(c, now2.hint, 60, 428 + s.night.tasks.length * 32 + 20, 18, {
              anchor: "l",
              color: "#c9b98f",
              wrap: 440,
              role: "story",
            });
        }
        break;
      }
      case "found": {
        dim = 0.9;
        const id = s?.caughtBy ?? "";
        const th = threats[id];
        text(c, "ui.found", W / 2, 200, 56, { color: "#e4c9a4", role: "title" });
        if (th) {
          text(c, th.name, W / 2, 290, 30, { color: INK, role: "heading" });
          text(c, th.rule, W / 2, 360, 24, { color: DIM, wrap: 760, role: "body" });
        }
        text(c, "ui.found.retry", W / 2, H - 90, 26, {
          color: INK,
          alpha: foundFor > 0.8 ? pulse() : 0.3,
          role: "hud",
        });
        text(c, "ui.found.quit", W / 2, H - 50, 20, { color: DIM, role: "hud" });
        break;
      }
      case "dawn": {
        dim = 0.9;
        const n = night();
        text(c, "ui.dawn", W / 2, 140, 56, { color: "#f1dcae", role: "title" });
        text(c, n.dawn, W / 2, 320, 26, { color: INK, wrap: 860, role: "story" });
        if (s) {
          text(c, "ui.dawn.stats", W / 2, 520, 20, {
            args: [s.stats.notes, s.stats.hides, s.stats.bangs],
            color: DIM,
            role: "small",
          });
        }
        text(c, "ui.continue", W / 2, H - 50, 24, { color: INK, alpha: pulse(), role: "hud" });
        break;
      }
      case "end":
        dim = 0.92;
        storyFile.credits.forEach((k, i) =>
          text(c, k, W / 2, 140 + i * 40, 24, { color: INK, role: "body" }),
        );
        text(c, "ui.continue", W / 2, H - 50, 24, { color: INK, alpha: pulse(), role: "hud" });
        break;
    }
    const frame: FrameScene3D = {
      type: "frame3d",
      tick,
      camera,
      objects,
      effects: [],
      markers: [],
      engine: { pitch: 0, volume: 0 },
      texts: c.texts,
      hud: c.hud,
      sounds,
      overlay: { fade: clamp(fade, 0, 1), dim },
      minimap: false,
      ...(room ? { room } : {}),
    };
    return frame;
  }

  // ---- the pilot -----------------------------------------------------------------------------------
  /**
   * The game's own autopilot: walks to the next thing the work order needs, opens doors on the
   * way, reads what it finds, works panels from the clue it has read, hides from what it can see
   * and keeps the lodge's shutters down when a door lamp lights. It knows only what a player could
   * (decision 9), with one exception for now: panel answers come from the puzzle seed (it does
   * not yet read the clue text).
   */
  function pilot(): PadState {
    const s = sim;
    if (!s) return { ...NO_BUTTONS, a: tick % 20 === 0 };
    if (screen !== "night") return { ...NO_BUTTONS, a: tick % 20 === 0 };
    if (s.reading) return { ...NO_BUTTONS, a: tick % 10 === 0 };
    if (s.panel) return panelPilot(s);
    if (s.phase === "lasthour") return lodgePilot(s);
    if (s.hidden) {
      const near = s.cues().heard.some((h) => h.d < 6);
      return { ...NO_BUTTONS, a: !near && tick % 30 === 0 };
    }
    if (s.monitor) return { ...NO_BUTTONS, b: true };
    const target = pilotTarget(s);
    if (!target) return NO_BUTTONS;
    if (pilotWait > 0) {
      pilotWait--;
      return NO_BUTTONS;
    }
    // facing the thing it wants: use it
    const fo = s.focus();
    if (fo && fo.kind === "interact" && fo.it.id === target.id && tick % 8 === 0) {
      pilotWait = 6;
      return { ...NO_BUTTONS, a: true };
    }
    const leg = legToward(s, target);
    const { gx, gz, path } = waypointTo(s, leg);
    // a shut door on the way: open it
    if (fo && fo.kind === "door" && s.open(fo.index) < 0.5) {
      const d = building.doors[fo.index]!;
      const onPath = path.some((p) => cellOf(p[0]) === d.x && cellOf(p[1]) === d.y);
      // press once and let it swing (a second press would shut it again)
      if (onPath && tick % 10 === 0) {
        pilotWait = 45;
        return { ...NO_BUTTONS, a: true };
      }
    }
    let a = Math.atan2(gx - s.x, gz - s.z) - s.yaw;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    // a stair is walked onto, not stopped short of
    const near = leg.stair ? 9 : Math.hypot(target.x - s.x, target.z - s.z);
    const turnOnly = Math.abs(a) > 0.6 || (near < 1.3 && Math.abs(a) > 0.2);
    return {
      ...NO_BUTTONS,
      left: a < -0.06,
      right: a > 0.06,
      up: !turnOnly && near > 1.0,
      b: !s.torchOn && s.battery > 0.1 && tick % 30 === 0,
    };
  }

  function pilotTarget(s: NightSim): { id: string; x: number; z: number; f: number } | null {
    let best: { id: string; x: number; z: number; f: number } | null = null;
    let bestD = Infinity;
    const want = s.currentTask() === null ? "desk" : null;
    for (const it of s.night.interact) {
      if ((it.once !== false && s.used.has(it.id)) || !s.cond(it.if)) continue;
      if (it.kind === "hide" || it.kind === "exit") continue;
      if (want ? it.kind !== "desk" : it.kind === "desk") continue;
      if (it.puzzle && s.solved.has(it.puzzle)) continue;
      // only what moves the night on: a puzzle, the desk, or a new flag or item
      const useful =
        it.kind === "desk" ||
        (it.puzzle !== undefined && !s.solved.has(it.puzzle)) ||
        it.do.some((e) => ("flag" in e && !s.flags.has(e.flag)) || ("give" in e && !s.has(e.give)));
      if (!useful) continue;
      const p = s.placeOf(it);
      // another floor counts as far: finish this one first
      const d = Math.hypot(p.x - s.x, p.z - s.z) + (p.f === s.f ? 0 : 1000);
      if (d < bestD) {
        bestD = d;
        best = { id: it.id, x: p.x, z: p.z, f: p.f };
      }
    }
    return best;
  }

  /**
   * Where to walk for a target: the target itself on this floor, or else the end of the stair
   * that leads toward its floor (directly, or by way of another floor).
   */
  function legToward(
    s: NightSim,
    target: { x: number; z: number; f: number },
  ): { x: number; z: number; stair: boolean } {
    if (target.f === s.f) return { x: target.x, z: target.z, stair: false };
    let via: { x: number; z: number } | null = null;
    for (const st of building.stairs)
      for (const [from, to] of [
        [st.a, st.b],
        [st.b, st.a],
      ] as const) {
        if (from.f !== s.f) continue;
        if (to.f === target.f) return { x: from.x, z: from.z, stair: true };
        via ??= { x: from.x, z: from.z };
      }
    return via ? { ...via, stair: true } : { x: target.x, z: target.z, stair: false };
  }

  /**
   * The next point to head for on the way to `target`: the farthest point of the path in clear
   * sight (both shoulders), so it cuts corners a little and never turns back for the centre of the
   * cell it is in. The pilot walks to it and the compass points at it.
   */
  function waypointTo(
    s: NightSim,
    target: { x: number; z: number },
  ): { gx: number; gz: number; path: (readonly [number, number])[] } {
    const path =
      pathOn(building, { open: () => 1 }, s.f, s.x, s.z, target.x, target.z, KEEPER) ?? [];
    if (path.length <= 1) return { gx: target.x, gz: target.z, path };
    for (let k = path.length - 1; k >= 1; k--) {
      const p = path[k]!;
      const dx = p[0] - s.x;
      const dz = p[1] - s.z;
      const l = Math.hypot(dx, dz) || 1;
      const ox = (-dz / l) * 0.3;
      const oz = (dx / l) * 0.3;
      if (
        k === 1 ||
        (walkClear(building, s, s.f, s.x + ox, s.z + oz, p[0] + ox, p[1] + oz, KEEPER) &&
          walkClear(building, s, s.f, s.x - ox, s.z - oz, p[0] - ox, p[1] - oz, KEEPER))
      )
        return { gx: p[0], gz: p[1], path };
    }
    return { gx: target.x, gz: target.z, path };
  }

  function panelPilot(s: NightSim): PadState {
    const pn = s.panel!;
    const ans = puzzleAnswer(pn.puzzle, save.puzzles);
    if (tick % 6 !== 0) return NO_BUTTONS;
    if (pn.puzzle.kind === "sequence") {
      const want = ans[pn.values.length]!;
      if (pn.sel !== want) return { ...NO_BUTTONS, right: true };
      return { ...NO_BUTTONS, a: true };
    }
    const wrongAt = pn.values.findIndex((v, i) => v !== ans[i]);
    if (wrongAt < 0) return { ...NO_BUTTONS, a: true };
    if (pn.sel !== wrongAt) return { ...NO_BUTTONS, right: true };
    return { ...NO_BUTTONS, up: true };
  }

  function lodgePilot(s: NightSim): PadState {
    const lh = s.lastHour!;
    if (tick % 8 !== 0) return NO_BUTTONS;
    const lamps = s.cues().lamps;
    const wantShut = (side: "left" | "right" | "hatch"): boolean =>
      lamps.includes(side) || s.threats.some((t) => t.door === side && t.mode === "visit");
    for (const side of ["left", "right", "hatch"] as const) {
      if (wantShut(side) !== lh.shut[side]) {
        if (lh.view === side) return { ...NO_BUTTONS, a: true };
        if (side === "hatch")
          return lh.view === "desk"
            ? { ...NO_BUTTONS, down: true }
            : { ...NO_BUTTONS, [lh.view === "left" ? "right" : "left"]: true };
        if (lh.view === "hatch") return { ...NO_BUTTONS, up: true };
        if (lh.view === "monitor") return { ...NO_BUTTONS, down: true };
        return { ...NO_BUTTONS, [side === "left" ? "left" : "right"]: true };
      }
    }
    return NO_BUTTONS;
  }

  // ---- the bot's view ------------------------------------------------------------------------------
  const test: GameUnderTest = {
    levels: () => [...order],
    start(level: string, opts: StartOptions) {
      bot = true;
      botAssist = opts.assist?.invulnerable === true;
      const i = order.indexOf(level);
      startNight(i < 0 ? 0 : i, opts.seed);
      fade = 0;
    },
    step(p: PadState) {
      padNow = p;
      pad.update(p);
      tick++;
      sounds = [];
      if (screen === "night" && sim) stepNight(nightIntent(sim));
      else if (screen === "found" && sim) {
        sim = sim.retry();
        screen = "night";
      }
    },
    status(): GameStatus {
      const s = sim;
      if (!s)
        return {
          outcome: screen === "dawn" ? "won" : "playing",
          level: nightId(),
          time: 0,
          progress: screen === "dawn" ? 1 : 0,
          hurt: 0,
        };
      return {
        outcome: s.phase === "dawn" || screen === "dawn" ? "won" : "playing",
        level: nightId(),
        time: s.t,
        progress: s.progress(),
        hurt: s.stats.catches + s.stats.repelled,
      };
    },
    pilot,
    facts() {
      const s = sim;
      return {
        screen,
        night: nightId(),
        nights: order.length,
        phase: s?.phase ?? "",
        hour: s ? Math.floor(s.clock) : 0,
        task: s?.currentTask()?.id ?? "",
        tasks: s?.night.tasks.length ?? 0,
        threats: s?.threats.length ?? 0,
        awake: s?.threats.filter((t) => t.awake).length ?? 0,
        torch: s?.torchOn ?? false,
        battery: Math.round((s?.battery ?? 0) * 100),
        power: Math.round((s?.lastHour?.power ?? 1) * 100),
        hidden: s?.hidden !== null && s?.hidden !== undefined,
        floor: s?.f ?? 0,
        x: Math.round((s?.x ?? 0) * 10) / 10,
        z: Math.round((s?.z ?? 0) * 10) / 10,
        gentle,
        helper: save.helper,
        bot,
      };
    },
    scene() {
      return lastFrame ?? buildFrame();
    },
    depth(): LevelDepth | null {
      const s = sim;
      if (!s) return null;
      return nightDepth(building, s.night, threats, s);
    },
  };

  return {
    test,
    step(p: PadState): StepOutput {
      padNow = p;
      pad.update(p);
      tick++;
      fade = Math.max(0, fade - 1 / 40);
      sounds = [];
      updateScreen();
      const scenes: StepOutput["scenes"] = [];
      if (pendingLevel) {
        scenes.push(pendingLevel);
        pendingLevel = null;
      }
      lastFrame = buildFrame();
      scenes.push(lastFrame);
      const out: { scenes: typeof scenes; save?: unknown; exit?: boolean } = { scenes };
      if (leave) out.exit = true;
      if (saveDirty) {
        saveDirty = false;
        out.save = save;
      }
      return out;
    },
  };
};

export { NO_INTENT };
void DEG;
