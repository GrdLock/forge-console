/**
 * The game library. A game lives in the store of the mode that made it, as a list of recipe
 * versions with a head, so undo is unlimited. Recipes are checked with the kit's validator both
 * when saved and when loaded; a game whose recipe no longer validates is left out of every list.
 */
import type { Clock, KeyValueStore } from "@forge/platform";
import { type Recipe, validateRecipe } from "@forge/game-kit";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import type { Mode } from "./protocol.ts";

export interface Game {
  readonly id: string;
  readonly title: string;
  readonly madeIn: Mode;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** Index of the current version. */
  readonly head: number;
  readonly versions: number;
  readonly recipe: Recipe;
}

interface Stored {
  id: string;
  title: string;
  madeIn: Mode;
  createdAt: number;
  updatedAt: number;
  head: number;
  versions: unknown[];
}

const PREFIX = "games/";
export const isGameId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-z0-9][a-z0-9-]{0,47}$/.test(id);

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);

export interface Library {
  /** Every game in both stores that still validates. Callers filter by mode. */
  all(): Promise<Game[]>;
  get(id: string): Promise<Game | undefined>;
  create(madeIn: Mode, title: string, recipe: Recipe): Promise<Game>;
  addVersion(id: string, recipe: Recipe): Promise<Game>;
  undo(id: string): Promise<Game>;
  remove(id: string): Promise<void>;
}

export function createLibrary(
  stores: Readonly<Record<Mode, KeyValueStore>>,
  clock: Clock,
): Library {
  const modes: Mode[] = ["adult", "kid"];

  function parse(raw: unknown): Stored | undefined {
    if (!isRecord(raw)) return undefined;
    const { id, title, madeIn, createdAt, updatedAt, head, versions } = raw;
    if (!isGameId(id) || typeof title !== "string") return undefined;
    if (madeIn !== "adult" && madeIn !== "kid") return undefined;
    if (typeof createdAt !== "number" || typeof updatedAt !== "number") return undefined;
    if (!Array.isArray(versions) || typeof head !== "number") return undefined;
    if (!Number.isInteger(head) || head < 0 || head >= versions.length) return undefined;
    return { id, title, madeIn, createdAt, updatedAt, head, versions };
  }

  function toGame(s: Stored): Game | undefined {
    const checked = validateRecipe(s.versions[s.head]);
    if (!checked.ok) return undefined;
    return {
      id: s.id,
      title: s.title,
      madeIn: s.madeIn,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      head: s.head,
      versions: s.versions.length,
      recipe: checked.recipe,
    };
  }

  async function find(id: string): Promise<{ stored: Stored; store: KeyValueStore } | undefined> {
    if (!isGameId(id)) return undefined;
    for (const m of modes) {
      const stored = parse(parseJson(await stores[m].get(PREFIX + id)));
      // A game is only trusted in the store of the mode that made it.
      if (stored && stored.madeIn === m) return { stored, store: stores[m] };
    }
    return undefined;
  }

  const write = (store: KeyValueStore, s: Stored) => store.set(PREFIX + s.id, JSON.stringify(s));

  function must(g: Game | undefined): Game {
    if (!g) throw new ShellError("invalid", "That game's recipe is not valid.");
    return g;
  }

  return {
    async all() {
      const out: Game[] = [];
      for (const m of modes) {
        for (const key of await stores[m].keys(PREFIX)) {
          const stored = parse(parseJson(await stores[m].get(key)));
          if (!stored || stored.madeIn !== m) continue;
          const game = toGame(stored);
          if (game) out.push(game);
        }
      }
      return out.sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async get(id) {
      const found = await find(id);
      return found ? toGame(found.stored) : undefined;
    },
    async create(madeIn, title, recipe) {
      const checked = validateRecipe(recipe);
      if (!checked.ok) throw new ShellError("invalid", "That recipe is not valid.");
      const id = `${slug(title) || "game"}-${crypto.randomUUID().slice(0, 8)}`;
      const now = clock.now();
      const stored: Stored = {
        id,
        title: title.slice(0, 60),
        madeIn,
        createdAt: now,
        updatedAt: now,
        head: 0,
        versions: [checked.recipe],
      };
      await write(stores[madeIn], stored);
      return must(toGame(stored));
    },
    async addVersion(id, recipe) {
      const checked = validateRecipe(recipe);
      if (!checked.ok) throw new ShellError("invalid", "That recipe is not valid.");
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      const { stored, store } = found;
      const next: Stored = {
        ...stored,
        versions: [...stored.versions.slice(0, stored.head + 1), checked.recipe],
        updatedAt: clock.now(),
        head: stored.head + 1,
      };
      await write(store, next);
      return must(toGame(next));
    },
    async undo(id) {
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      const { stored, store } = found;
      if (stored.head === 0) throw new ShellError("invalid", "Nothing to undo.");
      const next: Stored = { ...stored, head: stored.head - 1, updatedAt: clock.now() };
      await write(store, next);
      return must(toGame(next));
    },
    async remove(id) {
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      await found.store.delete(PREFIX + id);
    },
  };
}
