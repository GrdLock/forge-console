/**
 * The player's own drawings (session 15, M8): kept in the store of the mode they were drawn in,
 * so an adult's and a kid's never mix. What an AI said of a drawing is kept with it and goes when
 * it is drawn on again.
 */
import type { KeyValueStore } from "@forge/platform";
import { type Drawing, checkDrawing } from "@forge/game-lib";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import type { Mode } from "./protocol.ts";

export const MAX_DRAWINGS = 24;
const PREFIX = "drawing/";
const ID = /^d[a-z0-9]{6,30}$/;

export interface StoredDrawing {
  readonly id: string;
  readonly at: number;
  readonly drawing: Drawing;
  /** Set once it was looked at. */
  readonly seen?: {
    readonly ok: boolean;
    readonly message?: string;
    readonly what?: string;
    readonly joints?: unknown;
  };
}

export interface Drawings {
  list(mode: Mode): Promise<StoredDrawing[]>;
  get(mode: Mode, id: unknown): Promise<StoredDrawing>;
  save(mode: Mode, drawing: unknown, id?: unknown): Promise<StoredDrawing>;
  saw(mode: Mode, id: string, seen: NonNullable<StoredDrawing["seen"]>): Promise<StoredDrawing>;
  remove(mode: Mode, id: unknown): Promise<void>;
}

export function createDrawings(
  stores: Readonly<Record<Mode, KeyValueStore>>,
  now: () => number,
): Drawings {
  const read = async (mode: Mode, id: string): Promise<StoredDrawing | undefined> => {
    const raw = parseJson(await stores[mode].get(PREFIX + id));
    if (!isRecord(raw) || raw.id !== id || typeof raw.at !== "number") return undefined;
    const drawing = checkDrawing(raw.drawing);
    if (!drawing) return undefined;
    const s = isRecord(raw.seen) && typeof raw.seen.ok === "boolean" ? raw.seen : undefined;
    return {
      id,
      at: raw.at,
      drawing,
      ...(s ? { seen: s as unknown as NonNullable<StoredDrawing["seen"]> } : {}),
    };
  };
  const list = async (mode: Mode): Promise<StoredDrawing[]> => {
    const out: StoredDrawing[] = [];
    for (const key of await stores[mode].keys(PREFIX)) {
      const d = await read(mode, key.slice(PREFIX.length));
      if (d) out.push(d);
    }
    return out.sort((a, b) => b.at - a.at);
  };
  const get = async (mode: Mode, id: unknown): Promise<StoredDrawing> => {
    const d = typeof id === "string" && ID.test(id) ? await read(mode, id) : undefined;
    if (!d) throw new ShellError("not-found", "No such drawing.");
    return d;
  };
  const write = async (mode: Mode, d: StoredDrawing): Promise<StoredDrawing> => {
    await stores[mode].set(PREFIX + d.id, JSON.stringify(d));
    return d;
  };
  return {
    list,
    get,
    async save(mode, raw, id) {
      const drawing = checkDrawing(raw);
      if (!drawing)
        throw new ShellError("invalid", "There isn't enough on it yet. Draw some more!");
      if (id !== undefined)
        return write(mode, { id: (await get(mode, id)).id, at: now(), drawing });
      if ((await stores[mode].keys(PREFIX)).length >= MAX_DRAWINGS)
        throw new ShellError("invalid", "Your drawing book is full. Take one out first.");
      const made = `d${now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      return write(mode, { id: made, at: now(), drawing });
    },
    saw: async (mode, id, seen) => write(mode, { ...(await get(mode, id)), seen }),
    async remove(mode, id) {
      await stores[mode].delete(PREFIX + (await get(mode, id)).id);
    },
  };
}
