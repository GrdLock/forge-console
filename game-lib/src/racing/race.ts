/**
 * One race: the grid, the countdown, every racer's vehicle, the rivals' drivers, branch roads,
 * hazards, item boxes and items, laps, places and the finish. Fixed 1/60 s steps; the same seed
 * and the same pad give the same race.
 */
import { clamp } from "../core/math.ts";
import { type Random, createRandom } from "../core/random.ts";
import {
  type Hazard,
  type ItemId,
  type ItemsFile,
  type Personality,
  type RacerKind,
  type TrackData,
} from "./data.ts";
import { DEFAULT_DRIVER, type DriverParams, drive } from "./driver.ts";
import { type RacingLine, buildLine } from "./line.ts";
import {
  type Frame,
  type Track,
  buildTrack,
  frameAt,
  locate,
  mainEquivalent,
  worldAt,
} from "./track.ts";
import {
  type Controls,
  DT,
  type Handling,
  NO_CONTROLS,
  type Stats,
  type StepContext,
  type Vehicle,
  type VehicleEvent,
  handlingFor,
  newVehicle,
  startBoost,
  startSpin,
  stepVehicle,
} from "./vehicle.ts";
import type { Tuning } from "./data.ts";
import { type V3, add, dot, mul, norm } from "./vec3.ts";
import { SURFACES } from "../world3d/schema.ts";

export interface RacerSetup {
  readonly id: string;
  readonly human: boolean;
  readonly stats: Stats;
  readonly kind: RacerKind;
  /** 0.5 … 1, how well it drives as a rival. */
  readonly skill: number;
  readonly personality: Personality;
}

export interface ClassSetup {
  readonly speed: number;
  readonly skill: readonly [number, number];
  readonly catchUp: number;
  readonly mistakes: boolean;
}

export interface RaceConfig {
  readonly track: TrackData;
  readonly racers: readonly RacerSetup[];
  readonly klass: ClassSetup;
  readonly tuning: Tuning;
  readonly items: ItemsFile | null;
  /** Item boxes and items on (kid-friendly default), off for a cup that turns them off. */
  readonly itemsOn: boolean;
  readonly seed: number;
  readonly lapsOverride?: number | undefined;
  readonly assist: { readonly autoGas: boolean; readonly steering: boolean };
  /** The bot's route check: nothing spins the human's kart. */
  readonly invulnerable?: boolean | undefined;
  /** Seconds of the countdown. */
  readonly countdown?: number | undefined;
  /** Added to every rival's skill: the step up from one cup to the next (0 to 0.2). */
  readonly pace?: number | undefined;
}

export type RaceEventKind =
  | VehicleEvent
  | "pickup"
  | "use"
  | "lap"
  | "finish"
  | "coin"
  | "pad"
  | "hit"
  | "go"
  | "tick"
  | "start-boost"
  | "hazard";
export interface RaceEvent {
  readonly kind: RaceEventKind;
  readonly racer: number;
  readonly info?: string | number;
}

export interface Racer {
  readonly index: number;
  readonly setup: RacerSetup;
  readonly v: Vehicle;
  readonly h: Handling;
  readonly params: DriverParams;
  total: number;
  prevEq: number;
  finished: boolean;
  finishTime: number;
  place: number;
  item: ItemId | null;
  itemDelay: number;
  lapTimes: number[];
  lapStart: number;
  bestLap: number;
  take: Map<string, boolean>;
  noise: number;
  noiseT: number;
  /** A rival's form, -1 … 1: it eases and pushes a little over a few seconds, so places change. */
  surge: number;
  surgeTo: number;
  surgeT: number;
  stillFor: number;
  /** Wrong-way seconds. */
  wrongWay: number;
  coins: number;
  lastControls: Controls;
  /** Which branch roads this racer drove (ids). */
  branchesUsed: Set<string>;
  gasHeld: number;
}

interface Box {
  readonly road: number;
  readonly s: number;
  readonly lat: number;
  respawn: number;
}
interface Coin {
  readonly road: number;
  readonly s: number;
  readonly lat: number;
  taken: boolean;
}
export interface Dropped {
  readonly id: number;
  readonly kind: "puddle" | "puff";
  readonly owner: number;
  road: number;
  s: number;
  lat: number;
  life: number;
  target: number;
  v: number;
}
export interface HazardPose {
  readonly data: Hazard;
  readonly road: number;
  s: number;
  lat: number;
  /** Closed / raised / erupting. */
  on: boolean;
  phase: number;
}

const tri = (x: number): number => 1 - Math.abs(2 * (x - Math.floor(x)) - 1);

export function hazardPose(h: Hazard, roadIndex: number, t: number, width: number): HazardPose {
  const cycle = t / h.period + h.phase;
  const frac = cycle - Math.floor(cycle);
  const active = h.active ?? h.period / 2;
  const on = frac * h.period < active;
  let s = h.s;
  let lat = h.lat;
  switch (h.kind) {
    case "roller":
      s = h.s + ((h.to ?? h.s + 20) - h.s) * tri(cycle);
      break;
    case "crab":
      lat = Math.sin(cycle * Math.PI * 2) * (width / 2 - 1.8);
      break;
    default:
      break;
  }
  const alwaysOn = h.kind === "roller" || h.kind === "crab";
  return { data: h, road: roadIndex, s, lat, on: alwaysOn || on, phase: frac };
}

const BIAS: Record<
  Personality,
  { shortcut: number; offset: number; drifts: boolean; nerve: number }
> = {
  careful: { shortcut: 0.1, offset: 1.4, drifts: false, nerve: 0.93 },
  steady: { shortcut: 0.35, offset: 0, drifts: true, nerve: 1 },
  bold: { shortcut: 0.8, offset: -0.6, drifts: true, nerve: 1.04 },
  tricky: { shortcut: 0.6, offset: 0.6, drifts: true, nerve: 1 },
};

export interface Race {
  readonly track: Track;
  readonly lines: readonly RacingLine[];
  readonly racers: Racer[];
  readonly human: Racer;
  readonly laps: number;
  readonly cfg: RaceConfig;
  readonly items: { boxes: Box[]; coins: Coin[]; dropped: Dropped[] };
  readonly hazards: HazardPose[];
  phase: "countdown" | "racing" | "finishing" | "done";
  time: number;
  /** Seconds left of the countdown (counts down to 0). */
  countdown: number;
  events: RaceEvent[];
  /** Laps whose changes have been applied. */
  appliedLap: number;
  /** Set when the road layout changed and the renderer must be sent the level again. */
  layoutChanged: boolean;
  note: string | null;
  step(c: Controls): void;
  /** Use the item a racer holds (the human's X button). */
  use(r: Racer): void;
  /** The human's place now, 1 first. */
  place(): number;
  /** Everyone, best first. */
  standings(): Racer[];
  /** World pose of a racer's kart. */
  pose(r: Racer): { pos: V3; fwd: V3; up: V3; frame: Frame };
  wind(road: number, s: number): number;
}

const GRID_ROW = 7.5;

export function createRace(cfg: RaceConfig): Race {
  const track = buildTrack(cfg.track);
  const rng: Random = createRandom(cfg.seed);
  const laps = cfg.lapsOverride ?? cfg.track.laps;
  const L = track.length;
  const topFor = (st: Stats, kind: RacerKind): Handling =>
    handlingFor(st, kind, cfg.tuning, cfg.klass.speed);

  // lines per road, built for the standard kart so every driver shares them
  const refH = topFor({ speed: 3, accel: 3, handling: 3, drift: 3, offroad: 3, weight: 3 }, "kart");
  const lines = track.roads.map((r) =>
    buildLine(r, { top: refH.top, aLat: 19, accel: refH.accel, brake: refH.brake }),
  );

  const racers: Racer[] = cfg.racers.map((setup, i) => {
    const h = topFor(setup.stats, setup.kind);
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? -1 : 1;
    const s0 = (L - 6 - row * GRID_ROW + L) % L;
    const f0 = frameAt(track.main, s0);
    const v = newVehicle(0, s0, col * track.main.width[0]! * 0.2, f0.pos[1] + f0.side[1] * col * 3);
    v.lat = col * Math.min(3.4, track.main.width[0]! * 0.22);
    v.y = f0.pos[1] + f0.side[1] * v.lat;
    const b = BIAS[setup.personality];
    const lo = cfg.klass.skill[0];
    const hi = cfg.klass.skill[1];
    const skill = clamp(
      lo + (hi - lo) * clamp((setup.skill - 0.5) / 0.5, 0, 1) + (cfg.pace ?? 0),
      0.4,
      1,
    );
    return {
      index: i,
      setup,
      v,
      h,
      params: {
        ...DEFAULT_DRIVER,
        skill,
        offset: b.offset,
        drifts: b.drifts,
        nerve: b.nerve,
        wobble: cfg.klass.mistakes ? 0.5 : 0,
      },
      total: -(L - s0),
      prevEq: s0,
      finished: false,
      finishTime: 0,
      place: i + 1,
      item: null,
      itemDelay: 0,
      lapTimes: [],
      lapStart: 0,
      bestLap: Infinity,
      take: new Map(),
      noise: 0,
      noiseT: 0,
      surge: 0,
      surgeTo: 0,
      surgeT: 0,
      stillFor: 0,
      wrongWay: 0,
      coins: 0,
      lastControls: NO_CONTROLS,
      branchesUsed: new Set(),
      gasHeld: 0,
    };
  });
  const human = racers.find((r) => r.setup.human) ?? racers[0]!;

  // ---- parts --------------------------------------------------------------------------------
  const boxes: Box[] = [];
  const coins: Coin[] = [];
  const roadIdx = (id: string): number =>
    id === "main" ? 0 : (track.branches.find((b) => b.data.id === id)?.index ?? 0);
  for (const p of cfg.track.parts) {
    const ri = roadIdx(p.road);
    const road = track.roads[ri]!;
    if (p.kind === "items" && cfg.itemsOn && cfg.items) {
      const w = road.width[Math.min(road.n - 1, Math.floor(p.s / road.h))]!;
      for (let k = 0; k < p.count; k++) {
        const lat = p.count === 1 ? 0 : ((k / (p.count - 1)) * 2 - 1) * (w / 2 - 2.5);
        boxes.push({ road: ri, s: p.s, lat, respawn: 0 });
      }
    } else if (p.kind === "coins") {
      for (let sx = p.from; sx <= p.to + 0.001; sx += p.step)
        coins.push({ road: ri, s: sx, lat: p.lat, taken: false });
    }
  }
  const hazards: HazardPose[] = cfg.track.hazards.map((h) =>
    hazardPose(h, roadIdx(h.road), 0, track.roads[roadIdx(h.road)]!.width[0]!),
  );
  const dropped: Dropped[] = [];
  let dropId = 1;

  const events: RaceEvent[] = [];
  const emit = (kind: RaceEventKind, racer: number, info?: string | number): void => {
    events.push(info === undefined ? { kind, racer } : { kind, racer, info });
  };

  // windows of sideways wind on the main road
  const windAt = (road: number, s: number): number => {
    if (road !== 0) return 0;
    let w = 0;
    for (const x of cfg.track.wind) if (s >= x.from && s <= x.to) w += x.force;
    return w;
  };

  const solid = (road: number, s: number): boolean => {
    for (const hz of hazards) {
      if (hz.data.kind !== "drawbridge" || hz.road !== road || hz.data.to === undefined) continue;
      if (!hz.on && s >= hz.data.s - 0.5 && s <= hz.data.to + 0.5) return true;
    }
    return false;
  };

  const race: Race = {
    track,
    lines,
    racers,
    human,
    laps,
    cfg,
    items: { boxes, coins, dropped },
    hazards,
    phase: "countdown",
    time: 0,
    countdown: cfg.countdown ?? 3,
    events,
    appliedLap: 1,
    layoutChanged: false,
    note: null,
    place: () => human.place,
    standings: () => [...racers].sort((a, b) => a.place - b.place),
    wind: windAt,
    pose(r) {
      const road = track.roads[r.v.road]!;
      const f = frameAt(road, r.v.s);
      const pos: [number, number, number] = [
        f.pos[0] + f.side[0] * r.v.lat,
        f.pos[1] + f.side[1] * r.v.lat,
        f.pos[2] + f.side[2] * r.v.lat,
      ];
      const sticky = (f.flags & 8) !== 0;
      if (!r.v.grounded && !sticky) pos[1] = r.v.y;
      const phi = r.v.phi + r.v.spinAngle + (r.v.rescue > 0 ? 0 : 0);
      const fwd = norm(add(mul(f.fwd, Math.cos(phi)), mul(f.side, Math.sin(phi))));
      let up: V3 = f.up;
      if (!r.v.grounded && !sticky) {
        const k = clamp(-r.v.vy * 0.012, -0.25, 0.25);
        up = norm(add(f.up, mul(fwd, k)));
      }
      return { pos, fwd, up, frame: f };
    },
    use: () => {},
    step: () => {},
  };

  // ---- helpers ------------------------------------------------------------------------------
  const stepCtx = (r: Racer): StepContext => ({
    roads: track.roads,
    handling: r.h,
    wind: windAt(r.v.road, r.v.s),
    solid,
    assist: { steering: r.setup.human && cfg.assist.steering },
    emit: (e) => emit(e, r.index),
  });

  function transfer(r: Racer, to: number): void {
    const v = r.v;
    const a = track.roads[v.road]!;
    const b = track.roads[to]!;
    const fa = frameAt(a, v.s);
    const p = worldAt(a, v.s, v.lat);
    const loc = locate(b, p, to === 0 ? mainEquivalent(track, v.road, v.s) : 0, 60);
    const fb = frameAt(b, loc.s);
    const turn = Math.atan2(dot(fa.fwd, fb.side), dot(fa.fwd, fb.fwd));
    v.phi -= turn;
    v.theta -= turn;
    v.road = to;
    v.s = loc.s;
    v.lat = loc.lat;
    if (to > 0) r.branchesUsed.add(track.branches[to - 1]!.data.id);
  }

  function chooseBranches(r: Racer): void {
    for (const b of track.branches) {
      const id = b.data.id;
      if (r.take.has(id)) continue;
      const eq = mainEquivalent(track, r.v.road, r.v.s);
      const d = (b.data.from - eq + L) % L;
      if (d < 60 && r.v.road === 0) {
        const bias = BIAS[r.setup.personality];
        let chance = b.data.kind === "split" ? 0.5 : b.data.kind === "secret" ? 0 : bias.shortcut;
        if (b.data.kind === "shortcut" && r.params.skill < 0.7) chance *= 0.5;
        r.take.set(id, b.open && rng.next() < chance);
      }
    }
  }

  function nearestBranchSwitch(r: Racer): void {
    const v = r.v;
    const p = worldAt(track.roads[v.road]!, v.s, v.lat);
    if (!v.grounded) return;
    if (v.road === 0) {
      for (const b of track.branches) {
        if (!b.open) continue;
        const eq = v.s;
        if (eq < b.data.from - 1 || eq > b.data.from + b.road.length * 0.6 + 5) continue;
        const loc = locate(b.road, p, Math.max(0, eq - b.data.from), 60);
        if (loc.dist > Math.abs(v.lat) - 1.2) continue;
        if (
          Math.abs(loc.lat) >
          b.road.width[Math.min(b.road.n - 1, Math.floor(loc.s / b.road.h))]! / 2 - 0.8
        )
          continue;
        if (loc.s < 4 || loc.s > b.road.length - 8) continue;
        if (Math.abs(v.lat) < 3) continue;
        transfer(r, b.index);
        return;
      }
    } else {
      const b = track.branches[v.road - 1]!;
      const road = track.roads[v.road]!;
      if (v.s > road.length - 0.6) {
        transfer(r, 0);
        return;
      }
      if (v.s < road.length * 0.5) return;
      const loc = locate(track.main, p, mainEquivalent(track, v.road, v.s), 40);
      const own = Math.abs(v.lat);
      if (
        loc.dist + 1 < own &&
        Math.abs(loc.lat) <
          track.main.width[Math.floor(loc.s / track.main.h) % track.main.n]! / 2 - 0.8 &&
        v.s > road.length - 40
      ) {
        transfer(r, 0);
      }
      void b;
    }
  }

  function updateProgress(r: Racer): void {
    const eq = mainEquivalent(track, r.v.road, r.v.s);
    let d = eq - r.prevEq;
    if (d > L / 2) d -= L;
    else if (d < -L / 2) d += L;
    r.prevEq = eq;
    const before = Math.floor(r.total / L);
    r.total += d;
    const after = Math.floor(r.total / L);
    if (r.total < -L) r.total = -L;
    if (after > before && after >= 1 && !r.finished) {
      const lapNo = after;
      r.lapTimes.push(race.time - r.lapStart);
      r.bestLap = Math.min(r.bestLap, race.time - r.lapStart);
      r.lapStart = race.time;
      if (lapNo >= laps) {
        r.finished = true;
        r.finishTime = race.time;
        emit("finish", r.index);
      } else {
        emit("lap", r.index, lapNo + 1);
        if (r === human) applyLapChanges(lapNo + 1);
      }
    }
    // driving backwards for a long time
    if (d < -0.02 && r.v.u > 1) r.wrongWay += DT;
    else r.wrongWay = Math.max(0, r.wrongWay - DT * 2);
  }

  function applyLapChanges(lap: number): void {
    if (lap <= race.appliedLap) return;
    race.appliedLap = lap;
    for (const ch of cfg.track.changes) {
      if (ch.lap !== lap) continue;
      if (ch.open) {
        const b = track.branches.find((x) => x.data.id === ch.open);
        if (b) b.open = true;
      }
      if (ch.close) {
        const b = track.branches.find((x) => x.data.id === ch.close);
        if (b) {
          b.open = false;
          for (const r of racers) if (r.v.road === b.index) transfer(r, 0);
        }
      }
      if (ch.surface) {
        const code = (SURFACES as readonly string[]).indexOf(ch.surface.surface);
        for (let i = 0; i < track.main.n; i++) {
          const sx = i * track.main.h;
          if (sx >= ch.surface.from && sx <= ch.surface.to) track.main.surf[i] = code;
        }
      }
      if (ch.note) race.note = ch.note;
      race.layoutChanged = true;
    }
  }

  function hazardsStep(): void {
    for (let k = 0; k < hazards.length; k++) {
      const hz = hazards[k]!;
      const w = track.roads[hz.road]!.width[0]!;
      const np = hazardPose(hz.data, hz.road, race.time, w);
      hz.s = np.s;
      hz.lat = np.lat;
      hz.on = np.on;
      hz.phase = np.phase;
    }
    for (const r of racers) {
      const v = r.v;
      if (v.rescue > 0 || v.spin > 0 || v.invuln > 0 || !v.grounded) continue;
      for (const hz of hazards) {
        if (hz.road !== v.road || !hz.on) continue;
        const ds = Math.abs(v.s - hz.s);
        const dl = Math.abs(v.lat - hz.lat);
        switch (hz.data.kind) {
          case "roller":
          case "crab":
            if (ds < 2 && dl < 2.2) {
              startSpin(v, stepCtx(r), 0.9);
              emit("hazard", r.index, hz.data.kind);
            }
            break;
          case "gate":
            if (ds < 1.1) {
              v.u = Math.min(v.u, 3);
              v.s -= Math.sign(v.vs || 1) * 1.2;
              startSpin(v, stepCtx(r), 0.6);
              emit("hazard", r.index, "gate");
            }
            break;
          case "geyser":
            if (ds < 3 && dl < 3) {
              v.grounded = false;
              v.vy = 13;
              v.y += 0.3;
              emit("splash", r.index);
              emit("hazard", r.index, "geyser");
            }
            break;
          default:
            break;
        }
      }
    }
  }

  function pickupsStep(): void {
    for (const bx of boxes) {
      if (bx.respawn > 0) {
        bx.respawn -= DT;
        continue;
      }
      for (const r of racers) {
        if (r.item !== null || r.v.road !== bx.road || r.v.rescue > 0) continue;
        if (Math.abs(r.v.s - bx.s) < 2.4 && Math.abs(r.v.lat - bx.lat) < 2.4 && r.v.grounded) {
          const item = rollItem(r);
          if (item) {
            r.item = item;
            r.itemDelay = r.setup.human ? 0 : 0.6 + rng.next() * 2.2;
            bx.respawn = cfg.items?.respawn ?? 8;
            emit("pickup", r.index, item);
          }
          break;
        }
      }
    }
    for (const a of coins) {
      if (a.taken) continue;
      for (const r of racers) {
        if (!r.setup.human || r.v.road !== a.road) continue;
        if (Math.abs(r.v.s - a.s) < 2.2 && Math.abs(r.v.lat - a.lat) < 2.6) {
          a.taken = true;
          r.coins += 1;
          emit("coin", r.index);
          break;
        }
      }
    }
    // boost pads and ramps
    for (const p of cfg.track.parts) {
      if (p.kind !== "boost" && p.kind !== "ramp") continue;
      const ri = roadIdx(p.road);
      for (const r of racers) {
        const v = r.v;
        if (v.road !== ri || v.rescue > 0) continue;
        if (Math.abs(v.s - p.s) > 1.6) continue;
        if (p.kind === "boost") {
          if (v.grounded && Math.abs(v.lat - p.lat) < 3.2 && v.boost < 0.6) {
            startBoost(v, 1.1, 1);
            emit("pad", r.index);
          }
        } else if (v.grounded && Math.abs(v.lat - p.lat) < p.w / 2 && v.u > 6) {
          v.grounded = false;
          v.vy = p.lift * Math.min(1.2, v.u / r.h.top);
          v.y += 0.2;
          emit("pad", r.index, "ramp");
        }
      }
    }
  }

  function rollItem(r: Racer): ItemId | null {
    const it = cfg.items;
    if (!it) return null;
    let band = it.odds[0]!;
    for (const b of it.odds) if (b.fromPlace <= r.place && b.fromPlace >= band.fromPlace) band = b;
    if (band.fromPlace > r.place) band = it.odds[0]!;
    const entries = Object.entries(band.weights).filter(([, w]) => (w ?? 0) > 0) as [
      ItemId,
      number,
    ][];
    const total = entries.reduce((a, [, w]) => a + w, 0);
    if (total <= 0) return null;
    let x = rng.next() * total;
    for (const [id, w] of entries) {
      x -= w;
      if (x <= 0) return id;
    }
    return entries[0]![0];
  }

  function useItem(r: Racer): void {
    const item = r.item;
    if (!item) return;
    r.item = null;
    const v = r.v;
    emit("use", r.index, item);
    switch (item) {
      case "berry":
        startBoost(v, 1.5, 1);
        break;
      case "bunch":
        startBoost(v, 2.8, 1);
        break;
      case "tailwind":
        startBoost(v, 3.2, 1.12);
        break;
      case "bubble":
        v.shield = true;
        break;
      case "puddle":
        dropped.push({
          id: dropId++,
          kind: "puddle",
          owner: r.index,
          road: v.road,
          s: v.s - 4.5,
          lat: v.lat,
          life: 24,
          target: -1,
          v: 0,
        });
        break;
      case "puff": {
        const ahead = racers.filter((o) => o.place < r.place).sort((a, b) => b.place - a.place)[0];
        dropped.push({
          id: dropId++,
          kind: "puff",
          owner: r.index,
          road: v.road,
          s: v.s + 3,
          lat: v.lat,
          life: 5,
          target: ahead ? ahead.index : -1,
          v: Math.max(24, v.u + 14),
        });
        break;
      }
    }
  }

  function droppedStep(): void {
    for (let i = dropped.length - 1; i >= 0; i--) {
      const d = dropped[i]!;
      d.life -= DT;
      let gone = d.life <= 0;
      if (d.kind === "puff") {
        const road = track.roads[d.road]!;
        d.s += d.v * DT;
        if (road.closed) d.s = ((d.s % road.length) + road.length) % road.length;
        const t = d.target >= 0 ? racers[d.target] : undefined;
        if (t && t.v.road === d.road) d.lat += clamp(t.v.lat - d.lat, -9 * DT, 9 * DT);
        for (const r of racers) {
          if (r.index === d.owner || r.v.road !== d.road || r.v.rescue > 0) continue;
          let ds = Math.abs(r.v.s - d.s);
          if (road.closed) ds = Math.min(ds, road.length - ds);
          if (ds < 2.2 && Math.abs(r.v.lat - d.lat) < 2.4) {
            startSpin(r.v, stepCtx(r), 0.9);
            emit("hit", r.index, "puff");
            gone = true;
            break;
          }
        }
      } else {
        for (const r of racers) {
          if (r.v.road !== d.road || r.v.rescue > 0 || !r.v.grounded) continue;
          if (Math.abs(r.v.s - d.s) < 2 && Math.abs(r.v.lat - d.lat) < 2.2) {
            startSpin(r.v, stepCtx(r), 0.8);
            emit("hit", r.index, "puddle");
            gone = true;
            break;
          }
        }
      }
      if (gone) dropped.splice(i, 1);
    }
  }

  function collisions(): void {
    for (let i = 0; i < racers.length; i++) {
      for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i]!.v;
        const b = racers[j]!.v;
        if (a.road !== b.road || a.rescue > 0 || b.rescue > 0) continue;
        let ds = a.s - b.s;
        const road = track.roads[a.road]!;
        if (road.closed) {
          if (ds > road.length / 2) ds -= road.length;
          else if (ds < -road.length / 2) ds += road.length;
        }
        const dl = a.lat - b.lat;
        const rr = racers[i]!.h.radius + racers[j]!.h.radius;
        if (Math.abs(ds) < rr * 1.25 && Math.abs(dl) < rr * 0.85 && Math.abs(a.y - b.y) < 1.4) {
          const push = (rr * 0.85 - Math.abs(dl)) * 0.5;
          const dir = dl === 0 ? (i % 2 ? 1 : -1) : Math.sign(dl);
          a.lat += dir * push;
          b.lat -= dir * push;
          const aFront = ds > 0;
          const front = aFront ? a : b;
          const back = aFront ? b : a;
          back.u = Math.min(back.u, front.u * 0.96);
          if (Math.abs(a.u - b.u) > 4) emit("bump", racers[i]!.index);
        }
      }
    }
  }

  function updatePlaces(): void {
    const order = [...racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.total - a.total;
    });
    order.forEach((r, i) => (r.place = i + 1));
  }

  // ---- the step -----------------------------------------------------------------------------
  race.step = (c: Controls): void => {
    if (race.phase === "done") return;
    const pc: Controls = cfg.assist.autoGas && c.brake === 0 ? { ...c, gas: 1 } : c;
    if (race.phase === "countdown") {
      human.gasHeld = pc.gas > 0 ? human.gasHeld + DT : 0;
      const before = Math.ceil(race.countdown);
      race.countdown -= DT;
      const after = Math.ceil(Math.max(0, race.countdown));
      if (after < before && after > 0) emit("tick", 0, after);
      if (race.countdown <= 0) {
        race.phase = "racing";
        emit("go", 0);
        for (const r of racers) {
          if (r.setup.human) {
            if ((human.gasHeld > 0 && human.gasHeld < 0.6) || cfg.assist.autoGas) {
              startBoost(r.v, 1.0, 1);
              emit("start-boost", r.index);
            }
          } else if (rng.next() < r.params.skill - 0.45) {
            startBoost(r.v, 0.8, 1);
          }
        }
      }
      for (const r of racers) {
        r.lastControls = NO_CONTROLS;
        stepVehicle(r.v, NO_CONTROLS, stepCtx(r));
        r.v.u = 0;
      }
      updatePlaces();
      return;
    }

    race.time += DT;
    if (cfg.invulnerable) human.v.invuln = Math.max(human.v.invuln, 1);
    updatePlaces();
    hazardsStep();
    const player = human;
    for (const r of racers) {
      let ctrl: Controls;
      if (r.setup.human && !r.finished) {
        ctrl = pc;
      } else {
        // a rival, or the human's kart driving itself after the finish line
        if (r.index !== human.index || r.finished) chooseBranches(r);
        r.noiseT -= DT;
        if (r.noiseT <= 0) {
          r.noiseT = 0.4 + rng.next() * 0.8;
          r.noise = rng.next() * 2 - 1;
        }
        const road = track.roads[r.v.road]!;
        const line = lines[r.v.road]!;
        // form: every few seconds a rival picks a new push or ease of at most 2%, and eases into it
        r.surgeT -= DT;
        if (r.surgeT <= 0) {
          r.surgeT = 5 + rng.next() * 5;
          r.surgeTo = rng.next() * 2 - 1;
        }
        r.surge += (r.surgeTo - r.surge) * Math.min(1, DT * 0.5);
        // catch-up: gentle, capped, never for the human and never more than a few per cent
        const gap = (player.total - r.total) / 60;
        const adj = clamp(gap, -1, 1) * cfg.klass.catchUp + r.surge * 0.02;
        let aim = 0;
        const br = track.branches.find(
          (b) => r.take.has(b.data.id) && (b.data.from - r.v.s + L) % L < 45 && r.v.road === 0,
        );
        if (br) {
          const want = r.take.get(br.data.id)!;
          const w = road.width[Math.floor(r.v.s / road.h) % road.n]!;
          aim = want
            ? (br.data.entry === "right" ? 1 : -1) * (w / 2 - 2.2)
            : (br.data.entry === "right" ? -1 : 1) * 1.5;
          if (!want && Math.abs(r.v.lat + aim) > 0) aim = -r.v.lat * 0.9;
        }
        // blocked road ahead
        let cap: number | undefined;
        let avoid = 0;
        for (const hz of hazards) {
          if (hz.road !== r.v.road) continue;
          const ahead = hz.s - r.v.s;
          if (ahead < -2 || ahead > 38) continue;
          if (hz.data.kind === "gate" && hz.on)
            cap = Math.min(cap ?? 99, Math.max(3, (ahead - 4) / 1.4));
          if (hz.data.kind === "drawbridge" && hz.on)
            cap = Math.min(cap ?? 99, Math.max(3, (ahead - 8) / 1.2));
          if (hz.data.kind === "roller" || hz.data.kind === "crab") {
            if (Math.abs(r.v.lat - hz.lat) < 4 && ahead < 22) {
              const room = road.width[0]! / 2 - 2;
              avoid =
                hz.lat > 0
                  ? Math.max(-room, hz.lat - 5.5) - r.v.lat * 0
                  : Math.min(room, hz.lat + 5.5);
            }
          }
        }
        // puddles on the line
        for (const d of dropped) {
          if (d.kind !== "puddle" || d.road !== r.v.road) continue;
          const ahead = d.s - r.v.s;
          if (ahead > 0 && ahead < 18 && Math.abs(r.v.lat - d.lat) < 2.8 && r.params.skill > 0.65)
            avoid += d.lat > r.v.lat ? -3 : 3;
        }
        const hd = { ...r.h, top: r.h.top * (1 + adj) };
        const result = drive(r.params, {
          v: r.v,
          road,
          line,
          top: hd.top,
          avoid,
          aimLat: aim,
          cap,
          noise: r.noise,
        });
        ctrl = result;
        // use an item
        if (r.item && !r.setup.human) {
          r.itemDelay -= DT;
          if (r.itemDelay <= 0) {
            const behind = racers.some(
              (o) =>
                o.place > r.place &&
                o.v.road === r.v.road &&
                r.v.s - o.v.s > 0 &&
                r.v.s - o.v.s < 25,
            );
            const ahead = racers.some(
              (o) =>
                o.place < r.place &&
                o.v.road === r.v.road &&
                o.v.s - r.v.s > 0 &&
                o.v.s - r.v.s < 45,
            );
            const it = r.item;
            if (
              (it === "puddle" && behind) ||
              (it === "puff" && ahead) ||
              (it !== "puddle" && it !== "puff")
            )
              useItem(r);
            else if (r.itemDelay < -6) useItem(r);
          }
        }
        stepWith(r, ctrl, hd);
        continue;
      }
      stepWith(r, ctrl, r.h);
    }
    collisions();
    nearbySwitches();
    droppedStep();
    pickupsStep();
    for (const r of racers) updateProgress(r);
    updatePlaces();
    // stuck rivals get a lift
    for (const r of racers) {
      if (r.setup.human && !r.finished) continue;
      if (r.v.u < 1.5 && r.v.rescue <= 0 && r.v.spin <= 0 && race.time > 3) r.stillFor += DT;
      else r.stillFor = 0;
      if (r.stillFor > 3 || r.wrongWay > 4) {
        r.stillFor = 0;
        r.wrongWay = 0;
        r.v.rescue = 1.0;
      }
    }
    // the race is over for the human: the rest finish by progress after a while
    if (human.finished && race.phase === "racing") race.phase = "finishing";
    if (race.phase === "finishing") {
      const waited = race.time - human.finishTime;
      const allDone = racers.every((r) => r.finished);
      if (allDone || waited > 14) {
        const open = racers.filter((r) => !r.finished).sort((a, b) => b.total - a.total);
        let t = race.time;
        for (const r of open) {
          t += 1.3;
          r.finished = true;
          r.finishTime = t;
        }
        updatePlaces();
        race.phase = "done";
      }
    }
  };

  function stepWith(r: Racer, ctrl: Controls, h: Handling): void {
    r.lastControls = ctrl;
    const ctx: StepContext = { ...stepCtx(r), handling: h };
    const carried = r.v.rescue > 0;
    // the human's use-item press is handled by the runtime through `useItem`
    stepVehicle(r.v, ctrl, ctx);
    // a rival set back on the road after a fall leaves at speed with a short boost, so a jump it
    // fell short of is not a trap it can never get out of (the human drives their own way out)
    if (carried && r.v.rescue <= 0 && !r.setup.human) {
      r.v.u = Math.max(r.v.u, h.top * 0.75);
      startBoost(r.v, 1.4, 1);
    }
  }

  function nearbySwitches(): void {
    for (const r of racers) {
      if (track.branches.length === 0) break;
      nearestBranchSwitch(r);
    }
  }

  race.use = useItem;
  updatePlaces();
  return race;
}
