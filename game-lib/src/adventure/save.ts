/** The adventure's save: Progress as numbers, booleans and short ids, at most 4 KB. */
import { type Progress, newProgress } from "./logic.ts";

export interface AdventureSave {
  v: 1;
  items: string[];
  keys: Record<string, number>;
  flags: string[];
  ctr: Record<string, number>;
  berries: number;
  petals: number;
  corners: number;
  /** Opened parts by area: bit words of 30 bits. */
  op: Record<string, number[]>;
  boss: string[];
  vis: string[];
  q: Record<string, number>;
  /** Rooms seen by area: bit words of 30 bits. */
  seen: Record<string, number[]>;
  area: string;
  entry: string;
  hp: number;
  helper: boolean;
  col: string;
  hat: string;
  own: string[];
  end: boolean;
  dz: Record<string, number>;
  /** Hints on and the number of times the area has been left. */
  secs: number;
}

const ID = /^[a-z0-9][a-z0-9._:-]{0,39}$/;
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const isInt = (v: unknown, hi = 1e6): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v < hi;

const WORD = 30;
export function toWords(set: ReadonlySet<number> | undefined): number[] {
  const out: number[] = [];
  for (const i of set ?? []) {
    const w = Math.floor(i / WORD);
    while (out.length <= w) out.push(0);
    out[w]! |= 1 << (i % WORD);
  }
  return out;
}
export function fromWords(words: readonly number[] | undefined): Set<number> {
  const out = new Set<number>();
  (words ?? []).forEach((word, w) => {
    for (let b = 0; b < WORD; b++) if (word & (1 << b)) out.add(w * WORD + b);
  });
  return out;
}

const idList = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.filter(isId).slice(0, max) : [];
function numMap(v: unknown, max: number, hi = 1e5): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof v === "object" && v !== null)
    for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, max))
      if (isId(k) && isInt(n, hi)) out[k] = n;
  return out;
}
function wordMap(v: unknown, max: number): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (typeof v === "object" && v !== null)
    for (const [k, w] of Object.entries(v as Record<string, unknown>).slice(0, max))
      if (isId(k) && Array.isArray(w))
        out[k] = w.filter((n): n is number => isInt(n, 1 << 30)).slice(0, 8);
  return out;
}

export function cleanSave(raw: unknown, startArea: string, startEntry: string): AdventureSave {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    v: 1,
    items: idList(o.items, 40),
    keys: numMap(o.keys, 30, 20),
    flags: idList(o.flags, 120),
    ctr: numMap(o.ctr, 30),
    berries: isInt(o.berries, 100000) ? o.berries : 0,
    petals: isInt(o.petals, 100) ? o.petals : 0,
    corners: isInt(o.corners, 100) ? o.corners : 0,
    op: wordMap(o.op, 30),
    boss: idList(o.boss, 30),
    vis: idList(o.vis, 30),
    q: numMap(o.q, 30, 3),
    seen: wordMap(o.seen, 30),
    area: isId(o.area) ? o.area : startArea,
    entry:
      typeof o.entry === "string" && /^(@\d{1,3},\d{1,3}|[a-z0-9._-]{1,40})$/.test(o.entry)
        ? o.entry
        : startEntry,
    hp: isInt(o.hp, 100) ? o.hp : 0,
    helper: o.helper === true,
    col: isId(o.col) ? o.col : "",
    hat: isId(o.hat) ? o.hat : "",
    own: idList(o.own, 40),
    end: o.end === true,
    dz: numMap(o.dz, 30, 1000),
    secs: isInt(o.secs, 1e7) ? o.secs : 0,
  };
}

export function progressFromSave(s: AdventureSave): Progress {
  const p = newProgress();
  p.items = new Set(s.items);
  p.keys = { ...s.keys };
  p.flags = new Set(s.flags);
  p.counters = { ...s.ctr };
  p.berries = s.berries;
  p.petals = s.petals;
  p.corners = s.corners;
  for (const [k, w] of Object.entries(s.op)) p.opened[k] = fromWords(w);
  p.bosses = new Set(s.boss);
  p.visited = new Set(s.vis);
  for (const [k, v] of Object.entries(s.q)) if (v === 1 || v === 2) p.quests[k] = v;
  for (const [k, w] of Object.entries(s.seen)) p.seen[k] = fromWords(w);
  return p;
}

export function saveFromProgress(s: AdventureSave, p: Progress): void {
  s.items = [...p.items].slice(0, 40);
  s.keys = { ...p.keys };
  s.flags = [...p.flags].slice(0, 120);
  s.ctr = { ...p.counters };
  s.berries = p.berries;
  s.petals = p.petals;
  s.corners = p.corners;
  s.op = Object.fromEntries(Object.entries(p.opened).map(([k, v]) => [k, toWords(v)]));
  s.boss = [...p.bosses];
  s.vis = [...p.visited];
  s.q = { ...p.quests };
  s.seen = Object.fromEntries(Object.entries(p.seen).map(([k, v]) => [k, toWords(v)]));
}
