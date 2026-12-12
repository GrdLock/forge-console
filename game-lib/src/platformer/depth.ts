/**
 * The platformer's depth report: how much a level has in it (routes, height, mechanics, its
 * signature idea, secrets, set pieces) and how it plays (the pilot's time, the longest stretch
 * between checkpoints, what the pilot met). The bot holds a level to its `challenge` band
 * (`depthProblems`), so a built-in level can't be a flat corridor.
 */
import type { LevelData, Mechanic } from "./data.ts";
import type { ParsedLevel } from "./parse.ts";
import { buildReach, cellAt, distances, type Reach } from "./reach.ts";
import { TILE, isBlocking, isSlope } from "./tiles.ts";

/**
 * What one challenge level asks for. The times are the pilot's, with the assist: it runs about
 * 9 tiles a second and never hesitates, so a child takes roughly three times as long.
 */
export interface ChallengeBand {
  readonly seconds: readonly [number, number];
  readonly routes: number;
  readonly checkpoints: number;
  readonly vertical: number;
  readonly mechanics: number;
}

export const CHALLENGE_BANDS: Readonly<Record<1 | 2 | 3 | 4 | 5, ChallengeBand>> = {
  1: { seconds: [25, 70], routes: 1, checkpoints: 1, vertical: 6, mechanics: 2 },
  2: { seconds: [30, 90], routes: 2, checkpoints: 1, vertical: 10, mechanics: 3 },
  3: { seconds: [35, 110], routes: 2, checkpoints: 2, vertical: 14, mechanics: 4 },
  4: { seconds: [40, 130], routes: 3, checkpoints: 2, vertical: 18, mechanics: 5 },
  5: { seconds: [45, 150], routes: 3, checkpoints: 3, vertical: 20, mechanics: 6 },
};

/** What the pilot's run measured; the runtime collects it while the bot plays. */
export interface DepthRun {
  readonly won: boolean;
  readonly seconds: number;
  /** Times (seconds) the pilot reached each checkpoint, in order. */
  readonly checkpointTimes: readonly number[];
  readonly met: readonly Mechanic[];
  /** Highest and lowest feet (tiles) the pilot stood at. */
  readonly topY: number;
  readonly bottomY: number;
}

export interface DepthReport {
  readonly challenge: number | null;
  readonly signature: Mechanic | null;
  readonly width: number;
  readonly height: number;
  /** The most routes (bands of standing places 4+ tiles apart) running side by side for 24 tiles. */
  readonly routes: number;
  /** Rows between the highest and lowest places that are on some way from start to goal. */
  readonly vertical: number;
  readonly mechanics: readonly Mechanic[];
  readonly met: readonly Mechanic[];
  /** Places the signature is used (uses 6+ tiles apart count separately). */
  readonly signatureUses: number;
  /** Its first use has no pit, spikes or hazard within 6 tiles. */
  readonly signatureSafe: boolean;
  readonly checkpoints: number;
  readonly seconds: number;
  /** The longest time between start, checkpoints and the goal on the pilot's run. */
  readonly longestStretch: number;
  /** Rows between the pilot's highest and lowest footing. */
  readonly usedVertical: number;
  /** Secret wall groups, and secret and challenge rooms. */
  readonly secrets: number;
  readonly challengeRooms: number;
  /** Of the places on a higher route, the share where falling lands on a lower route, not a pit. */
  readonly softFalls: number;
  readonly setPieces: readonly string[];
  readonly won: boolean;
}

interface Use {
  readonly x: number;
  readonly y: number;
}

/** Where each mechanic is used in a level (tiles and placed parts). */
function mechanicUses(level: ParsedLevel, data: LevelData): Map<Mechanic, Use[]> {
  const uses = new Map<Mechanic, Use[]>();
  const add = (m: Mechanic, x: number, y: number) => {
    const list = uses.get(m) ?? [];
    list.push({ x, y });
    uses.set(m, list);
  };
  const W = level.width;
  const H = level.height;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = level.tiles[y * W + x]!;
      if (isSlope(c)) add("slopes", x, y);
      else if (c === TILE.CRUMBLE) add("crumble", x, y);
      else if (c === TILE.WATER && level.tiles[(y - 1) * W + x] !== TILE.WATER) add("water", x, y);
      else if (c === TILE.ICE) add("ice", x, y);
      else if (c === TILE.CLOUD) add("clouds", x, y);
      else if (c === TILE.FAKE) add("secrets", x, y);
    }
  for (const k of level.pickups) if (k.kind === "spring") add("springs", k.x, k.y);
  for (const s of data.switches ?? []) add("switches", s.x, s.y);
  if (data.beats?.length)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = level.tiles[y * W + x]!;
        if (c >= TILE.RED_ON && c <= TILE.GREEN_OFF) add("beat-blocks", x, y);
      }
  for (const m of data.movers ?? []) {
    const path = m.path ?? "line";
    add(
      path === "loop"
        ? "wheels"
        : path === "fall"
          ? "falling-platforms"
          : path === "ride"
            ? "lifts"
            : "movers",
      m.x,
      m.y,
    );
  }
  for (const h of data.hazards ?? []) add("hazards", h.x, h.y);
  for (const f of data.formations ?? []) add("formations", f.x, f.y);
  for (const w of data.wind ?? [])
    for (let x = w.x; x < w.x + w.w; x += 6) add("wind", x, w.y + w.h);
  for (const d of data.doors ?? []) add("doors", d.x, d.y);
  // a stretch counts once for every 24 tiles it runs
  for (const sc of data.scroll ?? []) {
    const len = Math.abs(sc.to - sc.from);
    for (let k = 0; k < len; k += 24)
      if (sc.axis === "x") add("chase", sc.from + k, 0);
      else add("rise", 0, sc.from - k);
  }
  if (data.dark) for (let x = 0; x < W; x += 24) add("dark", x, 0);
  if (data.boss) for (let k = 0; k < 4; k++) add("boss", data.boss.x, data.boss.y);
  return uses;
}

/** Uses at least 6 tiles apart count as separate places. */
function places(list: readonly Use[]): Use[] {
  const out: Use[] = [];
  for (const u of list)
    if (!out.some((o) => Math.abs(o.x - u.x) < 6 && Math.abs(o.y - u.y) < 6)) out.push(u);
  return out;
}

export function platformerDepth(level: ParsedLevel, data: LevelData, run: DepthRun): DepthReport {
  const W = level.width;
  const H = level.height;
  // the hopeful graph (switch blocks both ways), so a switch level's routes all count
  const reach = buildReach(level, data, undefined, true);
  const start = cellAt(reach, level.start.x, level.start.y);
  const goalAt = level.goal ?? (data.boss ? { x: data.boss.x, y: data.boss.y } : level.start);
  const goal = cellAt(reach, goalAt.x, goalAt.y);
  const from = start >= 0 ? distances(reach, [start], false) : null;
  const to = goal >= 0 ? distances(reach, [goal], true) : null;
  const useful = new Uint8Array(W * H);
  let top = H;
  let bottom = 0;
  for (let i = 0; i < W * H; i++)
    if (from && to && Number.isFinite(from[i]!) && Number.isFinite(to[i]!)) {
      useful[i] = 1;
      const y = Math.floor(i / W);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }

  const routes = countRoutes(useful, W, H);
  const uses = mechanicUses(level, data);
  const mechanics = [...uses.keys()];
  const signature = data.signature ?? null;
  const sigPlaces = signature ? places(uses.get(signature) ?? []) : [];
  const signatureSafe =
    !signature ||
    (sigPlaces.length > 0 && safeSpot(level, data, firstPlace(sigPlaces, reach, from)));

  const times = [0, ...run.checkpointTimes, run.seconds];
  let longest = 0;
  for (let i = 1; i < times.length; i++) longest = Math.max(longest, times[i]! - times[i - 1]!);

  const secretGroups = places(uses.get("secrets") ?? []).length;
  const rooms = data.rooms ?? [];
  const setPieces: string[] = [];
  for (const sc of data.scroll ?? []) setPieces.push(sc.axis === "x" ? "chase" : "rise");
  if (data.boss) setPieces.push("boss");
  if ((data.switches ?? []).some((s) => s.mode === "timed")) setPieces.push("timed-switch");
  if ((data.movers ?? []).some((m) => m.path === "ride")) setPieces.push("lift");
  if ((data.movers ?? []).filter((m) => m.path === "fall").length >= 3)
    setPieces.push("falling-bridge");
  if (data.beats?.length) setPieces.push("beat-blocks");
  for (const r of rooms) if (r.kind === "challenge") setPieces.push("challenge-room");

  return {
    challenge: data.challenge ?? null,
    signature,
    width: W,
    height: H,
    routes,
    vertical: bottom >= top ? bottom - top : 0,
    mechanics,
    met: run.met,
    signatureUses: sigPlaces.length,
    signatureSafe,
    checkpoints: level.pickups.filter((k) => k.kind === "checkpoint").length,
    seconds: run.seconds,
    longestStretch: longest,
    usedVertical: Math.max(0, run.bottomY - run.topY),
    secrets: secretGroups + rooms.filter((r) => r.kind !== "area").length,
    challengeRooms: rooms.filter((r) => r.kind === "challenge").length,
    softFalls: softFalls(useful, reach, level),
    setPieces,
    won: run.won,
  };
}

/** The use nearest the start along the way (by the graph's distance from the start). */
function firstPlace(list: readonly Use[], reach: Reach, from: Float64Array | null): Use {
  let best = list[0]!;
  let bestD = Infinity;
  for (const u of list) {
    const c = cellAt(reach, u.x + 0.5, u.y);
    const d = c >= 0 && from ? from[c]! : Infinity;
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

/** No pit, spikes or hazard within 6 tiles of a place. */
function safeSpot(level: ParsedLevel, data: LevelData, at: Use): boolean {
  const W = level.width;
  const H = level.height;
  const tile = (x: number, y: number) =>
    x < 0 || x >= W ? TILE.SOLID : y < 0 || y >= H ? TILE.EMPTY : level.tiles[y * W + x]!;
  const x0 = Math.floor(at.x);
  const y0 = Math.floor(at.y);
  for (let x = x0 - 6; x <= x0 + 6; x++) {
    for (let y = y0 - 4; y <= y0 + 4; y++) if (tile(x, y) === TILE.SPIKE) return false;
    // a pit: nothing to land on below the place, down to the bottom of the level
    let floor = false;
    for (let y = Math.max(0, y0 - 2); y < H; y++) {
      const c = tile(x, y);
      if (isBlocking(c) || isSlope(c) || c === TILE.ONEWAY || c === TILE.WATER || c === TILE.FAKE) {
        floor = true;
        break;
      }
    }
    if (!floor) return false;
  }
  for (const h of data.hazards ?? [])
    if (Math.abs(h.x - at.x) <= 6 && Math.abs(h.y - at.y) <= 6) return false;
  return true;
}

/** Bands of useful standing places in each column, 4 or more rows apart. */
function bandsIn(useful: Uint8Array, W: number, H: number, x: number): number[] {
  const out: number[] = [];
  let last = -10;
  for (let y = 0; y < H; y++) {
    if (!useful[y * W + x]) continue;
    if (y - last >= 4) out.push(y);
    last = y;
  }
  return out;
}

/**
 * Routes: in each column count the bands, smooth over 3 columns either side (a jump's gap has no
 * standing places), and find the most bands that hold for 24 columns running.
 */
function countRoutes(useful: Uint8Array, W: number, H: number): number {
  const k = Array.from({ length: W }, (_, x) => bandsIn(useful, W, H, x).length);
  const smooth = k.map((_, x) => {
    let m = 0;
    for (let d = -3; d <= 3; d++) m = Math.max(m, k[x + d] ?? 0);
    return m;
  });
  let best = 0;
  for (let n = 1; n <= 6; n++) {
    let run = 0;
    let ok = false;
    for (const v of smooth) {
      run = v >= n ? run + 1 : 0;
      if (run >= 24) ok = true;
    }
    if (ok) best = n;
    else break;
  }
  return best;
}

/** Of the places with another route 4+ rows under them, the share where a fall lands on one. */
function softFalls(useful: Uint8Array, reach: Reach, level: ParsedLevel): number {
  const W = level.width;
  const H = level.height;
  let high = 0;
  let soft = 0;
  for (let x = 0; x < W; x++) {
    const bands = bandsIn(useful, W, H, x);
    for (let b = 0; b < bands.length - 1; b++) {
      high++;
      // step off either side and fall straight down
      let landed = false;
      for (const dx of [-1, 1]) {
        const fx = x + dx;
        if (fx < 0 || fx >= W) continue;
        for (let y = bands[b]! + 1; y < H; y++) {
          const c = level.tiles[y * W + fx]!;
          if (c === TILE.SPIKE) break;
          if (reach.stand(fx, y) && y > bands[b]!) {
            landed = y < H - 1 || useful[y * W + fx] === 1;
            break;
          }
          if (isBlocking(c)) break;
        }
        if (landed) break;
      }
      if (landed) soft++;
    }
  }
  return high ? soft / high : 1;
}

/** Where a level falls short of its challenge band, as plain sentences (empty when it doesn't). */
export function depthProblems(r: DepthReport): string[] {
  const out: string[] = [];
  const c = r.challenge;
  if (c !== null) {
    const band = CHALLENGE_BANDS[c as 1 | 2 | 3 | 4 | 5];
    if (r.routes < band.routes)
      out.push(`${r.routes} route(s), challenge ${c} wants ${band.routes}`);
    if (r.vertical < band.vertical)
      out.push(`${r.vertical} rows high, challenge ${c} wants ${band.vertical}`);
    if (r.mechanics.length < band.mechanics)
      out.push(`${r.mechanics.length} mechanics, challenge ${c} wants ${band.mechanics}`);
    if (r.checkpoints < band.checkpoints)
      out.push(`${r.checkpoints} checkpoint(s), challenge ${c} wants ${band.checkpoints}`);
    if (r.won && r.seconds < band.seconds[0])
      out.push(`${Math.round(r.seconds)} s long, challenge ${c} wants ${band.seconds[0]} s`);
  }
  if (r.signature) {
    if (!r.mechanics.includes(r.signature)) out.push(`signature ${r.signature} is not used`);
    // (a boss is one place by nature: its fight is the four beats, hit after hit)
    else if (r.signatureUses < 4 && r.signature !== "boss")
      out.push(`signature ${r.signature} is used in ${r.signatureUses} place(s), wants 4`);
    if (!r.signatureSafe && r.signature !== "boss")
      out.push(`signature ${r.signature} is first met next to a pit or hazard`);
  }
  return out;
}
