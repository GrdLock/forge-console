/**
 * A tiny builder for adventure areas: rooms are 20 x 11 blocks of text placed on a grid, parts
 * are given in a room's own coordinates and turned into area coordinates here, and doorways
 * between neighbouring rooms are carved for you.
 */
type Json = Record<string, unknown>;
export const RW = 20;
export const RH = 11;

export interface Room {
  /** Eleven rows of twenty characters. */
  rows: string[];
  /** What the border is carved with where a doorway goes (default: the room's floor). */
  floor?: string;
}

export interface Placed {
  room: string;
  x: number;
  y: number;
}

export interface AreaSpec {
  id: string;
  title: string;
  kind: "overworld" | "dungeon" | "interior";
  theme: string;
  music: string | null;
  /** The backdrop seen through open sky (a theme whose walls are clouds). */
  background?: string;
  dark?: boolean;
  floor?: "grass" | "path" | "sand" | "stone" | "wood" | "snow";
  /** Room ids on a grid; "" is empty. */
  grid: string[][];
  rooms: Record<string, Room>;
  /** Pairs of room ids to join with a doorway; by default every neighbour pair is joined. */
  links?: [string, string][] | "all";
  /** Neighbour pairs NOT to join (when links is "all"). */
  walls?: [string, string][];
  legend?: Record<string, Json>;
  parts?: (Json & Placed)[];
  entries: Record<string, [string, number, number, "n" | "e" | "s" | "w"]>;
  exits?: {
    room: string;
    x: number;
    y: number;
    w?: number;
    h?: number;
    to: [string, string];
    when?: Json;
  }[];
  tide?: { low: number; high: number; startLow?: boolean };
  chapter?: Json;
  boss?: Json & { arenaRoom: string; door?: string };
}

const pos = (spec: AreaSpec) => {
  const at = new Map<string, [number, number]>();
  spec.grid.forEach((row, gy) => row.forEach((id, gx) => id && at.set(id, [gx, gy])));
  return at;
};

export function build(spec: AreaSpec): Json {
  const at = pos(spec);
  const gw = Math.max(...spec.grid.map((r) => r.length));
  const gh = spec.grid.length;
  const grid: string[][] = Array.from({ length: gh * RH }, () => Array<string>(gw * RW).fill(" "));
  for (const [id, [gx, gy]] of at) {
    const room = spec.rooms[id];
    if (!room) throw new Error(`${spec.id}: no room ${id}`);
    if (room.rows.length !== RH)
      throw new Error(`${spec.id}/${id}: ${room.rows.length} rows, want ${RH}`);
    room.rows.forEach((row, y) => {
      if (row.length !== RW)
        throw new Error(`${spec.id}/${id} row ${y}: ${row.length} columns, want ${RW}: "${row}"`);
      for (let x = 0; x < RW; x++) grid[gy * RH + y]![gx * RW + x] = row[x]!;
    });
  }
  // doorways
  const linked = (a: string, b: string): boolean => {
    if (spec.links && spec.links !== "all")
      return spec.links.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
    return !(spec.walls ?? []).some(([p, q]) => (p === a && q === b) || (p === b && q === a));
  };
  for (const [id, [gx, gy]] of at) {
    const right = spec.grid[gy]?.[gx + 1];
    const below = spec.grid[gy + 1]?.[gx];
    if (right && at.has(right) && linked(id, right)) {
      const fa = spec.rooms[id]!.floor ?? ".";
      const fb = spec.rooms[right]!.floor ?? ".";
      for (let y = 4; y <= 6; y++) {
        grid[gy * RH + y]![gx * RW + RW - 1] = fa;
        grid[gy * RH + y]![(gx + 1) * RW] = fb;
      }
    }
    if (below && at.has(below) && linked(id, below)) {
      const fa = spec.rooms[id]!.floor ?? ".";
      const fb = spec.rooms[below]!.floor ?? ".";
      for (let x = 9; x <= 10; x++) {
        grid[(gy + 1) * RH - 1]![gx * RW + x] = fa;
        grid[(gy + 1) * RH]![gx * RW + x] = fb;
      }
    }
  }
  const g = (room: string, x: number, y: number): [number, number] => {
    const p = at.get(room);
    if (!p) throw new Error(`${spec.id}: no room ${room}`);
    return [p[0] * RW + x, p[1] * RH + y];
  };
  // scattered scenery never lands on a thing to pick up or open: clear it back to the floor
  const SCENERY = new Set(["T", "B", "R", "h"]);
  for (const q of spec.parts ?? []) {
    if (!["petal", "corner", "berries", "key", "item", "chest"].includes(q.kind as string))
      continue;
    const [px, py] = g(q.room, q.x, q.y);
    if (SCENERY.has(grid[py]![px]!)) grid[py]![px] = spec.rooms[q.room]!.floor ?? ".";
  }
  const parts = (spec.parts ?? []).map(({ room, x, y, ...rest }) => {
    const [gx, gy] = g(room, x, y);
    const [ox, oy] = [gx - x, gy - y];
    const r: Json = { ...rest, x: gx, y: gy };
    const shift = (c: unknown): [number, number] => [
      (c as [number, number])[0] + ox,
      (c as [number, number])[1] + oy,
    ];
    const world = (c: unknown): [number, number] => {
      const [rm, cx, cy] = c as [string, number, number];
      return g(rm, cx, cy);
    };
    if (r.kind === "sequence") r.bells = (r.bells as unknown[]).map(shift);
    if (r.kind === "roller") r.to = shift(r.to);
    if (r.kind === "challenge")
      r.enemies = (r.enemies as { enemy: string; x: number; y: number }[]).map((e) => ({
        enemy: e.enemy,
        x: e.x + ox,
        y: e.y + oy,
      }));
    if (r.kind === "scrap") r.path = (r.path as unknown[]).map(world);
    if (r.kind === "switch" && r.race) r.race = world(r.race);
    return r;
  });
  const entries: Record<string, unknown> = {};
  for (const [name, [room, x, y, d]] of Object.entries(spec.entries)) {
    const [gx, gy] = g(room, x, y);
    entries[name] = [gx, gy, d];
  }
  const exits = (spec.exits ?? []).map((e) => {
    const [gx, gy] = g(e.room, e.x, e.y);
    return {
      x: gx,
      y: gy,
      w: e.w ?? 1,
      h: e.h ?? 1,
      to: e.to,
      ...(e.when ? { when: e.when } : {}),
    };
  });
  const out: Json = {
    title: spec.title,
    kind: spec.kind,
    theme: spec.theme,
    background: spec.background ?? "none",
    music: spec.music,
    ...(spec.dark ? { dark: true } : {}),
    ...(spec.floor ? { floor: spec.floor } : {}),
    rows: grid.map((r) => r.join("")),
    ...(spec.legend ? { legend: spec.legend } : {}),
    ...(parts.length ? { parts } : {}),
    entries,
    ...(exits.length ? { exits } : {}),
    ...(spec.tide ? { tide: spec.tide } : {}),
    ...(spec.chapter ? { chapter: spec.chapter } : {}),
  };
  if (spec.boss) {
    const { arenaRoom, door, ...b } = spec.boss;
    const p = at.get(arenaRoom);
    if (!p) throw new Error(`${spec.id}: no boss room ${arenaRoom}`);
    const [bx, by] = (b.at as [number, number]) ?? [10, 5];
    delete b.at;
    out.boss = {
      ...b,
      x: p[0] * RW + bx,
      y: p[1] * RH + by,
      arena: [p[0] * RW, p[1] * RH, RW, RH],
      ...(door ? { door } : {}),
    };
  }
  return out;
}

// ---- part helpers: every one takes a room and local coordinates ---------------------------------
type P = Json & Placed;
const at = (room: string, x: number, y: number): Placed => ({ room, x, y });
export const chest = (room: string, x: number, y: number, give: Json[], id?: string): P => ({
  kind: "chest",
  ...(id ? { id } : {}),
  give,
  ...at(room, x, y),
});
export const key = (room: string, x: number, y: number): P => ({ kind: "key", ...at(room, x, y) });
export const petal = (room: string, x: number, y: number): P => ({
  kind: "petal",
  ...at(room, x, y),
});
export const corner = (room: string, x: number, y: number): P => ({
  kind: "corner",
  ...at(room, x, y),
});
export const berries = (room: string, x: number, y: number, n = 5): P => ({
  kind: "berries",
  n,
  ...at(room, x, y),
});
export const gate = (
  id: string,
  room: string,
  x: number,
  y: number,
  w: number,
  h: number,
  style: "door" | "lock" | "biglock" | "shutter" = "door",
  needs?: string,
  when?: Json,
): P => ({
  kind: "gate",
  id,
  w,
  h,
  style,
  ...(needs ? { needs } : {}),
  ...(when ? { when } : {}),
  ...at(room, x, y),
});
export const plate = (room: string, x: number, y: number, opens: string[], heavy = false): P => ({
  kind: "plate",
  opens,
  ...(heavy ? { heavy: true } : {}),
  ...at(room, x, y),
});
export const sw = (
  room: string,
  x: number,
  y: number,
  opens: string[],
  seconds?: number,
  race?: [string, number, number],
): P => ({
  kind: "switch",
  opens,
  ...(seconds ? { seconds } : {}),
  ...(race ? { race } : {}),
  ...at(room, x, y),
});
export const crystal = (room: string, x: number, y: number): P => ({
  kind: "crystal",
  ...at(room, x, y),
});
export const bells = (
  room: string,
  cells: [number, number][],
  order: number[],
  opens: string[],
): P => ({ kind: "sequence", bells: cells, order, opens, ...at(room, cells[0]![0], cells[0]![1]) });
export const pinwheel = (room: string, x: number, y: number, opens: string[]): P => ({
  kind: "pinwheel",
  opens,
  ...at(room, x, y),
});
export const sprout = (
  room: string,
  x: number,
  y: number,
  dir: "n" | "e" | "s" | "w",
  len: number,
  shape: "bridge" | "ladder" = "bridge",
  boss = false,
): P => ({ kind: "sprout", dir, len, shape, ...(boss ? { boss: true } : {}), ...at(room, x, y) });
export const post = (room: string, x: number, y: number): P => ({
  kind: "post",
  ...at(room, x, y),
});
export const torch = (room: string, x: number, y: number, r = 3.4): P => ({
  kind: "torch",
  r,
  ...at(room, x, y),
});
export const block = (room: string, x: number, y: number): P => ({
  kind: "block",
  ...at(room, x, y),
});
export const waystone = (room: string, x: number, y: number): P => ({
  kind: "waystone",
  ...at(room, x, y),
});
export const sign = (room: string, x: number, y: number, dialogue: string): P => ({
  kind: "sign",
  dialogue,
  ...at(room, x, y),
});
export const npc = (room: string, x: number, y: number, who: string, when?: Json): P => ({
  kind: "npc",
  npc: who,
  ...(when ? { when } : {}),
  ...at(room, x, y),
});
export const enemy = (room: string, x: number, y: number, kind: string): P => ({
  kind: "enemy",
  enemy: kind,
  ...at(room, x, y),
});
export const scrap = (
  room: string,
  x: number,
  y: number,
  path: [string, number, number][],
  opens: string[],
  give: Json[],
): P => ({ kind: "scrap", path, opens, give, ...at(room, x, y) });
export const roller = (
  room: string,
  x: number,
  y: number,
  to: [number, number],
  period: number,
  phase = 0,
): P => ({ kind: "roller", to, period, ...(phase ? { phase } : {}), ...at(room, x, y) });
export const challenge = (
  room: string,
  x: number,
  y: number,
  w: number,
  h: number,
  enemies: { enemy: string; x: number; y: number }[],
  opens: string[],
  give: Json[],
): P => ({ kind: "challenge", w, h, enemies, opens, give, ...at(room, x, y) });
export const item = (room: string, x: number, y: number, give: Json[], look?: string): P => ({
  kind: "item",
  give,
  ...(look ? { look } : {}),
  ...at(room, x, y),
});

/** A room whose interior is open ground, with a border of `wall`; `edits` overwrite characters. */
export function box(wall: string, floor: string, edits: [number, number, string][] = []): string[] {
  const rows: string[][] = Array.from({ length: RH }, (_, y) =>
    Array.from({ length: RW }, (_, x) =>
      x === 0 || y === 0 || x === RW - 1 || y === RH - 1 ? wall : floor,
    ),
  );
  for (const [x, y, ch] of edits) rows[y]![x] = ch;
  return rows.map((r) => r.join(""));
}
/** Draws a rectangle of `ch` into rows. */
export function fill(
  rows: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  ch: string,
): string[] {
  const out = rows.map((r) => r.split(""));
  for (let yy = y; yy < y + h; yy++)
    for (let xx = x; xx < x + w; xx++) if (out[yy]?.[xx] !== undefined) out[yy]![xx] = ch;
  return out.map((r) => r.join(""));
}
export function put(rows: string[], cells: [number, number, string][]): string[] {
  const out = rows.map((r) => r.split(""));
  for (const [x, y, ch] of cells) if (out[y]?.[x] !== undefined) out[y]![x] = ch;
  return out.map((r) => r.join(""));
}

/** A small deterministic random for scattering scenery. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
/** Scatters `ch` over plain `base` floor, never on the lanes between doorways or on `keep` cells. */
export function scatter(
  rows: string[],
  ch: string,
  count: number,
  seed: number,
  base = ".",
  keep: [number, number][] = [],
  lanes = true,
): string[] {
  const r = rng(seed);
  const out = rows.map((row) => row.split(""));
  const kept = new Set(keep.map(([x, y]) => `${x},${y}`));
  let placed = 0;
  for (let tries = 0; tries < count * 30 && placed < count; tries++) {
    const x = 1 + Math.floor(r() * (RW - 2));
    const y = 1 + Math.floor(r() * (RH - 2));
    if (out[y]![x] !== base || kept.has(`${x},${y}`)) continue;
    if (lanes && ((y >= 3 && y <= 7) || (x >= 8 && x <= 11))) continue;
    out[y]![x] = ch;
    placed++;
  }
  return out.map((row) => row.join(""));
}
/** Rows of a room as given: a list of eleven strings, checked. */
export const room = (rows: string[], floor?: string): Room => ({
  rows,
  ...(floor ? { floor } : {}),
});
