/**
 * The racing family: everything between "the game's data" and "a scene each step". Screens
 * (title, home, cups, time trial, garage, options, tour, race, results, cup end, pause), the
 * save, the helper settings and the bot's test interface live here; the race itself is
 * `race.ts`. A game supplies data and a one-line `defineRacing` module (see GUIDE.md).
 */
import { DATA_SCHEMAS } from "../package/data-schemas.ts";
import type { GameStatus, GameUnderTest, LevelDepth, StartOptions } from "../bot/interface.ts";
import { type PadState, NO_BUTTONS, createPadReader } from "../core/input.ts";
import { clamp } from "../core/math.ts";
import type { GameInstance, RuntimeContext, RuntimeFactory, StepOutput } from "../core/runtime.ts";
import type { HudIcon, SceneText } from "../scene/protocol.ts";
import type {
  FrameScene3D,
  LevelScene3D,
  Marker,
  Object3D,
  ObjectState,
  SceneEffect3D,
} from "../scene/protocol3d.ts";
import type { TextArg } from "../text/table.ts";
import type { Environment } from "../world3d/schema.ts";
import { type CupRun, addRace, cupStandings, newCupRun, pointsFor } from "./cup.ts";
import type {
  CupsFile,
  ItemsFile,
  KartPart,
  Racer as RacerData,
  RacingStory,
  TrackData,
  Tuning,
} from "./data.ts";
import { type RunCounts, depthProblems, emptyRun, trackDepth } from "./depth.ts";
import { DEFAULT_DRIVER, drive } from "./driver.ts";
import { type RacingSave, cleanSave, isOwned, statsFor } from "./garage.ts";
import {
  type Camera,
  type ChaseState,
  TOUR_SECONDS,
  newChase,
  orbitCamera,
  stepChase,
  tourCamera,
} from "./camera3d.ts";
import { type Race, type Racer, createRace } from "./race.ts";
import { levelSceneFor } from "./scene-build.ts";
import { footprint } from "./camera-clear.ts";
import type { ModelsFile } from "../models/schema.ts";
import { type Controls, DT, NO_CONTROLS, resolveTuning } from "./vehicle.ts";
import { checkTrack } from "./track-check.ts";
import { buildTrack } from "./track.ts";
import { type V3, add, dist, mul } from "./vec3.ts";

export interface RacingDefinition {
  readonly family: "racing";
  /** Story sequences (in `story.json`) shown the first time the game starts and after the last cup. */
  readonly intro?: string;
  readonly ending?: string;
}

type Screen =
  | "title"
  | "story"
  | "home"
  | "cups"
  | "trial"
  | "garage"
  | "options"
  | "tour"
  | "race"
  | "result"
  | "cupend"
  | "pause";

const stem = (path: string): string => (path.split("/").pop() ?? path).replace(/\.json$/, "");
const SEAT_PARTS = ["body", "wheels", "paint", "flag"] as const;
const COLORS = [
  "#ff5a5a",
  "#4aa8ff",
  "#ffd84a",
  "#6bd96b",
  "#ff8fd0",
  "#b48bff",
  "#ff9a3c",
  "#40d6c8",
];

interface Canvas {
  texts: SceneText[];
  hud: HudIcon[];
}

interface GarageOption {
  id: string;
  name: string;
  owned: boolean;
  price: number;
  /** Won as a cup's prize: not for sale. */
  prize: boolean;
}
interface GarageRow {
  kind: "racer" | "body" | "wheels" | "paint" | "flag";
  options: GarageOption[];
  index: number;
}

/**
 * Seconds the human leads the best other racer by (negative: behind the first to finish). A racer
 * still running is estimated from the distance it has left and its speed.
 */
function raceLead(r: Race): number {
  const total = r.laps * r.track.length;
  const eta = (o: Racer): number =>
    o.finished ? o.finishTime : r.time + Math.max(0, total - o.total) / Math.max(8, o.v.u);
  let best = Infinity;
  for (const o of r.racers) if (o !== r.human) best = Math.min(best, eta(o));
  return best === Infinity ? 0 : best - eta(r.human);
}

/** Rivals within two seconds of the human, front or back (at the human's speed, at least 8 m/s). */
function racersNear(r: Race): number {
  const reach = 2 * Math.max(8, r.human.v.u);
  return r.racers.filter((o) => o !== r.human && Math.abs(o.total - r.human.total) < reach).length;
}

export const createRacingRuntime: RuntimeFactory = (ctx: RuntimeContext): GameInstance => {
  const def = ctx.definition as RacingDefinition;
  if (!def || def.family !== "racing") throw new Error("not a racing game");

  // ---- data ----------------------------------------------------------------------------------
  const tracks = new Map<string, TrackData>();
  let racers: Record<string, RacerData> = {};
  let karts: Record<string, KartPart> = {};
  let cups: CupsFile | null = null;
  let items: ItemsFile | null = null;
  let tuning: Tuning = {};
  let story: RacingStory = { sequences: {} };
  const envs: Record<string, Environment> = {};
  let models: ModelsFile = {};
  // a scattered model's sideways reach (a library model's is LIB_SIZE's): kept off the road
  const reach = new Map<string, number>();
  const reachOf = (model: string): number => {
    let r = reach.get(model);
    if (r === undefined) reach.set(model, (r = models[model] ? footprint(models[model]).r : 0));
    return r;
  };
  for (const [path, schema] of Object.entries(ctx.schemas)) {
    // the data was checked when the package was built; parsing again fills in the defaults
    const checked = DATA_SCHEMAS[schema]?.safeParse(ctx.data[path]);
    const data = checked ? (checked.success ? checked.data : null) : ctx.data[path];
    if (data === null) throw new Error(`${path} does not match ${schema}`);
    if (schema === "racing.track") tracks.set(stem(path), data as TrackData);
    else if (schema === "racing.racers")
      racers = { ...racers, ...(data as Record<string, RacerData>) };
    else if (schema === "racing.karts") karts = { ...karts, ...(data as Record<string, KartPart>) };
    else if (schema === "racing.cups") cups = data as CupsFile;
    else if (schema === "racing.items") items = data as ItemsFile;
    else if (schema === "racing.tuning") tuning = data as Tuning;
    else if (schema === "racing.story") story = data as RacingStory;
    else if (schema === "environments") Object.assign(envs, data as Record<string, Environment>);
    else if (schema === "models") models = { ...models, ...(data as ModelsFile) };
  }
  if (!cups) throw new Error("no cups");
  const cupsFile: CupsFile = cups;
  const racerIds = Object.keys(racers);
  if (racerIds.length < 2) throw new Error("not enough racers");
  const kartsByKind = (kind: string): string[] =>
    Object.keys(karts).filter((k) => karts[k]!.kind === kind);
  const trackIds = [...tracks.keys()].sort();
  // the time-trial list follows the cups (the way through the game), not the alphabet
  const trialIds = [
    ...new Set([...cupsFile.order.flatMap((c) => cupsFile.cups[c]?.tracks ?? []), ...trackIds]),
  ].filter((id) => tracks.has(id));
  const firstTrack =
    tracks.get(cupsFile.cups[cupsFile.order[0]!]?.tracks[0] ?? trackIds[0]!) ??
    tracks.get(trackIds[0]!)!;
  const tune = resolveTuning(tuning);

  const firstRacer = racerIds.find((r) => racers[r]!.secret !== true) ?? racerIds[0]!;
  const save: RacingSave = cleanSave(ctx.save, {
    racer: firstRacer,
    body: racers[firstRacer]!.kart,
    wheels: racers[firstRacer]!.wheels,
    paint: racers[firstRacer]!.paint,
    flag: racers[firstRacer]!.flag,
    cup: cupsFile.order[0]!,
  });
  if (!racers[save.racer]) save.racer = firstRacer;
  for (const kind of SEAT_PARTS) {
    if (karts[save[kind]]?.kind !== kind) save[kind] = kartsByKind(kind)[0] ?? save[kind];
  }
  let saveDirty = false;
  const changed = (): void => {
    saveDirty = true;
  };

  // ---- state ---------------------------------------------------------------------------------
  const pad = createPadReader();
  let padNow: PadState = NO_BUTTONS;
  let screen: Screen = "title";
  let fade = 0.4;
  let cursor = 0;
  let tick = 0;
  let leave = false;
  let bot = false;
  let botAssist = ctx.assist.invulnerable;
  let seedCounter = ctx.seed;
  let sounds: string[] = [];
  let effects: SceneEffect3D[] = [];
  let pendingLevel: LevelScene3D | null = null;
  let lastFrame: FrameScene3D | null = null;

  let race: Race | null = null;
  let raceTrackId = "";
  let raceNoteAt: number | null = null;
  let chase: ChaseState = newChase();
  let camera: Camera = orbitCamera([0, 0, 0], 0);
  let cupRun: CupRun | null = null;
  let cupSel = Math.max(0, cupsFile.order.indexOf(save.cup));
  let classSel = Math.min(save.cls, cupsFile.classes.length - 1);
  let trialSel = 0;
  let trialMode = false;
  let run: RunCounts = emptyRun();
  let steerV = 0;
  let tourT = 0;
  let finishedAt = -1;
  let resultRows: { id: string; time: number; points: number; place: number }[] = [];
  let resultInfo = { coins: 0, bonus: 0, newBest: false, time: 0, lap: 0, place: 0 };
  let cupInfo = { place: 0, rewardPart: "", gold: false, standings: [] as string[] };
  let storyPanels: RacingStory["sequences"][string] = [];
  let storyIndex = 0;
  let storyNext: () => void = () => {};
  let lastOrder: string[] = [];
  let hazAng: number[] = [];
  let pilotAcc = 0;
  let pilotRoute = 0;
  let spinsNow = 0;
  /** The option each garage row is looking at (not always the fitted one: a part to buy). */
  let garageSel: (number | undefined)[] = [];

  const sound = (name: string): void => {
    if (!sounds.includes(name) && sounds.length < 12) sounds.push(name);
  };

  // ---- the player's kart, rivals' karts ------------------------------------------------------
  const partOf = (id: string): KartPart | undefined => karts[id];
  type Kit = { body: string; wheels: string; paint: string; flag: string };
  const kitFor = (id: string, human: boolean): Kit => {
    if (human) return { body: save.body, wheels: save.wheels, paint: save.paint, flag: save.flag };
    const r = racers[id]!;
    return { body: r.kart, wheels: r.wheels, paint: r.paint, flag: r.flag };
  };
  const statsOf = (id: string, human: boolean) => {
    const kit = kitFor(id, human);
    return statsFor(racers[id]!, [
      partOf(kit.body),
      partOf(kit.wheels),
      partOf(kit.paint),
      partOf(kit.flag),
    ]);
  };

  // ---- starting a race -------------------------------------------------------------------------
  function buildRoster(human: string, cupId: string | null, finalRace: boolean): string[] {
    const others = racerIds.filter((r) => r !== human && racers[r]!.secret !== true);
    const field = [human, ...others.slice(0, 7)];
    const rival = cupId ? cupsFile.cups[cupId]?.rival : undefined;
    if (finalRace && rival && racers[rival] && !field.includes(rival))
      field[field.length - 1] = rival;
    return field;
  }

  function startRace(
    trackId: string,
    opts: { cup: boolean; klass: number; itemsOn: boolean; seed: number },
  ): void {
    const data = tracks.get(trackId);
    if (!data) throw new Error("no such track");
    raceTrackId = trackId;
    const klass = cupsFile.classes[clamp(opts.klass, 0, cupsFile.classes.length - 1)]!;
    let field: string[];
    if (opts.cup && cupRun) {
      const finalRace = cupRun.raceIndex === (cupsFile.cups[cupRun.cup]?.tracks.length ?? 1) - 1;
      const roster = buildRoster(save.racer, cupRun.cup, finalRace);
      const pts = (id: string): number => cupRun?.points[id] ?? 0;
      field = [...roster].sort((a, b) => pts(b) - pts(a));
      if (cupRun.raceIndex === 0) {
        field = roster.filter((r) => r !== save.racer);
        field.splice(Math.min(4, field.length), 0, save.racer);
      }
    } else {
      field = trialMode ? [save.racer] : buildRoster(save.racer, null, false);
    }
    const setups = field.map((id) => ({
      id,
      human: id === save.racer,
      stats: statsOf(id, id === save.racer),
      kind: racers[id]!.kind,
      skill: racers[id]!.skill,
      personality: racers[id]!.personality,
    }));
    race = createRace({
      track: data,
      racers: setups,
      klass: {
        speed: klass.speed,
        skill: klass.skill,
        catchUp: klass.catchUp,
        mistakes: klass.mistakes,
      },
      tuning,
      items,
      pace:
        (Object.values(cupsFile.cups).find((c) => c.tracks.includes(trackId))?.pace ?? 0) *
          klass.cupStep +
        data.rivalPace,
      itemsOn: opts.itemsOn && !trialMode,
      seed: opts.seed,
      assist: { autoGas: bot ? false : save.auto, steering: bot ? false : save.steer },
      invulnerable: bot ? botAssist : false,
      countdown: tune.countdown,
    });
    run = emptyRun();
    chase = newChase();
    hazAng = race.hazards.map(() => 0);
    steerV = 0;
    finishedAt = -1;
    pilotAcc = 0;
    raceNoteAt = null;
    pendingLevel = levelSceneFor(data, race.track, envs[data.environment], data.music, reachOf);
    fade = 0.5;
    if (bot) screen = "race";
    else {
      screen = "tour";
      tourT = 0;
    }
  }

  // ---- results and the save -------------------------------------------------------------------
  function finishRace(): void {
    const r = race;
    if (!r) return;
    // let the rest finish quickly so the table is complete
    let guard = 0;
    while (r.phase !== "done" && guard++ < 3000) r.step(NO_CONTROLS);
    const order = r.standings();
    lastOrder = order.map((x) => x.setup.id);
    const human = r.human;
    const place = human.place;
    resultRows = order.map((x) => ({
      id: x.setup.id,
      time: x.finishTime,
      points: pointsFor(cupsFile.points, x.place),
      place: x.place,
    }));
    const bonus = Math.max(0, 9 - place * 2) * 2;
    const got = human.coins;
    save.coins = clamp(save.coins + got + bonus, 0, 99999);
    let newBest = false;
    if (trialMode) {
      const total = Math.round(human.finishTime * 100);
      const prev = save.best[raceTrackId];
      if (prev === undefined || total < prev) {
        save.best[raceTrackId] = clamp(total, 1, 99999);
        newBest = true;
      }
    }
    resultInfo = {
      coins: got,
      bonus,
      newBest,
      time: human.finishTime,
      lap: Number.isFinite(human.bestLap) ? human.bestLap : 0,
      place,
    };
    if (cupRun) {
      cupRun.coins += got + bonus;
      addRace(cupRun, cupsFile, lastOrder, place);
    }
    changed();
    sound(place <= 3 ? "win" : "pop");
    screen = "result";
    cursor = 0;
    fade = 0.3;
  }

  function endCup(): void {
    if (!cupRun) return;
    const standings = cupStandings(cupRun, lastOrder);
    const place = standings.indexOf(save.racer) + 1;
    const key = `${cupRun.cup}.${cupsFile.classes[cupRun.klass]!.id}`;
    const old = save.medal[key];
    const medal = clamp(place, 1, 4);
    if (old === undefined || medal < old) save.medal[key] = medal;
    const cupId = cupRun.cup;
    const reward = Object.entries(karts).find(([, p]) => p.reward === cupId)?.[0] ?? "";
    cupInfo = { place, rewardPart: place === 1 ? reward : "", gold: place === 1, standings };
    const lastCup = cupsFile.order[cupsFile.order.length - 1];
    if (place === 1 && cupId === lastCup) save.end = true;
    changed();
    screen = "cupend";
    cursor = 0;
    fade = 0.3;
  }

  // ---- drawing helpers ---------------------------------------------------------------------------
  const text = (
    c: Canvas,
    key: string,
    x: number,
    y: number,
    size: number,
    anchor: "l" | "c" | "r" = "c",
    args?: TextArg[],
    color?: string,
    alpha?: number,
  ): void => {
    c.texts.push({
      key,
      x,
      y,
      space: "screen",
      anchor,
      size,
      ...(args ? { args } : {}),
      ...(color ? { color } : {}),
      ...(alpha !== undefined ? { alpha } : {}),
    });
  };
  const hint = (
    c: Canvas,
    key: string,
    x: number,
    y: number,
    anchor: "l" | "c" | "r" = "c",
  ): void => {
    if (ctx.textKeys.has(key)) text(c, key, x, y, 24, anchor, undefined, "#e6eef8", 0.92);
  };
  const panel = (c: Canvas, look: string, x: number, y: number, scale = 1, alpha = 1): void => {
    c.hud.push({ look, x, y, scale, alpha });
  };
  const pulse = (): number => 0.55 + 0.45 * Math.sin(tick / 16);

  function menuRows(
    c: Canvas,
    rows: { key: string; args?: TextArg[]; value?: { key: string } }[],
    top: number,
    step: number,
    x = 640,
  ): void {
    rows.forEach((row, i) => {
      const y = top + i * step;
      const sel = i === cursor;
      if (sel) panel(c, "panel-row", x, y - 10, 1, 0.85);
      text(
        c,
        row.key,
        row.value ? x - 250 : x,
        y,
        sel ? 40 : 34,
        row.value ? "l" : "c",
        row.args,
        sel ? "#ffffff" : "#cfe0f2",
      );
      if (row.value)
        text(
          c,
          row.value.key,
          x + 250,
          y,
          sel ? 40 : 34,
          "r",
          undefined,
          sel ? "#ffe27a" : "#cfe0f2",
        );
    });
  }

  // ---- the kart objects --------------------------------------------------------------------------
  function kartObject(
    id: string,
    human: boolean,
    pose: { pos: V3; fwd: V3; up: V3 },
    state: ObjectState,
    speed: number,
    steer: number,
    t: number,
    index: number,
  ): Object3D {
    const kit = kitFor(id, human);
    const r = racers[id]!;
    const parts = [partOf(kit.wheels)?.model, r.model, partOf(kit.flag)?.model].filter(
      (m): m is string => typeof m === "string",
    );
    return {
      id: `k${index}`,
      model: partOf(kit.body)?.model ?? kit.body,
      parts,
      x: pose.pos[0],
      y: pose.pos[1],
      z: pose.pos[2],
      f: pose.fwd as unknown as [number, number, number],
      u: pose.up as unknown as [number, number, number],
      state,
      tint: partOf(kit.paint)?.color ?? r.tint,
      tint2: r.tint2,
      t,
      speed,
      steer,
    };
  }
  const stateOf = (r: Racer): ObjectState => {
    const v = r.v;
    if (v.spin > 0) return "spin";
    if (!v.grounded) return "air";
    if (v.boost > 0) return "boost";
    if (v.driftDir !== 0) return "drift";
    return "drive";
  };
  /** A pose at a place on a road, for things that sit on it (boxes, coins, hazards). */
  const placeAt = (r: Race, road: number, s: number, lat: number): { pos: V3; fwd: V3; up: V3 } => {
    const probe = {
      ...r.human,
      v: {
        ...r.human.v,
        road,
        s,
        lat,
        grounded: true,
        spin: 0,
        phi: 0,
        spinAngle: 0,
        rescue: 0,
        vy: 0,
      },
    } as Racer;
    return r.pose(probe);
  };

  function raceObjects(r: Race): Object3D[] {
    const out: Object3D[] = [];
    const t = tick / 60;
    for (const k of r.racers) {
      out.push(
        kartObject(
          k.setup.id,
          k.setup.human,
          r.pose(k),
          k.v.rescue > 0 ? "air" : stateOf(k),
          k.v.u,
          k.v.steer,
          t,
          k.index,
        ),
      );
    }
    const hp = r.pose(r.human).pos;
    const near = (p: V3, d: number): boolean => dist(p, hp) < d;
    if (items) {
      let i = 0;
      for (const b of r.items.boxes) {
        const id = i++;
        if (b.respawn > 0) continue;
        const f = placeAt(r, b.road, b.s, b.lat);
        if (near(f.pos, 170))
          out.push({
            id: `b${id}`,
            model: items.box,
            x: f.pos[0],
            y: f.pos[1] + 1.3,
            z: f.pos[2],
            f: [0, 0, 1],
            u: [0, 1, 0],
            t,
          });
      }
      i = 0;
      for (const a of r.items.coins) {
        const id = i++;
        if (a.taken) continue;
        const f = placeAt(r, a.road, a.s, a.lat);
        if (near(f.pos, 120))
          out.push({
            id: `a${id}`,
            model: items.coin,
            x: f.pos[0],
            y: f.pos[1] + 0.9,
            z: f.pos[2],
            f: [0, 0, 1],
            u: [0, 1, 0],
            t,
          });
      }
      for (const d of r.items.dropped) {
        const f = placeAt(r, d.road, d.s, d.lat);
        const model = items.models[d.kind === "puddle" ? "puddle" : "puff"];
        if (model)
          out.push({
            id: `d${d.id}`,
            model,
            x: f.pos[0],
            y: f.pos[1] + 0.8,
            z: f.pos[2],
            f: f.fwd as unknown as [number, number, number],
            u: [0, 1, 0],
            t,
          });
      }
    }
    r.hazards.forEach((hz, i) => {
      const f = placeAt(r, hz.road, hz.s, hz.lat);
      if (!near(f.pos, 200)) return;
      hazAng[i] = (hazAng[i] ?? 0) + ((hz.on ? 1 : 0) - (hazAng[i] ?? 0)) * 0.12;
      let fwd = f.fwd as unknown as [number, number, number];
      let up = f.up as unknown as [number, number, number];
      let pos = f.pos;
      if (hz.data.kind === "drawbridge") {
        // the deck lies in the span when down and swings up from its near end when raised
        const len = (hz.data.to ?? hz.s + 12) - hz.s;
        const mid = placeAt(r, hz.road, hz.s + len / 2, 0);
        const a = hazAng[i]! * 1.25;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const shifted = add(mid.pos, mul(mid.fwd, -(len / 2) * (1 - ca)));
        pos = [shifted[0], shifted[1] + (len / 2) * sa, shifted[2]];
        fwd = [
          mid.fwd[0] * ca + mid.up[0] * sa,
          mid.fwd[1] * ca + mid.up[1] * sa,
          mid.fwd[2] * ca + mid.up[2] * sa,
        ];
        up = [
          mid.up[0] * ca - mid.fwd[0] * sa,
          mid.up[1] * ca - mid.fwd[1] * sa,
          mid.up[2] * ca - mid.fwd[2] * sa,
        ];
      }
      out.push({
        id: `h${i}`,
        model: hz.data.model,
        x: pos[0],
        y: pos[1],
        z: pos[2],
        f: fwd,
        u: up,
        t,
        state: hz.on ? "boost" : "idle",
      });
    });
    return out;
  }

  function raceEffects(r: Race): SceneEffect3D[] {
    const out: SceneEffect3D[] = [];
    const hp = r.pose(r.human).pos;
    for (const k of r.racers) {
      if (out.length > 40) break;
      const p = r.pose(k).pos;
      if (dist(p, hp) > 60) continue;
      const v = k.v;
      if (v.spin > 0 && tick % 8 === 0)
        out.push({ name: "stars", x: p[0], y: p[1] + 1.6, z: p[2] });
      if (v.boost > 0 && tick % 2 === 0)
        out.push({ name: "boost", x: p[0], y: p[1] + 0.5, z: p[2] });
      if (v.driftDir !== 0 && tick % 3 === 0)
        out.push({
          name: v.driftLevel > 0 ? "sparks" : "skid",
          x: p[0],
          y: p[1] + 0.2,
          z: p[2],
          color:
            v.driftLevel >= 3
              ? "#ffd84a"
              : v.driftLevel === 2
                ? "#ff8a3c"
                : v.driftLevel === 1
                  ? "#4aa8ff"
                  : "#ffffff",
        });
      if (v.grounded && v.u > 8 && tick % 4 === 0) {
        if (v.surface === 1 || v.surface === 2 || v.surface === 3)
          out.push({ name: "dust", x: p[0], y: p[1] + 0.2, z: p[2] });
        else if (v.surface === 5) out.push({ name: "snow-spray", x: p[0], y: p[1] + 0.2, z: p[2] });
        else if (v.surface === 7) out.push({ name: "splash", x: p[0], y: p[1] + 0.1, z: p[2] });
      }
    }
    if (r.human.finished && tick % 4 === 0)
      out.push({ name: "confetti", x: hp[0], y: hp[1] + 3, z: hp[2] });
    return out;
  }

  const markers = (r: Race): Marker[] =>
    r.racers.map((k) => ({
      road: k.v.road,
      s: k.v.s,
      lat: k.v.lat,
      color: k.setup.human ? "#ffffff" : (COLORS[k.index % COLORS.length] ?? "#ffffff"),
      player: k.setup.human,
    }));

  const tName = (id: string): { key: string } => ({ key: racers[id]?.name ?? id });

  function stageObjects(t: number): Object3D[] {
    const a = t * 0.35;
    const fwd: [number, number, number] = [Math.sin(a), 0, Math.cos(a)];
    return [
      kartObject(
        save.racer,
        true,
        { pos: [0, 0, 0], fwd, up: [0, 1, 0] },
        "idle",
        0,
        Math.sin(t) * 0.4,
        t,
        0,
      ),
    ];
  }

  // ---- menus data ----------------------------------------------------------------------------------
  function bestMedal(cupId: string): number {
    let best = 0;
    for (const [k, v] of Object.entries(save.medal))
      if (k.startsWith(`${cupId}.`)) best = best === 0 ? v : Math.min(best, v);
    return best;
  }
  function cupLocked(i: number): boolean {
    if (i === 0) return false;
    return bestMedal(cupsFile.order[i - 1]!) === 0;
  }
  function trackLocked(id: string): boolean {
    for (let i = 0; i < cupsFile.order.length; i++)
      if (cupsFile.cups[cupsFile.order[i]!]!.tracks.includes(id)) return cupLocked(i);
    return false;
  }
  function garageRows(): GarageRow[] {
    const rows: GarageRow[] = [];
    const rOpts = racerIds
      .filter((id) => racers[id]!.secret !== true || save.end)
      .map((id) => ({ id, name: racers[id]!.name, owned: true, price: 0, prize: false }));
    const pick = (row: number, options: GarageOption[], id: string): number =>
      Math.min(
        options.length - 1,
        garageSel[row] ??
          Math.max(
            0,
            options.findIndex((o) => o.id === id),
          ),
      );
    rows.push({ kind: "racer", options: rOpts, index: pick(0, rOpts, save.racer) });
    for (const kind of SEAT_PARTS) {
      const opts = kartsByKind(kind).map((id) => ({
        id,
        name: karts[id]!.name,
        owned: isOwned(karts[id]!, id, save),
        price: karts[id]!.price,
        prize: karts[id]!.reward !== undefined,
      }));
      rows.push({ kind, options: opts, index: pick(rows.length, opts, save[kind]) });
    }
    return rows;
  }
  const onOff = (v: boolean): { key: string } => ({ key: v ? "ui.on" : "ui.off" });
  const optionRows = (): { key: string; value?: { key: string } }[] => [
    { key: "ui.opt.auto", value: onOff(save.auto) },
    { key: "ui.opt.steer", value: onOff(save.steer) },
    { key: "ui.opt.back" },
  ];
  const pauseRows = (): { key: string; value?: { key: string } }[] => [
    { key: "ui.resume" },
    { key: "ui.restart" },
    { key: "ui.opt.auto", value: onOff(save.auto) },
    { key: "ui.opt.steer", value: onOff(save.steer) },
    { key: "ui.quit" },
  ];

  // ---- screens: the frame -----------------------------------------------------------------------
  function drawStats(c: Canvas): void {
    const s = statsOf(save.racer, true);
    const names: [string, number][] = [
      ["ui.stat.speed", s.speed],
      ["ui.stat.accel", s.accel],
      ["ui.stat.handling", s.handling],
      ["ui.stat.drift", s.drift],
      ["ui.stat.offroad", s.offroad],
      ["ui.stat.weight", s.weight],
    ];
    names.forEach(([key, v], i) => {
      text(c, key, 60, 440 + i * 36, 26, "l", undefined, "#cfe0f2");
      c.hud.push({ look: `bar-${clamp(Math.round(v), 0, 5)}`, x: 380, y: 430 + i * 36 });
    });
  }

  function drawRaceHud(c: Canvas, r: Race, paused: boolean): void {
    const h = r.human;
    // the count, the GO and the first hint belong to the race, not to the pause menu over it
    if (paused) {
      // nothing here
    } else if (r.phase === "countdown") {
      const n = Math.ceil(r.countdown);
      if (n > 0) text(c, "ui.count", 640, 300, 160, "c", [n], "#ffffff", 0.95);
    } else if (r.time < 1.2) text(c, "ui.go", 640, 300, 160, "c", undefined, "#7dffb0");
    const lapNo = clamp(Math.floor(h.total / r.track.length) + 1, 1, r.laps);
    if (!trialMode) text(c, "ui.place", 70, 70, 76, "l", [h.place, r.racers.length], "#ffffff");
    text(c, "ui.lap", 1230, 50, 40, "r", [lapNo, r.laps], "#ffffff");
    text(c, "ui.time", 1230, 100, 34, "r", [r.time], "#e6eef8");
    text(c, "ui.coins", 70, 130, 30, "l", [h.coins], "#ffd84a");
    if (items && h.item) {
      panel(c, "panel-item", 640, 70, 1, 0.9);
      c.hud.push({ look: `item-${h.item}`, x: 640, y: 70 });
    }
    if (r.note && raceNoteAt !== null && !paused)
      text(
        c,
        r.note,
        640,
        200,
        40,
        "c",
        undefined,
        "#ffe27a",
        clamp(3.5 - (r.time - raceNoteAt), 0, 1),
      );
    if (h.wrongWay > 1.2 && !paused)
      text(c, "ui.wrongway", 640, 240, 56, "c", undefined, "#ff7a7a");
    if (h.finished) text(c, "ui.finish", 640, 300, 120, "c", undefined, "#ffe27a");
    else if (r.time < 9 && !paused) hint(c, "ui.hint.race", 640, 685);
  }

  function buildFrame(): FrameScene3D {
    const c: Canvas = { texts: [], hud: [] };
    let objects: Object3D[];
    let cam: Camera = camera;
    let overlay: FrameScene3D["overlay"] = { fade, dim: 0 };
    let mini = false;
    let mark: Marker[] = [];
    let engine = { pitch: 1, volume: 0 };
    const t = tick / 60;
    const r = race;
    const raceScreen =
      screen === "race" || screen === "tour" || screen === "pause" || screen === "result";
    if (raceScreen && r) {
      objects = raceObjects(r);
      mini = screen === "race" || screen === "pause";
      mark = markers(r);
      if (screen === "race" || screen === "pause") {
        const h = r.human;
        engine = {
          pitch: 0.6 + 0.9 * clamp(h.v.u / Math.max(1, h.h.top), 0, 1.3),
          volume: screen === "race" && r.phase !== "countdown" ? 0.35 : 0.15,
        };
        drawRaceHud(c, r, screen === "pause");
      }
    } else {
      objects = stageObjects(t);
      cam =
        screen === "garage"
          ? orbitCamera([0, 0, 0], 0.6, 5.2, 1.8, 0)
          : orbitCamera([screen === "title" ? 0 : 2.2, 0, 0], t, 7, 2.2, 0.12);
    }
    switch (screen) {
      case "title":
        text(c, "game.title", 640, 150, 92, "c");
        text(c, "ui.start", 640, 590, 38, "c", undefined, "#ffffff", pulse());
        hint(c, "ui.leave", 640, 670);
        break;
      case "story": {
        const p = storyPanels[Math.min(storyIndex, storyPanels.length - 1)];
        if (p) {
          overlay = { fade, dim: 0.35 };
          panel(c, "panel-wide", 640, 560, 1, 0.92);
          panel(c, p.look, 200, 540, 2.2);
          text(c, p.text, 760, 545, 34, "c");
          hint(c, "ui.skip", 60, 690, "l");
          text(c, "ui.continue", 1220, 690, 24, "r", undefined, "#ccddee", pulse());
        }
        break;
      }
      case "home":
        text(c, "game.title", 640, 90, 60, "c");
        menuRows(
          c,
          [
            { key: "ui.home.cups" },
            { key: "ui.home.trial" },
            { key: "ui.home.garage" },
            { key: "ui.home.options" },
          ],
          250,
          80,
          880,
        );
        text(c, "ui.coins", 1230, 50, 30, "r", [save.coins], "#ffd84a");
        hint(c, "ui.choose", 640, 680);
        break;
      case "cups": {
        text(c, "ui.cups.title", 640, 70, 56, "c");
        cupsFile.order.forEach((id, i) => {
          const y = 190 + i * 100;
          const sel = i === cupSel;
          if (sel) panel(c, "panel-row", 640, y - 12, 1.2, 0.9);
          const locked = cupLocked(i);
          text(
            c,
            cupsFile.cups[id]!.name,
            340,
            y,
            sel ? 44 : 36,
            "l",
            undefined,
            locked ? "#7f8da0" : sel ? "#ffffff" : "#cfe0f2",
          );
          if (locked) text(c, "ui.cup.locked", 940, y, 30, "r", undefined, "#7f8da0");
          else {
            const m = bestMedal(id);
            if (m) text(c, `ui.medal.${m}`, 940, y, 30, "r", undefined, "#ffe27a");
          }
        });
        text(c, "ui.class", 640, 520, 34, "c", [{ key: cupsFile.classes[classSel]!.name }]);
        text(
          c,
          save.noItems.includes(cupsFile.order[cupSel]!) ? "ui.items.off" : "ui.items.on",
          640,
          570,
          30,
          "c",
        );
        hint(c, "ui.cups.hint", 640, 650);
        hint(c, "ui.back", 60, 690, "l");
        break;
      }
      case "trial": {
        text(c, "ui.trial.title", 640, 70, 56, "c");
        const per = 6;
        const page = Math.floor(trialSel / per);
        trialIds.slice(page * per, page * per + per).forEach((id, i) => {
          const idx = page * per + i;
          const y = 180 + i * 80;
          const sel = idx === trialSel;
          const locked = trackLocked(id);
          if (sel) panel(c, "panel-row", 640, y - 12, 1.2, 0.9);
          text(
            c,
            tracks.get(id)!.title,
            330,
            y,
            sel ? 40 : 34,
            "l",
            undefined,
            locked ? "#7f8da0" : sel ? "#ffffff" : "#cfe0f2",
          );
          const best = save.best[id];
          if (locked) text(c, "ui.cup.locked", 950, y, 28, "r", undefined, "#7f8da0");
          else if (best !== undefined) text(c, "ui.best", 950, y, 28, "r", [best / 100], "#ffe27a");
        });
        hint(c, "ui.choose", 640, 650);
        hint(c, "ui.back", 60, 690, "l");
        break;
      }
      case "garage": {
        text(c, "ui.garage.title", 640, 60, 52, "c");
        text(c, "ui.coins", 1230, 50, 30, "r", [save.coins], "#ffd84a");
        const rows = garageRows();
        rows.forEach((row, i) => {
          const y = 360 + i * 62;
          const sel = i === cursor;
          if (sel) panel(c, "panel-row", 880, y - 10, 1, 0.9);
          const opt = row.options[row.index]!;
          text(
            c,
            `ui.row.${row.kind}`,
            600,
            y,
            sel ? 34 : 30,
            "l",
            undefined,
            sel ? "#ffffff" : "#cfe0f2",
          );
          text(c, opt.name, 920, y, sel ? 36 : 32, "c", undefined, sel ? "#ffe27a" : "#cfe0f2");
          if (sel) {
            text(c, "ui.prev", 760, y, 30, "c");
            text(c, "ui.next", 1080, y, 30, "c");
          }
          if (!opt.owned && opt.prize) text(c, "ui.prize", 1230, y, 24, "r", undefined, "#7dffb0");
          else if (!opt.owned)
            text(
              c,
              "ui.price",
              1230,
              y,
              24,
              "r",
              [opt.price],
              save.coins >= opt.price ? "#ffd84a" : "#ff9a9a",
            );
        });
        const cur = rows[cursor]!;
        const o = cur.options[cur.index]!;
        text(
          c,
          o.owned
            ? "ui.equip"
            : o.prize
              ? "ui.prize.hint"
              : save.coins >= o.price
                ? "ui.buy"
                : "ui.too-dear",
          880,
          680,
          28,
          "c",
          undefined,
          "#ffffff",
          pulse(),
        );
        drawStats(c);
        hint(c, "ui.back", 60, 690, "l");
        break;
      }
      case "options":
        text(c, "ui.options.title", 640, 80, 56, "c");
        menuRows(c, optionRows(), 250, 90, 640);
        hint(c, "ui.choose", 640, 660);
        hint(c, "ui.back", 60, 690, "l");
        break;
      case "tour":
        text(
          c,
          tracks.get(raceTrackId)!.title,
          640,
          110,
          64,
          "c",
          undefined,
          "#ffffff",
          Math.min(1, tourT * 1.2),
        );
        text(c, "ui.skip", 640, 650, 26, "c", undefined, "#e6eef8", 0.9);
        break;
      case "result":
        overlay = { fade, dim: 0.6 };
        text(c, "ui.result.title", 640, 60, 56, "c");
        panel(c, "panel-tall", 640, 380, 1, 0.92);
        resultRows.forEach((row, i) => {
          const y = 130 + i * 52;
          const me = row.id === save.racer;
          text(
            c,
            "ui.result.row",
            330,
            y,
            34,
            "l",
            [row.place, tName(row.id)],
            me ? "#ffe27a" : "#e6eef8",
          );
          if (cupRun)
            text(c, "ui.points", 760, y, 30, "r", [row.points], me ? "#ffe27a" : "#cfe0f2");
          if (i === 0 || me)
            text(c, "ui.time", 940, y, 30, "r", [row.time], me ? "#ffe27a" : "#cfe0f2");
        });
        text(c, "ui.reward", 640, 575, 28, "c", [resultInfo.coins + resultInfo.bonus], "#ffd84a");
        if (resultInfo.newBest) text(c, "ui.new-best", 640, 615, 30, "c", undefined, "#7dffb0");
        text(c, "ui.continue", 640, 670, 30, "c", undefined, "#ccddee", pulse());
        break;
      case "cupend":
        overlay = { fade, dim: 0.35 };
        text(c, "ui.cupend.title", 640, 70, 56, "c", undefined, "#ffe27a");
        text(c, `ui.medal.${clamp(cupInfo.place, 1, 4)}`, 640, 140, 44, "c", undefined, "#ffffff");
        panel(c, "panel-tall", 640, 400, 0.86, 0.9);
        cupInfo.standings.forEach((id, i) => {
          const me = id === save.racer;
          text(
            c,
            "ui.result.row",
            420,
            210 + i * 46,
            30,
            "l",
            [i + 1, tName(id)],
            me ? "#ffe27a" : "#e6eef8",
          );
          text(
            c,
            "ui.points",
            860,
            210 + i * 46,
            30,
            "r",
            [cupRun?.points[id] ?? 0],
            me ? "#ffe27a" : "#cfe0f2",
          );
        });
        if (cupInfo.rewardPart)
          text(
            c,
            "ui.unlocked",
            640,
            600,
            30,
            "c",
            [{ key: partOf(cupInfo.rewardPart)?.name ?? cupInfo.rewardPart }],
            "#7dffb0",
          );
        text(c, "ui.continue", 640, 670, 30, "c", undefined, "#ccddee", pulse());
        break;
      case "pause":
        overlay = { fade: 0, dim: 0.55 };
        text(c, "ui.paused", 640, 120, 64, "c");
        menuRows(c, pauseRows(), 240, 75, 640);
        // above the host's controls bar, which fills the bottom of the screen
        hint(c, "ui.pause.hint", 640, 610);
        break;
      case "race":
        overlay = { fade, dim: 0 };
        break;
    }
    return {
      type: "frame3d",
      tick,
      camera: cam,
      objects,
      effects,
      markers: mark,
      engine,
      texts: c.texts,
      hud: c.hud,
      sounds,
      overlay,
      minimap: mini,
    };
  }

  // ---- screens: input ----------------------------------------------------------------------------------
  const selectDir = (): { dx: number; dy: number } => ({
    dx: pad.pressed("right") ? 1 : pad.pressed("left") ? -1 : 0,
    dy: pad.pressed("down") ? 1 : pad.pressed("up") ? -1 : 0,
  });

  function playStory(name: string | undefined, then: () => void): void {
    const seq = name ? story.sequences[name] : undefined;
    if (!name || !seq || seq.length === 0) {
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
  }

  const menuLevel = (): LevelScene3D => ({
    type: "level3d",
    environment: firstTrack.environment,
    roads: [],
    parts: [],
    scenery: [],
    music: firstTrack.music,
  });

  function goto(next: Screen): void {
    screen = next;
    cursor = 0;
    fade = 0.3;
    if (next === "garage") garageSel = [];
    if (
      next !== "race" &&
      next !== "tour" &&
      next !== "pause" &&
      next !== "result" &&
      next !== "cupend"
    )
      pendingLevel = menuLevel();
  }

  function readControls(): Controls {
    const target = pad.axisX;
    const rate =
      target !== 0 ? (steerV !== 0 && Math.sign(target) !== Math.sign(steerV) ? 12 : 7) : 10;
    if (target !== 0) steerV = clamp(steerV + Math.sign(target - steerV) * rate * DT, -1, 1);
    else steerV = Math.abs(steerV) <= rate * DT ? 0 : steerV - Math.sign(steerV) * rate * DT;
    return {
      steer: steerV,
      gas: padNow.a ? 1 : 0,
      brake: padNow.b ? 1 : 0,
      drift: padNow.l || padNow.r,
    };
  }

  const EVENT_SOUND: Readonly<Record<string, string>> = {
    tick: "pop",
    go: "go",
    pickup: "pickup",
    pad: "swoosh",
    boost: "sparkle",
    use: "pop",
    coin: "ding",
    lap: "lap-bell",
    finish: "win",
    spin: "hurt",
    wall: "boing",
    bump: "pop",
    land: "boing",
    rescue: "fall",
    "drift-level": "ding",
    "start-boost": "sparkle",
    hit: "hurt",
  };

  function recordRaceEvents(r: Race): void {
    for (const e of r.events.splice(0)) {
      if (e.racer === r.human.index || e.kind === "tick" || e.kind === "go") {
        const s = EVENT_SOUND[e.kind];
        if (s) sound(s);
      }
      if (e.racer !== r.human.index) continue;
      if (e.kind === "pad") run.pads++;
      else if (e.kind === "boost") run.driftBoosts++;
      else if (e.kind === "land") run.landings++;
      else if (e.kind === "hazard") run.hazardHits++;
      else if (e.kind === "spin") run.spins++;
      else if (e.kind === "lap" && r.note) raceNoteAt = r.time;
    }
    const h = r.human.v;
    const id = r.track.roads[h.road]!.id;
    if (h.road > 0 && !run.branchesDriven.includes(id)) run.branchesDriven.push(id);
    const sn = String(h.surface);
    if (!run.surfacesDriven.includes(sn)) run.surfacesDriven.push(sn);
  }

  function raceStep(c: Controls, wantItem: boolean, lookBack: boolean): void {
    const r = race;
    if (!r) return;
    r.step(c);
    if (wantItem && r.human.item && r.phase !== "countdown") r.use(r.human);
    recordRaceEvents(r);
    if (r.layoutChanged) {
      r.layoutChanged = false;
      const data = tracks.get(raceTrackId)!;
      pendingLevel = levelSceneFor(data, r.track, envs[data.environment], data.music, reachOf);
      fade = Math.max(fade, 0.4);
    }
    chaseCamera(r, lookBack);
  }

  function chaseCamera(r: Race, lookBack: boolean): void {
    const k = r.human;
    const pose = r.pose(k);
    camera = stepChase(
      chase,
      {
        pos: pose.pos,
        fwd: pose.fwd,
        roadFwd: pose.frame.fwd,
        up: pose.up,
        speed: k.v.u,
        top: k.h.top,
        boosting: k.v.boost > 0,
        airborne: !k.v.grounded,
        lookBack,
        back: tune.cameraBack,
        height: tune.cameraUp,
        fov: tune.fov,
        bump: k.v.spin > 0 ? 0.5 : 0,
      },
      DT,
    );
  }

  function equip(kind: GarageRow["kind"], id: string): void {
    save[kind] = id;
    changed();
  }

  function updateScreen(): void {
    const d = selectDir();
    switch (screen) {
      case "title":
        if (pad.pressed("b")) {
          sound("swoosh");
          leave = true;
        } else if (pad.pressed("a") || pad.pressed("start")) {
          sound("ding");
          if (def.intro && !save.seen.includes(def.intro)) playStory(def.intro, () => goto("home"));
          else goto("home");
        }
        break;
      case "story":
        if (pad.pressed("start") || pad.pressed("b")) storyNext();
        else if (pad.pressed("a")) {
          sound("pop");
          storyIndex++;
          if (storyIndex >= storyPanels.length) storyNext();
        }
        break;
      case "home":
        if (d.dy) {
          cursor = (cursor + d.dy + 4) % 4;
          sound("pop");
        }
        if (pad.pressed("b")) {
          sound("swoosh");
          goto("title");
        } else if (pad.pressed("a") || pad.pressed("start")) {
          sound("ding");
          const to: Screen[] = ["cups", "trial", "garage", "options"];
          goto(to[cursor]!);
        }
        break;
      case "cups": {
        const n = cupsFile.order.length;
        if (d.dy) {
          cupSel = (cupSel + d.dy + n) % n;
          sound("pop");
        }
        if (d.dx) {
          classSel = (classSel + d.dx + cupsFile.classes.length) % cupsFile.classes.length;
          save.cls = classSel;
          changed();
          sound("pop");
        }
        if (pad.pressed("x")) {
          const id = cupsFile.order[cupSel]!;
          const i = save.noItems.indexOf(id);
          if (i >= 0) save.noItems.splice(i, 1);
          else save.noItems.push(id);
          changed();
          sound("pop");
        }
        if (pad.pressed("b")) {
          sound("swoosh");
          goto("home");
        } else if (pad.pressed("a") || pad.pressed("start")) {
          if (cupLocked(cupSel)) sound("hurt");
          else {
            sound("go");
            const id = cupsFile.order[cupSel]!;
            save.cup = id;
            changed();
            trialMode = false;
            cupRun = newCupRun(
              cupsFile,
              id,
              classSel,
              !save.noItems.includes(id),
              buildRoster(save.racer, id, false),
            );
            startRace(cupsFile.cups[id]!.tracks[0]!, {
              cup: true,
              klass: classSel,
              itemsOn: cupRun.itemsOn,
              seed: seedCounter++,
            });
          }
        }
        break;
      }
      case "trial": {
        const n = trialIds.length;
        if (d.dy) {
          trialSel = (trialSel + d.dy + n) % n;
          sound("pop");
        }
        if (pad.pressed("b")) {
          sound("swoosh");
          goto("home");
        } else if (pad.pressed("a") || pad.pressed("start")) {
          const id = trialIds[trialSel]!;
          if (trackLocked(id)) sound("hurt");
          else {
            sound("go");
            trialMode = true;
            cupRun = null;
            startRace(id, { cup: false, klass: classSel, itemsOn: false, seed: seedCounter++ });
          }
        }
        break;
      }
      case "garage": {
        const rows = garageRows();
        if (d.dy) {
          cursor = (cursor + d.dy + rows.length) % rows.length;
          sound("pop");
        }
        const row = rows[cursor]!;
        if (d.dx) {
          row.index = (row.index + d.dx + row.options.length) % row.options.length;
          garageSel[cursor] = row.index;
          const o = row.options[row.index]!;
          if (o.owned) equip(row.kind, o.id);
          sound("pop");
        }
        if (pad.pressed("a")) {
          const o = row.options[row.index]!;
          if (o.owned) {
            equip(row.kind, o.id);
            sound("ding");
          } else if (!o.prize && save.coins >= o.price) {
            save.coins -= o.price;
            save.own.push(o.id);
            equip(row.kind, o.id);
            sound("sparkle");
          } else sound("hurt");
        }
        if (pad.pressed("b") || pad.pressed("start")) {
          sound("swoosh");
          goto("home");
        }
        break;
      }
      case "options":
        if (d.dy) {
          cursor = (cursor + d.dy + 3) % 3;
          sound("pop");
        }
        if (pad.pressed("b") || pad.pressed("start")) {
          sound("swoosh");
          goto("home");
        } else if (pad.pressed("a") || d.dx) {
          sound("ding");
          if (cursor === 0) save.auto = !save.auto;
          else if (cursor === 1) save.steer = !save.steer;
          else goto("home");
          changed();
        }
        break;
      case "tour": {
        tourT += DT;
        const r = race;
        if (r) camera = tourCamera(r.track, tourT);
        if (tourT >= TOUR_SECONDS || pad.pressed("a") || pad.pressed("start") || pad.pressed("b")) {
          screen = "race";
          fade = 0.3;
          chase = newChase();
          if (r) chaseCamera(r, false);
        }
        break;
      }
      case "race": {
        const r = race;
        if (!r) break;
        if (pad.pressed("start") && !bot) {
          goto("pause");
          break;
        }
        raceStep(readControls(), pad.pressed("x"), padNow.y);
        if (r.human.finished) {
          if (finishedAt < 0) finishedAt = r.time;
          if (r.time - finishedAt > 2.6 && !bot) finishRace();
        }
        break;
      }
      case "result":
        if (pad.pressed("a") || pad.pressed("start")) {
          sound("ding");
          if (cupRun && cupRun.raceIndex < cupsFile.cups[cupRun.cup]!.tracks.length) {
            startRace(cupsFile.cups[cupRun.cup]!.tracks[cupRun.raceIndex]!, {
              cup: true,
              klass: cupRun.klass,
              itemsOn: cupRun.itemsOn,
              seed: seedCounter++,
            });
          } else if (cupRun) endCup();
          else {
            race = null;
            goto("home");
          }
        } else if (pad.pressed("b")) {
          sound("swoosh");
          race = null;
          cupRun = null;
          goto("home");
        }
        break;
      case "cupend":
        if (pad.pressed("a") || pad.pressed("start") || pad.pressed("b")) {
          sound("ding");
          const ending = def.ending;
          const finale =
            cupInfo.gold &&
            cupRun?.cup === cupsFile.order[cupsFile.order.length - 1] &&
            ending !== undefined &&
            !save.seen.includes(ending);
          const back = (): void => {
            race = null;
            cupRun = null;
            goto("home");
          };
          if (finale) playStory(ending, back);
          else back();
        }
        break;
      case "pause": {
        const rows = pauseRows();
        if (d.dy) {
          cursor = (cursor + d.dy + rows.length) % rows.length;
          sound("pop");
        }
        if (pad.pressed("start") || pad.pressed("b")) {
          screen = "race";
          fade = 0;
          break;
        }
        if (pad.pressed("a") || d.dx) {
          sound("ding");
          if (cursor === 0) {
            screen = "race";
            fade = 0;
          } else if (cursor === 1) {
            if (pad.pressed("a"))
              startRace(raceTrackId, {
                cup: cupRun !== null,
                klass: cupRun?.klass ?? classSel,
                itemsOn: cupRun?.itemsOn ?? false,
                seed: seedCounter++,
              });
          } else if (cursor === 2 || cursor === 3) {
            if (cursor === 2) save.auto = !save.auto;
            else save.steer = !save.steer;
            changed();
            if (race) Object.assign(race.cfg.assist, { autoGas: save.auto, steering: save.steer });
          } else if (pad.pressed("a")) {
            race = null;
            cupRun = null;
            goto("home");
          }
        }
        break;
      }
    }
  }

  // ---- the bot's view -----------------------------------------------------------------------------------
  const levelIds: string[] = [];
  for (const id of trackIds) {
    levelIds.push(id);
    for (const k of cupsFile.classes)
      if (k.id !== cupsFile.classes[1]?.id) levelIds.push(`${id}:${k.id}`);
  }
  const test: GameUnderTest = {
    levels: () => levelIds,
    start(level: string, opts: StartOptions) {
      const [trackId, cls] = level.split(":");
      bot = true;
      botAssist = opts.assist?.invulnerable === true;
      pilotRoute = opts.seed & 3;
      let k = cupsFile.classes.findIndex((c) => c.id === cls);
      if (k < 0) k = Math.min(1, cupsFile.classes.length - 1);
      trialMode = false;
      cupRun = null;
      save.racer = firstRacer;
      startRace(trackId!, { cup: false, klass: k, itemsOn: true, seed: opts.seed });
      screen = "race";
      fade = 0;
      spinsNow = 0;
    },
    step(p: PadState) {
      padNow = p;
      pad.update(p);
      tick++;
      sounds = [];
      if (screen === "race" && race) {
        const was = race.human.v.spin > 0;
        raceStep(readControls(), pad.pressed("x"), p.y);
        if (!was && race.human.v.spin > 0) spinsNow++;
      }
    },
    status(): GameStatus {
      const r = race;
      if (!r) return { outcome: "playing", level: raceTrackId, time: 0, progress: 0, hurt: 0 };
      return {
        outcome: r.human.finished ? "won" : "playing",
        level: raceTrackId,
        time: r.time,
        progress: clamp((r.human.total + r.track.length) / ((r.laps + 1) * r.track.length), 0, 1),
        hurt: spinsNow,
      };
    },
    pilot(): PadState {
      const r = race;
      if (!r) return NO_BUTTONS;
      const h = r.human;
      const v = h.v;
      const road = r.track.roads[v.road]!;
      // which branches to take this run: bit 0 shortcuts and splits, bit 1 secrets
      let aim = 0;
      for (const b of r.track.branches) {
        if (!b.open || v.road !== 0) continue;
        const ahead = (b.data.from - v.s + r.track.length) % r.track.length;
        const take = b.data.kind === "secret" ? (pilotRoute & 2) !== 0 : (pilotRoute & 1) !== 0;
        const w = road.width[Math.floor(v.s / road.h) % road.n]!;
        // a split opens gently, so the pilot commits to its side sooner and holds it a little past
        // the fork, until the kart is on the branch road
        const lead = b.data.kind === "split" ? 90 : 45;
        const hold = b.data.kind === "split" ? 50 : 0;
        const past = (v.s - b.data.from + r.track.length) % r.track.length;
        if (ahead < lead || past < hold)
          aim = take ? (b.data.entry === "right" ? 1 : -1) * (w / 2 - 2.2) : 0;
      }
      let cap: number | undefined;
      let avoid = 0;
      for (const hz of r.hazards) {
        if (hz.road !== v.road) continue;
        const ahead = hz.s - v.s;
        if (ahead < -2 || ahead > 38) continue;
        if ((hz.data.kind === "gate" || hz.data.kind === "drawbridge") && hz.on)
          cap = Math.min(cap ?? 99, Math.max(3, (ahead - 6) / 1.3));
        if (
          (hz.data.kind === "roller" || hz.data.kind === "crab") &&
          ahead < 20 &&
          Math.abs(v.lat - hz.lat) < 4
        )
          avoid = hz.lat > v.lat ? -4 : 4;
      }
      const c = drive(
        { ...DEFAULT_DRIVER, skill: 0.95, drifts: true },
        { v, road, line: r.lines[v.road]!, top: h.h.top, avoid, aimLat: aim, cap, noise: 0 },
      );
      // digital steering: press for the fraction of frames the analogue value asks for
      pilotAcc += Math.abs(c.steer);
      let press = false;
      if (pilotAcc >= 1) {
        pilotAcc -= 1;
        press = true;
      }
      return {
        ...NO_BUTTONS,
        left: press && c.steer < 0,
        right: press && c.steer > 0,
        a: c.gas > 0 || r.phase === "countdown",
        b: c.brake > 0,
        r: c.drift,
        x: h.item !== null && tick % 20 === 0,
      };
    },
    facts() {
      const r = race;
      return {
        screen,
        track: raceTrackId,
        place: r?.human.place ?? 0,
        racers: r?.racers.length ?? 0,
        laps: r?.laps ?? 0,
        item: r?.human.item ?? "",
        coins: r?.human.coins ?? 0,
        // seconds ahead of the best rival (negative: behind the leader) and how many are within 2 s
        lead: r ? Math.round(raceLead(r) * 100) / 100 : 0,
        near: r ? racersNear(r) : 0,
        speed: Math.round((r?.human.v.u ?? 0) * 10) / 10,
        tracks: trackIds.length,
        cups: cupsFile.order.length,
        classes: cupsFile.classes.length,
        autoGas: save.auto,
        steeringHelp: save.steer,
      };
    },
    scene() {
      return lastFrame ?? buildFrame();
    },
    depth(): LevelDepth | null {
      const r = race;
      const data = tracks.get(raceTrackId);
      if (!r || !data) return null;
      const rep = checkTrack(data, r.track);
      const d = trackDepth(data, buildTrack(data), run, rep.climb);
      return {
        measures: {
          length: d.length,
          bends: d.bends,
          tightBends: d.tightBends,
          climb: d.climb,
          jumps: d.jumps,
          boostPads: d.boostPads,
          surfaces: d.surfaces,
          branches: d.branches,
          hazards: d.hazards,
          banked: d.banked,
          loops: d.loops,
          wind: d.wind,
          features: d.features,
          challenge: d.challenge,
          signature: d.signature,
          pads: run.pads,
          driftBoosts: run.driftBoosts,
          branchesDriven: run.branchesDriven,
        },
        problems: [...rep.problems, ...depthProblems(d)],
      };
    },
  };

  return {
    test,
    step(p: PadState): StepOutput {
      padNow = p;
      pad.update(p);
      tick++;
      fade = Math.max(0, fade - DT);
      sounds = [];
      updateScreen();
      effects = race && (screen === "race" || screen === "pause") ? raceEffects(race) : [];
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
