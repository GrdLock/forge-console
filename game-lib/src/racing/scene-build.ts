/** Turns a race into scene messages: the level (roads, parts, scenery) once, then a frame a step. */
import { createRandom } from "../core/random.ts";
import type { Environment } from "../world3d/schema.ts";
import type { LevelScene3D, RoadScene, SceneryBatch, ScenePart } from "../scene/protocol3d.ts";
import { ROAD_FLAGS, ROAD_STEP } from "../scene/protocol3d.ts";
import type { TrackData } from "./data.ts";
import { FLAG, type Road, type Track, frameAt } from "./track.ts";

function roadScene(road: Road, closedOff: boolean): RoadScene {
  const stride = Math.max(1, Math.round(ROAD_STEP / road.h));
  const n = road.closed ? Math.floor(road.n / stride) : Math.floor((road.n - 1) / stride) + 1;
  const pos: number[] = [];
  const up: number[] = [];
  const side: number[] = [];
  const width: number[] = [];
  const surf: number[] = [];
  const edgeL: number[] = [];
  const edgeR: number[] = [];
  const flags: number[] = [];
  const r1 = (v: number): number => Math.round(v * 100) / 100;
  const r3 = (v: number): number => Math.round(v * 1000) / 1000;
  for (let i = 0; i < n; i++) {
    const k = i * stride;
    for (let a = 0; a < 3; a++) {
      pos.push(r1(road.pos[k]![a]!));
      up.push(r3(road.up[k]![a]!));
      side.push(r3(road.side[k]![a]!));
    }
    width.push(road.width[k]!);
    surf.push(road.surf[k]!);
    edgeL.push(road.edgeL[k]!);
    edgeR.push(road.edgeR[k]!);
    let f = 0;
    const raw = road.flags[k]!;
    if (raw & FLAG.gap || closedOff) f |= ROAD_FLAGS.gap;
    if (raw & FLAG.tunnel) f |= ROAD_FLAGS.tunnel;
    if (raw & FLAG.bridge) f |= ROAD_FLAGS.bridge;
    if (raw & FLAG.sticky) f |= ROAD_FLAGS.sticky;
    flags.push(f);
  }
  return { id: road.id, closed: road.closed, n, pos, up, side, width, surf, edgeL, edgeR, flags };
}

/** Samples of a road at ROAD_STEP, for the scenery's ground height. */
function nearestY(roads: readonly Road[], x: number, z: number): { d: number; y: number } {
  let best = Infinity;
  let y = 0;
  for (const r of roads) {
    for (let i = 0; i < r.n; i += 4) {
      const p = r.pos[i]!;
      const dd = (p[0] - x) * (p[0] - x) + (p[2] - z) * (p[2] - z);
      if (dd < best) {
        best = dd;
        y = p[1];
      }
    }
  }
  return { d: Math.sqrt(best), y };
}

/** Whether (x, z) is further than `r` metres from the chords a camera looks along near `s`. */
function clearOfChords(road: Road, s: number, x: number, z: number, r: number): boolean {
  for (const shift of [-30, 0, 30]) {
    const a = frameAt(road, s + shift - 45).pos;
    const b = frameAt(road, s + shift + 45).pos;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / len2));
    if (Math.hypot(x - (a[0] + dx * t), z - (a[2] + dz * t)) < r) return false;
  }
  return true;
}

/**
 * `reach` is how far a model stretches sideways from its origin at scale 1 (its footprint, from
 * `camera-clear.ts`): scattered things are kept that far off the road, plus a gap, so a big shed
 * placed by its middle never stands over the road with the chase camera inside it.
 */
export function sceneryFor(
  data: TrackData,
  track: Track,
  env: Environment | undefined,
  reach: (model: string) => number = () => 0,
): SceneryBatch[] {
  const batches = new Map<string, number[]>();
  const push = (
    model: string,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
  ): void => {
    let list = batches.get(model);
    if (!list) batches.set(model, (list = []));
    list.push(
      Math.round(x * 10) / 10,
      Math.round(y * 10) / 10,
      Math.round(z * 10) / 10,
      Math.round(yaw * 10) / 10,
      Math.round(scale * 100) / 100,
    );
  };
  const placed = data.scenery.length;
  for (const p of data.scenery) {
    const y = p.y ?? nearestY(track.roads, p.at[0], p.at[1]).y;
    push(p.model, p.at[0], y, p.at[1], p.yaw, p.scale);
  }
  if (env) {
    let budget = 26000 - placed;
    for (const sc of data.scatter) {
      const set = env.scatter[sc.set];
      if (!set || budget <= 0) continue;
      const rng = createRandom(sc.seed * 7919 + 13);
      const road = track.main;
      const total = set.reduce((a, e) => a + e.weight, 0);
      const to = Math.min(sc.to, road.length);
      const count = Math.floor(((to - sc.from) / 100) * sc.density);
      for (let k = 0; k < count && budget > 0; k++) {
        const s = sc.from + rng.next() * (to - sc.from);
        const f = frameAt(road, s);
        const sideSign =
          sc.side === "left" ? -1 : sc.side === "right" ? 1 : rng.next() < 0.5 ? -1 : 1;
        const d = f.width / 2 + sc.near[0] + rng.next() * Math.max(0, sc.near[1] - sc.near[0]);
        const x = f.pos[0] + f.side[0] * sideSign * d;
        const z = f.pos[2] + f.side[2] * sideSign * d;
        const near = nearestY(track.roads, x, z);
        if (near.d < f.width / 2 + 4) continue;
        if (sc.clear > 0 && !clearOfChords(road, s, x, z, sc.clear)) continue;
        let pick = rng.next() * total;
        let entry = set[0]!;
        for (const e of set) {
          pick -= e.weight;
          if (pick <= 0) {
            entry = e;
            break;
          }
        }
        const yaw = rng.next() * 360;
        const scale = entry.scale[0] + rng.next() * (entry.scale[1] - entry.scale[0]);
        // the whole model off the road, not only its middle
        if (near.d - f.width / 2 < reach(entry.model) * scale + 1.5) continue;
        push(entry.model, x, near.y, z, yaw, scale);
        budget--;
      }
    }
  }
  return [...batches.entries()].map(([model, t]) => ({ model, t }));
}

export function levelSceneFor(
  data: TrackData,
  track: Track,
  env: Environment | undefined,
  music: string | null,
  reach?: (model: string) => number,
): LevelScene3D {
  const roads = track.roads.map((r, i) => roadScene(r, i > 0 && !track.branches[i - 1]!.open));
  const parts: ScenePart[] = [];
  const idx = (id: string): number =>
    id === "main" ? 0 : (track.branches.find((b) => b.data.id === id)?.index ?? 0);
  parts.push({ kind: "start", road: 0, s: 0, lat: 0, w: track.main.width[0]!, len: 3 });
  for (const p of data.parts) {
    if (p.kind === "boost")
      parts.push({
        kind: "boost",
        road: idx(p.road),
        s: p.s / ROAD_STEP,
        lat: p.lat,
        w: 6,
        len: 6,
      });
    else if (p.kind === "ramp")
      parts.push({
        kind: "ramp",
        road: idx(p.road),
        s: p.s / ROAD_STEP,
        lat: p.lat,
        w: p.w,
        len: 6,
      });
    else if (p.kind === "sign")
      parts.push({
        kind: "sign",
        road: idx(p.road),
        s: p.s / ROAD_STEP,
        lat: (p.side === "left" ? -1 : 1) * (track.roads[idx(p.road)]!.width[0]! / 2 + 2),
        w: 1,
        len: 1,
        model: p.model,
      });
  }
  return {
    type: "level3d",
    environment: data.environment,
    roads,
    parts,
    scenery: sceneryFor(data, track, env, reach),
    music,
  };
}
