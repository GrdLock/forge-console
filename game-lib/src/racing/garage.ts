/** The garage: what the player owns and has fitted, what a kart's stats come to, and the save. */
import { clamp } from "../core/math.ts";
import type { KartPart, Racer, Tuning } from "./data.ts";
import type { Stats } from "./vehicle.ts";

export const ID = /^[a-z0-9][a-z0-9._:-]{0,39}$/;
export const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

export interface RacingSave {
  v: 1;
  /** Best time trial total, in hundredths of a second, by track id. */
  best: Record<string, number>;
  /** Best cup place by `cup.class` (1 gold … 4 finished). */
  medal: Record<string, number>;
  own: string[];
  acorns: number;
  racer: string;
  body: string;
  wheels: string;
  paint: string;
  flag: string;
  /** Helpers. */
  auto: boolean;
  steer: boolean;
  /** Cups with the items turned off. */
  noItems: string[];
  seen: string[];
  end: boolean;
  /** Last picked class and cup, for the menu. */
  cls: number;
  cup: string;
}

const num = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === "number" && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d;
const ids = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter(isId).slice(0, max) : [];

export function cleanSave(
  raw: unknown,
  defaults: Pick<RacingSave, "racer" | "body" | "wheels" | "paint" | "flag" | "cup">,
): RacingSave {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const rec = (v: unknown, lo: number, hi: number, max: number): Record<string, number> => {
    const out: Record<string, number> = {};
    if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, max))
        if (isId(k) && typeof x === "number" && Number.isFinite(x))
          out[k] = clamp(Math.round(x), lo, hi);
    return out;
  };
  return {
    v: 1,
    best: rec(o.best, 1, 99999, 24),
    medal: rec(o.medal, 1, 4, 24),
    own: ids(o.own, 40),
    acorns: num(o.acorns, 0, 99999, 0),
    racer: isId(o.racer) ? o.racer : defaults.racer,
    body: isId(o.body) ? o.body : defaults.body,
    wheels: isId(o.wheels) ? o.wheels : defaults.wheels,
    paint: isId(o.paint) ? o.paint : defaults.paint,
    flag: isId(o.flag) ? o.flag : defaults.flag,
    auto: o.auto === undefined ? true : o.auto === true,
    steer: o.steer === true,
    noItems: ids(o.noItems, 8),
    seen: ids(o.seen, 12),
    end: o.end === true,
    cls: num(o.cls, 0, 3, 0),
    cup: isId(o.cup) ? o.cup : defaults.cup,
  };
}

/** A kart's stats: 3 in each, plus the racer's weight and what the fitted parts add. */
export function statsFor(racer: Racer, parts: readonly (KartPart | undefined)[]): Stats {
  const s = { speed: 3, accel: 3, handling: 3, drift: 3, offroad: 3 };
  let weight = racer.weight;
  for (const p of parts) {
    if (!p) continue;
    for (const [k, v] of Object.entries(p.bonus) as [keyof typeof s, number][]) s[k] = s[k] + v;
    weight += p.weight;
  }
  const c = (v: number): number => clamp(v, 1, 5);
  return {
    speed: c(s.speed),
    accel: c(s.accel),
    handling: c(s.handling),
    drift: c(s.drift),
    offroad: c(s.offroad),
    weight: c(weight),
  };
}

/** Owned: free, bought, or won as the prize of a cup finished first. */
export const isOwned = (part: KartPart, id: string, save: RacingSave): boolean =>
  part.owned === true ||
  (part.price === 0 && part.reward === undefined) ||
  save.own.includes(id) ||
  (part.reward !== undefined &&
    Object.entries(save.medal).some(([k, v]) => k.startsWith(`${part.reward}.`) && v === 1));

export const tuningOf = (t: Tuning | undefined): Tuning => t ?? {};
