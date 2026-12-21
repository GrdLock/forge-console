/**
 * The game library. A game lives in the store of the mode that made it, as a list of recipe
 * versions with a head, so undo is unlimited. Recipes are checked with the kit's validator both
 * when saved and when loaded; a game whose recipe no longer validates is left out of every list.
 */
import type { Clock, KeyValueStore } from "@forge/platform";
import { type Recipe, validateRecipe } from "@forge/game-kit";
import { type Bundle, checkPackage } from "@forge/game-lib";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import { type Levels, STRICT, declaresAll, declaredOf, effective } from "./content.ts";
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
/** What a list shows of a game: kept beside it, so listing never opens a game. */
export type GameInfo = GameBase & {
  readonly kind: "recipe" | "package";
  /** The levels a child meets in it (its gentle setting when it has one); see content.ts. */
  readonly levels: Levels;
  /** Declares every content level. False for a game made before content ratings. */
  readonly rated: boolean;
  /** For covers and the 2D/3D tag: what the game is, from its manifest (a recipe is a 3D game). */
  readonly dimension: "2d" | "3d";
  readonly family: string;
};
/** A recipe game (game-kit) or a game package (game-lib). */
export type Game =
  | (GameInfo & { readonly kind: "recipe"; readonly recipe: Recipe })
  | (GameInfo & { readonly kind: "package"; readonly bundle: Bundle });

/**
 * What a bundle declares, read as a child meets it. A game made in kid mode before levels
 * existed was made under the strict rules, so what it never declared reads as Strict's.
 */
export const levelsOfBundle = (bundle: Bundle, madeIn: Mode) =>
  effective(bundle.manifest.content, { legacyKid: madeIn === "kid" });
export const ratedBundle = (bundle: Bundle) => declaresAll(bundle.manifest.content);
const looksOf = (b: Bundle) => ({
  dimension: b.manifest.dimension === "3d" ? ("3d" as const) : ("2d" as const),
  family: String(b.manifest.family ?? "custom"),
});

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
const INFO = "gameinfo/";
const MAX_PACKAGE_VERSIONS = 5;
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
  /**
   * Every game in both stores, and the built-ins, as a list shows them. Callers filter by mode. A
   * game is checked in full when it is stored and each time it is played (`get`); here only when
   * it isn't the one its list entry was written for.
   */
  all(): Promise<GameInfo[]>;
  /** One game, checked in full. */
  get(id: string): Promise<Game | undefined>;
  create(madeIn: Mode, title: string, recipe: Recipe): Promise<Game>;
  /** Stores a checked package. Only the host or the AI service's build may call this. */
  createPackage(madeIn: Mode, bundle: unknown): Promise<Game>;
  addVersion(id: string, recipe: Recipe): Promise<Game>;
  /** A package's next version, checked as a new game is. The oldest go, for they are big. */
  addPackageVersion(id: string, bundle: unknown): Promise<Game>;
  undo(id: string): Promise<Game>;
  remove(id: string): Promise<void>;
}

/**
 * The hashes of the picture and model files a game brings with it. Words or anything else could
 * hide in one, where the text filter can't see them, so a kid-made game may carry only files the
 * guard says were checked (session 15, `guard/art.ts`). Adult-made and built-in games may carry
 * any; kid mode plays those only once an adult approves them.
 */
export const pictureFiles = (bundle: Bundle): string[] =>
  Object.values(bundle.manifest.assets)
    .filter((a) => a.kind === "image" || a.kind === "model")
    .map((a) => a.sha256);

/** Whether files may be in a kid-made game: the guard's answer, and any doubt is no. */
export type ArtCovers = (assets: readonly string[]) => Promise<boolean>;

/** Whether a game made in kid mode may be as it is: no files of its own, or only checked ones. */
export async function kidMayCarry(bundle: Bundle, covers: ArtCovers): Promise<boolean> {
  const files = pictureFiles(bundle);
  if (files.length === 0) return true;
  return covers(files).catch(() => false);
}

export function createLibrary(
  stores: Readonly<Record<Mode, KeyValueStore>>,
  clock: Clock,
  /** The games that ship with the device, as raw bundles; each is checked before it is listed. */
  builtinBundles: readonly unknown[] = [],
  /** Asks the guard about a kid-made game's files; left out, no such game may carry any. */
  covers: ArtCovers = () => Promise.resolve(false),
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
          title: b.text[b.manifest.title] ?? (b.manifest.title || b.manifest.id),
          madeIn: "adult",
          createdAt: 0,
          updatedAt: 0,
          head: 0,
          versions: 1,
          builtin: true,
          levels: levelsOfBundle(b, "adult"),
          rated: ratedBundle(b),
          ...looksOf(b),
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
      if (s.madeIn === "kid" && !(await kidMayCarry(checked.bundle, covers))) return undefined;
      const b = checked.bundle;
      return {
        ...base,
        kind: "package",
        levels: levelsOfBundle(b, s.madeIn),
        rated: ratedBundle(b),
        ...looksOf(b),
        bundle: { ...b, manifest: { ...b.manifest, madeIn: s.madeIn } },
      };
    }
    const checked = validateRecipe(version);
    if (!checked.ok) return undefined;
    // A recipe has no declaration: the game kit has no part that shows blood, gore or a scare.
    return {
      ...base,
      kind: "recipe",
      levels: STRICT,
      rated: true,
      dimension: "3d",
      family: "recipe",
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

  /** Keeps what a list shows of a game, with the mark of the very game it is about. */
  async function writeInfo(store: KeyValueStore, g: Game): Promise<void> {
    const tag = await store.tag?.(PREFIX + g.id);
    if (!tag) return;
    const { id, title, madeIn, createdAt, updatedAt, head, versions, kind, levels, rated } = g;
    const { dimension, family } = g;
    const info = {
      tag,
      id,
      title,
      madeIn,
      createdAt,
      updatedAt,
      head,
      versions,
      kind,
      levels,
      rated,
      dimension,
      family,
    };
    // a store that can't be written (a kid session's view of the adult's) just has no entry
    await store.set(INFO + g.id, JSON.stringify(info)).catch(() => undefined);
  }

  /** A list entry that still fits its game, in the store of the mode that made it. */
  async function readInfo(
    store: KeyValueStore,
    m: Mode,
    key: string,
  ): Promise<GameInfo | undefined> {
    const id = key.slice(PREFIX.length);
    const tag = await store.tag?.(key);
    const raw = tag ? parseJson(await store.get(INFO + id)) : undefined;
    if (!isRecord(raw) || raw.tag !== tag || raw.id !== id || raw.madeIn !== m) return undefined;
    const { title, createdAt, updatedAt, head, versions, kind } = raw;
    if (!isGameId(id) || typeof title !== "string" || title.length > 60) return undefined;
    if (kind !== "recipe" && kind !== "package") return undefined;
    if (![createdAt, updatedAt, head, versions].every((n) => typeof n === "number"))
      return undefined;
    // An entry from before levels has none: the game is read in full once and the entry rewritten.
    if (!declaresAll(raw.levels) || typeof raw.rated !== "boolean") return undefined;
    if ((raw.dimension !== "2d" && raw.dimension !== "3d") || typeof raw.family !== "string")
      return undefined;
    return {
      id,
      title,
      madeIn: m,
      kind,
      createdAt: createdAt as number,
      updatedAt: updatedAt as number,
      head: head as number,
      versions: versions as number,
      builtin: false,
      levels: declaredOf(raw.levels),
      rated: raw.rated,
      dimension: raw.dimension,
      family: raw.family.slice(0, 24),
    };
  }

  const write = async (store: KeyValueStore, s: Stored): Promise<Game | undefined> => {
    await store.set(PREFIX + s.id, JSON.stringify(s));
    const game = await toGame(s);
    if (game) await writeInfo(store, game);
    return game;
  };

  function must(g: Game | undefined): Game {
    if (!g) throw new ShellError("invalid", "That game is not valid.");
    return g;
  }
  function notBuiltin(id: string): void {
    if (isBuiltinId(id)) throw new ShellError("forbidden", "A built-in game can't be changed.");
  }

  return {
    async all() {
      const out: GameInfo[] = [];
      for (const m of modes) {
        for (const key of await stores[m].keys(PREFIX)) {
          const known = await readInfo(stores[m], m, key);
          if (known) {
            out.push(known);
            continue;
          }
          const stored = parse(parseJson(await stores[m].get(key)));
          if (!stored || stored.madeIn !== m) continue;
          const game = await toGame(stored);
          if (!game) continue;
          out.push(game);
          await writeInfo(stores[m], game);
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
      if (madeIn === "kid" && !(await kidMayCarry(checked.bundle, covers)))
        throw new ShellError("invalid", "Pictures in a kid-made game need the art check.");
      const title =
        checked.bundle.text[checked.bundle.manifest.title] ??
        (checked.bundle.manifest.title || "Game");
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
      return must(await write(stores[madeIn], stored));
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
      return must(await write(stores[madeIn], stored));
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
      return must(await write(store, next));
    },
    async addPackageVersion(id, bundle) {
      notBuiltin(id);
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      const { stored, store } = found;
      const checked = await checkPackage(bundle);
      const was = stored.versions[stored.head];
      if (!checked.ok || !isPackageVersion(was))
        throw new ShellError("invalid", "That game package is not valid.");
      if (stored.madeIn === "kid" && !(await kidMayCarry(checked.bundle, covers)))
        throw new ShellError("invalid", "Pictures in a kid-made game need the art check.");
      const versions = [
        ...stored.versions.slice(0, stored.head + 1),
        { kind: "package", bundle: checked.bundle },
      ].slice(-MAX_PACKAGE_VERSIONS);
      const next: Stored = {
        ...stored,
        versions,
        updatedAt: clock.now(),
        head: versions.length - 1,
      };
      return must(await write(store, next));
    },
    async undo(id) {
      notBuiltin(id);
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      const { stored, store } = found;
      if (stored.head === 0) throw new ShellError("invalid", "Nothing to undo.");
      const next: Stored = { ...stored, head: stored.head - 1, updatedAt: clock.now() };
      return must(await write(store, next));
    },
    async remove(id) {
      notBuiltin(id);
      const found = await find(id);
      if (!found) throw new ShellError("not-found", "No such game.");
      await found.store.delete(PREFIX + id);
      await found.store.delete(INFO + id);
    },
  };
}
