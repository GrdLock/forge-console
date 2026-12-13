/**
 * The adventure's world in motion: the hero (walking, the stick, the roll, tools), the area's
 * parts, enemies, projectiles and bosses, rooms and their camera, transitions. Fixed 1/60 s
 * steps, deterministic for a seed. The runtime (screens, dialogue, save) sits on top of this and
 * the bot's pilot drives it through `step`, the same as a player.
 */
import { STEP, clamp } from "../core/math.ts";
import { type Random, createRandom } from "../core/random.ts";
import type { Catalog } from "./catalog.ts";
import type { Dir, Effect, ToolKind } from "./data.ts";
import {
  type EffectHost,
  type Progress,
  applyEffects,
  evalCond,
  isOpened,
  markOpened,
  worldTiles,
} from "./logic.ts";
import { type ParsedArea, type PartRt, type Room, roomAt } from "./parse.ts";
import { LEDGE_DIR, T, isBlocking, isHarmful, isLedge, lineSees } from "./tiles.ts";

export const DX = [0, 1, 0, -1] as const;
export const DY = [-1, 0, 1, 0] as const;
export const DIR_OF: Readonly<Record<Dir, number>> = { n: 0, e: 1, s: 2, w: 3 };

export interface SimInput {
  /** Held direction, -1 to 1 each. */
  readonly dx: number;
  readonly dy: number;
  /** Pressed this step. */
  readonly a: boolean;
  readonly b: boolean;
  readonly x: boolean;
  readonly l: boolean;
  readonly r: boolean;
}
export const NO_INPUT: SimInput = {
  dx: 0,
  dy: 0,
  a: false,
  b: false,
  x: false,
  l: false,
  r: false,
};

export type HeroMode = "walk" | "swing" | "roll" | "slide" | "pulled" | "hold" | "dizzy" | "fall";

export interface Hero {
  x: number;
  y: number;
  face: number;
  mode: HeroMode;
  /** Half hearts. */
  hp: number;
  maxHp: number;
  invuln: number;
  modeT: number;
  rollCool: number;
  /** For a roll or a slide: the direction. */
  mdx: number;
  mdy: number;
  /** The place a pull ends. */
  tx: number;
  ty: number;
  /** Holding a new item up. */
  holdItem: string;
  kx: number;
  ky: number;
  pushT: number;
}

export interface Enemy {
  readonly uid: number;
  readonly kind: string;
  x: number;
  y: number;
  hx: number;
  hy: number;
  hp: number;
  face: number;
  state: "idle" | "move" | "wind" | "dash" | "stun" | "hop" | "under" | "up" | "dead";
  t: number;
  vx: number;
  vy: number;
  hurtT: number;
  fx: number;
  fy: number;
  /** For challenge rooms: part index; -1 for a normal enemy. */
  challenge: number;
}

export interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: "seed" | "puff" | "gust" | "hero-seed";
  ttl: number;
  damage: number;
}

export interface Pod {
  x: number;
  y: number;
  t: number;
}

export interface BlockObj {
  readonly idx: number;
  x: number;
  y: number;
  /** Sliding toward x,y from here. */
  fromX: number;
  fromY: number;
  slide: number;
}

export interface Pickup {
  x: number;
  y: number;
  kind: "berry" | "heart";
  ttl: number;
}

export type BossMode = "idle" | "warn" | "open" | "hurt" | "calm";
export interface BossState {
  readonly id: string;
  x: number;
  y: number;
  hp: number;
  readonly maxHp: number;
  phase: number;
  mode: BossMode;
  t: number;
  shotT: number;
  /** Boss sprouts watered since the boss last closed. */
  watered: number;
  spot: number;
  defeated: boolean;
}

export interface SimHost {
  sound(name: string): void;
  effect(name: string, x: number, y: number): void;
  /** A conversation starts (an npc id or a sign's dialogue id). */
  talk(conversation: string, npc?: string): void;
  /** The hero holds up a new item. */
  itemGet(item: string): void;
  /** A chest, key or the like was taken: a short banner may say what. */
  got(kind: string, n?: number): void;
  areaChanged(area: string): void;
  story(id: string): void;
  shop(id: string): void;
  banner(key: string): void;
  dizzy(area: string): void;
  bossDown(id: string): void;
  /** The hero stepped on a waystone (a save point). */
  waystone(): void;
}

export interface SimOptions {
  readonly catalog: Catalog;
  readonly progress: Progress;
  readonly host: SimHost;
  readonly seed: number;
  readonly invulnerable: boolean;
  readonly helper: boolean;
  /** Where to begin (the world's start when left out). */
  readonly start?: { readonly area: string; readonly entry: string };
}

interface RunPart {
  readonly part: PartRt;
  /** A timed switch's seconds left; a sequence's progress; a scrap's step. */
  n: number;
  t: number;
  /** Current position for things that move (a scrap). */
  x: number;
  y: number;
  hit: number;
}

const HALF = 0.3;
const ENEMY_HALF = 0.3;

export function createSim(opts: SimOptions) {
  const { catalog: cat, progress: p, host } = opts;
  const tune = cat.tuning;
  const rng: Random = createRandom(opts.seed);
  let helper = opts.helper;
  let invulnerable = opts.invulnerable;

  // ---- state -------------------------------------------------------------------------------
  let area: ParsedArea = [...cat.areas.values()][0]!;
  let tiles: Uint8Array = new Uint8Array(0);
  let lastTiles: Uint8Array = new Uint8Array(0);
  let crystal: 0 | 1 = 0;
  let tideLow = true;
  let time = 0;
  let areaTime = 0;
  const hero: Hero = {
    x: 0,
    y: 0,
    face: 2,
    mode: "walk",
    hp: tune.hearts * 2,
    maxHp: tune.hearts * 2,
    invuln: 0,
    modeT: 0,
    rollCool: 0,
    mdx: 0,
    mdy: 0,
    tx: 0,
    ty: 0,
    holdItem: "",
    kx: 0,
    ky: 0,
    pushT: 0,
  };
  let enemies: Enemy[] = [];
  let projectiles: Projectile[] = [];
  let pods: Pod[] = [];
  let blocks: BlockObj[] = [];
  let pickups: Pickup[] = [];
  let runParts: RunPart[] = [];
  const tempOpen = new Set<number>();
  const shutterOn = new Set<number>();
  let boss: BossState | null = null;
  let room: Room | null = null;
  let camX = 0;
  let camY = 0;
  let slideFrom: { x: number; y: number } | null = null;
  let slideT = 0;
  let uid = 1;
  let toolIdx = 0;
  let respawn = { area: "", x: 0, y: 0 };
  let safe = { x: 0, y: 0 };
  let fadeT = 0;
  let pending: { area: string; entry: string } | null = null;
  let swingHits = new Set<number>();
  let shake = 0;
  const enterFlash = 0;
  let challengeActive = -1;
  let tideWarn = false;
  let stuckT = 0;
  const dizzy: Record<string, number> = {};

  const ZOOM = () => tune.zoom;
  const viewW = () => 32 / ZOOM();
  const viewH = () => 18 / ZOOM();

  const effectHost = (): EffectHost => ({
    area: area.id,
    open: (id) => {
      const part = area.partById.get(id);
      if (part) openPart(part);
    },
    goto: (a, e) => {
      pending = { area: a, entry: e };
    },
    heal: () => {
      hero.hp = hero.maxHp;
    },
    shop: (id) => host.shop(id),
    story: (id) => host.story(id),
    gave: (item) => host.itemGet(item),
  });
  const effects = (list: readonly Effect[] | undefined) => applyEffects(p, list, effectHost());

  // ---- tiles -------------------------------------------------------------------------------
  const tileAt = (x: number, y: number): number => {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= area.width || ty >= area.height) return T.VOID;
    return tiles[ty * area.width + tx]!;
  };

  function computeTiles(): void {
    const t = worldTiles(area, p, { crystal, tideLow }, tempOpen);
    // shutters closed by an active challenge or a boss fight
    for (const idx of shutterOn) {
      const part = area.parts[idx]!;
      if (part.def.kind !== "gate") continue;
      for (let y = part.y; y < part.y + part.def.h; y++)
        for (let x = part.x; x < part.x + part.def.w; x++)
          if (x < area.width && y < area.height) t[y * area.width + x] = T.SHUTTER;
    }
    tiles = t;
  }
  /** The tile edits since the last call (the adapter redraws those tiles). */
  function drainTileEdits(): { x: number; y: number; code: number }[] {
    const out: { x: number; y: number; code: number }[] = [];
    if (lastTiles.length !== tiles.length) {
      lastTiles = Uint8Array.from(tiles);
      return out;
    }
    for (let i = 0; i < tiles.length; i++)
      if (tiles[i] !== lastTiles[i]) {
        out.push({ x: i % area.width, y: Math.floor(i / area.width), code: tiles[i]! });
        lastTiles[i] = tiles[i]!;
      }
    return out.slice(0, 250);
  }

  // ---- collision ---------------------------------------------------------------------------
  /** Does a tile stop something moving in direction (mx, my) into it? */
  function tileStops(code: number, mx: number, my: number, flying = false): boolean {
    if (code === T.PIT || code === T.SPIKES) return false;
    if (flying)
      return (
        code === T.VOID ||
        code === T.WALL ||
        code === T.TREE ||
        code === T.HEDGE ||
        code === T.BOULDER
      );
    if (isLedge(code)) {
      const d = LEDGE_DIR[code]!;
      return !(d[0] === Math.sign(mx) && d[1] === Math.sign(my) && (mx === 0 || my === 0));
    }
    return isBlocking(code);
  }
  /** Things that stand in the way: blocks, scenery with a body, the boss. Built when an area loads. */
  let statics: { x: number; y: number; half: number; idx: number }[] = [];
  function objectAt(x: number, y: number, half: number): boolean {
    for (const b of blocks)
      if (Math.abs(b.x + 0.5 - x) < 0.5 + half && Math.abs(b.y + 0.5 - y) < 0.5 + half) return true;
    for (const s of statics)
      if (Math.abs(s.x - x) < s.half + half && Math.abs(s.y - y) < s.half + half) return true;
    if (
      boss &&
      !boss.defeated &&
      Math.abs(boss.x - x) < 1.1 + half &&
      Math.abs(boss.y - y) < 1.0 + half
    )
      return true;
    return false;
  }
  function boxBlocked(
    x: number,
    y: number,
    half: number,
    mx: number,
    my: number,
    flying = false,
  ): boolean {
    const xs = [x - half, x + half - 0.001];
    const ys = [y - half, y + half - 0.001];
    for (const yy of ys)
      for (const xx of xs) if (tileStops(tileAt(xx, yy), mx, my, flying)) return true;
    return false;
  }
  /** Moves a box by (dx, dy), one axis at a time; returns what moved. */
  function move(
    o: { x: number; y: number },
    dx: number,
    dy: number,
    half: number,
    opts2: { objects?: boolean; flying?: boolean } = {},
  ): { hitX: boolean; hitY: boolean } {
    let hitX = false;
    let hitY = false;
    if (dx !== 0) {
      const nx = o.x + dx;
      if (
        boxBlocked(nx, o.y, half, dx, 0, opts2.flying) ||
        (opts2.objects && objectAt(nx, o.y, half))
      )
        hitX = true;
      else o.x = nx;
    }
    if (dy !== 0) {
      const ny = o.y + dy;
      if (
        boxBlocked(o.x, ny, half, 0, dy, opts2.flying) ||
        (opts2.objects && objectAt(o.x, ny, half))
      )
        hitY = true;
      else o.y = ny;
    }
    return { hitX, hitY };
  }

  // ---- areas and rooms ---------------------------------------------------------------------
  const roomOf = (x: number, y: number): Room | null => roomAt(area, x, y);
  const partActive = (rp: RunPart): boolean => evalCond(p, rp.part.def.when);
  const isDone = (rp: RunPart): boolean => isOpened(p, area.id, rp.part.idx);

  function buildStatics(): void {
    statics = [];
    for (const r of runParts) {
      const d = r.part.def;
      if (!partActive(r)) continue;
      const cx = r.part.x + 0.5;
      const cy = r.part.y + 0.5;
      if (
        d.kind === "npc" ||
        d.kind === "post" ||
        d.kind === "chest" ||
        d.kind === "sign" ||
        d.kind === "crystal" ||
        d.kind === "pinwheel" ||
        d.kind === "switch" ||
        d.kind === "torch" ||
        d.kind === "sprout"
      ) {
        if (d.kind === "sprout") continue;
        statics.push({ x: cx, y: cy, half: 0.42, idx: r.part.idx });
      } else if (d.kind === "sequence") {
        for (const [bx, by] of d.bells)
          statics.push({ x: bx + 0.5, y: by + 0.5, half: 0.4, idx: r.part.idx });
      }
    }
  }

  function loadArea(id: string, entry: string): void {
    const next = cat.areas.get(id);
    if (!next) throw new Error(`no such area: ${id}`);
    area = next;
    areaTime = 0;
    crystal = 0;
    tideLow = area.data.tide?.startLow !== false;
    tempOpen.clear();
    shutterOn.clear();
    challengeActive = -1;
    enemies = [];
    projectiles = [];
    pods = [];
    pickups = [];
    runParts = area.parts.map((part) => ({
      part,
      n: 0,
      t: 0,
      x: part.x + 0.5,
      y: part.y + 0.5,
      hit: 0,
    }));
    blocks = area.parts
      .filter((q) => q.def.kind === "block")
      .map((q) => ({ idx: q.idx, x: q.x, y: q.y, fromX: q.x, fromY: q.y, slide: 0 }));
    computeTiles();
    lastTiles = Uint8Array.from(tiles);
    buildStatics();
    p.visited.add(id);
    let x = 1.5;
    let y = 1.5;
    let face = 2;
    const [ex, ey] = entry.startsWith("@") ? entry.slice(1).split(",").map(Number) : [];
    // a place from a save must be a floor inside this area; anything else starts at an entry
    const placeOk =
      ex !== undefined &&
      ey !== undefined &&
      Number.isInteger(ex) &&
      Number.isInteger(ey) &&
      ex >= 0 &&
      ey >= 0 &&
      ex < area.width &&
      ey < area.height &&
      !isBlocking(area.tiles[ey * area.width + ex]!);
    if (placeOk) {
      x = ex + 0.5;
      y = ey + 0.5;
    } else {
      const e = area.data.entries[entry] ?? Object.values(area.data.entries)[0];
      if (e) {
        x = e[0] + 0.5;
        y = e[1] + 0.5;
        face = DIR_OF[e[2]];
      }
    }
    hero.x = x;
    hero.y = y;
    hero.face = face;
    hero.mode = "walk";
    hero.modeT = 0;
    hero.invuln = Math.max(hero.invuln, 0.5);
    respawn = { area: id, x: Math.floor(x), y: Math.floor(y) };
    safe = { x, y };
    const b = area.data.boss;
    boss =
      b && !p.bosses.has(b.id)
        ? {
            id: b.id,
            x: b.x,
            y: b.y,
            hp: b.hearts,
            maxHp: b.hearts,
            phase: 0,
            mode: "idle",
            t: 2,
            shotT: 2.5,
            watered: 0,
            spot: 1,
            defeated: false,
          }
        : null;
    room = null;
    updateRoom(true);
    host.areaChanged(id);
  }

  function camTarget(r: Room | null): { x: number; y: number } {
    const vw = viewW();
    const vh = viewH();
    if (!r) {
      return {
        x: clamp(hero.x - vw / 2, 0, Math.max(0, area.width - vw)),
        y: clamp(hero.y - vh / 2, 0, Math.max(0, area.height - vh)),
      };
    }
    const x = r.w <= vw ? r.x + (r.w - vw) / 2 : clamp(hero.x - vw / 2, r.x, r.x + r.w - vw);
    const y = r.h <= vh ? r.y + (r.h - vh) / 2 : clamp(hero.y - vh / 2, r.y, r.y + r.h - vh);
    // never past the area's edge (an area smaller than the view is centred)
    const inside = (v: number, view: number, size: number) =>
      size <= view ? (size - view) / 2 : clamp(v, 0, size - view);
    return { x: inside(x, vw, area.width), y: inside(y, vh, area.height) };
  }

  function spawnEnemy(kind: string, x: number, y: number, challenge = -1): void {
    const def = cat.enemies[kind];
    if (!def) return;
    enemies.push({
      uid: uid++,
      kind,
      x,
      y,
      hx: x,
      hy: y,
      hp: def.hearts,
      face: 2,
      state: def.brain === "burrow" ? "under" : "idle",
      t: rng.range(0.2, 1.5),
      vx: 0,
      vy: 0,
      hurtT: 0,
      fx: 0,
      fy: 0,
      challenge,
    });
  }

  function updateRoom(initial: boolean): void {
    const r = roomOf(hero.x, hero.y);
    if (r === room && !initial) return;
    const old = room;
    room = r;
    // a block puzzle is set again when the hero leaves its room
    if (old && old !== r)
      for (const b of blocks) {
        const start = area.parts[b.idx];
        if (!start || roomOf(start.x + 0.5, start.y + 0.5) !== old) continue;
        if (b.x === start.x && b.y === start.y) continue;
        b.x = b.fromX = start.x;
        b.y = b.fromY = start.y;
        b.slide = 0;
      }
    if (r) (p.seen[area.id] ??= new Set()).add(r.index);
    if (initial || !old) {
      const c = camTarget(r);
      camX = c.x;
      camY = c.y;
    } else {
      slideFrom = { x: camX, y: camY };
      slideT = 0.4;
    }
    if (challengeActive < 0) {
      enemies = enemies.filter((e) => e.challenge >= 0);
      projectiles = [];
      pods = [];
      if (r)
        for (const rp of runParts) {
          const d = rp.part.def;
          if (d.kind !== "enemy" || !partActive(rp)) continue;
          if (
            rp.part.x >= r.x &&
            rp.part.x < r.x + r.w &&
            rp.part.y >= r.y &&
            rp.part.y < r.y + r.h
          )
            spawnEnemy(d.enemy, rp.part.x + 0.5, rp.part.y + 0.5);
        }
    }
  }

  // ---- opening things ----------------------------------------------------------------------
  function openPart(part: PartRt, temp = 0): void {
    if (temp > 0) {
      tempOpen.add(part.idx);
      const rp = runParts[part.idx]!;
      rp.n = Math.max(rp.n, temp);
    } else {
      if (isOpened(p, area.id, part.idx)) return;
      markOpened(p, area.id, part.idx);
    }
    host.sound("gate-open");
    computeTiles();
    unstick();
  }
  function openIds(ids: readonly string[] | undefined, temp = 0): void {
    for (const id of ids ?? []) {
      const part = area.partById.get(id);
      if (part) openPart(part, temp);
    }
  }

  /** Moves the hero out of a tile that has just become solid. */
  function unstick(): void {
    if (!boxBlocked(hero.x, hero.y, HALF - 0.05, 0, 0)) return;
    const cx = Math.floor(hero.x);
    const cy = Math.floor(hero.y);
    for (let r = 1; r < 6; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx + 0.5;
          const y = cy + dy + 0.5;
          if (!boxBlocked(x, y, HALF, 0, 0) && !objectAt(x, y, HALF)) {
            hero.x = x;
            hero.y = y;
            return;
          }
        }
  }

  // ---- the hero ----------------------------------------------------------------------------
  const faceOf = (dx: number, dy: number, cur: number): number => {
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
    if (Math.abs(dy) > Math.abs(dx)) return dy > 0 ? 2 : 0;
    // a diagonal keeps the current facing if it is one of the two
    if (
      (cur === 1 && dx > 0) ||
      (cur === 3 && dx < 0) ||
      (cur === 2 && dy > 0) ||
      (cur === 0 && dy < 0)
    )
      return cur;
    return dy > 0 ? 2 : 0;
  };

  const toolItems = (): string[] =>
    Object.keys(cat.items).filter((id) => {
      const k = cat.items[id]!.kind;
      return p.items.has(id) && k !== "keepsake" && k !== "bigkey" && k !== "dash";
    });
  const currentTool = (): string | null => {
    const list = toolItems();
    if (!list.length) return null;
    toolIdx = ((toolIdx % list.length) + list.length) % list.length;
    return list[toolIdx] ?? null;
  };
  const hasKind = (kind: ToolKind): boolean =>
    Object.keys(cat.items).some((id) => p.items.has(id) && cat.items[id]!.kind === kind);
  const toolRange = (kind: ToolKind): number => {
    for (const id of Object.keys(cat.items))
      if (p.items.has(id) && cat.items[id]!.kind === kind) return cat.items[id]!.range ?? 7;
    return 7;
  };

  function hurtHero(half: number, fromX: number, fromY: number): void {
    if (
      hero.invuln > 0 ||
      invulnerable ||
      hero.mode === "roll" ||
      hero.mode === "dizzy" ||
      hero.mode === "fall"
    )
      return;
    hero.hp = Math.max(0, hero.hp - half);
    hero.invuln = tune.invulnSeconds;
    const d = Math.hypot(hero.x - fromX, hero.y - fromY) || 1;
    hero.kx = ((hero.x - fromX) / d) * 7;
    hero.ky = ((hero.y - fromY) / d) * 7;
    shake = 0.25;
    host.sound("hurt");
    if (hero.hp <= 0) {
      hero.mode = "dizzy";
      hero.modeT = 0;
      host.effect("puff", hero.x, hero.y);
    }
  }

  function frontTile(reach: number): { tx: number; ty: number; px: number; py: number } {
    const px = hero.x + DX[hero.face]! * reach;
    const py = hero.y + DY[hero.face]! * reach;
    return { tx: Math.floor(px), ty: Math.floor(py), px, py };
  }

  function tryOpenLock(): void {
    const f = frontTile(0.7);
    for (const rp of runParts) {
      const d = rp.part.def;
      if (
        d.kind !== "gate" ||
        (d.style !== "lock" && d.style !== "biglock") ||
        isDone(rp) ||
        !partActive(rp)
      )
        continue;
      if (f.tx < d.x || f.tx >= d.x + d.w || f.ty < d.y || f.ty >= d.y + d.h) continue;
      if (d.style === "lock" && !d.needs) {
        if ((p.keys[area.id] ?? 0) <= 0) {
          if (hero.pushT === 0) host.banner("ui.locked");
          return;
        }
        p.keys[area.id] = (p.keys[area.id] ?? 0) - 1;
      } else if (!p.items.has(d.needs ?? "big-key")) {
        if (hero.pushT === 0) host.banner("ui.locked");
        return;
      }
      openPart(rp.part);
      host.sound("door");
      host.effect("sparkle", d.x + d.w / 2, d.y + d.h / 2);
      return;
    }
  }

  function interact(): boolean {
    const f = frontTile(1.0);
    for (const rp of runParts) {
      const d = rp.part.def;
      if (!partActive(rp)) continue;
      const cx = rp.part.x + 0.5;
      const cy = rp.part.y + 0.5;
      if (Math.abs(f.px - cx) > 0.62 || Math.abs(f.py - cy) > 0.62) continue;
      if (d.kind === "npc") {
        const npc = cat.npcs[d.npc];
        const talk = npc?.talk.find((t) => evalCond(p, t.if));
        if (npc && talk) {
          // an npc turns to face the hero
          rp.hit = (hero.face + 2) % 4;
          host.talk(talk.start, d.npc);
          return true;
        }
      } else if (d.kind === "sign") {
        host.talk(d.dialogue);
        return true;
      } else if (d.kind === "chest" && !isDone(rp)) {
        markOpened(p, area.id, rp.part.idx);
        host.sound("chime");
        effects(d.give);
        host.got("chest");
        return true;
      }
    }
    return false;
  }

  /** Hits things in front of the hero with the stick (or a roll, or a seed): bushes, crystals, switches, bells, enemies. */
  function hitAt(x: number, y: number, kind: "stick" | "roll" | "seed"): boolean {
    let did = false;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const code = tileAt(x, y);
    if (code === T.BUSH && kind === "stick") {
      tiles[ty * area.width + tx] = area.floor;
      host.effect("leaves", tx + 0.5, ty + 0.5);
      host.sound("swing");
      if (rng.next() < 0.5) pickups.push({ x: tx + 0.5, y: ty + 0.5, kind: "berry", ttl: 25 });
      lastTiles[ty * area.width + tx] = area.floor;
      didEdit.push({ x: tx, y: ty, code: area.floor });
      did = true;
    }
    if (code === T.CLOD && kind === "roll" && hasKind("dash")) {
      const part = area.partById.get(`crack-${tx}-${ty}`);
      if (part) {
        openPart(part);
        host.effect("puff", tx + 0.5, ty + 0.5);
        host.sound("thud");
        did = true;
      }
    }
    for (const rp of runParts) {
      const d = rp.part.def;
      if (!partActive(rp)) continue;
      const cx = rp.part.x + 0.5;
      const cy = rp.part.y + 0.5;
      if (
        d.kind === "crystal" &&
        kind !== "roll" &&
        Math.abs(x - cx) < 0.7 &&
        Math.abs(y - cy) < 0.7 &&
        rp.t <= 0
      ) {
        rp.t = 0.4;
        crystal = crystal === 0 ? 1 : 0;
        computeTiles();
        unstick();
        host.sound("chime");
        host.effect("sparkle", cx, cy);
        did = true;
      } else if (
        d.kind === "switch" &&
        Math.abs(x - cx) < 0.7 &&
        Math.abs(y - cy) < 0.7 &&
        rp.t <= 0
      ) {
        if (d.seconds) {
          rp.t = 0.5;
          if (rp.n <= 0) {
            openIds(d.opens, d.seconds);
            rp.n = d.seconds;
            host.sound("chime");
            did = true;
          }
        } else if (!isDone(rp)) {
          markOpened(p, area.id, rp.part.idx);
          openIds(d.opens);
          host.sound("chime");
          did = true;
        }
      } else if (d.kind === "sequence") {
        d.bells.forEach(([bx, by], k) => {
          if (
            Math.abs(x - (bx + 0.5)) < 0.75 &&
            Math.abs(y - (by + 0.5)) < 0.75 &&
            rp.hit <= 0 &&
            !isDone(rp)
          ) {
            rp.hit = 0.35;
            did = true;
            host.effect("sparkle", bx + 0.5, by + 0.5);
            if (d.order[rp.n] === k) {
              rp.n++;
              host.sound("chime");
              if (rp.n >= d.order.length) {
                markOpened(p, area.id, rp.part.idx);
                openIds(d.opens);
              }
            } else {
              rp.n = d.order[0] === k ? 1 : 0;
              host.sound("hurt");
            }
          }
        });
      }
    }
    return did;
  }
  const didEdit: { x: number; y: number; code: number }[] = [];

  function hurtEnemy(e: Enemy, n: number, from: { x: number; y: number }, stun = 0): void {
    // nothing reaches an enemy that is under the ground
    if (e.state === "under") return;
    if (e.state === "dead") return;
    e.hp -= n;
    e.hurtT = 0.35;
    const d = Math.hypot(e.x - from.x, e.y - from.y) || 1;
    e.fx = ((e.x - from.x) / d) * 6;
    e.fy = ((e.y - from.y) / d) * 6;
    host.sound("hit");
    if (stun > 0) {
      e.state = "stun";
      e.t = stun;
    }
    if (e.hp <= 0) {
      e.state = "dead";
      e.t = 0.35;
      host.got("kill");
      host.effect("puff", e.x, e.y);
      const def = cat.enemies[e.kind];
      if (def?.drops) {
        const n2 = rng.int(def.drops[0], def.drops[1]);
        for (let i = 0; i < n2; i++)
          pickups.push({
            x: e.x + rng.range(-0.4, 0.4),
            y: e.y + rng.range(-0.4, 0.4),
            kind: "berry",
            ttl: 25,
          });
      }
    }
  }

  /** The hero's tool in front: returns true if it did something. */
  function useTool(): void {
    const id = currentTool();
    if (!id) return;
    const kind = cat.items[id]!.kind as ToolKind;
    const fx = DX[hero.face]!;
    const fy = DY[hero.face]!;
    hero.mode = "swing";
    hero.modeT = 0;
    hero.mdx = 1; // marks a tool swing rather than the stick
    swingHits = new Set();
    if (kind === "grow") {
      host.sound("splash");
      host.effect("ripple", hero.x + fx * 0.9, hero.y + fy * 0.9);
      const f = frontTile(1.0);
      for (const rp of runParts) {
        const d = rp.part.def;
        if (d.kind === "sprout" && rp.part.x === f.tx && rp.part.y === f.ty && !isDone(rp)) {
          openPart(rp.part);
          host.sound("sparkle");
          host.effect("leaves", rp.part.x + 0.5, rp.part.y + 0.5);
          if (d.boss && boss) boss.watered++;
        }
      }
      bossToolHit("grow");
    } else if (kind === "pop") {
      host.sound("swing");
      let dist = 0.9;
      while (
        dist < 3.2 &&
        !tileStops(tileAt(hero.x + fx * (dist + 0.4), hero.y + fy * (dist + 0.4)), fx, fy) &&
        tileAt(hero.x + fx * (dist + 0.4), hero.y + fy * (dist + 0.4)) !== T.VOID
      )
        dist += 0.4;
      pods.push({ x: hero.x + fx * dist, y: hero.y + fy * dist, t: 1.0 });
    } else if (kind === "line") {
      host.sound("swoosh");
      const range = toolRange("line");
      // the burr flies until it meets scenery; a post in line pulls the hero to it
      for (let i = 1; i <= range + 1; i++) {
        const cx = Math.floor(hero.x) + fx * i;
        const cy = Math.floor(hero.y) + fy * i;
        if (!lineSees(tileAt(cx + 0.5, cy + 0.5))) break;
        const post = runParts.find(
          (r) => r.part.def.kind === "post" && r.part.x === cx && r.part.y === cy && partActive(r),
        );
        if (post) {
          const lx = cx - fx;
          const ly = cy - fy;
          if (
            !tileStops(tileAt(lx + 0.5, ly + 0.5), fx, fy) &&
            (lx !== Math.floor(hero.x) || ly !== Math.floor(hero.y))
          ) {
            hero.mode = "pulled";
            hero.modeT = 0;
            hero.tx = lx + 0.5;
            hero.ty = ly + 0.5;
            host.sound("swoosh");
          }
          break;
        }
      }
      bossToolHit("line");
    } else if (kind === "gust") {
      host.sound("swoosh");
      host.effect("gust", hero.x + fx * 1.5, hero.y + fy * 1.5);
      for (const rp of runParts) {
        const d = rp.part.def;
        if (d.kind !== "pinwheel" || isDone(rp) || !partActive(rp)) continue;
        const rx = rp.part.x + 0.5 - hero.x;
        const ry = rp.part.y + 0.5 - hero.y;
        const along = rx * fx + ry * fy;
        const across = Math.abs(rx * fy - ry * fx);
        if (along > 0 && along < 5.5 && across < 1.2) {
          markOpened(p, area.id, rp.part.idx);
          openIds(d.opens);
          host.sound("chime");
        }
      }
      for (const e of enemies) {
        const rx = e.x - hero.x;
        const ry = e.y - hero.y;
        const along = rx * fx + ry * fy;
        if (along > 0 && along < 4.5 && Math.abs(rx * fy - ry * fx) < 1.2) {
          const def = cat.enemies[e.kind];
          if (def?.weak?.includes("gust")) hurtEnemy(e, 1, hero, 1.5);
          else {
            e.fx = fx * 8;
            e.fy = fy * 8;
          }
        }
      }
      bossToolHit("gust");
    } else if (kind === "sling") {
      host.sound("swoosh");
      projectiles.push({
        x: hero.x + fx * 0.6,
        y: hero.y + fy * 0.6,
        vx: fx * 12,
        vy: fy * 12,
        kind: "hero-seed",
        ttl: 1.2,
        damage: 1,
      });
      bossToolHit("sling");
    } else if (kind === "light") {
      host.sound("sparkle");
      host.effect("sparkle", hero.x + fx, hero.y + fy);
    }
  }

  function swingStick(): void {
    hero.mode = "swing";
    hero.modeT = 0;
    hero.mdx = 0;
    swingHits = new Set();
    host.sound("swing");
  }

  function swingDamage(): void {
    const fx = DX[hero.face]!;
    const fy = DY[hero.face]!;
    const reach = tune.swingReach;
    // the arc: a box in front of the hero
    const cx = hero.x + fx * reach * 0.55;
    const cy = hero.y + fy * reach * 0.55;
    hitAt(hero.x + fx * 0.85, hero.y + fy * 0.85, "stick");
    for (const e of enemies) {
      if (e.state === "dead" || swingHits.has(e.uid)) continue;
      const close = Math.hypot(e.x - hero.x, e.y - hero.y) < 0.9;
      if ((Math.abs(e.x - cx) < 0.75 && Math.abs(e.y - cy) < 0.75) || close) {
        swingHits.add(e.uid);
        const def = cat.enemies[e.kind];
        // a guard's shell turns the stick aside when struck from the front
        if (def?.brain === "guard") {
          const toHero = Math.atan2(hero.y - e.y, hero.x - e.x);
          const faceAngle = Math.atan2(DY[e.face]!, DX[e.face]!);
          const diff = Math.abs(
            Math.atan2(Math.sin(toHero - faceAngle), Math.cos(toHero - faceAngle)),
          );
          if (diff < 1.0) {
            host.sound("thud");
            continue;
          }
        }
        hurtEnemy(e, 1, hero);
      }
    }
    if (
      boss &&
      !boss.defeated &&
      boss.mode === "open" &&
      cat.areas.get(area.id)?.data.boss?.kind === "bud"
    ) {
      if (Math.abs(boss.x - cx) < 1.5 && Math.abs(boss.y - cy) < 1.4 && !swingHits.has(-1)) {
        swingHits.add(-1);
        bossHit();
      }
    }
  }

  function bossToolHit(kind: ToolKind): void {
    const b = boss;
    const def = area.data.boss;
    if (!b || !def || b.defeated || def.kind === "bud") return;
    if (b.mode !== "open" && !(kind === "pop")) return;
    if (def.phases[b.phase]?.need !== kind) return;
    const fx = DX[hero.face]!;
    const fy = DY[hero.face]!;
    const rx = b.x - hero.x;
    const ry = b.y - hero.y;
    const along = rx * fx + ry * fy;
    const across = Math.abs(rx * fy - ry * fx);
    if (kind === "pop") return; // a pod's blast does the hitting (see pods)
    if (along > 0 && along < 6.5 && across < 1.4) bossHit();
  }

  function bossHit(): void {
    const b = boss;
    const def = area.data.boss;
    if (!b || !def) return;
    b.hp--;
    b.mode = "hurt";
    b.t = 1.4;
    host.sound("hit");
    host.effect("sparkle", b.x, b.y);
    shake = 0.5;
    const share = def.hearts / def.phases.length;
    b.phase = Math.min(def.phases.length - 1, Math.floor((def.hearts - b.hp) / share));
    if (b.hp <= 0) {
      b.defeated = true;
      b.mode = "calm";
      p.bosses.add(b.id);
      effects(def.reward);
      host.effect("confetti", b.x, b.y);
      host.sound("win");
      host.bossDown(b.id);
      if (def.door) {
        const part = area.partById.get(def.door);
        if (part) shutterOn.delete(part.idx);
        computeTiles();
      }
    }
  }

  function finishRespawn(): void {
    hero.hp = hero.maxHp;
    hero.mode = "walk";
    hero.invuln = 1.2;
    // the hit that made the hero dizzy pushes no more after waking
    hero.kx = 0;
    hero.ky = 0;
    pending = { area: respawn.area, entry: `@${respawn.x},${respawn.y}` };
    host.dizzy(area.id);
    dizzy[area.id] = (dizzy[area.id] ?? 0) + 1;
  }

  function updateHero(input: SimInput): void {
    hero.invuln = Math.max(0, hero.invuln - STEP);
    hero.rollCool = Math.max(0, hero.rollCool - STEP);
    hero.modeT += STEP;
    const maxSpeed = tune.walkSpeed;
    if (hero.mode === "dizzy") {
      if (hero.modeT > 1.6) finishRespawn();
      return;
    }
    if (hero.mode === "fall") {
      if (hero.modeT > 0.55) {
        hero.hp = Math.max(1, hero.hp - (invulnerable ? 0 : 1));
        hero.x = safe.x;
        hero.y = safe.y;
        hero.mode = "walk";
        hero.invuln = 1.0;
        host.sound("hurt");
      }
      return;
    }
    if (hero.mode === "hold") {
      if (hero.modeT > 1.5) hero.mode = "walk";
      return;
    }
    if (hero.mode === "pulled") {
      const dx = hero.tx - hero.x;
      const dy = hero.ty - hero.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.3 || hero.modeT > 1.5) {
        hero.x = hero.tx;
        hero.y = hero.ty;
        hero.mode = "walk";
      } else {
        hero.x += (dx / d) * 16 * STEP;
        hero.y += (dy / d) * 16 * STEP;
      }
      return;
    }
    // knockback
    if (Math.abs(hero.kx) + Math.abs(hero.ky) > 0.1) {
      move(hero, hero.kx * STEP, hero.ky * STEP, HALF, { objects: true });
      hero.kx *= 0.85;
      hero.ky *= 0.85;
    }
    if (hero.mode === "slide") {
      const nx = hero.x + hero.mdx * 7.5 * STEP;
      const ny = hero.y + hero.mdy * 7.5 * STEP;
      const cx = Math.floor(hero.x) + 0.5;
      const cy = Math.floor(hero.y) + 0.5;
      // at each tile centre, decide: keep going over ice, or stop
      const crossing =
        (hero.mdx !== 0 && Math.floor(nx) !== Math.floor(hero.x)) ||
        (hero.mdy !== 0 && Math.floor(ny) !== Math.floor(hero.y));
      if (crossing) {
        const next = tileAt(nx, ny);
        const blocked =
          tileStops(next, hero.mdx, hero.mdy) ||
          objectAt(Math.floor(nx) + 0.5, Math.floor(ny) + 0.5, HALF);
        if (blocked) {
          hero.x = cx;
          hero.y = cy;
          hero.mode = "walk";
          return;
        }
        hero.x = nx;
        hero.y = ny;
        if (next !== T.ICE) {
          // onto ordinary ground: stop at its centre
          hero.x = Math.floor(nx) + 0.5;
          hero.y = Math.floor(ny) + 0.5;
          hero.mode = "walk";
        }
      } else {
        hero.x = nx;
        hero.y = ny;
      }
      return;
    }
    if (hero.mode === "roll") {
      const r = move(
        hero,
        hero.mdx * tune.rollSpeed * STEP,
        hero.mdy * tune.rollSpeed * STEP,
        HALF,
        { objects: true },
      );
      // a roll that meets a clod breaks it
      hitAt(hero.x + hero.mdx * 0.55, hero.y + hero.mdy * 0.55, "roll");
      if (r.hitX || r.hitY || hero.modeT > tune.rollSeconds) {
        hero.mode = "walk";
        hero.rollCool = tune.rollCooldown;
      }
      return;
    }
    if (hero.mode === "swing") {
      if (hero.modeT > 0.04 && hero.modeT < 0.1 && hero.mdx === 0) swingDamage();
      if (hero.mdx === 1 && hero.modeT > 0.05 && hero.modeT < 0.07) {
        // tools may have hit a switch or crystal in front
        hitAt(hero.x + DX[hero.face]! * 0.9, hero.y + DY[hero.face]! * 0.9, "seed");
      }
      if (hero.modeT > tune.swingSeconds) hero.mode = "walk";
      return;
    }

    // walking
    const hx = input.dx;
    const hy = input.dy;
    const moving = hx !== 0 || hy !== 0;
    const ct = tileAt(hero.x, hero.y);
    if (moving) {
      hero.face = faceOf(hx, hy, hero.face);
      const len = Math.hypot(hx, hy);
      const wade = ct === T.SHALLOW ? 0.6 : 1;
      const sp = maxSpeed * wade;
      const mx = (hx / len) * sp * STEP;
      const my = (hy / len) * sp * STEP;
      // on ice a move begins a slide
      if (ct === T.ICE && (hx === 0 || hy === 0)) {
        hero.mode = "slide";
        hero.mdx = Math.sign(hx);
        hero.mdy = Math.sign(hy);
        hero.x = hy === 0 ? hero.x : Math.floor(hero.x) + 0.5;
        hero.y = hx === 0 ? hero.y : Math.floor(hero.y) + 0.5;
        return;
      }
      const r = move(hero, mx, my, HALF, { objects: true });
      // sliding past a corner: a nudge towards the tile centre helps the hero through doorways
      if (hx !== 0 && hy === 0 && r.hitX) {
        const off = Math.floor(hero.y) + 0.5 - hero.y;
        if (Math.abs(off) < 0.4)
          move(hero, 0, clamp(off, -2 * STEP, 2 * STEP), HALF, { objects: true });
      } else if (hy !== 0 && hx === 0 && r.hitY) {
        const off = Math.floor(hero.x) + 0.5 - hero.x;
        if (Math.abs(off) < 0.4)
          move(hero, clamp(off, -2 * STEP, 2 * STEP), 0, HALF, { objects: true });
      }
      // pushing a block or a lock
      const blockedAhead = (hx !== 0 && hy === 0 && r.hitX) || (hy !== 0 && hx === 0 && r.hitY);
      if (blockedAhead) {
        hero.pushT += STEP;
        tryOpenLock();
        if (hero.pushT > 0.3) pushBlock();
      } else hero.pushT = 0;
      // stepping onto ice from the side starts a slide in the same direction
      if (tileAt(hero.x, hero.y) === T.ICE && (hx === 0 || hy === 0) && ct !== T.ICE) {
        hero.mode = "slide";
        hero.mdx = Math.sign(hx);
        hero.mdy = Math.sign(hy);
        hero.x = hy === 0 ? hero.x : Math.floor(hero.x) + 0.5;
        hero.y = hx === 0 ? hero.y : Math.floor(hero.y) + 0.5;
      }
    } else hero.pushT = 0;

    if (input.l || input.r) {
      toolIdx += input.r ? 1 : -1;
      host.sound("blip");
    }
    if (input.b && hero.rollCool <= 0) {
      hero.mode = "roll";
      hero.modeT = 0;
      hero.mdx = DX[hero.face]!;
      hero.mdy = DY[hero.face]!;
      host.sound("roll");
      return;
    }
    if (input.a) {
      if (!interact()) swingStick();
      return;
    }
    if (input.x) useTool();
  }

  function pushBlock(): void {
    const fx = DX[hero.face]!;
    const fy = DY[hero.face]!;
    const bx = Math.floor(hero.x + fx * 0.75);
    const by = Math.floor(hero.y + fy * 0.75);
    const b = blocks.find((q) => q.x === bx && q.y === by && q.slide <= 0);
    if (!b) return;
    const nx = b.x + fx;
    const ny = b.y + fy;
    const code = tileAt(nx + 0.5, ny + 0.5);
    const ok =
      !isBlocking(code) &&
      !isLedge(code) &&
      code !== T.PIT &&
      code !== T.SPIKES &&
      !blocks.some((q) => q.x === nx && q.y === ny) &&
      !statics.some((s) => Math.floor(s.x) === nx && Math.floor(s.y) === ny) &&
      !enemies.some(
        (e) =>
          e.state !== "dead" &&
          cat.enemies[e.kind]?.brain !== "flyer" &&
          Math.floor(e.x) === nx &&
          Math.floor(e.y) === ny,
      );
    if (!ok) return;
    b.fromX = b.x;
    b.fromY = b.y;
    b.x = nx;
    b.y = ny;
    b.slide = 0.2;
    hero.pushT = -0.2;
    host.sound("thud");
  }

  // ---- parts, enemies, projectiles, bosses -------------------------------------------------
  const maxHpNow = (): number =>
    (tune.hearts + Math.floor(p.petals / 4)) * 2 + (helper ? tune.helperHearts : 0);

  function collect(rp: RunPart): void {
    const d = rp.part.def;
    markOpened(p, area.id, rp.part.idx);
    host.sound("pickup");
    host.effect("sparkle", rp.part.x + 0.5, rp.part.y + 0.5);
    if (d.kind === "key") {
      p.keys[area.id] = (p.keys[area.id] ?? 0) + 1;
      host.got("key");
    } else if (d.kind === "petal") {
      p.petals++;
      hero.maxHp = maxHpNow();
      if (p.petals % 4 === 0) hero.hp = hero.maxHp;
      host.got("petal");
    } else if (d.kind === "corner") {
      p.corners++;
      host.got("corner");
    } else if (d.kind === "berries") {
      p.berries += d.n;
      host.got("berries", d.n);
    } else if (d.kind === "item") {
      effects(d.give);
      host.got("item");
    }
  }

  function updateParts(): void {
    const tx = Math.floor(hero.x);
    const ty = Math.floor(hero.y);
    for (const rp of runParts) {
      const d = rp.part.def;
      if (!partActive(rp)) continue;
      rp.t = Math.max(0, rp.t - STEP);
      if (d.kind === "sequence") rp.hit = Math.max(0, rp.hit - STEP);
      const cx = rp.part.x + 0.5;
      const cy = rp.part.y + 0.5;
      switch (d.kind) {
        case "key":
        case "petal":
        case "corner":
        case "berries":
        case "item":
          if (!isDone(rp) && Math.hypot(hero.x - cx, hero.y - cy) < 0.7) collect(rp);
          break;
        case "plate":
          if (!isDone(rp)) {
            const onIt =
              (!d.heavy && tx === rp.part.x && ty === rp.part.y && hero.mode !== "fall") ||
              blocks.some((b) => b.x === rp.part.x && b.y === rp.part.y && b.slide <= 0);
            if (onIt) {
              markOpened(p, area.id, rp.part.idx);
              host.sound("thud");
              openIds(d.opens);
            }
          }
          break;
        case "switch":
          if (rp.n > 0) {
            rp.n -= STEP;
            if (rp.n <= 0) {
              rp.n = 0;
              for (const id of d.opens) {
                const part = area.partById.get(id);
                if (part) tempOpen.delete(part.idx);
              }
              computeTiles();
              unstick();
              host.sound("creak");
            }
          }
          break;
        case "waystone":
          if (
            Math.hypot(hero.x - cx, hero.y - cy) < 0.95 &&
            (respawn.x !== rp.part.x || respawn.y !== rp.part.y || respawn.area !== area.id)
          ) {
            respawn = { area: area.id, x: rp.part.x, y: rp.part.y };
            markOpened(p, area.id, rp.part.idx);
            hero.hp = hero.maxHp;
            host.sound("chime");
            host.effect("sparkle", cx, cy);
            host.waystone();
          }
          break;
        case "scrap":
          if (!isDone(rp)) {
            const next = d.path[Math.min(rp.n, d.path.length - 1)]!;
            const tx2 = next[0] + 0.5;
            const ty2 = next[1] + 0.5;
            if (Math.hypot(hero.x - rp.x, hero.y - rp.y) < 4.2) {
              const dist = Math.hypot(tx2 - rp.x, ty2 - rp.y);
              if (dist < 0.25) {
                rp.n++;
                if (rp.n >= d.path.length) {
                  markOpened(p, area.id, rp.part.idx);
                  openIds(d.opens);
                  effects(d.give);
                  host.sound("sparkle");
                  host.effect("sparkle", rp.x, rp.y);
                }
              } else {
                rp.x += ((tx2 - rp.x) / dist) * 4.6 * STEP;
                rp.y += ((ty2 - rp.y) / dist) * 4.6 * STEP;
              }
            }
          }
          break;
        case "roller": {
          const ph = ((areaTime + (d.phase ?? 0)) % d.period) / d.period;
          if (ph < 0.8) {
            const u = ph / 0.8;
            const rx = cx + (d.to[0] - rp.part.x) * u;
            const ry = cy + (d.to[1] - rp.part.y) * u;
            rp.x = rx;
            rp.y = ry;
            if (Math.hypot(hero.x - rx, hero.y - ry) < 0.65) hurtHero(2, rx, ry);
          } else {
            rp.x = -99;
            rp.y = -99;
          }
          break;
        }
        case "challenge":
          updateChallenge(rp);
          break;
        default:
          break;
      }
    }
    // exits
    if (!pending)
      for (const ex of area.data.exits ?? []) {
        if (
          tx >= ex.x &&
          tx < ex.x + ex.w &&
          ty >= ex.y &&
          ty < ex.y + ex.h &&
          evalCond(p, ex.when)
        ) {
          pending = { area: ex.to[0], entry: ex.to[1] };
          break;
        }
      }
  }

  function updateChallenge(rp: RunPart): void {
    const d = rp.part.def;
    if (d.kind !== "challenge" || isDone(rp)) return;
    const idx = rp.part.idx;
    if (challengeActive === idx) {
      if (!enemies.some((e) => e.challenge === idx && e.state !== "dead")) {
        challengeActive = -1;
        for (const g of area.parts)
          if (g.def.kind === "gate" && g.def.style === "shutter") shutterOn.delete(g.idx);
        markOpened(p, area.id, idx);
        computeTiles();
        openIds(d.opens);
        effects(d.give);
        host.sound("win");
        host.banner("ui.cleared");
      }
    } else if (challengeActive < 0) {
      const inside =
        hero.x > d.x + 0.4 &&
        hero.x < d.x + d.w - 0.4 &&
        hero.y > d.y + 0.4 &&
        hero.y < d.y + d.h - 0.4;
      if (inside) {
        challengeActive = idx;
        for (const en of d.enemies) spawnEnemy(en.enemy, en.x + 0.5, en.y + 0.5, idx);
        for (const g of area.parts) {
          if (g.def.kind !== "gate" || g.def.style !== "shutter") continue;
          const gd = g.def;
          if (
            gd.x <= d.x + d.w + 1 &&
            gd.x + gd.w >= d.x - 1 &&
            gd.y <= d.y + d.h + 1 &&
            gd.y + gd.h >= d.y - 1
          )
            shutterOn.add(g.idx);
        }
        computeTiles();
        host.sound("creak");
        host.banner("ui.challenge");
      }
    }
  }

  // enemies ----------------------------------------------------------------------------------
  function enemyBlocked(x: number, y: number, flying: boolean): boolean {
    const xs = [x - ENEMY_HALF, x + ENEMY_HALF - 0.001];
    const ys = [y - ENEMY_HALF, y + ENEMY_HALF - 0.001];
    for (const yy of ys)
      for (const xx of xs) {
        const c = tileAt(xx, yy);
        if (flying) {
          if (c === T.VOID || c === T.WALL || c === T.TREE || c === T.HEDGE || c === T.BOULDER)
            return true;
        } else if (
          isBlocking(c) ||
          c === T.PIT ||
          c === T.SPIKES ||
          c === T.SHALLOW ||
          isLedge(c) ||
          c === T.ICE
        )
          return true;
      }
    if (room) {
      if (
        x - ENEMY_HALF < room.x ||
        x + ENEMY_HALF > room.x + room.w ||
        y - ENEMY_HALF < room.y ||
        y + ENEMY_HALF > room.y + room.h
      )
        return true;
    }
    for (const b of blocks)
      if (Math.abs(b.x + 0.5 - x) < 0.8 && Math.abs(b.y + 0.5 - y) < 0.8) return true;
    for (const s of statics)
      if (Math.abs(s.x - x) < s.half + ENEMY_HALF && Math.abs(s.y - y) < s.half + ENEMY_HALF)
        return true;
    return false;
  }
  function moveEnemy(e: Enemy, vx: number, vy: number, flying: boolean): boolean {
    let blocked = false;
    if (vx !== 0) {
      if (enemyBlocked(e.x + vx * STEP, e.y, flying)) blocked = true;
      else e.x += vx * STEP;
    }
    if (vy !== 0) {
      if (enemyBlocked(e.x, e.y + vy * STEP, flying)) blocked = true;
      else e.y += vy * STEP;
    }
    return blocked;
  }
  const clearLine = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 3));
    for (let i = 1; i < steps; i++) {
      const c = tileAt(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      if (
        c === T.VOID ||
        c === T.WALL ||
        c === T.TREE ||
        c === T.HEDGE ||
        c === T.BOULDER ||
        c === T.CRACKED ||
        c === T.DOOR ||
        c === T.LOCK ||
        c === T.BIGLOCK ||
        c === T.SHUTTER
      )
        return false;
    }
    return true;
  };

  function updateEnemy(e: Enemy): void {
    const def = cat.enemies[e.kind];
    if (!def) return;
    e.hurtT = Math.max(0, e.hurtT - STEP);
    e.t -= STEP;
    if (e.state === "dead") return;
    if (Math.abs(e.fx) + Math.abs(e.fy) > 0.2) {
      moveEnemy(e, e.fx, e.fy, def.brain === "flyer");
      e.fx *= 0.82;
      e.fy *= 0.82;
    }
    const slow = helper ? tune.helperEnemySlow : 1;
    const sp = def.speed * tune.enemySpeed * slow;
    const dxh = hero.x - e.x;
    const dyh = hero.y - e.y;
    const dist = Math.hypot(dxh, dyh);
    const sight = def.sight ?? 6;
    const sees = dist < sight && clearLine(e.x, e.y, hero.x, hero.y) && hero.mode !== "dizzy";
    const flying = def.brain === "flyer";
    const wander = (speedScale = 0.6): void => {
      if (e.t <= 0) {
        const choice = rng.int(0, 4);
        if (choice === 4) {
          e.vx = 0;
          e.vy = 0;
        } else {
          e.vx = DX[choice]! * sp * speedScale;
          e.vy = DY[choice]! * sp * speedScale;
        }
        e.t = rng.range(0.6, 1.6);
      }
      if (moveEnemy(e, e.vx, e.vy, flying)) e.t = 0;
      if (e.vx !== 0) e.face = e.vx > 0 ? 1 : 3;
      else if (e.vy !== 0) e.face = e.vy > 0 ? 2 : 0;
    };
    const toward = (scale: number): void => {
      const d = dist || 1;
      e.vx = (dxh / d) * sp * scale;
      e.vy = (dyh / d) * sp * scale;
      moveEnemy(e, e.vx, 0, flying);
      moveEnemy(e, 0, e.vy, flying);
      e.face = Math.abs(dxh) > Math.abs(dyh) ? (dxh > 0 ? 1 : 3) : dyh > 0 ? 2 : 0;
    };
    if (e.state === "stun") {
      if (e.t <= 0) e.state = "idle";
    } else
      switch (def.brain) {
        case "wander":
          wander();
          break;
        case "chase":
        case "flyer":
          if (sees) toward(1);
          else wander();
          break;
        case "charge":
          if (e.state === "idle") {
            wander(0.4);
            if (sees && (Math.abs(dxh) < 0.6 || Math.abs(dyh) < 0.6)) {
              e.state = "wind";
              e.t = 0.45;
              e.face = Math.abs(dxh) > Math.abs(dyh) ? (dxh > 0 ? 1 : 3) : dyh > 0 ? 2 : 0;
            }
          } else if (e.state === "wind") {
            if (e.t <= 0) {
              e.state = "dash";
              e.t = 1.2;
            }
          } else if (e.state === "dash") {
            if (moveEnemy(e, DX[e.face]! * sp * 3.4, DY[e.face]! * sp * 3.4, false) || e.t <= 0) {
              e.state = "stun";
              e.t = 1.2;
              host.sound("thud");
            }
          }
          break;
        case "shooter":
          if (sees) {
            if (dist < 3) toward(-0.7);
            else if (dist > 5) toward(0.5);
            if (e.t <= 0) {
              e.t = 2.2;
              const d = dist || 1;
              projectiles.push({
                x: e.x,
                y: e.y,
                vx: (dxh / d) * 5.5,
                vy: (dyh / d) * 5.5,
                kind: "seed",
                ttl: 2,
                damage: 1,
              });
              host.sound("swing");
            }
          } else wander(0.5);
          break;
        case "guard":
          if (e.vx === 0 && e.vy === 0) {
            e.vx = sp * 0.8;
            e.face = 1;
          }
          if (moveEnemy(e, e.vx, e.vy, false)) {
            e.vx = -e.vx;
            e.vy = -e.vy;
          }
          if (e.vx !== 0) e.face = e.vx > 0 ? 1 : 3;
          else e.face = e.vy > 0 ? 2 : 0;
          break;
        case "hopper":
          if (e.state === "hop") {
            const d = dist || 1;
            moveEnemy(
              e,
              sees ? (dxh / d) * sp * 3 : e.vx * 3,
              sees ? (dyh / d) * sp * 3 : e.vy * 3,
              false,
            );
            if (e.t <= 0) {
              e.state = "idle";
              e.t = rng.range(0.7, 1.3);
            }
          } else if (e.t <= 0) {
            e.state = "hop";
            e.t = 0.35;
            const c = rng.int(0, 3);
            e.vx = DX[c]! * sp;
            e.vy = DY[c]! * sp;
          }
          break;
        case "burrow":
          if (e.state === "under") {
            if (e.t <= 0 && dist < 5) {
              for (let tries = 0; tries < 8; tries++) {
                const nx = Math.floor(hero.x + rng.range(-3, 3)) + 0.5;
                const ny = Math.floor(hero.y + rng.range(-3, 3)) + 0.5;
                if (!enemyBlocked(nx, ny, false) && Math.hypot(nx - hero.x, ny - hero.y) > 1.2) {
                  e.x = nx;
                  e.y = ny;
                  e.state = "up";
                  e.t = 2.0;
                  host.effect("puff", nx, ny);
                  break;
                }
              }
              if (e.state === "under") e.t = 0.5;
            }
          } else if (e.state === "up" && e.t <= 0) {
            e.state = "under";
            e.t = 1.5;
          }
          break;
        default:
          break;
      }
    if (e.state !== "under" && dist < 0.62 && e.hp > 0) hurtHero(def.damage ?? 1, e.x, e.y);
  }

  function updateProjectiles(): void {
    for (const pr of projectiles) {
      pr.ttl -= STEP;
      pr.x += pr.vx * STEP;
      pr.y += pr.vy * STEP;
      const c = tileAt(pr.x, pr.y);
      if (
        c === T.VOID ||
        c === T.WALL ||
        c === T.TREE ||
        c === T.HEDGE ||
        c === T.BOULDER ||
        c === T.CRACKED
      )
        pr.ttl = 0;
      if (pr.kind === "hero-seed") {
        if (hitAt(pr.x, pr.y, "seed")) pr.ttl = 0;
        for (const e of enemies) {
          if (e.state !== "dead" && Math.hypot(e.x - pr.x, e.y - pr.y) < 0.6) {
            hurtEnemy(e, 1, pr, 0.6);
            pr.ttl = 0;
          }
        }
        const def = area.data.boss;
        if (
          boss &&
          def &&
          !boss.defeated &&
          boss.mode === "open" &&
          def.phases[boss.phase]?.need === "sling" &&
          Math.hypot(boss.x - pr.x, boss.y - pr.y) < 1.4
        ) {
          pr.ttl = 0;
          bossHit();
        }
      } else if (Math.hypot(hero.x - pr.x, hero.y - pr.y) < 0.5) {
        hurtHero(pr.damage, pr.x - pr.vx, pr.y - pr.vy);
        pr.ttl = 0;
      }
    }
    projectiles = projectiles.filter((pr) => pr.ttl > 0);
  }

  function updatePods(): void {
    for (const pod of pods) {
      pod.t -= STEP;
      if (pod.t > 0) continue;
      host.sound("pop");
      host.effect("puff", pod.x, pod.y);
      shake = Math.max(shake, 0.15);
      for (let y = Math.floor(pod.y - 1.6); y <= Math.floor(pod.y + 1.6); y++)
        for (let x = Math.floor(pod.x - 1.6); x <= Math.floor(pod.x + 1.6); x++) {
          if (Math.hypot(x + 0.5 - pod.x, y + 0.5 - pod.y) > 1.7) continue;
          if (tileAt(x + 0.5, y + 0.5) === T.CRACKED) {
            const part = area.partById.get(`crack-${x}-${y}`);
            if (part) {
              openPart(part);
              host.sound("thud");
            }
          }
        }
      for (const e of enemies) {
        if (e.state === "dead" || Math.hypot(e.x - pod.x, e.y - pod.y) > 1.8) continue;
        const def = cat.enemies[e.kind];
        if (def?.weak?.includes("pop")) hurtEnemy(e, 2, pod, 1.5);
        else hurtEnemy(e, 0, pod, 0.8);
      }
      const bd = area.data.boss;
      if (
        boss &&
        bd &&
        !boss.defeated &&
        boss.mode === "open" &&
        bd.phases[boss.phase]?.need === "pop" &&
        Math.hypot(boss.x - pod.x, boss.y - pod.y) < 2.4
      )
        bossHit();
    }
    pods = pods.filter((pod) => pod.t > 0);
  }

  function updateBoss(): void {
    const b = boss;
    const def = area.data.boss;
    if (!b || !def || b.defeated) return;
    const [ax, ay, aw, ah] = def.arena;
    const inArena =
      hero.x > ax + 0.5 && hero.x < ax + aw - 0.5 && hero.y > ay + 0.5 && hero.y < ay + ah - 0.5;
    const door = def.door ? area.partById.get(def.door) : undefined;
    if (!inArena && !(door && shutterOn.has(door.idx))) return;
    if (door && !shutterOn.has(door.idx) && inArena && hero.x > ax + 1.2) {
      shutterOn.add(door.idx);
      computeTiles();
      host.sound("creak");
    }
    if (door && !shutterOn.has(door.idx)) return;
    b.t -= STEP;
    b.shotT -= STEP;
    const slow = helper ? tune.helperEnemySlow : 1;
    if (def.kind === "vane" && b.mode !== "hurt") {
      b.x = ax + aw / 2 + Math.sin(areaTime * 0.7) * (aw / 2 - 2.5);
    }
    const spits = b.mode === "idle" || b.mode === "warn";
    if (
      (spits && b.shotT <= 0 && def.kind !== "bud") ||
      (def.kind === "bud" && b.mode === "idle" && b.shotT <= 0)
    ) {
      b.shotT = (def.kind === "storm" ? 1.8 : 2.4) / slow;
      const dx = hero.x - b.x;
      const dy = hero.y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      projectiles.push({
        x: b.x,
        y: b.y + 0.4,
        vx: (dx / d) * 4.6 * slow,
        vy: (dy / d) * 4.6 * slow,
        kind: def.kind === "vane" ? "gust" : "puff",
        ttl: 3,
        damage: 1,
      });
      host.sound("swing");
    }
    const sproutCount = runParts.filter(
      (r) => r.part.def.kind === "sprout" && r.part.def.boss === true,
    ).length;
    if (b.mode === "idle") {
      if (def.kind === "bud") {
        if (b.watered >= Math.max(1, sproutCount)) {
          b.mode = "warn";
          b.t = 0.8;
        }
      } else if (b.t <= 0) {
        b.mode = "warn";
        b.t = 0.8;
        if (def.kind === "deep") {
          b.spot = (b.spot + 1) % 3;
          b.x = ax + aw * [0.22, 0.5, 0.78][b.spot]!;
          host.effect("ripple", b.x, b.y);
        }
      }
    } else if (b.mode === "warn") {
      if (b.t <= 0) {
        b.mode = "open";
        b.t = def.kind === "bud" ? 5 / slow : 3.2 / slow;
        host.sound("creak");
      }
    } else if (b.mode === "open") {
      if (b.t <= 0) closeBoss(def.kind);
    } else if (b.mode === "hurt") {
      if (b.t <= 0) closeBoss(def.kind);
    }
  }
  function closeBoss(kind: string): void {
    const b = boss!;
    b.mode = "idle";
    b.t = 2.2;
    b.shotT = 1.5;
    if (kind === "bud") {
      b.watered = 0;
      for (const r of runParts)
        if (r.part.def.kind === "sprout" && r.part.def.boss) p.opened[area.id]?.delete(r.part.idx);
      computeTiles();
    }
  }

  function updatePickups(): void {
    for (const pk of pickups) {
      pk.ttl -= STEP;
      if (Math.hypot(hero.x - pk.x, hero.y - pk.y) < 0.6) {
        pk.ttl = 0;
        p.berries++;
        host.sound("pickup");
      }
    }
    pickups = pickups.filter((pk) => pk.ttl > 0);
  }

  function updateTide(): void {
    const t = area.data.tide;
    if (!t) return;
    const cycle = t.low + t.high;
    const ph = areaTime % cycle;
    const start = t.startLow !== false;
    const low = start ? ph < t.low : ph >= t.high;
    const left = start ? (low ? t.low - ph : cycle - ph) : low ? cycle - ph : t.high - ph;
    const warn = low && left < 3.5;
    if (warn && !tideWarn) host.sound("creak");
    tideWarn = warn;
    if (low !== tideLow) {
      tideLow = low;
      computeTiles();
      host.sound("splash");
      if (!low && tileStops(tileAt(hero.x, hero.y), 0, 0)) {
        hero.x = safe.x;
        hero.y = safe.y;
        hero.invuln = 0.8;
      }
    }
  }

  function updateSafe(): void {
    if (hero.mode !== "walk") return;
    const c = tileAt(hero.x, hero.y);
    if (
      isBlocking(c) ||
      isHarmful(c) ||
      c === T.ICE ||
      c === T.TIDE_LOW ||
      c === T.SHALLOW ||
      isLedge(c)
    )
      return;
    const cx = Math.floor(hero.x);
    const cy = Math.floor(hero.y);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = tileAt(cx + dx + 0.5, cy + dy + 0.5);
      if (isHarmful(n) || n === T.DEEP || n === T.TIDE_LOW || n === T.TIDE_HIGH) return;
    }
    safe = { x: cx + 0.5, y: cy + 0.5 };
  }

  // ---- stepping -----------------------------------------------------------------------------
  function step(input: SimInput): void {
    time += STEP;
    shake = Math.max(0, shake - STEP);
    if (pending) {
      fadeT += STEP / 0.3;
      if (fadeT >= 1) {
        const target = pending;
        pending = null;
        loadArea(target.area, target.entry);
        hero.maxHp = maxHpNow();
        fadeT = 1;
      }
      return;
    }
    if (fadeT > 0) fadeT = Math.max(0, fadeT - STEP / 0.3);
    if (slideT > 0) {
      slideT -= STEP;
      const c = camTarget(room);
      const u = clamp(1 - slideT / 0.4, 0, 1);
      const e = u * u * (3 - 2 * u);
      camX = slideFrom!.x + (c.x - slideFrom!.x) * e;
      camY = slideFrom!.y + (c.y - slideFrom!.y) * e;
      if (slideT <= 0) {
        camX = c.x;
        camY = c.y;
        slideFrom = null;
      }
      return;
    }
    areaTime += STEP;
    hero.maxHp = maxHpNow();
    if (hero.hp > hero.maxHp) hero.hp = hero.maxHp;
    updateHero(input);
    for (const b of blocks) b.slide = Math.max(0, b.slide - STEP);
    updateParts();
    updateBoss();
    for (const e of enemies) updateEnemy(e);
    enemies = enemies.filter((e) => e.state !== "dead" || e.t > 0);
    updateProjectiles();
    updatePods();
    updatePickups();
    updateTide();
    updateSafe();
    updateRoom(false);
    if (hero.mode === "walk" && tileAt(hero.x, hero.y) === T.PIT && hero.mode === "walk") {
      hero.mode = "fall";
      hero.modeT = 0;
      host.sound("fall");
    }
    if (hero.mode === "walk" && tileAt(hero.x, hero.y) === T.SPIKES)
      hurtHero(1, hero.x, hero.y + 0.5);
    if (slideT <= 0 && room && (room.w > viewW() || room.h > viewH())) {
      const c = camTarget(room);
      camX += (c.x - camX) * 0.18;
      camY += (c.y - camY) * 0.18;
    }
    stuckT = 0;
  }
  void stuckT;

  // ---- the outside --------------------------------------------------------------------------
  loadArea(opts.start?.area ?? cat.world.start.area, opts.start?.entry ?? cat.world.start.entry);
  hero.maxHp = maxHpNow();
  hero.hp = hero.maxHp;

  return {
    step,
    hero,
    get area() {
      return area;
    },
    get tiles() {
      return tiles;
    },
    get enemies() {
      return enemies;
    },
    get projectiles() {
      return projectiles;
    },
    get pods() {
      return pods;
    },
    get blocks() {
      return blocks;
    },
    get pickups() {
      return pickups;
    },
    get runParts() {
      return runParts;
    },
    get boss() {
      return boss;
    },
    get room() {
      return room;
    },
    get cam() {
      return { x: camX, y: camY };
    },
    get fade() {
      return fadeT;
    },
    get shake() {
      return shake;
    },
    get tideLow() {
      return tideLow;
    },
    get tideWarn() {
      return tideWarn;
    },
    get crystal() {
      return crystal;
    },
    get time() {
      return time;
    },
    get areaTime() {
      return areaTime;
    },
    get pending() {
      return pending;
    },
    get respawn() {
      return respawn;
    },
    get challengeActive() {
      return challengeActive;
    },
    get enterFlash() {
      return enterFlash;
    },
    get toolIndex() {
      return toolIdx;
    },
    get tool() {
      return currentTool();
    },
    get dizzyCount() {
      return dizzy[area.id] ?? 0;
    },
    dizzyIn: (id: string) => dizzy[id] ?? 0,
    drainTileEdits,
    drainEdits: () => didEdit.splice(0),
    loadArea,
    openById(id: string) {
      const part = area.partById.get(id);
      if (part) openPart(part);
    },
    go(a: string, e: string) {
      pending = { area: a, entry: e };
    },
    setHelper(on: boolean) {
      helper = on;
      hero.maxHp = maxHpNow();
    },
    setInvulnerable(on: boolean) {
      invulnerable = on;
    },
    get helper() {
      return helper;
    },
    tileAt,
    hurtHero,
    hasKind,
    maxHp: maxHpNow,
    shutters: shutterOn,
    catalog: cat,
    get statics() {
      return statics;
    },
    get tempOpenParts() {
      return tempOpen;
    },
  };
}

export type Sim = ReturnType<typeof createSim>;
