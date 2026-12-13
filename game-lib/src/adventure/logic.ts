/**
 * What the player has and has done (`Progress`), the condition and effect language over it, and
 * the tiles of an area as that progress leaves them. The simulation, the solver and the checks
 * all read the world through this one file, so they can't disagree about what a gate needs.
 */
import type { Cond, Effect } from "./data.ts";
import type { ParsedArea } from "./parse.ts";
import { T } from "./tiles.ts";

export interface Progress {
  items: Set<string>;
  /** Small keys held, by area. */
  keys: Record<string, number>;
  flags: Set<string>;
  counters: Record<string, number>;
  berries: number;
  petals: number;
  corners: number;
  /** Things done once, by area: one bit per part index. */
  opened: Record<string, Set<number>>;
  bosses: Set<string>;
  visited: Set<string>;
  quests: Record<string, 1 | 2>;
  /** Rooms seen, by area: one bit per room index. */
  seen: Record<string, Set<number>>;
}

export function newProgress(): Progress {
  return {
    items: new Set(),
    keys: {},
    flags: new Set(),
    counters: {},
    berries: 0,
    petals: 0,
    corners: 0,
    opened: {},
    bosses: new Set(),
    visited: new Set(),
    quests: {},
    seen: {},
  };
}

export function cloneProgress(p: Progress): Progress {
  const copy = (r: Record<string, Set<number>>): Record<string, Set<number>> =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, new Set(v)]));
  return {
    items: new Set(p.items),
    keys: { ...p.keys },
    flags: new Set(p.flags),
    counters: { ...p.counters },
    berries: p.berries,
    petals: p.petals,
    corners: p.corners,
    opened: copy(p.opened),
    bosses: new Set(p.bosses),
    visited: new Set(p.visited),
    quests: { ...p.quests },
    seen: copy(p.seen),
  };
}

export const isOpened = (p: Progress, area: string, idx: number): boolean =>
  p.opened[area]?.has(idx) === true;
export function markOpened(p: Progress, area: string, idx: number): void {
  (p.opened[area] ??= new Set()).add(idx);
}

export function evalCond(p: Progress, c: Cond | undefined): boolean {
  if (!c) return true;
  if ("has" in c) return p.items.has(c.has);
  if ("flag" in c) return p.flags.has(c.flag);
  if ("count" in c) return (p.counters[c.count[0]] ?? 0) >= c.count[1];
  if ("berries" in c) return p.berries >= c.berries;
  if ("quest" in c)
    return c.quest[1] === "open" ? p.quests[c.quest[0]] === 1 : p.quests[c.quest[0]] === 2;
  if ("boss" in c) return p.bosses.has(c.boss);
  if ("visited" in c) return p.visited.has(c.visited);
  if ("petals" in c) return p.petals >= c.petals;
  if ("corners" in c) return p.corners >= c.corners;
  if ("all" in c) return c.all.every((x) => evalCond(p, x));
  if ("any" in c) return c.any.some((x) => evalCond(p, x));
  return !evalCond(p, c.not);
}

/** What an effect asks of the world beyond the progress itself (the simulation does these). */
export interface EffectHost {
  /** The area the hero is in (small keys belong to it). */
  readonly area: string;
  open?(partId: string): void;
  goto?(area: string, entry: string): void;
  heal?(): void;
  shop?(id: string): void;
  story?(id: string): void;
  /** An item was given (the "you got" moment). */
  gave?(item: string): void;
}

export function applyEffect(p: Progress, e: Effect, host: EffectHost): void {
  if ("give" in e) {
    if (e.give === "small-key") p.keys[host.area] = (p.keys[host.area] ?? 0) + 1;
    else if (!p.items.has(e.give)) {
      p.items.add(e.give);
      host.gave?.(e.give);
    }
  } else if ("take" in e) p.items.delete(e.take);
  else if ("berries" in e) p.berries = Math.max(0, p.berries + e.berries);
  else if ("set" in e) p.flags.add(e.set);
  else if ("clear" in e) p.flags.delete(e.clear);
  else if ("add" in e) p.counters[e.add[0]] = (p.counters[e.add[0]] ?? 0) + e.add[1];
  else if ("quest" in e) {
    if (!p.quests[e.quest]) p.quests[e.quest] = 1;
  } else if ("heal" in e) host.heal?.();
  else if ("shop" in e) host.shop?.(e.shop);
  else if ("story" in e) host.story?.(e.story);
  else if ("open" in e) host.open?.(e.open);
  else if ("goto" in e) host.goto?.(e.goto[0], e.goto[1]);
  else if ("petal" in e) p.petals++;
  else if ("corner" in e) p.corners++;
}
export function applyEffects(
  p: Progress,
  list: readonly Effect[] | undefined,
  host: EffectHost,
): void {
  for (const e of list ?? []) applyEffect(p, e, host);
}

/** What the world looks like to walkers: the area's tiles with this progress applied. */
export interface WorldState {
  readonly crystal: 0 | 1;
  readonly tideLow: boolean;
}

export function worldTiles(
  area: ParsedArea,
  p: Progress,
  w: WorldState,
  extraOpen?: ReadonlySet<number>,
): Uint8Array {
  const tiles = Uint8Array.from(area.tiles);
  const W = area.width;
  const H = area.height;
  const done = new Set<number>([...(p.opened[area.id] ?? []), ...(extraOpen ?? [])]);
  for (let i = 0; i < tiles.length; i++) {
    const c = tiles[i]!;
    if (w.crystal === 1) {
      if (c === T.PEG_A_UP) tiles[i] = T.PEG_A_DOWN;
      else if (c === T.PEG_A_DOWN) tiles[i] = T.PEG_A_UP;
      else if (c === T.PEG_B_UP) tiles[i] = T.PEG_B_DOWN;
      else if (c === T.PEG_B_DOWN) tiles[i] = T.PEG_B_UP;
    }
    if (c === T.TIDE_LOW || c === T.TIDE_HIGH) tiles[i] = w.tideLow ? T.TIDE_LOW : T.TIDE_HIGH;
  }
  // a gate that exists only while a condition holds is gone when it does not
  for (const part of area.parts) {
    const d = part.def;
    if (d.kind !== "gate" || !d.when || evalCond(p, d.when)) continue;
    for (let y = d.y; y < d.y + d.h; y++)
      for (let x = d.x; x < d.x + d.w; x++) if (x < W && y < H) tiles[y * W + x] = T.OPEN;
  }
  if (!done.size) return tiles;
  for (const part of area.parts) {
    if (!done.has(part.idx)) continue;
    const d = part.def;
    if (d.kind === "gate") {
      for (let y = d.y; y < d.y + d.h; y++)
        for (let x = d.x; x < d.x + d.w; x++) if (x < W && y < H) tiles[y * W + x] = T.OPEN;
    } else if (d.kind === "crack") {
      tiles[d.y * W + d.x] = area.floor;
    } else if (d.kind === "sprout") {
      const [dx, dy] =
        d.dir === "n" ? [0, -1] : d.dir === "s" ? [0, 1] : d.dir === "e" ? [1, 0] : [-1, 0];
      for (let i = 1; i <= d.len; i++) {
        const x = d.x + dx * i;
        const y = d.y + dy * i;
        if (x >= 0 && y >= 0 && x < W && y < H)
          tiles[y * W + x] = d.shape === "ladder" ? T.LADDER : T.BRIDGE;
      }
    }
  }
  return tiles;
}

/** The first part opened by an id in this area (gates are opened by plates, switches and the like). */
export function opensIds(area: ParsedArea, ids: readonly string[] | undefined): number[] {
  const out: number[] = [];
  for (const id of ids ?? []) {
    const part = area.partById.get(id);
    if (part) out.push(part.idx);
  }
  return out;
}
