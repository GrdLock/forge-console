/**
 * Shell main's brain: the one place every launcher request is checked and carried out. The mode
 * comes from the guard (never from a request). Kid mode is default-deny: only the
 * request types in KID_ALLOWED run, everything else (including unknown types) is refused, and
 * anything that can't be decided, such as damaged data, ends up as the kid behaviour.
 */
import {
  DESIGN_FAMILIES,
  type AiService,
  type KeySource,
  type Plan,
  type ProviderChoice,
  familyAllowed,
} from "@forge/ai-service";
import type { HeroData, RemoteClaude, RemoteHome, RemoteMaker } from "@forge/ai-service/remote";
import { BUILD_BATTERY_PERCENT, type Builds, createBuilds, tooMuchForKids } from "./builds.ts";
import type { RomCatalog, RomEntry } from "@forge/emulator";
import { cleanSaveData } from "@forge/game-kit";
import {
  type Bundle,
  canonicalJson,
  checkPackage,
  cleanPackageSave,
  collectPackageText,
  heroFile,
  putHero,
  sha256Hex,
} from "@forge/game-lib";
import { screenText } from "@forge/ai-service/safety";
import { MAX_PIECE_BYTES, parseFileList } from "@forge/home-link";
import type { ImportDeps, ImportHost, ImportSource, Importer } from "./import/types.ts";
import { INSTALL_BATTERY_PERCENT, createUpdates } from "./updates/manager.ts";
import { type HomeOffers, cardSource, homeSource } from "./updates/sources.ts";
import type { UpdateHost } from "./updates/types.ts";
import type { KeyValueStore, Platform } from "@forge/platform";
import { coverage, estimateBuild, madeLocally, roughMinutes } from "@forge/ai-service/estimate";
import {
  GAME_TYPES,
  type GameType,
  type ResolvedPick,
  resolvePick,
  typeById,
} from "./game-types.ts";
import { MAX_KID_MINUTES, goodCap, goodGames } from "./adult-data.ts";
import { scoped } from "./children.ts";
import { type Levels, STRICT, effective, fits } from "./content.ts";
import { type StoredDrawing, createDrawings } from "./drawings.ts";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import { type ResetControl, createLocalGuard, guardStoresOf } from "./guard/local.ts";
import type { AiAccess, Guard } from "./guard/types.ts";
import {
  BUILTIN_PREFIX,
  type Game,
  type GameInfo,
  createLibrary,
  isGameId,
  kidMayCarry,
  pictureFiles,
} from "./library.ts";
import { isValidPin } from "./pin.ts";
import {
  APPROVAL_KINDS,
  type ApprovalKind,
  BUILD_PROFILES,
  type BuildView,
  type ChildCurrent,
  type ChildInput,
  type BuildProfile,
  type DataOf,
  type DrawingView,
  type GameSummary,
  type HeroWay,
  type HistoryEntry,
  type Mode,
  type RequestType,
  type Response,
  type Settings,
  type ShellState,
  type TimeStatus,
} from "./protocol.ts";

export interface ShellOptions {
  readonly platform: Platform;
  /**
   * Builds the AI service for the current accounts (the shell never imports provider code
   * itself). Not used when `ai` is given.
   */
  readonly createAi?: (config: {
    main: ProviderChoice;
    fallback?: ProviderChoice;
    keys: KeySource;
  }) => AiService;
  /**
   * An AI service that gets its providers and keys some other way. In the OS image it is another
   * Linux user's process, which asks the guard itself, so this session never holds a key.
   */
  readonly ai?: AiService;
  /**
   * Who keeps the PIN, the mode, the adult's records and the keys. Default: a guard in this
   * process on the platform's stores (PC hosts and tests). The OS image passes the root helper.
   */
  readonly guard?: Guard;
  /**
   * Where each mode's games and saves live. Default: the platform's adult and kid stores. A kid
   * session in the OS image gets a read-only view of the approved adult games as "adult".
   */
  readonly stores?: Readonly<Record<Mode, KeyValueStore>>;
  /**
   * The games that ship with the device, as raw game bundles (the host reads them from disk).
   * Each is checked, listed as an adult game `builtin-<id>`, and reaches kid mode only when an
   * adult approves it.
   */
  readonly builtinGames?: readonly unknown[];
  /** A picture for each built-in game's cover, by game id (`lumi`), as `data:image/…` URLs. */
  readonly builtinCovers?: Readonly<Record<string, string>>;
  /** The retro games (ROM files) on the device. Without one there are none to list or play. */
  readonly retro?: RomCatalog;
  /** Getting games and ROMs onto the device (session 20); without it there is no importing. */
  readonly imports?: ImportHost;
  /** Updating the console (session 21): the adult session only. Without it there are no updates. */
  readonly updates?: UpdateHost;
  /**
   * The root side of a factory reset, for the default guard (session 22). The OS image's guard
   * has its own; PC hosts have none, and a reset is refused there.
   */
  readonly reset?: ResetControl;
  /**
   * Builds the package maker for the current accounts (session 14). On a PC it is the AI
   * service's utility process; in the OS image `maker` is given instead, over the mode's socket.
   */
  readonly createMaker?: (config: {
    main: ProviderChoice;
    fallback?: ProviderChoice;
    keys: KeySource;
    kidDrawings: boolean;
    kidLevels: { levels: Record<string, number>; band: string };
    route: AiAccess["route"];
  }) => RemoteMaker;
  readonly maker?: RemoteMaker;
  /**
   * The home PC through the AI service (session 19), made like `createMaker` on a PC, or given
   * over the mode's socket in the OS image. Without one there is no home tier.
   */
  /**
   * Signing in to Claude through the AI service (session 23): made per request on a PC, or given
   * in the OS image. Without one there is no signing in.
   */
  readonly createClaude?: (config: AiHostConfig) => RemoteClaude;
  readonly claude?: RemoteClaude;
  readonly createHome?: (config: {
    main: ProviderChoice;
    fallback?: ProviderChoice;
    keys: KeySource;
    kidDrawings: boolean;
    kidLevels: { levels: Record<string, number>; band: string };
    route: AiAccess["route"];
  }) => RemoteHome;
  readonly home?: RemoteHome;
  /** Pictures of a made game for the look check (a hidden window); without it there are none. */
  /**
   * Pictures of a made game for the look check (a hidden game window in shell main), given the
   * checked bundle, or null when this host can't take any. Kid mode's are played gently.
   */
  readonly snapshot?: (
    bundle: Bundle,
    shots: readonly unknown[],
    gentle: boolean,
  ) => Promise<string[] | null>;
  /** Waits between build polls (tests). */
  readonly buildWait?: () => Promise<void>;
  /** PBKDF2 rounds for the PIN, for the default guard. Tests use a small number. */
  readonly pinIterations?: number;
}

const keySourceOf = (keys: AiAccess["keys"]): KeySource => ({
  anthropic: () => keys.anthropic,
  openai: () => keys.openai,
  xai: () => keys.xai,
  ollamaHost: () => keys.ollamaHost,
  home: () => keys.home,
});

const signInOf = (access: AiAccess) =>
  access.keys.claudeSignIn ? { claudeSignIn: access.keys.claudeSignIn } : {};

/** What a PC host needs to hand the AI service with a sign-in request. */
export interface AiHostConfig {
  readonly main: ProviderChoice;
  readonly fallback?: ProviderChoice;
  readonly keys: KeySource;
  readonly claudeSignIn?: string;
}

export interface Shell {
  mode(): Mode;
  /** The IPC entry point: any value in, a typed response out. Never throws. */
  handle(request: unknown): Promise<Response>;
  /**
   * The running game asks to save (main passes it on from the game renderer). Only the active
   * play may save, only valid save data is kept (a few named numbers, see `cleanSaveData`),
   * and it goes into the store of the mode the game is played in. Returns whether it was kept.
   * Never throws.
   */
  saveGame(playId: unknown, data: unknown): Promise<boolean>;
  /**
   * What the host should run for the active retro play (`retro.play`): the ROM and the mode.
   * Undefined for any other play id, a finished play, a ROM that is gone, or, in kid mode, one
   * whose approval was taken away since. Never throws.
   */
  retroLaunch(playId: unknown): Promise<RetroLaunch | undefined>;
  /** Carries on with builds that were cut off (the host calls it once at start, not awaited). */
  resumeBuilds(): Promise<void>;
  /**
   * The AI service on a PC refreshed the Claude sign-in, or found it ended (`next` null). On the
   * device it tells the guard itself.
   */
  signInChanged(event: Record<string, unknown>): Promise<void>;
  /** Resolves once no build is running (tests). */
  buildsIdle(): Promise<void>;
}

export interface RetroLaunch {
  readonly rom: RomEntry;
  readonly mode: Mode;
  /** Whose saves and states: kid mode keeps them apart per child. */
  readonly child: string;
  /** This child owns the saves from before children existed: they stay where they were. */
  readonly legacy: boolean;
}

/**
 * Who may use each request type. Written as a complete record so adding a request type without
 * deciding this is a compile error. Anything not marked "both" is adult-only, and kid mode
 * refuses unknown types too.
 */
const ACCESS: Record<RequestType, "both" | "adult"> = {
  state: "both",
  "games.list": "both",
  "game.cover": "both",
  "game.play": "both",
  "import.sources": "adult",
  "import.scan": "adult",
  "import.start": "adult",
  "import.status": "adult",
  "import.cancel": "adult",
  "update.state": "adult",
  "update.check": "adult",
  "update.download": "adult",
  "update.cancel": "adult",
  "update.install": "adult",
  "update.restart": "adult",
  "update.seen": "adult",
  "reset.factory": "adult",
  "recovery.code.make": "adult",
  "recovery.code.state": "adult",
  "retro.list": "both",
  "retro.play": "both",
  "play.check": "both",
  "play.stop": "both",
  "make.plan": "both",
  "make.build": "both",
  "make.estimate": "adult",
  "budget.get": "adult",
  "make.kidBuilds": "adult",
  "make.types": "both",
  "make.questions": "both",
  "make.design": "both",
  "make.start": "both",
  "make.builds": "both",
  "make.playPartial": "both",
  "make.cancel": "both",
  "make.approve": "adult",
  "game.refine": "both",
  "game.undo": "both",
  "game.hero": "both",
  "drawings.list": "both",
  "drawings.save": "both",
  "drawings.delete": "both",
  "drawings.check": "both",
  "drawings.kids": "adult",
  "drawings.allow": "adult",
  "mode.enterAdult": "both",
  "game.delete": "adult",
  "mode.enterKid": "adult",
  "children.list": "adult",
  "children.pick": "both",
  "children.save": "adult",
  "children.remove": "adult",
  "children.setPin": "adult",
  "child.current": "both",
  "child.switch": "both",
  "pin.set": "adult",
  "settings.get": "adult",
  "settings.set": "adult",
  "approvals.get": "adult",
  "approvals.set": "adult",
  "history.list": "adult",
  "accounts.get": "adult",
  "accounts.setKey": "adult",
  "accounts.clearKey": "adult",
  "accounts.setChoice": "adult",
  "accounts.setOllamaHost": "adult",
  "claude.start": "adult",
  "claude.code": "adult",
  "claude.cancel": "adult",
  "claude.signOut": "adult",
  "home.get": "adult",
  "home.find": "adult",
  "home.pair": "adult",
  "home.forget": "adult",
  "make.retier": "adult",
};

const typesWhere = (who: "both" | "adult") =>
  (Object.keys(ACCESS) as RequestType[]).filter((t) => ACCESS[t] === who);

/** The only request types kid mode may use. */
export const KID_ALLOWED: ReadonlySet<string> = new Set(typesWhere("both"));
export const ADULT_ONLY: readonly RequestType[] = typesWhere("adult");

const randomId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

/** Where a game's save data lives in a mode's store. */
const saveKey = (gameId: string) => `saves/${gameId}`;

/** The design a package was made from, for changes to it later. */
const designKey = (gameId: string) => `design/${gameId}`;

/** What a build's previews save under, until the finished game takes over. */
const buildSave = (buildId: string) => `build-${buildId}`;

/** A game's save data in one store; damaged or missing data is a fresh start (null). */
async function readSave(store: KeyValueStore, gameId: string, kind: "recipe" | "package") {
  const raw = await store.get(saveKey(gameId));
  if (raw === undefined) return null;
  try {
    return kind === "package" ? cleanPackageSave(JSON.parse(raw)) : cleanSaveData(JSON.parse(raw));
  } catch {
    return null;
  }
}

function text(req: Record<string, unknown>, field: string, max: number): string {
  const v = req[field];
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw new ShellError("invalid", `"${field}" is missing or too long.`);
  return v.trim();
}

function gameId(req: Record<string, unknown>): string {
  const id = req.id;
  if (!isGameId(id)) throw new ShellError("invalid", "That isn't a game id.");
  return id;
}

/** "2D racing · cartoon style": what the Making screen says under the title. */
function metaOf(family: string, design: unknown, style: string): string {
  const custom = isRecord(design) && isRecord(design.custom) ? design.custom : undefined;
  const dim =
    family === "racing" || family === "horror" || custom?.dimension === "3d" ? "3D" : "2D";
  const kind = family === "custom" ? "one-of-a-kind game" : family;
  return `${dim} ${kind}${style ? ` · ${style} style` : ""}`;
}

/** The design's cast as the plan screen shows it: names and roles, nothing else, a few of them. */
function castOf(design: unknown): { name: string; role: string }[] {
  if (!isRecord(design) || !Array.isArray(design.cast)) return [];
  return design.cast.slice(0, 6).flatMap((c) =>
    isRecord(c) && typeof c.name === "string" && c.name.trim()
      ? [
          {
            name: c.name.trim().slice(0, 30),
            role: typeof c.role === "string" ? c.role.trim().slice(0, 60) : "",
          },
        ]
      : [],
  );
}

export async function createShell(options: ShellOptions): Promise<Shell> {
  const { platform } = options;
  const adultStore = options.stores?.adult ?? platform.store("adult");
  const rawKidStore = options.stores?.kid ?? platform.store("kid");
  const clock = platform.clock;

  // The guard owns the mode (it starts in adult mode only when that is clearly right).
  const guard =
    options.guard ??
    (await createLocalGuard({
      stores: guardStoresOf(platform),
      clock,
      secret: () => platform.secret(),
      pinIterations: options.pinIterations,
      updates: options.updates?.control,
      reset: options.reset,
    }));
  /**
   * The child in force, refreshed at the start of every request (the guard decides it, never a
   * request). Until the first answer it is the strict guest: nothing is approved and nothing
   * but Strict's levels fit.
   */
  let child: ChildCurrent = {
    id: "guest",
    name: "Guest",
    colour: "orange",
    levels: STRICT,
    band: "about 4 to 6",
    dailyMinutes: 60,
    ownsLegacy: false,
  };
  const KID_PREFIX = "c/";
  const kidKeys = (id: string) => `${KID_PREFIX}${id}/`;
  /** Every child's own games, saves, builds and drawings live under their own prefix. */
  const kidStoreOf = (id: string) => scoped(rawKidStore, kidKeys(id));
  const kidStore = scoped(rawKidStore, () => kidKeys(child.id));
  const levelsNow = (): Levels => child.levels;

  /**
   * The kid store as it was before children: the keys without a prefix go to the first child
   * (once). The old keys stay where they are, unread, as the backup.
   */
  const MIGRATED = "children.migrated";
  async function moveLegacy(owner: string): Promise<void> {
    try {
      if ((await rawKidStore.get(MIGRATED)) !== undefined) return;
      const mine = kidStoreOf(owner);
      for (const k of await rawKidStore.keys("")) {
        if (k.startsWith(KID_PREFIX) || k === MIGRATED || k === "usage" || k.startsWith("usage/"))
          continue;
        const v = await rawKidStore.get(k);
        if (v !== undefined && (await mine.get(k)) === undefined) await mine.set(k, v);
      }
      await rawKidStore.set(MIGRATED, owner);
    } catch {
      // a store this session can't write: the next start tries again
    }
  }
  async function refreshChild(): Promise<void> {
    try {
      child = await guard.children.current();
    } catch {
      child = { ...child, id: "guest", name: "Guest", levels: STRICT };
    }
    if (child.ownsLegacy) await moveLegacy(child.id);
  }
  await refreshChild();

  const library = createLibrary(
    { adult: adultStore, kid: kidStore },
    clock,
    options.builtinGames ?? [],
    (files) => guard.art.covers(files),
  );

  const drawings = createDrawings({ adult: adultStore, kid: kidStore }, () => clock.now());
  const drawingsOf = (id: string) =>
    createDrawings({ adult: adultStore, kid: kidStoreOf(id) }, () => clock.now());
  const storeOf = (m: Mode) => (m === "kid" ? kidStore : adultStore);

  const plans = new Map<string, { plan: Plan; mode: Mode }>();
  const designs = new Map<
    string,
    {
      design: unknown;
      title: string;
      request: string;
      mode: Mode;
      family: string;
      pitch: string;
      meta: string;
    }
  >();
  /** The one running play: a recipe game or a retro game. */
  let active:
    | {
        kind: "game";
        playId: string;
        gameId: string;
        gameKind: "recipe" | "package";
        keepsSave?: false;
      }
    | { kind: "retro"; playId: string; romId: string }
    | undefined;

  async function record(m: Mode, entry: Omit<HistoryEntry, "at">): Promise<void> {
    if (m === "kid") await guard.addHistory(entry);
  }

  const timeStatus = (): Promise<TimeStatus> => guard.time.status();

  async function requireTime(m: Mode): Promise<void> {
    if (m !== "kid") return;
    if ((await timeStatus()).remainingMinutes <= 0)
      throw new ShellError("time-limit", "Today's play time is used up. Ask a grown-up for more.");
  }

  const approvedGames = (): Promise<string[]> => guard.approvals("games");
  const approvedRoms = () => guard.approvals("roms");

  /** A ROM this mode may see, or a plain "not found" (kid mode can't tell a hidden ROM exists). */
  async function visibleRom(m: Mode, id: string): Promise<RomEntry> {
    const rom = await options.retro?.get(id);
    if (!rom || (m === "kid" && !(await approvedRoms()).includes(rom.id)))
      throw new ShellError("not-found", "No such game.");
    return rom;
  }

  /**
   * What a mode sees: an adult everything; a child their own games and the adult games approved
   * for them, and only those that fit their levels (approval never beats levels).
   */
  const visible = (m: Mode, g: GameInfo, approved: readonly string[]) =>
    m === "adult" ||
    ((g.madeIn === "kid" || approved.includes(g.id)) && fits(child.levels, g.levels).ok);

  /** The games of this mode whose design is known, so their hero can be changed. */
  const designed = async (m: Mode): Promise<ReadonlySet<string>> =>
    new Set((await storeOf(m).keys(designKey(""))).map((k) => k.slice(designKey("").length)));

  // ---- importing (session 20) ----

  /** A game that came from a card or the PC is marked in the adult store by its bundle's hash. */
  const IMPORTED = "imported/";
  const importedKey = (id: string) => `${IMPORTED}${id}`;
  const importedIds = async (m: Mode): Promise<ReadonlySet<string>> =>
    m === "adult"
      ? new Set((await adultStore.keys(IMPORTED)).map((k) => k.slice(IMPORTED.length)))
      : new Set();

  /** The bundle's own parts and nothing else: no claimed mode, approval, stamp or child. */
  function importable(raw: unknown): Record<string, unknown> {
    if (!isRecord(raw) || !isRecord(raw.manifest))
      throw new ShellError("invalid", "That isn't a Forge game.");
    const { madeIn: _mine, ...manifest } = raw.manifest;
    void _mine;
    const { format, text, data, sources, code, assets } = raw;
    return { format, manifest, text, data, sources, code, assets };
  }

  async function addImported(raw: unknown): Promise<{ state: "added" | "here"; title: string }> {
    const checked = await checkPackage(importable(raw));
    if (!checked.ok) {
      const newer = checked.errors.some((e) => e.startsWith("written for library"));
      throw new ShellError(
        "invalid",
        newer ? "It was made for a newer Forge." : "It didn't pass Forge's checks.",
      );
    }
    const b = checked.bundle;
    const title = b.text[b.manifest.title] ?? (b.manifest.title || "Game");
    const hash = await sha256Hex(canonicalJson(b));
    for (const id of await importedIds("adult"))
      if ((await adultStore.get(importedKey(id))) === hash && (await library.get(id)))
        return { state: "here", title };
    const game = await library.createPackage("adult", b);
    await adultStore.set(importedKey(game.id), hash);
    return { state: "added", title: game.title };
  }

  /** The files the paired home PC offers, over the AI service's pinned channel. */
  async function homeOffers(): Promise<{ name: string; offers: HomeOffers } | null> {
    const [link, paired] = [await homeLink().catch(() => null), await guard.home.view()];
    if (!link || !paired) return null;
    return {
      name: paired.name,
      offers: {
        async list() {
          const answer = await link.files("adult");
          const files = parseFileList({ v: 1, files: answer.files });
          if (!files) throw new Error("the list from the PC is not right");
          return files;
        },
        piece: (id, offset, length) =>
          link.piece("adult", id, offset, Math.min(length, MAX_PIECE_BYTES)),
        done: (id, ok) => link.fileDone("adult", id, ok),
      },
    };
  }

  const importDeps: ImportDeps = {
    forgetRom: (id) => guard.forgetApproval("roms", id),
    addGame: addImported,
    adult: () => guard.mode() === "adult",
    async offers() {
      const home = await homeOffers();
      return home ? { name: home.name, offers: home.offers } : null;
    },
  };
  const importer: Importer | undefined = options.imports?.(importDeps);
  const imports = (): Importer => {
    if (!importer) throw new ShellError("unavailable", "This device can't import games.");
    return importer;
  };
  const sourceOf = (v: unknown): ImportSource => {
    if (v !== "card" && v !== "home") throw new ShellError("invalid", "Unknown source.");
    return v;
  };

  /**
   * An imported game's ratings and words are its maker's: before a child is given one, its words
   * pass the kid filter at that child's language level.
   */
  async function screenImported(id: string, childId: string | undefined): Promise<void> {
    if ((await adultStore.get(importedKey(id))) === undefined) return;
    const game = await library.get(id);
    if (game?.kind !== "package") return;
    const levels =
      childId === undefined
        ? (await guard.children.current()).levels
        : (await guard.children.list()).find((c) => c.id === childId)?.levels;
    if (!levels) throw new ShellError("not-found", "No such child.");
    for (const words of collectPackageText(game.bundle))
      if (!screenText(words, "kid", levels.language).allowed)
        throw new ShellError(
          "invalid",
          "Some of this game's words aren't right for this child, so it can't be approved.",
        );
  }

  // ---- updating (session 21) ----

  const updater = options.updates
    ? createUpdates({
        dir: options.updates.dir,
        control: guard.update,
        sources: [
          cardSource(async () => options.updates?.card?.()),
          homeSource(async () => (await homeOffers())?.offers ?? null),
        ],
        store: adultStore,
        playing: () => active !== undefined,
        battery: () => platform.battery?.(),
        building: async () =>
          (await buildsOf(child.id).list("adult")).some((b) => b.state === "running"),
      })
    : undefined;
  const updates = () => {
    if (!updater) throw new ShellError("unavailable", "This console can't update itself.");
    return updater;
  };
  /** No game starts while the new system is going in. */
  async function requireNoUpdate(): Promise<void> {
    if (await updater?.busy())
      throw new ShellError("unavailable", "Wait until the update is done.");
  }

  async function summarise(m: Mode, g: GameInfo): Promise<GameSummary> {
    return summary(m, g, await approvedGames(), await designed(m), await importedIds(m));
  }

  function summary(
    m: Mode,
    g: GameInfo,
    approved: readonly string[],
    known: ReadonlySet<string> = new Set(),
    imported: ReadonlySet<string> = new Set(),
  ): GameSummary {
    const own = !g.builtin && g.madeIn === m;
    // Recipes only: refining packages comes with the AI service's package builder.
    const canRefine = g.kind === "recipe" && !g.builtin && (m === "adult" || g.madeIn === "kid");
    return {
      kind: g.kind,
      builtin: g.builtin,
      id: g.id,
      title: g.title,
      madeIn: g.madeIn,
      approved: approved.includes(g.id),
      ...(m === "adult" ? { content: g.rated ? g.levels : null } : {}),
      ...(m === "adult" && imported.has(g.id) ? { imported: true as const } : {}),
      versions: g.versions,
      canRefine,
      canUndo: (canRefine || (own && g.kind === "package")) && g.head > 0,
      canDrawHero: own && g.kind === "package" && known.has(g.id),
      updatedAt: g.updatedAt,
      dimension: g.dimension,
      family: g.family,
    };
  }

  /** Whether this mode (and, in kid mode, the child's levels) may make a kind of game. */
  function typeAllowed(m: Mode, t: GameType): boolean {
    return familyAllowed(t.family, m, DESIGN_FAMILIES, m === "kid" ? child.levels : undefined);
  }

  /** A chosen kind and look, checked against what this mode may make; none when nothing was chosen. */
  function pickOf(m: Mode, raw: unknown): ResolvedPick | undefined {
    if (raw === undefined) return undefined;
    if (!isRecord(raw) || typeof raw.type !== "string")
      throw new ShellError("invalid", "That choice isn't one of the kinds of game.");
    const resolved = resolvePick({
      type: raw.type,
      ...(typeof raw.style === "string" ? { style: raw.style } : {}),
    });
    const t = typeById(raw.type);
    if (!resolved || !t)
      throw new ShellError("invalid", "That choice isn't one of the kinds of game.");
    if (!typeAllowed(m, t))
      throw new ShellError("invalid", "That kind of game isn't one you can make right now.");
    return resolved;
  }

  /** A cover picture: a built-in's own still, or a package's `cover` asset; else none. */
  function coverOf(game: Game): string | null {
    if (game.builtin) {
      const url = options.builtinCovers?.[game.id.slice(BUILTIN_PREFIX.length)];
      return typeof url === "string" &&
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url)
        ? url
        : null;
    }
    if (game.kind !== "package") return null;
    const b64 = game.bundle.assets.cover;
    // only what looks like a PNG or JPEG, and small: the list stays light
    if (typeof b64 !== "string" || b64.length > 400_000) return null;
    if (b64.startsWith("iVBOR")) return `data:image/png;base64,${b64}`;
    if (b64.startsWith("/9j/")) return `data:image/jpeg;base64,${b64}`;
    return null;
  }

  /** A game this mode may see, or a plain "not found" (kid mode can't tell a hidden game exists). */
  async function visibleGame(m: Mode, id: string): Promise<{ game: Game; approved: string[] }> {
    const [game, approved] = [await library.get(id), await approvedGames()];
    if (!game || !visible(m, game, approved)) throw new ShellError("not-found", "No such game.");
    return { game, approved };
  }

  async function ownGame(m: Mode, id: string) {
    const found = await visibleGame(m, id);
    if (m === "kid" && found.game.madeIn !== "kid")
      throw new ShellError("forbidden", "Only a grown-up can change this game.");
    return found;
  }

  /**
   * Kid mode plays a frightening game only in its gentle setting; one with sudden frights and no
   * gentle setting is not played at all. The request can't say otherwise.
   */
  function gentleFor(m: Mode, bundle: Bundle): boolean {
    const content = bundle.manifest.content;
    const hasGentle = content.gentle !== undefined;
    if (m === "kid" && (content.jumpScares ?? 0) > child.levels.jumpScares && !hasGentle)
      throw new ShellError("unavailable", "This game has no gentle setting.");
    if (
      m === "kid" &&
      !fits(child.levels, effective(content, { legacyKid: bundle.manifest.madeIn === "kid" })).ok
    )
      throw new ShellError("not-found", "No such game.");
    return m === "kid" && hasGentle;
  }

  async function stopPlay(): Promise<void> {
    if (active) {
      active = undefined;
      await guard.time.pause();
    }
  }

  /** After the guard accepted a mode change: nothing of the old mode keeps running. */
  async function leaveMode(): Promise<void> {
    await stopPlay();
    plans.clear();
    designs.clear();
    await refreshChild();
    void buildsOf(child.id)
      .resume()
      .catch(() => undefined);
  }

  async function state(): Promise<ShellState> {
    const [g, time] = [await guard.state(), await timeStatus()];
    const switching = guard.switching();
    const kids = await guard.children.pick().catch(() => []);
    return {
      child: { id: child.id, name: child.name, colour: child.colour },
      children: kids.length,
      mode: guard.mode(),
      pinSet: g.pinSet,
      time,
      pinLockedSeconds: g.pinLockedSeconds,
      drawingsToAi: guard.mode() === "adult" || g.kidDrawings,
      // only an adult's session is told, and only an adult's guard would answer
      ...(guard.mode() === "adult" && (await signInEnded()) ? { signInEnded: true } : {}),
      ...(switching ? { switching } : {}),
    };
  }

  const signInEnded = async () =>
    (await guard.accounts.view().catch(() => undefined))?.claude === "ended";

  async function claudeLink(): Promise<RemoteClaude> {
    if (options.claude) return options.claude;
    if (!options.createClaude)
      throw new ShellError("ai", "Claude sign-in isn't available here.", "provider-down");
    return options.createClaude(await aiConfig());
  }

  async function ai(): Promise<AiService> {
    if (options.ai) return options.ai;
    if (!options.createAi) throw new ShellError("ai", "No AI service is set up.", "provider-down");
    const access = await guard.aiAccess();
    return options.createAi({
      main: { id: access.main },
      ...(access.fallback ? { fallback: { id: access.fallback } } : {}),
      keys: keySourceOf(access.keys),
      ...signInOf(access),
    });
  }

  /** What a host is given to reach the AI service with the current accounts. */
  async function aiConfig() {
    const access = await guard.aiAccess();
    return {
      main: { id: access.main },
      ...(access.fallback ? { fallback: { id: access.fallback } } : {}),
      keys: keySourceOf(access.keys),
      ...signInOf(access),
      kidDrawings: access.kidDrawings,
      kidLevels: access.kidLevels,
      route: access.route,
    };
  }

  async function maker(): Promise<RemoteMaker> {
    if (options.maker) return options.maker;
    if (!options.createMaker)
      throw new ShellError("ai", "No AI service is set up.", "provider-down");
    return options.createMaker(await aiConfig());
  }

  /** The home PC's side of the AI service, or null where this host has none. */
  async function homeLink(): Promise<RemoteHome | null> {
    if (options.home) return options.home;
    if (!options.createHome) return null;
    return options.createHome(await aiConfig());
  }

  /**
   * Which tiers can make a game now (session 19). A host with no home link has only the cloud, as
   * before; the AI service holds the route setting. Building on the home PC is experimental and
   * an adult's alone.
   */
  async function routeNow(m: Mode): Promise<{ cloud: boolean; home: boolean }> {
    const link = await homeLink().catch(() => null);
    if (!link) return { cloud: true, home: false };
    try {
      const r = await link.route(m);
      const h = r.home;
      const home = h === true || (isRecord(h) && (h.state === "ready" || h.state === "busy"));
      // a kid's game is never made on the home PC (experimental, adults only): the AI service
      // says so too, and this holds even if it didn't. An adult's only with the switch on.
      return { cloud: r.cloud === true, home: m === "adult" && r.builds === true && home };
    } catch {
      return { cloud: true, home: false };
    }
  }

  /**
   * Where this mode's next game is made: the cloud while the month's limit covers it, else (an
   * adult who turned on the experimental home PC route) the home PC when it answers, else the
   * cloud as before (an adult chooses, a kid's build is held). No tier at all is a plain refusal.
   */
  async function tierFor(m: Mode, covered: boolean): Promise<"cloud" | "home"> {
    const r = await routeNow(m);
    if (r.cloud && covered) return "cloud";
    if (r.home) return "home";
    if (r.cloud) return "cloud";
    throw new ShellError(
      "ai",
      m === "kid"
        ? "Making games needs the internet. Ask a grown-up."
        : "No AI is reachable: the internet is off and your home PC isn't answering.",
      "provider-down",
    );
  }

  /** Whether a build started now would be made on the home PC (no route at all counts as not). */
  async function localOnly(m: Mode): Promise<boolean> {
    try {
      return (await tierFor(m, await coveredNow())) === "home";
    } catch {
      return false;
    }
  }

  /**
   * A kind the home PC can't make, while the home PC is the route: an adult may try it anyway
   * (the launcher asks first), a kid is told it needs the internet.
   */
  function refuseNotLocal(m: Mode, pick: ResolvedPick | undefined, tier: "cloud" | "home"): void {
    if (m !== "kid" || tier !== "home" || !pick) return;
    if (!madeLocally(pick.family, pick.dimension))
      throw new ShellError(
        "invalid",
        "That kind of game needs the internet. Try a different kind, or ask a grown-up.",
      );
  }

  /** The home PC for an adult's screen. */
  async function homeView() {
    const [paired, settings] = await Promise.all([guard.home.view(), guard.settings()]);
    let now: { cloud: boolean; home: string; model?: string } = {
      cloud: true,
      home: paired ? "away" : "none",
    };
    const link = await homeLink().catch(() => null);
    if (link)
      try {
        const r = await link.route("adult");
        const h: Record<string, unknown> = isRecord(r.home) ? r.home : {};
        now = {
          cloud: r.cloud === true,
          home: typeof h.state === "string" ? h.state : "away",
          ...(typeof h.model === "string" ? { model: h.model } : {}),
        };
        // the PC moved (DHCP): keep where it is now, on a PC where this process keeps pairings
        if (r.pairing !== undefined) await guard.home.arm().then(() => guard.home.save(r.pairing));
      } catch {
        /* the AI service isn't there: nothing is reachable through it */
      }
    return { paired, route: settings.route, now };
  }

  /** Whether this month's limit covers the adult's profile for one more game. */
  async function coveredNow(): Promise<boolean> {
    const b = await guard.budget.get();
    return coverage(b.profile, b.monthlyCapUsd, b.gamesPerMonth, b.spentUsd).covered;
  }

  /**
   * Each child has their own builds (their own store prefix). Only the active child's run: the
   * others hold at their checkpoint until their turn (the AI service judges a kid's game by the
   * active child's levels, so a build never runs under another child's).
   */
  const buildsByChild = new Map<string, Builds>();
  const buildsOf = (childId: string): Builds => {
    let b = buildsByChild.get(childId);
    if (!b) buildsByChild.set(childId, (b = makeBuilds(childId)));
    return b;
  };
  const builds = {
    start: (m: Mode, b: Parameters<Builds["start"]>[1]) => buildsOf(child.id).start(m, b),
    list: (m: Mode) => buildsOf(child.id).list(m),
    madeBefore: (m: Mode) => buildsOf(child.id).madeBefore(m),
    cancel: (m: Mode, id: string) => buildsOf(child.id).cancel(m, id),
    preview: (m: Mode, id: string) => buildsOf(child.id).preview(m, id),
    resume: () => buildsOf(child.id).resume(),
    async idle() {
      for (const b of buildsByChild.values()) await b.idle();
    },
  };

  function makeBuilds(owner: string): Builds {
    const mineKid = kidStoreOf(owner);
    const stores = { adult: adultStore, kid: mineKid };
    return createBuilds({
      maker,
      stores,
      // a build whose tier went away waits for it, where this host can tell (a home link)
      ...(options.home || options.createHome
        ? {
            reachable: async (m: Mode, tier: "cloud" | "home") => (await routeNow(m))[tier],
          }
        : {}),
      now: () => clock.now(),
      levels: levelsNow,
      keep: async (m, bundle, design) => {
        if (owner !== child.id)
          throw new ShellError(
            "internal",
            "Another child is playing; it will be kept on their turn.",
          );
        if (m === "kid") {
          const checked = await checkPackage(bundle);
          if (!checked.ok || tooMuchForKids(checked.bundle, child.levels))
            throw new ShellError("invalid", "That game goes past what this player may have.");
        }
        const { id } = await library.createPackage(m, bundle);
        await storeOf(m).set(designKey(id), JSON.stringify(design));
        return id;
      },
      ...(options.snapshot
        ? {
            snapshot: async (m: Mode, raw: unknown, shots: readonly unknown[]) => {
              // the window plays only what the library would take from this mode
              const checked = await checkPackage(raw);
              if (!checked.ok) return null;
              if (m !== "adult" && !(await kidMayCarry(checked.bundle, guard.art.covers)))
                return null;
              return options.snapshot!(checked.bundle, shots, m === "kid");
            },
          }
        : {}),
      covers: (files) => guard.art.covers(files),
      spent: (_m, usd) => guard.budget.spend(usd),
      stampArt: (stamp) => guard.art.stamp(stamp),
      async takeOver(m, buildId, id, same) {
        const store = m === "kid" ? mineKid : adultStore;
        const from = saveKey(buildSave(buildId));
        const saved = await store.get(from);
        if (same && saved !== undefined) await store.set(saveKey(id), saved);
        await store.delete(from);
        // a preview that is being played right now goes on saving, to the finished game
        if (active?.kind === "game" && active.gameId === buildSave(buildId)) {
          if (same) active = { ...active, gameId: id };
          else active = { ...active, gameId: `${buildSave(buildId)}-old`, keepsSave: false };
        }
      },
      ...(options.buildWait ? { wait: options.buildWait } : {}),
      pausedBy: () => {
        if (owner !== child.id) return "waiting for their turn";
        const b = platform.battery?.();
        return b && !b.charging && b.percent < BUILD_BATTERY_PERCENT
          ? "the battery is low, plug in to carry on"
          : null;
      },
      record: (m, title, ok, id) =>
        record(m, { kind: "made", text: title, ok, ...(id ? { gameId: id } : {}) }),
    });
  }

  /** Whether an adult let this drawing in by hand. */
  async function allowedByHand(d: StoredDrawing): Promise<boolean> {
    try {
      return await guard.art.covers((await (await maker()).drawn(d.drawing)).hashes);
    } catch {
      return false;
    }
  }
  async function drawingView(d: StoredDrawing, kids: boolean): Promise<DrawingView> {
    const { id, at, drawing, seen } = d;
    return {
      id,
      at,
      drawing,
      state: seen ? (seen.ok ? "ok" : "stopped") : "new",
      allowed: !kids || (await allowedByHand(d)),
      ...(seen?.message ? { message: seen.message } : {}),
    };
  }
  const mayBeSent = async (m: Mode) => m === "adult" || (await guard.state()).kidDrawings;

  /** Has the AI look at a drawing it hasn't seen yet. */
  async function lookedAt(m: Mode, d: StoredDrawing): Promise<StoredDrawing> {
    if (d.seen) return d;
    const seen = await aiCall(m, "a drawing", async () => (await maker()).drawing(m, d.drawing));
    // only that it was stopped: not why, and not the drawing
    if (!seen.ok) await record(m, { kind: "blocked", text: "a drawing", ok: false });
    return drawings.saw(m, d.id, {
      ok: seen.ok,
      ...(seen.message ? { message: seen.message } : {}),
      ...(seen.what ? { what: seen.what } : {}),
      ...(seen.joints ? { joints: seen.joints } : {}),
    });
  }

  /**
   * One of this mode's drawings as a hero. A kid's is checked by the AI where an adult allowed
   * sending it, or was let in by an adult, and is refused otherwise.
   */
  async function heroFrom(m: Mode, id: unknown, how: unknown): Promise<HeroData> {
    const way: HeroWay = how === "match" ? "match" : "drawn";
    const d = await drawings.get(m, id);
    const send = await mayBeSent(m);
    if (m === "kid" && (!send || d.seen?.ok === false)) {
      if (way === "drawn" && (await allowedByHand(d)))
        return { drawing: d.drawing, how: "drawn", byHand: true };
      throw new ShellError(
        "forbidden",
        d.seen?.message ?? "Ask a grown-up to say yes to this drawing first.",
      );
    }
    try {
      const { seen } = await lookedAt(m, d);
      if (seen?.ok === false) throw new ShellError("forbidden", seen.message ?? "Let's change it.");
      return {
        drawing: d.drawing,
        how: way,
        ...(seen?.joints ? { joints: seen.joints } : {}),
        ...(seen?.what ? { what: seen.what } : {}),
      };
    } catch (e) {
      // an adult's drawing as drawn needs nobody's help
      if (m === "adult" && way === "drawn") return { drawing: d.drawing, how: way };
      throw e;
    }
  }

  async function aiCall<T>(m: Mode, request: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof Error && e.name === "AiError") {
        const kind = (e as Error & { kind?: string }).kind ?? "refused";
        if (kind === "blocked") await record(m, { kind: "blocked", text: request, ok: false });
        throw new ShellError("ai", await guard.scrub(e.message), kind);
      }
      throw e;
    }
  }

  const pickProfile = (asked: unknown, fallback: BuildProfile): BuildProfile =>
    BUILD_PROFILES.includes(asked as BuildProfile) ? (asked as BuildProfile) : fallback;

  // Each handler gets the mode captured when the request arrived.
  type Handlers = {
    [T in RequestType]: (m: Mode, req: Record<string, unknown>) => Promise<DataOf<T>>;
  };
  const handlers: Handlers = {
    state: () => state(),

    "update.state": () => updates().view(),
    "update.check": () => updates().check(),
    "update.download": (_m, req) => updates().download(text(req, "key", 64)),
    async "update.cancel"() {
      await updates().cancel();
      return updates().view();
    },
    "update.install": () => updates().install(),
    "update.restart": () => updates().restart(),
    "update.seen": (_m, req) => updates().seen(text(req, "id", 64)),

    async "reset.factory"(_m, req) {
      if (active !== undefined) throw new ShellError("forbidden", "Stop the game first.");
      const b = platform.battery?.();
      if (b && !b.charging && b.percent < INSTALL_BATTERY_PERCENT)
        throw new ShellError("forbidden", "Plug in first: the battery is under half.");
      const pin = req.pin;
      if (pin !== undefined && typeof pin !== "string")
        throw new ShellError("invalid", "Enter the PIN.");
      await guard.reset.factory(pin);
      return {};
    },
    async "recovery.code.make"(_m, req) {
      if (typeof req.pin !== "string") throw new ShellError("invalid", "Enter the PIN.");
      return { code: await guard.reset.makeCode(req.pin) };
    },
    "recovery.code.state": () => guard.reset.codeState(),

    "import.sources": () => imports().sources(),
    async "import.scan"(_m, req) {
      return { items: [...(await imports().scan(sourceOf(req.source)))] };
    },
    async "import.start"(_m, req) {
      const picks = req.picks;
      if (
        !Array.isArray(picks) ||
        picks.length === 0 ||
        picks.length > 500 ||
        !picks.every(
          (p) =>
            isRecord(p) &&
            typeof p.key === "string" &&
            p.key.length <= 1000 &&
            (p.system === undefined || (typeof p.system === "string" && p.system.length <= 20)),
        )
      )
        throw new ShellError("invalid", "Pick what to add.");
      return imports().start(
        sourceOf(req.source),
        picks.map((p: Record<string, unknown>) => ({
          key: p.key as string,
          ...(typeof p.system === "string" ? { system: p.system } : {}),
        })),
      );
    },
    "import.status": async () => imports().status(),
    async "import.cancel"() {
      await imports().cancel();
      return imports().status();
    },

    async "games.list"(m) {
      const approved = await approvedGames();
      const games = (await library.all()).filter((g) => visible(m, g, approved));
      const known = await designed(m);
      const from = await importedIds(m);
      return { games: games.map((g) => summary(m, g, approved, known, from)) };
    },

    async "game.cover"(m, req) {
      const { game } = await visibleGame(m, gameId(req));
      return { cover: coverOf(game) };
    },

    async "game.play"(m, req) {
      const { game } = await visibleGame(m, gameId(req));
      const gentle = game.kind === "package" && gentleFor(m, game.bundle);
      await requireNoUpdate();
      await requireTime(m);
      await stopPlay();
      const playId = randomId();
      active = { kind: "game", playId, gameId: game.id, gameKind: game.kind };
      if (m === "kid") await guard.time.tick();
      await record(m, { kind: "played", text: game.title, gameId: game.id, ok: true });
      const saved = await readSave(m === "kid" ? kidStore : adultStore, game.id, game.kind);
      return game.kind === "package"
        ? {
            playId,
            kind: "package",
            recipe: null,
            package: game.bundle,
            title: game.title,
            saved,
            gentle,
          }
        : {
            playId,
            kind: "recipe",
            recipe: game.recipe,
            package: null,
            title: game.title,
            saved,
            gentle: false,
          };
    },

    async "retro.list"(m) {
      if (!options.retro) return { available: false, roms: [] };
      const approved = await approvedRoms();
      const roms = (await options.retro.list())
        .filter((r) => m === "adult" || approved.includes(r.id))
        .map((r) => ({
          id: r.id,
          title: r.title,
          system: r.system,
          systemName: r.systemName,
          approved: approved.includes(r.id),
          playable: r.playable,
        }));
      return { available: true, roms };
    },

    async "retro.play"(m, req) {
      const rom = await visibleRom(m, text(req, "id", 200));
      if (!rom.playable)
        throw new ShellError("unavailable", "This game can't run on this device yet.");
      await requireNoUpdate();
      await requireTime(m);
      await stopPlay();
      const playId = randomId();
      active = { kind: "retro", playId, romId: rom.id };
      if (m === "kid") await guard.time.tick();
      await record(m, { kind: "played", text: rom.title, ok: true });
      return { playId, title: rom.title };
    },

    async "play.check"(m, req) {
      const playId = text(req, "playId", 40);
      if (active?.playId !== playId) throw new ShellError("not-found", "That game isn't running.");
      if (m !== "kid") return { allowed: true, time: await timeStatus() };
      const time = await guard.time.tick();
      if (time.remainingMinutes <= 0) {
        await stopPlay();
        return { allowed: false, time: await timeStatus() };
      }
      return { allowed: true, time };
    },

    async "play.stop"(_m, req) {
      const playId = text(req, "playId", 40);
      if (active?.playId === playId) await stopPlay();
      return { time: await timeStatus() };
    },

    async "make.plan"(m, req) {
      const request = text(req, "request", 500);
      await requireTime(m);
      await record(m, { kind: "request", text: request, ok: true });
      const out = await aiCall(m, request, async () => (await ai()).plan(request, m));
      const planId = randomId();
      plans.set(planId, { plan: out.result, mode: m });
      return {
        planId,
        title: out.result.title,
        summary: out.result.summary,
        template: out.result.template,
      };
    },

    async "make.build"(m, req) {
      const planId = text(req, "planId", 40);
      const pending = plans.get(planId);
      if (!pending || pending.mode !== m)
        throw new ShellError("not-found", "That plan has expired.");
      await requireTime(m);
      const out = await aiCall(m, pending.plan.summary, async () =>
        (await ai()).build(pending.plan, m),
      );
      plans.delete(planId);
      const game = await library.create(m, pending.plan.title, out.result);
      await record(m, { kind: "made", text: game.title, gameId: game.id, ok: true });
      return { game: summary(m, game, await approvedGames()) };
    },

    async "make.types"(m) {
      const local = await localOnly(m);
      return {
        types: GAME_TYPES.filter((t) => typeAllowed(m, t)).map((t) => ({
          id: t.id,
          dimension: t.dimension,
          label: t.label,
          dot: t.dot,
          ...(local && !madeLocally(t.family, t.dimension) ? { needsInternet: true as const } : {}),
        })),
      };
    },

    async "make.questions"(m, req) {
      const request = text(req, "request", 500);
      const pick = pickOf(m, req.pick);
      await requireTime(m);
      await record(m, { kind: "request", text: request, ok: true });
      const tier = await tierFor(m, await coveredNow());
      refuseNotLocal(m, pick, tier);
      const out = await aiCall(m, request, async () =>
        (await maker()).questions(request, m, undefined, pick, tier),
      );
      return { questions: out.questions };
    },

    async "make.design"(m, req) {
      const request = text(req, "request", 500);
      const pick = pickOf(m, req.pick);
      const answers = Array.isArray(req.answers)
        ? req.answers
            .slice(0, 3)
            .flatMap((a) =>
              isRecord(a) && typeof a.question === "string" && typeof a.answer === "string"
                ? [{ question: a.question.slice(0, 80), answer: a.answer.slice(0, 30) }]
                : [],
            )
        : [];
      await requireTime(m);
      // the game is planned around the hero the player drew
      const what =
        req.drawingId !== undefined && (await mayBeSent(m))
          ? (await drawings.get(m, req.drawingId)).seen?.what
          : undefined;
      const wish = what ? `${request}\n\nI drew the hero myself: ${what}.` : request;
      const tier = await tierFor(m, await coveredNow());
      refuseNotLocal(m, pick, tier);
      const out = await aiCall(m, request, async () =>
        (await maker()).design(wish, m, {
          tier,
          answers,
          // this mode's own earlier games, so a second game is not a copy of the first
          madeBefore: await builds.madeBefore(m),
          ...(pick ? { pick } : {}),
        }),
      );
      const designId = randomId();
      const family =
        isRecord(out.design) && typeof out.design.family === "string" ? out.design.family : "";
      designs.set(designId, {
        design: out.design,
        title: out.plan.title,
        request,
        mode: m,
        family,
        pitch: out.plan.summary,
        meta: metaOf(family, out.design, out.plan.style),
      });
      const profile = (await guard.budget.get()).profile;
      return {
        designId,
        ...out.plan,
        family,
        cast: castOf(out.design),
        minutes: roughMinutes(estimateBuild(profile, family)),
      };
    },

    async "make.estimate"(m, req) {
      const pending = designs.get(text(req, "designId", 40));
      if (!pending || pending.mode !== m)
        throw new ShellError("not-found", "That plan has expired.");
      const budget = await guard.budget.get();
      const profile = pickProfile(req.profile, budget.profile);
      const e = estimateBuild(profile, pending.family);
      const c = coverage(profile, budget.monthlyCapUsd, budget.gamesPerMonth, budget.spentUsd);
      return {
        family: pending.family,
        profile,
        usdLow: e.usdLow,
        usdHigh: e.usdHigh,
        minutesLow: e.minutesLow,
        minutesHigh: e.minutesHigh,
        minutes: roughMinutes(e),
        measured: e.measured,
        perGameUsd: c.perGameUsd,
        leftUsd: c.leftUsd,
        spentUsd: budget.spentUsd,
        monthlyCapUsd: budget.monthlyCapUsd,
        covered: c.covered,
      };
    },

    async "make.start"(m, req) {
      const designId = text(req, "designId", 40);
      const pending = designs.get(designId);
      if (!pending || pending.mode !== m)
        throw new ShellError("not-found", "That plan has expired.");
      // a kid needs time left to start a build; the build itself doesn't use any
      await requireTime(m);
      const hero =
        req.drawingId === undefined ? undefined : await heroFrom(m, req.drawingId, req.how);
      // The adult's settings decide (a kid's build never picks anything); an adult may choose a
      // profile for this game. A build the month's limit doesn't cover waits for an adult's yes.
      const budget = await guard.budget.get();
      const profile = m === "adult" ? pickProfile(req.profile, budget.profile) : budget.profile;
      const c = coverage(profile, budget.monthlyCapUsd, budget.gamesPerMonth, budget.spentUsd);
      // over the limit, the home PC (free) goes first; with none, session 17's rule stands
      const tier = await tierFor(m, c.covered);
      const hold = !c.covered && tier === "cloud";
      if (hold && m === "adult" && req.anyway !== true)
        throw new ShellError("over-limit", "This month's AI limit doesn't cover a game this big.");
      designs.delete(designId);
      const build = await builds.start(m, {
        ...(hero ? { hero } : {}),
        title: pending.title,
        request: pending.request,
        design: pending.design,
        profile,
        maxUsd: c.perGameUsd,
        minutes: roughMinutes(estimateBuild(profile, pending.family)),
        pitch: pending.pitch,
        meta: pending.meta,
        ...(hold && m === "kid" ? { hold: true } : {}),
        ...(tier === "home" ? { tier } : {}),
      });
      // where it is made is an adult's to know
      return m === "adult" ? { build, where: tier } : { build };
    },

    async "make.builds"(m) {
      return { builds: await builds.list(m) };
    },

    async "make.playPartial"(m, req) {
      const id = text(req, "id", 40);
      const { bundle, title } = await builds.preview(m, id);
      const gentle = gentleFor(m, bundle);
      await requireNoUpdate();
      await requireTime(m);
      await stopPlay();
      const playId = randomId();
      const saveId = buildSave(id);
      active = { kind: "game", playId, gameId: saveId, gameKind: "package" };
      if (m === "kid") await guard.time.tick();
      await record(m, { kind: "played", text: title, ok: true });
      return {
        playId,
        kind: "package",
        recipe: null,
        package: bundle,
        title,
        saved: await readSave(m === "kid" ? kidStore : adultStore, saveId, "package"),
        gentle,
      };
    },

    async "make.kidBuilds"() {
      const waiting: BuildView[] = [];
      for (const c of await guard.children.list()) {
        for (const b of await buildsOf(c.id).list("kid", true)) {
          if (
            b.state === "held" ||
            b.state === "needs-approval" ||
            b.waiting === true ||
            (b.state === "running" && b.preview !== undefined && !b.preview.playable)
          )
            waiting.push({ ...b, child: c.name });
        }
      }
      return { builds: waiting };
    },

    async "make.cancel"(m, req) {
      await builds.cancel(m, text(req, "id", 40));
      return {};
    },

    async "make.retier"(_m, req) {
      const id = text(req, "id", 40);
      const tier = req.tier;
      if (tier !== "cloud" && tier !== "home") throw new ShellError("invalid", "Cloud or home PC.");
      // an adult's own build, or a child's: kid mode can't ask at all (ACCESS), so a kid's
      // paused build never moves, to the cloud least of all, without an adult
      if ((await builds.list("adult")).some((b) => b.id === id))
        return { build: await buildsOf(child.id).retier("adult", id, tier) };
      for (const c of await guard.children.list()) {
        const theirs = buildsOf(c.id);
        if (!(await theirs.list("kid")).some((b) => b.id === id)) continue;
        // making games on the home PC is experimental and an adult's alone
        if (tier === "home")
          throw new ShellError("invalid", "A kid's game is never made on the home PC.");
        return { build: await theirs.retier("kid", id, tier) };
      }
      throw new ShellError("not-found", "No such build.");
    },

    async "make.approve"(_m, req) {
      const id = text(req, "id", 40);
      // the build is in the child's own store: ask each child's until one has it
      for (const c of await guard.children.list()) {
        const mine = buildsOf(c.id);
        if ((await mine.list("kid")).some((b) => b.id === id))
          return { build: await mine.approve(id) };
      }
      throw new ShellError("not-found", "No such build.");
    },

    async "game.refine"(m, req) {
      const id = gameId(req);
      const request = text(req, "request", 500);
      const { game } = await ownGame(m, id);
      if (game.kind !== "recipe" || game.builtin)
        throw new ShellError("forbidden", "This game can't be changed this way.");
      await requireTime(m);
      await record(m, { kind: "request", text: request, gameId: id, ok: true });
      const out = await aiCall(m, request, async () =>
        (await ai()).refine(game.recipe, request, m),
      );
      const next = await library.addVersion(id, out.result.recipe);
      await record(m, { kind: "refined", text: request, gameId: id, ok: true });
      return { game: summary(m, next, await approvedGames()) };
    },

    async "game.undo"(m, req) {
      const id = gameId(req);
      await ownGame(m, id);
      const game = await library.undo(id);
      return { game: await summarise(m, game) };
    },

    async "drawings.list"(m) {
      const all = await drawings.list(m);
      return { drawings: await Promise.all(all.map((d) => drawingView(d, m === "kid"))) };
    },
    async "drawings.save"(m, req) {
      return {
        drawing: await drawingView(await drawings.save(m, req.drawing, req.id), m === "kid"),
      };
    },
    async "drawings.delete"(m, req) {
      await drawings.remove(m, req.id);
      return {};
    },
    async "drawings.check"(m, req) {
      const d = await drawings.get(m, req.id);
      if (!(await mayBeSent(m)))
        throw new ShellError("forbidden", "Ask a grown-up to say yes to this drawing first.");
      await requireTime(m);
      return { drawing: await drawingView(await lookedAt(m, d), m === "kid") };
    },
    async "drawings.kids"() {
      const out: DrawingView[] = [];
      for (const c of await guard.children.list())
        for (const d of await drawingsOf(c.id).list("kid"))
          out.push({ ...(await drawingView(d, true)), child: c.name });
      return { drawings: out };
    },
    async "drawings.allow"(_m, req) {
      if (typeof req.allowed !== "boolean") throw new ShellError("invalid", "Say yes or no.");
      let d: StoredDrawing | undefined;
      for (const c of await guard.children.list()) {
        d = await drawingsOf(c.id)
          .get("kid", req.id)
          .catch(() => undefined);
        if (d) break;
      }
      if (!d) throw new ShellError("not-found", "No such drawing.");
      const { hashes } = await (await maker()).drawn(d.drawing);
      for (const h of hashes) await guard.art.allow(h, req.allowed);
      return { drawing: await drawingView(d, true) };
    },

    async "game.hero"(m, req) {
      const id = gameId(req);
      const { game } = await ownGame(m, id);
      const design = parseJson(await storeOf(m).get(designKey(id)));
      if (game.kind !== "package" || game.madeIn !== m || !design)
        throw new ShellError("forbidden", "This game's hero can't be changed.");
      await requireTime(m);
      const hero = await heroFrom(m, req.drawingId, req.how);
      const looks = heroFile(game.bundle, "looks");
      const models = heroFile(game.bundle, "models");
      const out = await aiCall(m, "a new hero", async () =>
        (await maker()).hero(m, {
          hero,
          design,
          others: pictureFiles(game.bundle),
          ...(looks ? { looks } : {}),
          ...(models ? { models } : {}),
        }),
      );
      if (!out.patch) throw new ShellError("invalid", out.why ?? "It didn't work out this time.");
      for (const s of out.stamps ?? []) await guard.art.stamp(s);
      const put = await putHero(game.bundle, out.patch);
      if (!put.ok) throw new ShellError("invalid", "The drawing didn't fit this game.");
      if (m === "kid" && !(await kidMayCarry(put.bundle, guard.art.covers)))
        throw new ShellError(
          "forbidden",
          "Ask a grown-up to say yes to this drawing first, then it can go in this game.",
        );
      const next = await library.addPackageVersion(id, put.bundle);
      await record(m, { kind: "refined", text: "a new hero", gameId: id, ok: true });
      return { game: await summarise(m, next) };
    },

    async "game.delete"(_m, req) {
      const id = gameId(req);
      await library.remove(id);
      await adultStore.delete(designKey(id));
      await adultStore.delete(importedKey(id));
      await kidStore.delete(designKey(id));
      await adultStore.delete(saveKey(id));
      await kidStore.delete(saveKey(id));
      return {};
    },

    async "mode.enterKid"(_m, req) {
      const id = req.childId;
      if (id !== undefined && (typeof id !== "string" || id.length > 40))
        throw new ShellError("invalid", "Pick a child.");
      // an import is an adult's: it stops, and leaves no half file, before the kid's turn
      await importer?.cancel();
      // and so does a download; it carries on when an adult asks again
      await updater?.cancel();
      await guard.enterKid(id);
      await leaveMode();
      return state();
    },

    async "children.list"() {
      return { children: await guard.children.list() };
    },
    async "children.pick"() {
      return { children: await guard.children.pick() };
    },
    async "children.save"(_m, req) {
      return { children: await guard.children.save(req.child as ChildInput) };
    },
    async "children.remove"(_m, req) {
      const id = text(req, "id", 40);
      const wasMe = id === child.id;
      const children = await guard.children.remove(id);
      // their own games, saves and builds go with them
      for (const k of await rawKidStore.keys(kidKeys(id))) await rawKidStore.delete(k);
      buildsByChild.delete(id);
      if (wasMe) await leaveMode();
      return { children };
    },
    async "children.setPin"(_m, req) {
      const pin = req.pin;
      if (pin !== null && !isValidPin(pin))
        throw new ShellError("invalid", "A PIN is 4 to 8 digits.");
      return { children: await guard.children.setPin(text(req, "id", 40), pin) };
    },
    async "child.current"() {
      return { child };
    },
    async "child.switch"(m, req) {
      if (m !== "kid")
        throw new ShellError("forbidden", "Only the player can change who is playing.");
      const pin = req.pin;
      if (typeof pin !== "string") throw new ShellError("invalid", "Enter the player's PIN.");
      await guard.children.switch(text(req, "id", 40), pin);
      await leaveMode();
      return state();
    },

    async "mode.enterAdult"(m, req) {
      if (m === "adult") return state();
      const entered = req.pin;
      if (typeof entered !== "string") throw new ShellError("invalid", "Enter the PIN.");
      // A wrong PIN throws here and changes nothing.
      await guard.enterAdult(entered);
      await leaveMode();
      return state();
    },

    async "pin.set"(_m, req) {
      const next = req.pin;
      if (!isValidPin(next)) throw new ShellError("invalid", "A PIN is 4 to 8 digits.");
      const old = req.oldPin;
      await guard.setPin(next, typeof old === "string" ? old : undefined);
      return state();
    },

    "settings.get": () => guard.settings(),
    "budget.get": () => guard.budget.get(),

    async "settings.set"(_m, req) {
      const current = await guard.settings();
      const next: { -readonly [K in keyof Settings]: Settings[K] } = { ...current };
      if (req.kidDailyMinutes !== undefined) {
        const v = req.kidDailyMinutes;
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > MAX_KID_MINUTES)
          throw new ShellError("invalid", "Daily minutes must be a whole number from 0 to 1440.");
        next.kidDailyMinutes = v;
      }
      if (req.sharing !== undefined) {
        if (req.sharing !== "off" && req.sharing !== "approved-devices")
          throw new ShellError("invalid", "Sharing is off or approved devices only.");
        next.sharing = req.sharing;
      }
      if (req.kidDrawingsToAi !== undefined) {
        if (typeof req.kidDrawingsToAi !== "boolean")
          throw new ShellError("invalid", "Sending drawings is on or off.");
        next.kidDrawingsToAi = req.kidDrawingsToAi;
      }
      if (req.route !== undefined) {
        const r = req.route;
        if (!isRecord(r)) throw new ShellError("invalid", "Each way of making games is on or off.");
        const next_ = { ...current.route };
        for (const k of ["cloud", "homeBuilds"] as const) {
          if (r[k] === undefined) continue;
          if (typeof r[k] !== "boolean")
            throw new ShellError("invalid", "Each way of making games is on or off.");
          next_[k] = r[k];
        }
        next.route = next_;
      }
      if (req.buildProfile !== undefined) {
        if (!BUILD_PROFILES.includes(req.buildProfile as BuildProfile))
          throw new ShellError("invalid", "The build profile is quick, standard or deep.");
        next.buildProfile = req.buildProfile as BuildProfile;
      }
      if (req.monthlyCapUsd !== undefined) {
        if (!goodCap(req.monthlyCapUsd))
          throw new ShellError("invalid", "The monthly limit is from $0 to $1000.");
        next.monthlyCapUsd = req.monthlyCapUsd;
      }
      if (req.gamesPerMonth !== undefined) {
        if (!goodGames(req.gamesPerMonth))
          throw new ShellError("invalid", "Games a month is a whole number from 1 to 100.");
        next.gamesPerMonth = req.gamesPerMonth;
      }
      await guard.saveSettings(next);
      return next;
    },

    async "approvals.get"(_m, req) {
      return { ids: await guard.approvals(approvalKind(req), childArg(req)) };
    },

    async "approvals.set"(_m, req) {
      const kind = approvalKind(req);
      const id = text(req, "id", 200);
      if (typeof req.approved !== "boolean")
        throw new ShellError("invalid", "Say approved or not.");
      if (kind === "games" && req.approved && !(await library.get(id)))
        throw new ShellError("not-found", "No such game.");
      if (kind === "games" && req.approved) await screenImported(id, childArg(req));
      if (kind === "roms" && req.approved && !(await options.retro?.get(id)))
        throw new ShellError("not-found", "No such game.");
      return { ids: await guard.setApproval(kind, id, req.approved, childArg(req)) };
    },

    async "history.list"(_m, req) {
      return { entries: (await guard.history(childArg(req))).slice().reverse() };
    },

    "home.get": () => homeView(),
    async "home.find"() {
      const link = await homeLink();
      if (!link) throw new ShellError("ai", "No AI service is set up.", "provider-down");
      return await aiCall("adult", "find the home PC", () => link.discover("adult"));
    },
    async "home.pair"(_m, req) {
      const address = text(req, "address", 64).trim();
      const code = text(req, "code", 12);
      const port = req.port;
      if (port !== undefined && (typeof port !== "number" || !Number.isInteger(port)))
        throw new ShellError("invalid", "That port doesn't look right.");
      const link = await homeLink();
      if (!link) throw new ShellError("ai", "No AI service is set up.", "provider-down");
      // the guard keeps a pairing only within ten minutes of this
      await guard.home.arm();
      const out = await aiCall("adult", "pair with the home PC", () =>
        link.pair("adult", { address, code, ...(port !== undefined ? { port } : {}) }),
      );
      // on a PC the AI service hands it back to keep; on the device it went to the guard itself
      if (out.pairing !== undefined) await guard.home.save(out.pairing);
      return homeView();
    },
    async "home.forget"() {
      await guard.home.forget();
      return homeView();
    },

    "accounts.get": () => guard.accounts.view(),
    async "accounts.setKey"(_m, req) {
      await guard.accounts.setKey(String(req.provider), String(req.key));
      return guard.accounts.view();
    },
    async "accounts.clearKey"(_m, req) {
      await guard.accounts.clearKey(String(req.provider));
      return guard.accounts.view();
    },
    async "accounts.setChoice"(_m, req) {
      const fb = req.fallback;
      await guard.accounts.setChoice(String(req.main), typeof fb === "string" ? fb : null);
      return guard.accounts.view();
    },
    async "accounts.setOllamaHost"(_m, req) {
      await guard.accounts.setOllamaHost(String(req.host));
      return guard.accounts.view();
    },

    async "claude.start"() {
      const link = await claudeLink();
      // the guard keeps a sign-in only for a while after this
      await guard.signIn.arm();
      return aiCall("adult", "sign in to Claude", () => link.start("adult"));
    },
    async "claude.code"(_m, req) {
      const code = text(req, "code", 600);
      const link = await claudeLink();
      await guard.signIn.arm();
      const out = await aiCall("adult", "sign in to Claude", () => link.code("adult", code));
      // on a PC the AI service hands it back to keep; on the device it went to the guard itself
      if (out.credentials !== undefined) await guard.signIn.save(out.credentials);
      return guard.accounts.view();
    },
    async "claude.cancel"() {
      const link = await claudeLink();
      await aiCall("adult", "stop signing in", () => link.cancel("adult"));
      return guard.accounts.view();
    },
    async "claude.signOut"() {
      // Anthropic is told where possible; the stored sign-in goes either way
      try {
        await (await claudeLink()).signOut("adult");
      } catch {
        /* offline, or no AI service */
      }
      await guard.signIn.forget();
      return guard.accounts.view();
    },
  };

  /** The child an adult's list request is about (none: the active child). */
  function childArg(req: Record<string, unknown>): string | undefined {
    const c = req.childId;
    if (c === undefined) return undefined;
    if (typeof c !== "string" || c.length > 40) throw new ShellError("invalid", "Not a child.");
    return c;
  }

  function approvalKind(req: Record<string, unknown>): ApprovalKind {
    const k = req.kind;
    if (!APPROVAL_KINDS.includes(k as ApprovalKind))
      throw new ShellError("invalid", "Unknown list.");
    return k as ApprovalKind;
  }

  const isType = (t: string): t is RequestType => Object.hasOwn(handlers, t);

  return {
    mode: () => guard.mode(),
    async handle(request) {
      try {
        if (!isRecord(request) || typeof request.type !== "string")
          throw new ShellError("invalid", "Not a request.");
        const type = request.type;
        const m = guard.mode(); // The mode comes from the guard, never from the request.
        await refreshChild();
        if (m === "kid" && !KID_ALLOWED.has(type))
          throw new ShellError("forbidden", "Kid mode can't do that.");
        if (!isType(type)) throw new ShellError("invalid", "Unknown request.");
        const run = handlers[type] as (m: Mode, req: Record<string, unknown>) => Promise<unknown>;
        return { ok: true, data: await run(m, request) };
      } catch (e) {
        if (e instanceof ShellError)
          return {
            ok: false,
            code: e.code,
            message: e.message,
            ...(e.kind ? { kind: e.kind } : {}),
          };
        return { ok: false, code: "internal", message: "Something went wrong." };
      }
    },
    async saveGame(playId, data) {
      try {
        // Mode changes stop the play, so the active play is always the current mode's.
        if (!active || active.kind !== "game") return false;
        if (typeof playId !== "string" || playId !== active.playId) return false;
        if (active.keepsSave === false) return false;
        const clean = active.gameKind === "package" ? cleanPackageSave(data) : cleanSaveData(data);
        if (!clean) return false;
        const store = guard.mode() === "kid" ? kidStore : adultStore;
        await store.set(saveKey(active.gameId), JSON.stringify(clean));
        return true;
      } catch {
        return false;
      }
    },
    async signInChanged(event) {
      const { was, next } = event;
      if (typeof was !== "string" || (next !== null && typeof next !== "string")) return;
      await guard.signIn.update(was, next).catch(() => undefined);
    },
    resumeBuilds: () => builds.resume(),
    buildsIdle: () => builds.idle(),
    async retroLaunch(playId) {
      try {
        if (!active || active.kind !== "retro") return undefined;
        if (typeof playId !== "string" || playId !== active.playId) return undefined;
        // Look again: the ROM may be gone, and in kid mode the approval may have been removed.
        const mode = guard.mode();
        const rom = await visibleRom(mode, active.romId);
        return { rom, mode, child: child.id, legacy: child.ownsLegacy };
      } catch {
        return undefined;
      }
    },
  };
}
