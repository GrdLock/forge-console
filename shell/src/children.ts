/**
 * Children (session 18): the guard's records for each child's profile, and the migration of the
 * single pre-18 kid into the first child. Everything is stored in the guard's policy store, which
 * only the guard (root, in the OS image) can write. Damaged data is the built-in guest profile:
 * Strict levels, nothing approved.
 */
import type { KeyValueStore } from "@forge/platform";
import {
  type Levels,
  type PresetId,
  STRICT,
  checkLevels,
  isPresetId,
  sanitizeLevels,
} from "./content.ts";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import {
  CHILD_COLOURS,
  type ChildColour,
  type ChildInput,
  MAX_CHILDREN,
  MAX_CHILD_NAME,
} from "./protocol.ts";

export const MAX_DAILY_MINUTES = 24 * 60;
const KEY = "children";

export interface ChildRecord {
  readonly id: string;
  readonly name: string;
  readonly colour: ChildColour;
  readonly preset: PresetId | "custom";
  readonly levels: Levels;
  readonly dailyMinutes: number;
}

/** The profile when nothing can be trusted: strict, nothing approved. */
export const GUEST: ChildRecord = {
  id: "guest",
  name: "Guest",
  colour: "orange",
  preset: "strict",
  levels: STRICT,
  dailyMinutes: 60,
};

const ID = /^[a-z0-9]{3,16}$/;
export const isChildId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

/** A key-value view whose keys all start with a prefix (which may change from call to call). */
export function scoped(store: KeyValueStore, prefix: string | (() => string)): KeyValueStore {
  const p = () => (typeof prefix === "string" ? prefix : prefix());
  return {
    get: (k) => store.get(p() + k),
    set: (k, v) => store.set(p() + k, v),
    delete: (k) => store.delete(p() + k),
    async keys(sub = "") {
      const pre = p();
      return (await store.keys(pre + sub)).map((k) => k.slice(pre.length));
    },
    ...(store.tag ? { tag: (k: string) => store.tag!(p() + k) } : {}),
  };
}

/** One child's own records in the guard's store (approved lists, history). */
export const childScope = (store: KeyValueStore, id: string): KeyValueStore =>
  scoped(store, `child/${id}/`);

function record(raw: unknown): ChildRecord | null {
  if (!isRecord(raw)) return null;
  const { id, name, colour, preset, levels, dailyMinutes } = raw;
  if (!isChildId(id) || typeof name !== "string" || !name.trim() || name.length > MAX_CHILD_NAME)
    return null;
  if (!CHILD_COLOURS.includes(colour as ChildColour)) return null;
  if (
    typeof dailyMinutes !== "number" ||
    !Number.isInteger(dailyMinutes) ||
    dailyMinutes < 0 ||
    dailyMinutes > MAX_DAILY_MINUTES
  )
    return null;
  return {
    id,
    name,
    colour: colour as ChildColour,
    preset: preset === "custom" || isPresetId(preset) ? (preset as PresetId | "custom") : "custom",
    // never above the hard limits, whatever is stored
    levels: sanitizeLevels(levels),
    dailyMinutes,
  };
}

export interface Loaded {
  readonly list: readonly ChildRecord[];
  /** The record exists but can't be read. The guest profile is in force. */
  readonly damaged: boolean;
  readonly missing: boolean;
}

export async function loadChildren(store: KeyValueStore): Promise<Loaded> {
  const raw = parseJson(await store.get(KEY));
  if (raw === undefined) return { list: [], damaged: false, missing: true };
  if (!isRecord(raw) || raw.v !== 1 || !Array.isArray(raw.children))
    return { list: [], damaged: true, missing: false };
  const list = raw.children.map(record);
  if (list.some((c) => c === null) || list.length > MAX_CHILDREN)
    return { list: [], damaged: true, missing: false };
  return { list: list as ChildRecord[], damaged: false, missing: false };
}

const write = (store: KeyValueStore, list: readonly ChildRecord[]) =>
  store.set(KEY, JSON.stringify({ v: 1, children: list }));

/** A child as an adult may save it: anything wrong, or above the hard limits, is refused. */
export function checkInput(raw: unknown): Omit<ChildRecord, "id"> & { id?: string } {
  if (!isRecord(raw)) throw new ShellError("invalid", "That isn't a child.");
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name || name.length > MAX_CHILD_NAME)
    throw new ShellError("invalid", `A name is 1 to ${MAX_CHILD_NAME} letters.`);
  if (!CHILD_COLOURS.includes(raw.colour as ChildColour))
    throw new ShellError("invalid", "Pick one of the colours.");
  const levels = checkLevels(raw.levels);
  if (!levels)
    throw new ShellError(
      "invalid",
      "Those levels go past what kid mode can ever allow, or aren't levels.",
    );
  const m = raw.dailyMinutes;
  if (typeof m !== "number" || !Number.isInteger(m) || m < 0 || m > MAX_DAILY_MINUTES)
    throw new ShellError("invalid", "Daily minutes must be a whole number from 0 to 1440.");
  if (raw.id !== undefined && !isChildId(raw.id)) throw new ShellError("invalid", "Not a child.");
  return {
    ...(raw.id === undefined ? {} : { id: raw.id }),
    name,
    colour: raw.colour as ChildColour,
    preset: raw.preset === "custom" || isPresetId(raw.preset) ? raw.preset : "custom",
    levels,
    dailyMinutes: m,
  };
}

export async function saveChild(store: KeyValueStore, input: ChildInput): Promise<ChildRecord[]> {
  const c = checkInput(input);
  const { list, damaged } = await loadChildren(store);
  // A damaged record is replaced by the first child saved: the old children's own data stays
  // under their ids but is no longer reachable.
  const now = damaged ? [] : [...list];
  if (c.id === undefined) {
    if (now.length >= MAX_CHILDREN)
      throw new ShellError("invalid", `There can be at most ${MAX_CHILDREN} children.`);
    now.push({ ...c, id: `c${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}` });
  } else {
    const i = now.findIndex((x) => x.id === c.id);
    if (i < 0) throw new ShellError("not-found", "No such child.");
    now[i] = { ...c, id: c.id };
  }
  await write(store, now);
  return now;
}

export async function removeChild(store: KeyValueStore, id: string): Promise<ChildRecord[]> {
  const { list } = await loadChildren(store);
  if (list.length <= 1) throw new ShellError("invalid", "Keep at least one child.");
  if (!list.some((c) => c.id === id)) throw new ShellError("not-found", "No such child.");
  const next = list.filter((c) => c.id !== id);
  await write(store, next);
  for (const k of await store.keys(`child/${id}/`)) await store.delete(k);
  await store.delete(`childpin/${id}`);
  return next;
}

export interface LegacyKid {
  readonly dailyMinutes: number;
}

/**
 * The first start with no children: the one kid becomes child 1 on Strict. The approved lists,
 * the history and the usage are copied in (the old keys stay where they are, unread, as the
 * backup). Safe to run again: it only runs while there is no `children` record, and it writes
 * that last.
 */
export async function migrateFirstChild(
  policy: KeyValueStore,
  usage: KeyValueStore,
  legacy: LegacyKid,
): Promise<ChildRecord> {
  const first: ChildRecord = {
    id: `c${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
    name: "Player 1",
    colour: "orange",
    preset: "strict",
    levels: STRICT,
    dailyMinutes: legacy.dailyMinutes,
  };
  const mine = childScope(policy, first.id);
  for (const kind of ["games", "roms", "apps"]) {
    const v = await policy.get(`approved/${kind}`);
    if (v !== undefined) await mine.set(`approved/${kind}`, v);
  }
  const history = await policy.get("history");
  if (history !== undefined) await mine.set("history", history);
  const used = await usage.get("usage");
  if (used !== undefined) await usage.set(`usage/${first.id}`, used);
  // The marker for the kid store's own move: which child owns what was there before.
  await policy.set("children.first", first.id);
  await write(policy, [first]);
  return first;
}
