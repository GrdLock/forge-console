/**
 * The game library. A game lives in the store of the mode that made it, as a list of recipe
 * versions with a head, so undo is unlimited. Recipes are checked with the kit's validator both
 * when saved and when loaded; a game whose recipe no longer validates is left out of every list.
 */
import type { Clock, KeyValueStore } from "@forge/platform";
import { type Recipe, validateRecipe } from "@forge/game-kit";
import { type Bundle, checkPackage } from "@forge/game-lib";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import { isGameId } from "./game-id.ts";
import type { Mode } from "./protocol.ts";

interface GameBase {
  readonly id: string;
  readonly title: string;
  readonly madeIn: Mode;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** Index of the current version. */
  readonly head: number;
  readonly versions: number;
  /** Ships with the device: read-only, an adult game, reaches kid mode only when approved. */
  readonly builtin: boolean;
}
/** A recipe game (game-kit) or a game package (game-lib). */
export type Game =
  | (GameBase & { readonly kind: "recipe"; readonly recipe: Recipe })
  | (GameBase & { readonly kind: "package"; readonly bundle: Bundle });

export const BUILTIN_PREFIX = "builtin-";
export const isBuiltinId = (id: string) => id.startsWith(BUILTIN_PREFIX);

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
/** A stored package version is `{ kind: "package", bundle }`; anything else is a recipe. */
const isPackageVersion = (v: unknown): v is { kind: "package"; bundle: unknown } =>
  isRecord(v) && v.kind === "package";
export { isGameId };

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30);

export interface Library {
  /** Every game in both stores that still validates, and the built-ins. Callers filter by mode. */
  all(): Promise<Game[]>;
  get(id: string): Promise<Game | undefined>;
  create(madeIn: Mode, title: string, recipe: Recipe): Promise<Game>;
  /** Stores a checked package. Only the host or the AI service's build may call this. */
  createPackage(madeIn: Mode, bundle: unknown): Promise<Game>;
  addVersion(id: string, recipe: Recipe): Promise<Game>;
  undo(id: string): Promise<Game>;
  remove(id: string): Promise<void>;
}

/**
 * Picture and model files a game brings with it. A kid-made game may not carry any until the art
 * check (session 15) can look at them: words or anything else could hide in a picture, where the
 * text filter can't see them (session 13d). Adult-made and built-in games may; kid mode plays
 * those only once an adult approves them.
 */
export function carriesPictures(bundle: Bundle): boolean {
  return Object.values(bundle.manifest.assets).some(
    (a) => a.kind === "image" || a.kind === "model",
  );
}

export function createLibrary(
  stores: Readonly<Record<Mode, KeyValueStore>>,
  clock: Clock,
  /** The games that ship with the device, as raw bundles; each is checked before it is listed. */
  builtinBundles: readonly unknown[] = [],
): Library {
  const modes: Mode[] = ["adult", "kid"];

  let builtins: Promise<Game[]> | undefined;
  const loadBuiltins = (): Promise<Game[]> =>
    (builtins ??= (async () => {
      const out: Game[] = [];
      for (const raw of builtinBundles) {
        const checked = await checkPackage(raw);
        if (!checked.ok) continue;
        const b = checked.bundle;
        out.push({
          kind: "package",
          id: BUILTIN_PREFIX + b.manifest.id,
          title: b.text[b.manifest.title] ?? b.manifest.id,
          madeIn: "adult",
          createdAt: 0,
          updatedAt: 0,
          head: 0,
          versions: 1,
          builtin: true,
          bundle: { ...b, manifest: { ...b.manifest, madeIn: "adult" } },
        });
      }
      return out;
    })());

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

  async function toGame(s: Stored): Promise<Game | undefined> {
    const base = {
      id: s.id,
      title: s.title,
      madeIn: s.madeIn,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      head: s.head,
      versions: s.versions.length,
      builtin: false,
    };
    const version = s.versions[s.head];
    if (isPackageVersion(version)) {
      // Checked on every load, and `madeIn` is the store's, never the bundle's.
      const checked = await checkPackage(version.bundle);
      if (!checked.ok) return undefined;
      if (s.madeIn === "kid" && carriesPictures(checked.bundle)) return undefined;
      const b = checked.bundle;
      return {
        ...base,
        kind: "package",
        bundle: { ...b, manifest: { ...b.manifest, madeIn: s.madeIn } },
      };
    }
    const checked = validateRecipe(version);
    if (!checked.ok) return undefined;
    return { ...base, kind: "recipe", recipe: checked.recipe };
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
    if (!g) throw new ShellError("invalid", "That game is not valid.");
    return g;
  }
  function notBuiltin(id: string): void {
    if (isBuiltinId(id)) throw new ShellError("forbidden", "A built-in game can't be changed.");
  }

  return {
    async all() {
      const out: Game[] = [];
      for (const m of modes) {
        for (const key of await stores[m].keys(PREFIX)) {
          const stored = parse(parseJson(await stores[m].get(key)));
          if (!stored || stored.madeIn !== m) continue;
          const game = await toGame(stored);
          if (game) out.push(game);
        }
      }
      out.sort((a, b) => b.updatedAt - a.updatedAt);
      return [...out, ...(await loadBuiltins())];
    },
    async get(id) {
      if (isBuiltinId(id)) return (await loadBuiltins()).find((g) => g.id === id);
      const found = await find(id);
      return found ? toGame(found.stored) : undefined;
    },
    async createPackage(madeIn, bundle) {
      const checked = await checkPackage(bundle);
      if (!checked.ok) throw new ShellError("invalid", "That game package is not valid.");
      if (madeIn === "kid" && carriesPictures(checked.bundle))
        throw new ShellError("invalid", "Pictures in a kid-made game need the art check.");
      const title = checked.bundle.text[checked.bundle.manifest.title] ?? "Game";
      const id = `${slug(title) || "game"}-${crypto.randomUUID().slice(0, 8)}`;
      const now = clock.now();
      const stored: Stored = {
        id,
        title: title.slice(0, 60),
        madeIn,
        createdAt: now,
        updatedAt: now,
        head: 0,
        versions: [{ kind: "package", bundle: checked.bundle }],
      };
      await write(stores[madeIn], stored);
      return must(await toGame(stored));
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
      return must(await toGame(stored));
    },
    async addVersion(id, recipe) {
      notBuiltin(id);
      const checked = validateRecipe(recipe);
      if (!checked.ok) throw new ShellError("invalid", "That recipe is not valid.");
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      const { stored, store } = found;
      if (isPackageVersion(stored.versions[stored.head]))
        throw new ShellError("forbidden", "A game package can't be refined with a recipe.");
      const next: Stored = {
        ...stored,
        versions: [...stored.versions.slice(0, stored.head + 1), checked.recipe],
        updatedAt: clock.now(),
        head: stored.head + 1,
      };
      await write(store, next);
      return must(await toGame(next));
    },
    async undo(id) {
      notBuiltin(id);
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      const { stored, store } = found;
      if (stored.head === 0) throw new ShellError("invalid", "Nothing to undo.");
      const next: Stored = { ...stored, head: stored.head - 1, updatedAt: clock.now() };
      await write(store, next);
      return must(await toGame(next));
    },
    async remove(id) {
      notBuiltin(id);
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      await found.store.delete(PREFIX + id);
    },
  };
}
