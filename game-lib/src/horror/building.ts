/**
 * The building, parsed: each floor's cells and zones, the doors (found from their characters,
 * named by the data where it names them), fixtures, cameras, props and points in world metres,
 * and the stairs. Also what the page is sent once a night: the interior scene.
 */
import { FURNITURE_FOOTPRINT, type Solid, overlap, solidOf } from "./solids.ts";
import type { InteriorDoorKind, InteriorScene } from "../scene/protocol3d.ts";
import type { SurfaceKind } from "../world3d/look.ts";
import { type At, type BuildingData, CELL, CELL_CHARS, type CellChar } from "./data.ts";

export interface Zone {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly height: number;
  readonly safe: boolean;
  readonly ambience: string | null;
  readonly floor: SurfaceKind;
  readonly wall: SurfaceKind;
  readonly dado: SurfaceKind | null;
  readonly ceiling: SurfaceKind;
  readonly floorTint?: string;
  readonly wallTint?: string;
  readonly light?: string;
}

export interface Floor {
  readonly index: number;
  readonly id: string;
  /** World height of the ground. */
  readonly level: number;
  readonly w: number;
  readonly h: number;
  /** One character per cell, row by row. */
  readonly cells: string;
  /** The zone index of each cell, or -1. */
  readonly zoneOf: Int16Array;
  readonly zones: readonly Zone[];
}

export type DoorKind = InteriorDoorKind;

export interface Door {
  readonly index: number;
  readonly id: string;
  readonly floor: number;
  readonly x: number;
  readonly y: number;
  readonly kind: DoorKind;
  /** "x": the door lies along x and you walk through along z; "z" the other way. */
  readonly axis: "x" | "z";
  readonly key: string | null;
  readonly locked: boolean;
  readonly open: boolean;
}

/** A place in world metres: floor, x, z (y is the floor's level). */
export interface Place {
  readonly f: number;
  readonly x: number;
  readonly z: number;
}

export interface Fixture {
  readonly index: number;
  readonly f: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: string;
  readonly color: string;
  readonly range: number;
  readonly circuit: string;
  readonly flicker: number;
}

export interface Camera {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly f: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Radians, 0 looks along +z. */
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface Stair {
  readonly a: Place;
  readonly b: Place;
}

export interface Lodge {
  readonly seat: Place;
  /** Radians, the way the desk faces. */
  readonly facing: number;
  readonly left: number;
  readonly right: number;
  readonly hatch: number | null;
  readonly leftWait: Place;
  readonly rightWait: Place;
  readonly hatchWait: Place | null;
}

export interface Building {
  readonly floors: readonly Floor[];
  readonly doors: readonly Door[];
  readonly fixtures: readonly Fixture[];
  readonly cameras: readonly Camera[];
  readonly stairs: readonly Stair[];
  readonly points: Readonly<Record<string, Place>>;
  readonly lodge: Lodge | null;
  readonly environment: string;
  readonly data: BuildingData;
  /** The door index at a floor and cell, or -1. */
  doorAt(f: number, x: number, y: number): number;
  /** The cell character (space outside). */
  cell(f: number, x: number, y: number): CellChar;
  zoneAt(f: number, x: number, y: number): Zone | null;
  /** A room by its id, on any floor. */
  zoneById(id: string): Zone | null;
  /** Door index by id, or -1. */
  door(id: string): number;
  /** Furniture and props that stand in the way. */
  readonly solids: readonly Solid[];
  /** The solids that may touch a body standing in this cell (within a metre of it). */
  solidsNear(f: number, x: number, y: number): readonly Solid[];
  /** True when a solid covers the cell's centre: paths go round it. */
  solidCell(f: number, x: number, y: number): boolean;
}

const DEG = Math.PI / 180;

/** World metres of a cell place (`at` counts cells, a whole number is the cell's centre). */
export function placeOf(a: At): Place {
  return { f: a[2] ?? 0, x: (a[0] + 0.5) * CELL, z: (a[1] + 0.5) * CELL };
}

const DOOR_KINDS: Partial<Record<CellChar, DoorKind>> = {
  d: "plain",
  k: "staff",
  H: "heavy",
  S: "shutter",
};

export function parseBuilding(data: BuildingData): Building {
  const floors: Floor[] = data.floors.map((fd, index) => {
    const h = fd.rows.length;
    const w = Math.max(...fd.rows.map((r) => r.length));
    let cells = "";
    for (const row of fd.rows) {
      for (let x = 0; x < w; x++) {
        const c = row[x] ?? " ";
        cells += CELL_CHARS.includes(c) ? c : "#";
      }
    }
    const zoneOf = new Int16Array(w * h).fill(-1);
    const zones: Zone[] = fd.zones.map((z, zi) => {
      const [zx, zy, zw, zh] = z.rect;
      for (let y = zy; y < Math.min(h, zy + zh); y++)
        for (let x = zx; x < Math.min(w, zx + zw); x++) zoneOf[y * w + x] = zi;
      return {
        id: z.id,
        name: z.name,
        x: zx,
        y: zy,
        w: zw,
        h: zh,
        height: z.height,
        safe: z.safe === true,
        ambience: z.ambience ?? null,
        floor: z.floor,
        wall: z.wall,
        dado: z.dado ?? null,
        ceiling: z.ceiling,
        ...(z.floorTint ? { floorTint: z.floorTint } : {}),
        ...(z.wallTint ? { wallTint: z.wallTint } : {}),
        ...(z.light ? { light: z.light } : {}),
      };
    });
    return { index, id: fd.id, level: fd.level, w, h, cells, zoneOf, zones };
  });

  const cell = (f: number, x: number, y: number): CellChar => {
    const fl = floors[f];
    if (!fl || x < 0 || y < 0 || x >= fl.w || y >= fl.h) return " ";
    return fl.cells[y * fl.w + x] as CellChar;
  };
  const solid = (c: CellChar) => c === "#" || c === " " || c === "w" || c === "c" || c === "v";

  const named = new Map<string, BuildingData["doors"][number]>();
  for (const d of data.doors) {
    const p = d.at;
    named.set(`${p[2] ?? 0}:${Math.round(p[0])}:${Math.round(p[1])}`, d);
  }
  const doors: Door[] = [];
  const doorIndex = new Map<string, number>();
  for (const fl of floors) {
    for (let y = 0; y < fl.h; y++) {
      for (let x = 0; x < fl.w; x++) {
        const kind = DOOR_KINDS[cell(fl.index, x, y)];
        if (!kind) continue;
        const key = `${fl.index}:${x}:${y}`;
        const n = named.get(key);
        const axis = solid(cell(fl.index, x - 1, y)) && solid(cell(fl.index, x + 1, y)) ? "x" : "z";
        const index = doors.length;
        doors.push({
          index,
          id: n?.id ?? `door-${fl.index}-${x}-${y}`,
          floor: fl.index,
          x,
          y,
          kind,
          axis,
          key: n?.key ?? null,
          locked: n?.locked === true,
          open: n?.open === true,
        });
        doorIndex.set(key, index);
      }
    }
  }
  const doorById = new Map(doors.map((d) => [d.id, d.index]));

  const levelOf = (f: number) => floors[f]?.level ?? 0;
  const fixtures: Fixture[] = data.fixtures.map((fx, index) => {
    const p = placeOf(fx.at);
    return {
      index,
      f: p.f,
      x: p.x,
      y: levelOf(p.f) + fx.h,
      z: p.z,
      kind: fx.kind,
      color: fx.color,
      range: fx.range,
      circuit: fx.circuit,
      flicker: fx.flicker ?? 0,
    };
  });
  const cameras: Camera[] = data.cameras.map((c, index) => {
    const p = placeOf(c.at);
    return {
      index,
      id: c.id,
      name: c.name,
      f: p.f,
      x: p.x,
      y: levelOf(p.f) + c.h,
      z: p.z,
      yaw: c.yaw * DEG,
      pitch: c.pitch * DEG,
      fov: c.fov,
    };
  });
  const points: Record<string, Place> = {};
  for (const [k, v] of Object.entries(data.points)) points[k] = placeOf(v);
  const lodge: Lodge | null = data.lodge
    ? {
        seat: placeOf(data.lodge.seat),
        facing: data.lodge.facing * DEG,
        left: doorById.get(data.lodge.left) ?? -1,
        right: doorById.get(data.lodge.right) ?? -1,
        hatch: data.lodge.hatch ? (doorById.get(data.lodge.hatch) ?? -1) : null,
        leftWait: placeOf(data.lodge.leftWait),
        rightWait: placeOf(data.lodge.rightWait),
        hatchWait: data.lodge.hatchWait ? placeOf(data.lodge.hatchWait) : null,
      }
    : null;

  const solids: Solid[] = [];
  for (const p of data.furniture) {
    const r = FURNITURE_FOOTPRINT[p.kind];
    if (!r) continue;
    const at = placeOf(p.at);
    solids.push(solidOf(at.f, at.x, at.z, p.yaw, r));
  }
  for (const p of data.props) {
    if (!p.solid) continue;
    const at = placeOf(p.at);
    const [w, d] = p.solid;
    solids.push(solidOf(at.f, at.x, at.z, p.yaw ?? 0, [-w / 2, w / 2, -d / 2, d / 2]));
  }
  const near = new Map<string, Solid[]>();
  const covered = new Set<string>();
  for (const sd of solids) {
    const ex = Math.abs(sd.cos) * sd.hx + Math.abs(sd.sin) * sd.hz;
    const ez = Math.abs(sd.sin) * sd.hx + Math.abs(sd.cos) * sd.hz;
    const x0 = Math.floor((sd.x - ex - 1) / CELL);
    const x1 = Math.floor((sd.x + ex + 1) / CELL);
    const z0 = Math.floor((sd.z - ez - 1) / CELL);
    const z1 = Math.floor((sd.z + ez + 1) / CELL);
    for (let cy = z0; cy <= z1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const k = `${sd.f}:${cx}:${cy}`;
        const list = near.get(k);
        if (list) list.push(sd);
        else near.set(k, [sd]);
        if (overlap(sd, (cx + 0.5) * CELL, (cy + 0.5) * CELL, 0.05) > 0) covered.add(k);
      }
  }
  const NONE: readonly Solid[] = [];

  return {
    solids,
    solidsNear: (f, x, y) => near.get(`${f}:${x}:${y}`) ?? NONE,
    solidCell: (f, x, y) => covered.has(`${f}:${x}:${y}`),
    floors,
    doors,
    fixtures,
    cameras,
    stairs: data.stairs.map((s) => ({ a: placeOf(s.a), b: placeOf(s.b) })),
    points,
    lodge,
    environment: data.environment,
    data,
    doorAt: (f, x, y) => doorIndex.get(`${f}:${x}:${y}`) ?? -1,
    cell,
    zoneAt(f, x, y) {
      const fl = floors[f];
      if (!fl || x < 0 || y < 0 || x >= fl.w || y >= fl.h) return null;
      const zi = fl.zoneOf[y * fl.w + x]!;
      return zi >= 0 ? fl.zones[zi]! : null;
    },
    zoneById: (id) => {
      for (const fl of floors) for (const z of fl.zones) if (z.id === id) return z;
      return null;
    },
    door: (id) => doorById.get(id) ?? -1,
  };
}

/** The interior the page builds once: cells, zones, doors, fixtures, props, cameras. */
export function interiorScene(b: Building): InteriorScene {
  const level = (f: number) => b.floors[f]?.level ?? 0;
  return {
    cell: CELL,
    floors: b.floors.map((f) => ({
      level: f.level,
      w: f.w,
      h: f.h,
      cells: f.cells,
      zones: f.zones.map((z) => ({
        x: z.x,
        y: z.y,
        w: z.w,
        h: z.h,
        height: z.height,
        floor: z.floor,
        wall: z.wall,
        ...(z.dado ? { dado: z.dado } : {}),
        ceiling: z.ceiling,
        ...(z.floorTint ? { floorTint: z.floorTint } : {}),
        ...(z.wallTint ? { wallTint: z.wallTint } : {}),
        ...(z.light ? { light: z.light } : {}),
      })),
    })),
    doors: b.doors.map((d) => ({ floor: d.floor, x: d.x, y: d.y, axis: d.axis, kind: d.kind })),
    fixtures: b.fixtures.map((f) => ({
      floor: f.f,
      x: f.x,
      y: f.y,
      z: f.z,
      kind: f.kind as InteriorScene["fixtures"][number]["kind"],
      color: f.color,
      range: f.range,
    })),
    props: b.data.props.map((p) => {
      const at = placeOf(p.at);
      return {
        model: p.model,
        floor: at.f,
        x: at.x,
        y: level(at.f) + (p.h ?? 0),
        z: at.z,
        yaw: p.yaw ?? 0,
        scale: p.scale ?? 1,
        ...(p.tint ? { tint: p.tint } : {}),
      };
    }),
    cameras: b.cameras.map((c) => ({ x: c.x, y: c.y, z: c.z })),
    furniture: b.data.furniture.map((p) => {
      const at = placeOf(p.at);
      return {
        kind: p.kind,
        floor: at.f,
        x: at.x,
        z: at.z,
        yaw: p.yaw,
        ...(p.tint ? { tint: p.tint } : {}),
      };
    }),
  };
}
