/**
 * Where the road is, for things that are not the road: a grid over every drawn road sample so
 * that "the road nearest this point" is a few lookups. Used for blob shadows (the plane under a
 * racer) and the minimap. Pure.
 */
import { ROAD_FLAGS, type RoadScene } from "./lib.ts";

export interface RoadHit {
  readonly road: number;
  readonly sample: number;
  /** Squared 3D distance from the query point to the sample. */
  readonly d2: number;
  /** Metres to the right of the centre line, and above the road along its up vector. */
  readonly lat: number;
  readonly height: number;
  readonly half: number;
  /** The road's up vector at the sample. */
  readonly up: readonly [number, number, number];
}

const KEY = (ix: number, iz: number): number => ix * 73856 + iz * 19349663;

export class RoadIndex {
  private readonly cells = new Map<number, number[]>();
  private readonly roadOf: number[] = [];
  private readonly sampleOf: number[] = [];
  private readonly px: number[] = [];
  private readonly py: number[] = [];
  private readonly pz: number[] = [];
  private maxReach = 0;

  constructor(
    private readonly roads: readonly RoadScene[],
    private readonly cell = 12,
  ) {
    roads.forEach((road, r) => {
      for (let i = 0; i < road.n; i++) {
        if (road.flags[i]! & ROAD_FLAGS.gap) continue;
        const id = this.px.length;
        const x = road.pos[i * 3]!;
        const y = road.pos[i * 3 + 1]!;
        const z = road.pos[i * 3 + 2]!;
        this.px.push(x);
        this.py.push(y);
        this.pz.push(z);
        this.roadOf.push(r);
        this.sampleOf.push(i);
        const k = KEY(Math.floor(x / cell), Math.floor(z / cell));
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(id);
        this.maxReach = Math.max(this.maxReach, road.width[i]! / 2);
      }
    });
  }

  get size(): number {
    return this.px.length;
  }

  /** The nearest drawn sample within `maxDist` metres (3D), or null. */
  nearest(x: number, y: number, z: number, maxDist = 40): RoadHit | null {
    if (this.px.length === 0) return null;
    const reach = Math.ceil(maxDist / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let best = -1;
    let bestD = maxDist * maxDist;
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dz = -reach; dz <= reach; dz++) {
        const list = this.cells.get(KEY(cx + dx, cz + dz));
        if (!list) continue;
        for (const id of list) {
          const ex = this.px[id]! - x;
          const ey = this.py[id]! - y;
          const ez = this.pz[id]! - z;
          const d = ex * ex + ey * ey + ez * ez;
          if (d < bestD) {
            bestD = d;
            best = id;
          }
        }
      }
    }
    if (best < 0) return null;
    const road = this.roads[this.roadOf[best]!]!;
    const i = this.sampleOf[best]!;
    const ox = x - this.px[best]!;
    const oy = y - this.py[best]!;
    const oz = z - this.pz[best]!;
    const lat = ox * road.side[i * 3]! + oy * road.side[i * 3 + 1]! + oz * road.side[i * 3 + 2]!;
    const height = ox * road.up[i * 3]! + oy * road.up[i * 3 + 1]! + oz * road.up[i * 3 + 2]!;
    return {
      road: this.roadOf[best]!,
      sample: i,
      d2: bestD,
      lat,
      height,
      half: road.width[i]! / 2,
      up: [road.up[i * 3]!, road.up[i * 3 + 1]!, road.up[i * 3 + 2]!],
    };
  }
}
