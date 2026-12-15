/**
 * The overlay's arithmetic with no canvas in it: a cheap hash of what is on the overlay (so it is
 * redrawn only when it changed), word wrapping, and the minimap's projection of the roads and
 * racers. Pure.
 */
import { type RoadScene, ROAD_FLAGS, ROAD_STEP } from "./lib.ts";

export const OVERLAY_W = 1280;
export const OVERLAY_H = 720;

/** The minimap's box on the 1280 x 720 overlay: bottom right, clear of the usual HUD. */
export const MINIMAP = { x: 1050, y: 462, w: 200, h: 200, pad: 14 } as const;

/** A 32-bit FNV-1a hash that numbers and strings are folded into. */
export class Hasher {
  private h = 0x811c9dc5;
  str(s: string): this {
    for (let i = 0; i < s.length; i++) {
      this.h ^= s.charCodeAt(i);
      this.h = Math.imul(this.h, 0x01000193);
    }
    this.h ^= 0xff;
    this.h = Math.imul(this.h, 0x01000193);
    return this;
  }
  /** Folds a number in, rounded to `1 / scale`. */
  num(v: number, scale = 100): this {
    return this.str(String(Math.round(v * scale)));
  }
  get value(): number {
    return this.h >>> 0;
  }
}

export interface OverlayText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly anchor: "l" | "c" | "r";
  readonly color?: string | undefined;
  readonly alpha?: number | undefined;
  readonly space: "screen" | "world";
  /** The text's job (title, story, hud...): picks its face. */
  readonly role?: string | undefined;
  /** Pixels a line may run before it wraps. */
  readonly wrap?: number | undefined;
}
export interface OverlayIcon {
  readonly look: string;
  readonly x: number;
  readonly y: number;
  readonly scale?: number | undefined;
  readonly alpha?: number | undefined;
}
export interface OverlayMarker {
  readonly road: number;
  readonly s: number;
  readonly lat: number;
  readonly color: string;
  readonly player: boolean;
}

export interface OverlayContent {
  readonly texts: readonly OverlayText[];
  readonly hud: readonly OverlayIcon[];
  readonly markers: readonly OverlayMarker[];
  readonly minimap: boolean;
  readonly fade: number;
  readonly dim: number;
  /** Flat panels and meters under the icons and text (session 14b). */
  readonly panels?: readonly {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly color: string;
    readonly alpha?: number;
    readonly radius?: number;
    readonly border?: string;
    readonly borderWidth?: number;
  }[];
  readonly bars?: readonly {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly value: number;
    readonly color: string;
    readonly back?: string;
  }[];
  /** An interior frame's picture (session 13c): the camera view's lines and static. */
  readonly room?: {
    readonly view: "eye" | "cctv";
    readonly static: number;
    readonly scare: number;
    /** The compass: the task's bearing from where the camera looks (radians, + is right) and metres. */
    readonly guide?: { readonly bearing: number; readonly dist: number };
    /** The map screen (the interior's floor plan, drawn from `Overlay.setInterior`). */
    readonly map?: {
      readonly floor: number;
      readonly seen: readonly number[];
      readonly x: number;
      readonly z: number;
      readonly yaw: number;
      readonly marks: readonly { readonly x: number; readonly z: number }[];
    };
  };
}

/**
 * A hash of everything the overlay shows. `animate` folds in a changing second so icons that
 * animate (blinking eyes) are redrawn a few times a second; with it false the hash is stable
 * for a still screen.
 */
export function overlayHash(c: OverlayContent, animate: number): number {
  const h = new Hasher();
  h.num(c.fade, 100).num(c.dim, 100).num(animate, 1);
  if (c.room) {
    h.str(c.room.view).num(c.room.static, 20).num(c.room.scare, 1);
    if (c.room.guide) h.num(c.room.guide.bearing, 60).num(c.room.guide.dist, 1);
    const m = c.room.map;
    if (m) {
      h.num(m.floor, 1).num(m.x, 4).num(m.z, 4).num(m.yaw, 20);
      for (const z of m.seen) h.num(z, 1);
      for (const k of m.marks) h.num(k.x, 2).num(k.z, 2);
    }
  }
  for (const p of c.panels ?? [])
    h.str(p.color)
      .str(p.border ?? "")
      .num(p.x, 10)
      .num(p.y, 10)
      .num(p.w, 10)
      .num(p.h, 10)
      .num(p.alpha ?? 1, 100)
      .num(p.radius ?? 0, 10)
      .num(p.borderWidth ?? 0, 10);
  for (const b of c.bars ?? [])
    h.str(b.color)
      .str(b.back ?? "")
      .num(b.x, 10)
      .num(b.y, 10)
      .num(b.w, 10)
      .num(b.h, 10)
      .num(b.value, 400);
  h.str(c.minimap ? "m" : "-");
  for (const t of c.texts) {
    if (t.space === "world") continue;
    h.str(t.text).num(t.x, 10).num(t.y, 10).num(t.size, 1).str(t.anchor);
    h.str(t.color ?? "").num(t.alpha ?? 1, 100);
  }
  for (const i of c.hud)
    h.str(i.look)
      .num(i.x, 10)
      .num(i.y, 10)
      .num(i.scale ?? 1, 100)
      .num(i.alpha ?? 1, 100);
  if (c.minimap) {
    for (const m of c.markers)
      h.num(m.road, 1)
        .num(m.s, 4)
        .num(m.lat, 4)
        .str(m.color)
        .str(m.player ? "p" : "");
  }
  return h.value;
}

/** Breaks text into lines no wider than `maxWidth` by the given measuring function. */
export function wrapLines(
  text: string,
  maxWidth: number,
  measure: (s: string) => number,
): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export interface MinimapRoad {
  readonly main: boolean;
  /** Overlay pixels, x then y, for every few samples. */
  readonly points: number[];
  readonly closed: boolean;
  readonly gap: boolean[];
}

export interface Minimap {
  readonly roads: MinimapRoad[];
  /** A racer's place on the overlay. */
  place(road: number, s: number, lat: number): [number, number] | null;
}

/** Fits the roads into the minimap box (north up, aspect kept) and returns the points. */
export function buildMinimap(roads: readonly RoadScene[], box = MINIMAP): Minimap {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const r of roads) {
    for (let i = 0; i < r.n; i++) {
      const x = r.pos[i * 3]!;
      const z = r.pos[i * 3 + 2]!;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  if (!Number.isFinite(minX)) return { roads: [], place: () => null };
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const inner = { w: box.w - box.pad * 2, h: box.h - box.pad * 2 };
  const k = Math.min(inner.w / spanX, inner.h / spanZ);
  const ox = box.x + box.pad + (inner.w - spanX * k) / 2;
  const oy = box.y + box.pad + (inner.h - spanZ * k) / 2;
  // north (+z) is up on the screen
  const px = (x: number): number => ox + (x - minX) * k;
  const py = (z: number): number => oy + (maxZ - z) * k;
  const out: MinimapRoad[] = roads.map((r, idx) => {
    const points: number[] = [];
    const gap: boolean[] = [];
    const step = Math.max(1, Math.floor(r.n / 240));
    for (let i = 0; i < r.n; i += step) {
      points.push(px(r.pos[i * 3]!), py(r.pos[i * 3 + 2]!));
      gap.push((r.flags[i]! & ROAD_FLAGS.gap) !== 0);
    }
    return { main: idx === 0, points, closed: r.closed, gap };
  });
  return {
    roads: out,
    /** `s` is metres along the road, as a marker has it. */
    place(road, s, lat) {
      const r = roads[road];
      if (!r) return null;
      let f = s / ROAD_STEP;
      f = r.closed ? ((f % r.n) + r.n) % r.n : Math.max(0, Math.min(r.n - 1, f));
      const i0 = Math.floor(f);
      const i1 = r.closed ? (i0 + 1) % r.n : Math.min(r.n - 1, i0 + 1);
      const t = f - i0;
      const x = r.pos[i0 * 3]! + (r.pos[i1 * 3]! - r.pos[i0 * 3]!) * t + r.side[i0 * 3]! * lat;
      const z =
        r.pos[i0 * 3 + 2]! +
        (r.pos[i1 * 3 + 2]! - r.pos[i0 * 3 + 2]!) * t +
        r.side[i0 * 3 + 2]! * lat;
      return [px(x), py(z)];
    },
  };
}
