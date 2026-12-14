/**
 * The shooter's save (package rule: at most 4 KB): the story's progress, each stage's best,
 * unlocks, the high-score table, helper mode and the craft's colours. Only numbers, booleans
 * and short ids; the high-score table holds callsigns as indices into the world's list, never
 * text. A damaged save, one over the limit or one of another version is a fresh start.
 */
import type { Rank, Weapon } from "./data.ts";
import { HIGH_ROWS, type HighScore } from "./score.ts";

// 2 (session 13d): Sparkwing remade as Sparkwing Squadron, so an old save is a fresh start
export const SAVE_VERSION = 2;

export interface StageBest {
  /** Best score on the stage. */
  s: number;
  /** Best rank ("" if never cleared). */
  r: Rank | "";
  /** The golden feather was found. */
  f: boolean;
}

export interface ShooterSave {
  v: typeof SAVE_VERSION;
  /** The story run in progress, or null. */
  run: {
    /** Index in the story's stages. */
    stage: number;
    /** Checkpoint row (or -1: the stage's start). */
    cp: number;
    score: number;
    lives: number;
    power: number;
    weapon: Weapon;
    bombs: number;
    /** Continues used so far. */
    cont: number;
  } | null;
  best: Record<string, StageBest>;
  /** Stages cleared (open in stage select). */
  open: string[];
  bonusOpen: boolean;
  bonusDone: boolean;
  high: HighScore[];
  helper: boolean;
  /** The colour flown and the colours owned (hangar ids). */
  col: string;
  own: string[];
  ending: boolean;
  /** The helper was offered once (after the third continue in a stage). */
  offered: boolean;
}

export function freshSave(startColour: string): ShooterSave {
  return {
    v: SAVE_VERSION,
    run: null,
    best: {},
    open: [],
    bonusOpen: false,
    bonusDone: false,
    high: [],
    helper: false,
    col: startColour,
    own: [startColour],
    ending: false,
    offered: false,
  };
}

const ID = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const RANK = new Set(["", "s", "a", "b", "c"]);
const WEAPON = new Set(["spread", "lance", "bees"]);

/** Bytes of a save as stored. */
export function saveBytes(s: unknown): number {
  let n = 0;
  for (const ch of JSON.stringify(s)) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * A save from whatever was stored: valid as a whole or a fresh start. `callsigns` and `colours`
 * bound the table's indices, so a hostile save can't hold or show anything but a known name.
 */
export function cleanSave(
  raw: unknown,
  opts: {
    startColour: string;
    stages: number;
    callsigns: number;
    colours: number;
    maxBytes: number;
  },
): ShooterSave {
  const fresh = freshSave(opts.startColour);
  try {
    if (!isRecord(raw) || raw.v !== SAVE_VERSION) return fresh;
    if (saveBytes(raw) > opts.maxBytes) return fresh;
    const r = raw;
    let run: ShooterSave["run"] = null;
    if (r.run !== null) {
      const u = r.run;
      if (
        !isRecord(u) ||
        !isInt(u.stage, 0, opts.stages - 1) ||
        !isInt(u.cp, -1, 400) ||
        !isInt(u.score, 0, 99999999) ||
        !isInt(u.lives, 1, 9) ||
        !isInt(u.power, 1, 4) ||
        !WEAPON.has(u.weapon as string) ||
        !isInt(u.bombs, 0, 9) ||
        !isInt(u.cont, 0, 9999)
      )
        return fresh;
      run = {
        stage: u.stage,
        cp: u.cp,
        score: u.score,
        lives: u.lives,
        power: u.power,
        weapon: u.weapon as Weapon,
        bombs: u.bombs,
        cont: u.cont,
      };
    }
    if (!isRecord(r.best)) return fresh;
    const best: Record<string, StageBest> = {};
    for (const [k, b] of Object.entries(r.best)) {
      if (
        !isId(k) ||
        !isRecord(b) ||
        !isInt(b.s, 0, 99999999) ||
        !RANK.has(b.r as string) ||
        typeof b.f !== "boolean"
      )
        return fresh;
      best[k] = { s: b.s, r: b.r as Rank | "", f: b.f };
    }
    if (!Array.isArray(r.open) || !r.open.every(isId) || r.open.length > 16) return fresh;
    if (!Array.isArray(r.high) || r.high.length > HIGH_ROWS) return fresh;
    const high: HighScore[] = [];
    for (const h of r.high) {
      if (
        !isRecord(h) ||
        !isInt(h.score, 0, 99999999) ||
        !isInt(h.callsign, 0, opts.callsigns - 1) ||
        !isInt(h.stage, 0, opts.stages) ||
        !isInt(h.colour, 0, opts.colours - 1)
      )
        return fresh;
      high.push({ score: h.score, callsign: h.callsign, stage: h.stage, colour: h.colour });
    }
    for (let i = 1; i < high.length; i++) if (high[i]!.score > high[i - 1]!.score) return fresh;
    if (!isId(r.col) || !Array.isArray(r.own) || !r.own.every(isId) || r.own.length > 16)
      return fresh;
    for (const k of ["bonusOpen", "bonusDone", "helper", "ending", "offered"] as const)
      if (typeof r[k] !== "boolean") return fresh;
    return {
      v: SAVE_VERSION,
      run,
      best,
      open: [...(r.open as string[])],
      bonusOpen: r.bonusOpen as boolean,
      bonusDone: r.bonusDone as boolean,
      high,
      helper: r.helper as boolean,
      col: r.col,
      own: [...(r.own as string[])],
      ending: r.ending as boolean,
      offered: r.offered as boolean,
    };
  } catch {
    return fresh;
  }
}
