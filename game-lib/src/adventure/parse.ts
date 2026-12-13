/** An area's data turned into a grid, rooms, parts and entries the simulation and the checks share. */
import { type AreaData, type Part, areaRows } from "./data.ts";
import { T, TILE_CHARS } from "./tiles.ts";

export interface Room {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly name: string;
}

/** A part with its place in the area; `idx` is its bit in the area's opened set. */
export interface PartRt {
  readonly idx: number;
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly def: Part;
}

export interface ParsedArea {
  readonly id: string;
  readonly data: AreaData;
  readonly width: number;
  readonly height: number;
  /** The tiles as the area starts: gates closed, pegs in phase A, the tide as `tide.startLow` says. */
  readonly tiles: Uint8Array;
  readonly rooms: readonly Room[];
  readonly parts: readonly PartRt[];
  readonly partById: ReadonlyMap<string, PartRt>;
  readonly floor: number;
  readonly problems: readonly string[];
}

const FLOOR_CODES: Readonly<Record<string, number>> = {
  grass: T.GRASS,
  path: T.PATH,
  sand: T.SAND,
  stone: T.STONE,
  wood: T.WOOD,
  snow: T.SNOW,
};
const defaultFloor = (kind: AreaData["kind"]): string =>
  kind === "overworld" ? "grass" : kind === "dungeon" ? "stone" : "wood";

export function parseArea(id: string, data: AreaData): ParsedArea {
  const problems: string[] = [];
  const rows = areaRows(data);
  const height = rows.length;
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const floorChar = data.floor ?? defaultFloor(data.kind);
  const floor = FLOOR_CODES[floorChar] ?? T.GRASS;
  const tiles = new Uint8Array(width * height);
  const parts: PartRt[] = [];
  const used = new Set<string>();
  const add = (def: Part, x: number, y: number): void => {
    let pid = def.id;
    if (!pid) {
      pid = `${def.kind}${parts.length}`;
    }
    if (used.has(pid)) {
      problems.push(`part id "${pid}" is used twice`);
      pid = `${pid}-${parts.length}`;
    }
    used.add(pid);
    parts.push({ idx: parts.length, id: pid, x, y, def: { ...def, id: pid, x, y } as Part });
  };

  for (let y = 0; y < height; y++) {
    const line = rows[y]!;
    for (let x = 0; x < width; x++) {
      const ch = x < line.length ? line[x]! : " ";
      let code = TILE_CHARS[ch];
      if (code === undefined) {
        const entry = data.legend?.[ch];
        if (!entry) {
          problems.push(`row ${y}, column ${x}: "${ch}" is not a tile or in the legend`);
          code = floor;
        } else {
          code = floor;
          if ("npc" in entry) add({ kind: "npc", x, y, npc: entry.npc }, x, y);
          else if ("enemy" in entry) add({ kind: "enemy", x, y, enemy: entry.enemy }, x, y);
          else add({ ...entry.part, x, y } as Part, x, y);
        }
      }
      if (code === T.CRACKED || code === T.CLOD)
        add({ kind: "crack", id: `crack-${x}-${y}`, x, y }, x, y);
      tiles[y * width + x] = code;
    }
  }
  for (const p of data.parts ?? []) add(p, p.x, p.y);

  for (const p of parts) {
    if (p.def.kind === "gate") {
      const code =
        p.def.style === "lock"
          ? T.LOCK
          : p.def.style === "biglock"
            ? T.BIGLOCK
            : p.def.style === "shutter"
              ? T.OPEN
              : T.DOOR;
      for (let yy = p.y; yy < p.y + p.def.h; yy++)
        for (let xx = p.x; xx < p.x + p.def.w; xx++)
          if (xx < width && yy < height) tiles[yy * width + xx] = code;
    }
  }
  if (data.tide) {
    const low = data.tide.startLow !== false;
    for (let i = 0; i < tiles.length; i++)
      if (tiles[i] === T.TIDE_LOW && !low) tiles[i] = T.TIDE_HIGH;
  }

  // rooms: the data's rectangles, or a grid of the default size, keeping those with any ground
  const rooms: Room[] = [];
  const hasGround = (x: number, y: number, w: number, h: number): boolean => {
    for (let yy = y; yy < Math.min(height, y + h); yy++)
      for (let xx = x; xx < Math.min(width, x + w); xx++)
        if (tiles[yy * width + xx] !== T.VOID) return true;
    return false;
  };
  if (data.rooms?.length) {
    for (const r of data.rooms)
      rooms.push({
        index: rooms.length,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
        name: r.name ?? `room${rooms.length}`,
      });
  } else {
    const [rw, rh] = data.room ?? [20, 11];
    for (let ry = 0; ry * rh < height; ry++)
      for (let rx = 0; rx * rw < width; rx++)
        if (hasGround(rx * rw, ry * rh, rw, rh))
          rooms.push({
            index: rooms.length,
            x: rx * rw,
            y: ry * rh,
            // the last room in a row or column stops at the area's edge
            w: Math.min(rw, width - rx * rw),
            h: Math.min(rh, height - ry * rh),
            name: `r${rx}-${ry}`,
          });
  }
  return {
    id,
    data,
    width,
    height,
    tiles,
    rooms,
    parts,
    partById: new Map(parts.map((p) => [p.id, p])),
    floor,
    problems,
  };
}

/** The room containing a tile (or null). */
export function roomAt(area: ParsedArea, x: number, y: number): Room | null {
  for (const r of area.rooms) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r;
  return null;
}
