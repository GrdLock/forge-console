/**
 * The page's check on 3D scene messages (safety layer 4), the 3D twin of check.ts. Models,
 * environments, looks, sounds, music and text only by name from the package or the built-in
 * library; every number finite and bounded; counts capped. Anything else is dropped and
 * counted, so even code that got past every other layer can't show an unscreened word or
 * picture.
 */
import { isFiniteNumber } from "../core/math.ts";
import { EDGES, SURFACES } from "../world3d/schema.ts";
import { type LevelLook, SURFACE_KINDS } from "../world3d/look.ts";
import {
  type SceneVocabulary,
  type Checked,
  checkCommonParts,
  cappedList,
  isHex,
  isRecord,
  num,
  opt,
} from "./check.ts";
import {
  EFFECT3D_NAMES,
  type FrameScene3D,
  type LevelScene3D,
  OBJECT_STATES,
  PART_KINDS,
  ROAD_STEP,
  SCENE3D_CAPS,
  type Marker,
  type Object3D,
  type RoadScene,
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
  return {
    scene: {
      type: "level3d",
      environment: raw.environment,
      roads,
      parts,
      scenery,
      music: raw.music as string | null,
      ...(look ? { look } : {}),
    },
    faults,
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
    },
    faults,
  };
}

void ROAD_STEP;
