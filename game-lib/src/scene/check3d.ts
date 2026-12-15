/**
 * The page's check on 3D scene messages (safety layer 4), the 3D twin of check.ts. Models,
 * environments, looks, sounds, music and text only by name from the package or the built-in
 * library; every number finite and bounded; counts capped. Anything else is dropped and
 * counted, so even code that got past every other layer can't show an unscreened word or
 * picture.
 */
import { isFiniteNumber } from "../core/math.ts";
import { EDGES, SURFACES } from "../world3d/schema.ts";
import { type LevelLook, SURFACE_KINDS, type SurfaceKind } from "../world3d/look.ts";
import {
  type SceneVocabulary,
  type Checked,
  checkCommonParts,
  checkPanels,
  cappedList,
  isHex,
  isRecord,
  num,
  opt,
} from "./check.ts";
import {
  EFFECT3D_NAMES,
  INTERIOR_CELLS,
  INTERIOR_FURNITURE,
  INTERIOR_DOOR_KINDS,
  INTERIOR_FIXTURE_KINDS,
  type FrameScene3D,
  type InteriorScene,
  type InteriorZone,
  type RoomFrame,
  type Sound3D,
  type LevelScene3D,
  OBJECT_STATES,
  PART_KINDS,
  ROAD_STEP,
  SCENE3D_CAPS,
  type Marker,
  type Object3D,
  type RoadScene,
  type SceneBlock,
  type SceneGround,
  type RampSide,
  RAMP_SIDES,
  type SceneEffect3D,
  type ScenePart,
  type SceneryBatch,
} from "./protocol3d.ts";

const W = SCENE3D_CAPS.world;

/** A model name: the package's own, or `lib:` plus a name in the built-in library. */
const modelOk = (v: unknown, vocab: SceneVocabulary): boolean =>
  typeof v === "string" && (vocab.models?.has(v) ?? false);

const numbers = (v: unknown, length: number, lo: number, hi: number): v is number[] =>
  Array.isArray(v) &&
  v.length === length &&
  v.every((x) => isFiniteNumber(x) && x >= lo && x <= hi);

const codes = (v: unknown, length: number, max: number): v is number[] =>
  Array.isArray(v) &&
  v.length === length &&
  v.every((x) => Number.isInteger(x) && x >= 0 && x <= max);

function checkRoad(raw: unknown): RoadScene | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !/^[a-z0-9._-]{1,40}$/.test(raw.id))
    return null;
  const n = raw.n;
  if (!Number.isInteger(n) || (n as number) < 2 || (n as number) > SCENE3D_CAPS.roadSamples)
    return null;
  const k = n as number;
  if (
    !numbers(raw.pos, k * 3, -W, W) ||
    !numbers(raw.up, k * 3, -1.01, 1.01) ||
    !numbers(raw.side, k * 3, -1.01, 1.01) ||
    !numbers(raw.width, k, 1, 80) ||
    !codes(raw.surf, k, SURFACES.length - 1) ||
    !codes(raw.edgeL, k, EDGES.length - 1) ||
    !codes(raw.edgeR, k, EDGES.length - 1) ||
    !codes(raw.flags, k, 15)
  )
    return null;
  return {
    id: raw.id,
    closed: raw.closed === true,
    n: k,
    pos: raw.pos,
    up: raw.up,
    side: raw.side,
    width: raw.width,
    surf: raw.surf,
    edgeL: raw.edgeL,
    edgeR: raw.edgeR,
    flags: raw.flags,
  };
}

/** A level's look: a time of day and a surface kind by name, nothing else (and no other keys). */
function checkLevelLook(raw: unknown, fault: (why: string) => void): LevelLook | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    fault("bad level look");
    return undefined;
  }
  const out: { time?: number; ground?: LevelLook["ground"] } = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "time" && num(value, 0, 1)) out.time = value as number;
    else if (key === "ground" && (SURFACE_KINDS as readonly unknown[]).includes(value))
      out.ground = value as LevelLook["ground"];
    else fault("bad level look");
  }
  return out;
}

const surfaceOk = (v: unknown): boolean => (SURFACE_KINDS as readonly unknown[]).includes(v);

/** An interior: everything in bounds, every surface and model known, counts capped. Null if bad. */
function checkInterior(
  raw: unknown,
  vocab: SceneVocabulary,
  fault: (why: string) => void,
): InteriorScene | null {
  if (!isRecord(raw) || raw.cell !== 2) return null;
  const C = SCENE3D_CAPS;
  if (!Array.isArray(raw.floors) || raw.floors.length < 1 || raw.floors.length > C.floors)
    return null;
  const floors: InteriorScene["floors"][number][] = [];
  for (const f of raw.floors as unknown[]) {
    if (!isRecord(f)) return null;
    const { w, h, cells } = f;
    if (!Number.isInteger(w) || !Number.isInteger(h) || !num(w, 1, 64) || !num(h, 1, 48))
      return null;
    if (typeof cells !== "string" || cells.length !== (w as number) * (h as number)) return null;
    for (const ch of cells) if (!INTERIOR_CELLS.includes(ch)) return null;
    if (!num(f.level, -40, 40) || !Array.isArray(f.zones) || f.zones.length > C.zones) return null;
    const zones: InteriorZone[] = [];
    for (const z of f.zones as unknown[]) {
      const ok =
        isRecord(z) &&
        [z.x, z.y, z.w, z.h].every((v) => Number.isInteger(v)) &&
        num(z.x, 0, 63) &&
        num(z.y, 0, 47) &&
        num(z.w, 1, 64) &&
        num(z.h, 1, 48) &&
        num(z.height, 2.4, 8) &&
        surfaceOk(z.floor) &&
        surfaceOk(z.wall) &&
        surfaceOk(z.ceiling) &&
        opt(z.dado, surfaceOk) &&
        opt(z.floorTint, isHex) &&
        opt(z.wallTint, isHex) &&
        opt(z.light, isHex);
      if (!ok) return null;
      zones.push(z as unknown as InteriorZone);
    }
    floors.push({ level: f.level as number, w: w as number, h: h as number, cells, zones });
  }
  const inside = (floor: unknown, x: unknown, z: unknown): boolean => {
    if (!Number.isInteger(floor) || !num(floor, 0, floors.length - 1)) return false;
    const fl = floors[floor as number]!;
    return num(x, -1, fl.w * 2 + 1) && num(z, -1, fl.h * 2 + 1);
  };
  const doors = cappedList<InteriorScene["doors"][number]>("objects", raw.doors, fault, C.doors);
  for (const d of doors) {
    if (
      !isRecord(d) ||
      !Number.isInteger(d.x) ||
      !Number.isInteger(d.y) ||
      !inside(d.floor, (d.x as number) * 2, (d.y as number) * 2) ||
      (d.axis !== "x" && d.axis !== "z") ||
      !(INTERIOR_DOOR_KINDS as readonly unknown[]).includes(d.kind)
    )
      return null;
  }
  const fixtures = cappedList<InteriorScene["fixtures"][number]>(
    "objects",
    raw.fixtures,
    fault,
    C.fixtures,
  );
  for (const fx of fixtures) {
    if (
      !isRecord(fx) ||
      !inside(fx.floor, fx.x, fx.z) ||
      !num(fx.y, -40, 60) ||
      !(INTERIOR_FIXTURE_KINDS as readonly unknown[]).includes(fx.kind) ||
      !isHex(fx.color) ||
      !num(fx.range, 1, 30)
    )
      return null;
  }
  const props = cappedList<InteriorScene["props"][number]>("objects", raw.props, fault, C.props);
  for (const p of props) {
    if (
      !isRecord(p) ||
      !modelOk(p.model, vocab) ||
      !inside(p.floor, p.x, p.z) ||
      !num(p.y, -40, 60) ||
      !num(p.yaw, -360, 360) ||
      !num(p.scale, 0.05, 10) ||
      !opt(p.tint, isHex)
    )
      return null;
  }
  const cameras = cappedList<InteriorScene["cameras"][number]>(
    "objects",
    raw.cameras,
    fault,
    C.cameras,
  );
  for (const c of cameras)
    if (!isRecord(c) || !num(c.x, -W, W) || !num(c.y, -W, W) || !num(c.z, -W, W)) return null;
  let furniture: InteriorScene["furniture"] | undefined;
  if (raw.furniture !== undefined) {
    const list = cappedList<NonNullable<InteriorScene["furniture"]>[number]>(
      "objects",
      raw.furniture,
      fault,
      C.furniture,
    );
    for (const p of list)
      if (
        !isRecord(p) ||
        !(INTERIOR_FURNITURE as readonly unknown[]).includes(p.kind) ||
        !inside(p.floor, p.x, p.z) ||
        !num(p.yaw, -360, 360) ||
        !opt(p.tint, isHex)
      )
        return null;
    furniture = list;
  }
  return { cell: 2, floors, doors, fixtures, props, cameras, ...(furniture ? { furniture } : {}) };
}

/** A frame's room: lamps, doors, the torch, the view and sounds; null (and a fault) if bad. */
function checkRoom(
  raw: unknown,
  vocab: SceneVocabulary,
  fault: (why: string) => void,
): RoomFrame | undefined {
  if (raw === undefined) return undefined;
  const C = SCENE3D_CAPS;
  const idxList = (v: unknown, max: number, cap: number): v is number[] =>
    Array.isArray(v) && v.length <= cap && v.every((i) => Number.isInteger(i) && i >= 0 && i < max);
  if (!isRecord(raw)) {
    fault("bad room");
    return undefined;
  }
  const t = isRecord(raw.torch) ? raw.torch : {};
  const torchOk =
    typeof t.on === "boolean" &&
    num(t.x, -W, W) &&
    num(t.y, -W, W) &&
    num(t.z, -W, W) &&
    num(t.dx, -1.01, 1.01) &&
    num(t.dy, -1.01, 1.01) &&
    num(t.dz, -1.01, 1.01) &&
    num(t.power, 0, 1);
  const ok =
    Number.isInteger(raw.floor) &&
    num(raw.floor, 0, C.floors - 1) &&
    idxList(raw.off, C.fixtures, C.fixtures) &&
    idxList(raw.flicker, C.fixtures, C.fixtures) &&
    idxList(raw.alarm, C.fixtures, 8) &&
    Array.isArray(raw.doors) &&
    raw.doors.length <= C.doors &&
    raw.doors.every((d) => num(d, 0, 1)) &&
    torchOk &&
    (raw.view === "eye" || raw.view === "cctv") &&
    num(raw.static, 0, 1) &&
    num(raw.grain, 0, 1) &&
    num(raw.vignette, 0, 1) &&
    num(raw.chroma, 0, 1) &&
    num(raw.tension, 0, 1) &&
    Number.isInteger(raw.scare) &&
    num(raw.scare, 0, 3) &&
    (raw.ambience === null || (typeof raw.ambience === "string" && vocab.music.has(raw.ambience)));
  if (!ok) {
    fault("bad room");
    return undefined;
  }
  const sounds3d = cappedList<Sound3D>("sounds", raw.sounds3d, fault, C.sounds3d).filter((s) => {
    const good =
      isRecord(s) &&
      typeof s.name === "string" &&
      vocab.sounds.has(s.name) &&
      num(s.x, -W, W) &&
      num(s.y, -W, W) &&
      num(s.z, -W, W) &&
      num(s.vol, 0, 1);
    if (!good) fault("unknown sound");
    return good;
  });
  return {
    floor: raw.floor as number,
    off: raw.off as number[],
    flicker: raw.flicker as number[],
    alarm: raw.alarm as number[],
    doors: raw.doors as number[],
    torch: {
      on: t.on as boolean,
      x: t.x as number,
      y: t.y as number,
      z: t.z as number,
      dx: t.dx as number,
      dy: t.dy as number,
      dz: t.dz as number,
      power: t.power as number,
    },
    view: raw.view as "eye" | "cctv",
    static: raw.static as number,
    grain: raw.grain as number,
    vignette: raw.vignette as number,
    chroma: raw.chroma as number,
    sounds3d: sounds3d.map((s) => ({ name: s.name, x: s.x, y: s.y, z: s.z, vol: s.vol })),
    ambience: raw.ambience as string | null,
    tension: raw.tension as number,
    scare: raw.scare as number,
    ...checkGuide(raw.guide, fault),
    ...(raw.hiddenProps === undefined
      ? {}
      : idxList(raw.hiddenProps, C.props, 64)
        ? { hiddenProps: raw.hiddenProps }
        : (fault("bad room"), {})),
    ...checkMap(raw.map, fault),
  };
}

function checkGuide(raw: unknown, fault: (why: string) => void): Pick<RoomFrame, "guide"> {
  if (raw === undefined) return {};
  if (!isRecord(raw) || !num(raw.x, -W, W) || !num(raw.z, -W, W) || !num(raw.dist, 0, W)) {
    fault("bad guide");
    return {};
  }
  return { guide: { x: raw.x as number, z: raw.z as number, dist: raw.dist as number } };
}

function checkMap(raw: unknown, fault: (why: string) => void): Pick<RoomFrame, "map"> {
  if (raw === undefined) return {};
  const ok =
    isRecord(raw) &&
    Number.isInteger(raw.floor) &&
    num(raw.floor, 0, SCENE3D_CAPS.floors - 1) &&
    Array.isArray(raw.seen) &&
    raw.seen.length <= SCENE3D_CAPS.zones &&
    raw.seen.every((z) => Number.isInteger(z) && num(z, 0, SCENE3D_CAPS.zones - 1)) &&
    num(raw.x, -W, W) &&
    num(raw.z, -W, W) &&
    num(raw.yaw, -10, 10) &&
    Array.isArray(raw.marks) &&
    raw.marks.length <= 8 &&
    raw.marks.every((m) => isRecord(m) && num(m.x, -W, W) && num(m.z, -W, W));
  if (!ok) {
    fault("bad map");
    return {};
  }
  return {
    map: {
      floor: raw.floor as number,
      seen: [...(raw.seen as number[])],
      x: raw.x as number,
      z: raw.z as number,
      yaw: raw.yaw as number,
      marks: (raw.marks as { x: number; z: number }[]).map((m) => ({ x: m.x, z: m.z })),
    },
  };
}

export function checkLevelScene3d(raw: unknown, vocab: SceneVocabulary): Checked<LevelScene3D> {
  if (!isRecord(raw) || raw.type !== "level3d")
    return { scene: null, faults: ["not a 3d level scene"] };
  const faults: string[] = [];
  const fault = (why: string) => faults.push(why);
  if (typeof raw.environment !== "string" || !(vocab.environments?.has(raw.environment) ?? false))
    return { scene: null, faults: ["unknown environment"] };
  if (raw.music !== null && !(typeof raw.music === "string" && vocab.music.has(raw.music)))
    return { scene: null, faults: ["unknown music"] };

  const roadsIn = cappedList<unknown>("roads", raw.roads, fault, SCENE3D_CAPS.roads);
  const roads: RoadScene[] = [];
  let samples = 0;
  for (const r of roadsIn) {
    const road = checkRoad(r);
    if (!road) return { scene: null, faults: [...faults, "bad road"] };
    samples += road.n;
    roads.push(road);
  }
  if (samples > SCENE3D_CAPS.roadSamples) return { scene: null, faults: ["too many road samples"] };

  const parts = cappedList<ScenePart>("parts", raw.parts, fault, SCENE3D_CAPS.parts).filter((p) => {
    const ok =
      isRecord(p) &&
      (PART_KINDS as readonly unknown[]).includes(p.kind) &&
      Number.isInteger(p.road) &&
      num(p.road, 0, roads.length - 1) &&
      num(p.s, 0, SCENE3D_CAPS.roadSamples) &&
      num(p.lat, -100, 100) &&
      num(p.w, 0, 100) &&
      num(p.len, 0, 100) &&
      opt(p.model, (m) => modelOk(m, vocab));
    if (!ok) fault("bad track part");
    return ok;
  });

  const batches = cappedList<SceneryBatch>("parts", raw.scenery, fault, 60);
  const scenery: SceneryBatch[] = [];
  let instances = 0;
  for (const b of batches) {
    if (
      !isRecord(b) ||
      !modelOk(b.model, vocab) ||
      !Array.isArray(b.t) ||
      b.t.length % 5 !== 0 ||
      !b.t.every((x) => isFiniteNumber(x) && Math.abs(x) <= W)
    ) {
      fault("bad scenery");
      continue;
    }
    instances += b.t.length / 5;
    if (instances > SCENE3D_CAPS.sceneryInstances) {
      fault("too much scenery");
      break;
    }
    scenery.push({ model: b.model as string, t: b.t as number[] });
  }

  const look = checkLevelLook(raw.look, fault);
  let interior: InteriorScene | undefined;
  if (raw.interior !== undefined) {
    const checked = checkInterior(raw.interior, vocab, fault);
    if (!checked) return { scene: null, faults: [...faults, "bad interior"] };
    if (roads.length) return { scene: null, faults: [...faults, "an interior has no roads"] };
    interior = checked;
  }
  const blocks: SceneBlock[] = [];
  for (const b of cappedList<unknown>("blocks", raw.blocks, fault, SCENE3D_CAPS.blocks)) {
    if (
      !isRecord(b) ||
      !num(b.x, -W, W) ||
      !num(b.y, -W, W) ||
      !num(b.z, -W, W) ||
      !num(b.w, 0.01, 1000) ||
      !num(b.h, 0.01, 1000) ||
      !num(b.d, 0.01, 1000) ||
      !opt(b.surface, (s) => (SURFACE_KINDS as readonly unknown[]).includes(s)) ||
      !opt(b.tint, isHex) ||
      !opt(b.glow, (g) => typeof g === "boolean") ||
      !opt(b.ramp, (r) => (RAMP_SIDES as readonly unknown[]).includes(r))
    ) {
      fault("bad block");
      continue;
    }
    blocks.push({
      x: b.x as number,
      y: b.y as number,
      z: b.z as number,
      w: b.w as number,
      h: b.h as number,
      d: b.d as number,
      ...(b.surface !== undefined ? { surface: b.surface as SurfaceKind } : {}),
      ...(b.tint !== undefined ? { tint: b.tint as string } : {}),
      ...(b.glow === true ? { glow: true } : {}),
      ...(b.ramp !== undefined ? { ramp: b.ramp as RampSide } : {}),
    });
  }
  let ground: SceneGround | undefined;
  if (raw.ground !== undefined) {
    const gr = raw.ground;
    if (
      isRecord(gr) &&
      num(gr.w, 1, 4000) &&
      num(gr.d, 1, 4000) &&
      opt(gr.surface, (s) => (SURFACE_KINDS as readonly unknown[]).includes(s)) &&
      opt(gr.tint, isHex)
    )
      ground = {
        w: gr.w as number,
        d: gr.d as number,
        ...(gr.surface !== undefined ? { surface: gr.surface as SurfaceKind } : {}),
        ...(gr.tint !== undefined ? { tint: gr.tint as string } : {}),
        ...(gr.cells !== undefined ? checkGrid(gr, fault) : {}),
      };
    else fault("bad ground");
  }
  return {
    scene: {
      type: "level3d",
      environment: raw.environment,
      roads,
      parts,
      scenery,
      music: raw.music as string | null,
      ...(look ? { look } : {}),
      ...(interior ? { interior } : {}),
      ...(blocks.length ? { blocks } : {}),
      ...(ground ? { ground } : {}),
    },
    faults,
  };
}

/** A ground's grid of cells, or nothing (and a fault) when it is wrong: the plain slab is drawn. */
function checkGrid(
  gr: Record<string, unknown>,
  fault: (why: string) => void,
): Pick<SceneGround, "cols" | "palette" | "cells"> {
  const { cols, palette, cells } = gr;
  const good =
    Array.isArray(palette) &&
    palette.length >= 1 &&
    palette.length <= 32 &&
    palette.every(
      (p) =>
        isRecord(p) &&
        opt(p.surface, (s) => (SURFACE_KINDS as readonly unknown[]).includes(s)) &&
        opt(p.tint, isHex),
    ) &&
    Array.isArray(cells) &&
    cells.length >= 1 &&
    cells.length <= SCENE3D_CAPS.groundCells &&
    Number.isInteger(cols) &&
    (cols as number) >= 1 &&
    cells.length % (cols as number) === 0 &&
    cells.every((c) => Number.isInteger(c) && c >= -1 && c < palette.length);
  if (!good) {
    fault("bad ground cells");
    return {};
  }
  return {
    cols: cols as number,
    palette: (palette as Record<string, unknown>[]).map((p) => ({
      ...(p.surface !== undefined ? { surface: p.surface as SurfaceKind } : {}),
      ...(p.tint !== undefined ? { tint: p.tint as string } : {}),
    })),
    cells: [...(cells as number[])],
  };
}

export function checkFrameScene3d(raw: unknown, vocab: SceneVocabulary): Checked<FrameScene3D> {
  if (!isRecord(raw) || raw.type !== "frame3d")
    return { scene: null, faults: ["not a 3d frame scene"] };
  const faults: string[] = [];
  const fault = (why: string) => faults.push(why);

  const cam = isRecord(raw.camera) ? raw.camera : {};
  const camera =
    num(cam.x, -W, W) &&
    num(cam.y, -W, W) &&
    num(cam.z, -W, W) &&
    num(cam.tx, -W, W) &&
    num(cam.ty, -W, W) &&
    num(cam.tz, -W, W) &&
    num(cam.fov, 20, 120) &&
    num(cam.roll, -7, 7) &&
    num(cam.shake, 0, 5)
      ? {
          x: cam.x,
          y: cam.y,
          z: cam.z,
          tx: cam.tx,
          ty: cam.ty,
          tz: cam.tz,
          fov: cam.fov,
          roll: cam.roll,
          shake: cam.shake,
        }
      : (fault("bad camera"),
        { x: 0, y: 5, z: -10, tx: 0, ty: 0, tz: 0, fov: 60, roll: 0, shake: 0 });

  const objects = cappedList<Object3D>("objects", raw.objects, fault, SCENE3D_CAPS.objects).filter(
    (o) => {
      const ok =
        isRecord(o) &&
        typeof o.id === "string" &&
        /^[a-z0-9._:-]{1,48}$/.test(o.id) &&
        modelOk(o.model, vocab) &&
        opt(
          o.parts,
          (p) => Array.isArray(p) && p.length <= 8 && p.every((m) => modelOk(m, vocab)),
        ) &&
        num(o.x, -W, W) &&
        num(o.y, -W, W) &&
        num(o.z, -W, W) &&
        numbers(o.f, 3, -1.01, 1.01) &&
        numbers(o.u, 3, -1.01, 1.01) &&
        opt(o.scale, (v) => num(v, 0.01, 100)) &&
        opt(o.state, (v) => (OBJECT_STATES as readonly unknown[]).includes(v)) &&
        opt(o.tint, isHex) &&
        opt(o.tint2, isHex) &&
        opt(o.t, (v) => num(v, 0, 1e6)) &&
        opt(o.speed, (v) => num(v, -500, 500)) &&
        opt(o.steer, (v) => num(v, -1, 1));
      if (!ok) fault("object with an unknown model or bad values");
      return ok;
    },
  );

  const effects = cappedList<SceneEffect3D>(
    "effects",
    raw.effects,
    fault,
    SCENE3D_CAPS.effects,
  ).filter((e) => {
    const ok =
      isRecord(e) &&
      (EFFECT3D_NAMES as readonly unknown[]).includes(e.name) &&
      num(e.x, -W, W) &&
      num(e.y, -W, W) &&
      num(e.z, -W, W) &&
      opt(e.color, isHex);
    if (!ok) fault("unknown effect");
    return ok;
  });

  const markers = cappedList<Marker>("hud", raw.markers, fault, SCENE3D_CAPS.markers).filter(
    (m) => {
      const ok =
        isRecord(m) &&
        Number.isInteger(m.road) &&
        num(m.road, 0, SCENE3D_CAPS.roads) &&
        num(m.s, 0, SCENE3D_CAPS.roadSamples) &&
        num(m.lat, -100, 100) &&
        isHex(m.color) &&
        typeof m.player === "boolean";
      if (!ok) fault("bad marker");
      return ok;
    },
  );

  const eng = isRecord(raw.engine) ? raw.engine : {};
  const engine =
    num(eng.pitch, 0, 4) && num(eng.volume, 0, 1)
      ? { pitch: eng.pitch, volume: eng.volume }
      : (fault("bad engine"), { pitch: 1, volume: 0 });

  const common = checkCommonParts(raw, vocab, fault);
  const room = checkRoom(raw.room, vocab, fault);
  const panelsAndBars = checkPanels(raw, fault);
  // a 3D frame has no world plane for panels: only screen ones are kept
  const panels = panelsAndBars.panels.filter((p) => p.space === "screen");
  const bars = panelsAndBars.bars.filter((b) => b.space === "screen");
  if (panels.length < panelsAndBars.panels.length || bars.length < panelsAndBars.bars.length)
    fault("a world panel or bar in a 3d frame");
  const music = raw.music;
  const musicOk =
    music === undefined || music === null || (typeof music === "string" && vocab.music.has(music));
  if (!musicOk) fault("unknown music");
  const musicTime = raw.musicTime;
  if (musicTime !== undefined && !num(musicTime, 0, 3600)) fault("bad music time");
  return {
    scene: {
      type: "frame3d",
      tick: num(raw.tick, 0, 1e9) ? (raw.tick as number) : 0,
      camera,
      objects,
      effects,
      markers,
      engine,
      texts: common.texts,
      hud: common.hud,
      sounds: common.sounds,
      overlay: { fade: common.overlay.fade, dim: common.overlay.dim },
      minimap: raw.minimap === true,
      ...(room ? { room } : {}),
      ...(panels.length ? { panels } : {}),
      ...(bars.length ? { bars } : {}),
      ...(music !== undefined && musicOk ? { music: music as string | null } : {}),
      ...(num(musicTime, 0, 3600) ? { musicTime: musicTime as number } : {}),
    },
    faults,
  };
}

void ROAD_STEP;
