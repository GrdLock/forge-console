/**
 * Shell main's brain: the current mode and the one place every launcher request is checked and
 * carried out. The mode lives here (never in a request). Kid mode is default-deny: only the
 * request types in KID_ALLOWED run, everything else (including unknown types) is refused, and
 * anything that can't be decided, such as damaged data, ends up as the kid behaviour.
 */
import type { AiService, KeySource, Plan, ProviderChoice } from "@forge/ai-service";
import type { RomCatalog, RomEntry } from "@forge/emulator";
import { cleanSaveData } from "@forge/game-kit";
import type { KeyValueStore, Platform } from "@forge/platform";
import { createAccounts } from "./accounts.ts";
import {
  MAX_KID_MINUTES,
  addHistory,
  loadApprovals,
  loadHistory,
  loadSettings,
  saveSettings,
  setApproval,
} from "./adult-data.ts";
import { ShellError, isRecord } from "./errors.ts";
import { type Game, createLibrary, isGameId } from "./library.ts";
import { createPinService, isValidPin } from "./pin.ts";
import {
  APPROVAL_KINDS,
  type ApprovalKind,
  type DataOf,
  type GameSummary,
  type HistoryEntry,
  type Mode,
  type RequestType,
  type Response,
  type Settings,
  type ShellState,
  type TimeStatus,
} from "./protocol.ts";
import { createTimeTracker } from "./time-limits.ts";

export interface ShellOptions {
  readonly platform: Platform;
  /** Builds the AI service for the current accounts (the shell never imports provider code itself). */
  readonly createAi: (config: {
    main: ProviderChoice;
    fallback?: ProviderChoice;
    keys: KeySource;
  }) => AiService;
  /** The retro games (ROM files) on the device. Without one there are none to list or play. */
  readonly retro?: RomCatalog;
  /** PBKDF2 rounds for the PIN. Tests use a small number. */
  readonly pinIterations?: number;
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
}

export interface RetroLaunch {
  readonly rom: RomEntry;
  readonly mode: Mode;
}

/**
 * Who may use each request type. Written as a complete record so adding a request type without
 * deciding this is a compile error. Anything not marked "both" is adult-only, and kid mode
 * refuses unknown types too.
 */
const ACCESS: Record<RequestType, "both" | "adult"> = {
  state: "both",
  "games.list": "both",
  "game.play": "both",
  "retro.list": "both",
  "retro.play": "both",
  "play.check": "both",
  "play.stop": "both",
  "make.plan": "both",
  "make.build": "both",
  "game.refine": "both",
  "game.undo": "both",
  "mode.enterAdult": "both",
  "game.delete": "adult",
  "mode.enterKid": "adult",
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
};

const typesWhere = (who: "both" | "adult") =>
  (Object.keys(ACCESS) as RequestType[]).filter((t) => ACCESS[t] === who);

/** The only request types kid mode may use. */
export const KID_ALLOWED: ReadonlySet<string> = new Set(typesWhere("both"));
export const ADULT_ONLY: readonly RequestType[] = typesWhere("adult");

const randomId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

/** Where a game's save data lives in a mode's store. */
const saveKey = (gameId: string) => `saves/${gameId}`;

/** A game's save data in one store; damaged or missing data is a fresh start (null). */
async function readSave(store: KeyValueStore, gameId: string) {
  const raw = await store.get(saveKey(gameId));
  if (raw === undefined) return null;
  try {
    return cleanSaveData(JSON.parse(raw));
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

export async function createShell(options: ShellOptions): Promise<Shell> {
  const { platform } = options;
  const adultStore = platform.store("adult");
  const kidStore = platform.store("kid");
  const systemStore = platform.store("system");
  const clock = platform.clock;

  const pin = createPinService(adultStore, clock, options.pinIterations);
  const accounts = createAccounts(adultStore, platform);
  const library = createLibrary({ adult: adultStore, kid: kidStore }, clock);
  const tracker = createTimeTracker(kidStore, clock);
  await accounts.unlock();

  // Start in adult mode only when that is clearly right; every doubt means kid mode.
  const pinState = await pin.state();
  const savedMode = await systemStore.get("mode");
  let mode: Mode =
    pinState !== "corrupt" &&
    (savedMode === "adult" || (savedMode === undefined && pinState === "none"))
      ? "adult"
      : "kid";

  const plans = new Map<string, { plan: Plan; mode: Mode }>();
  /** The one running play: a recipe game or a retro game. */
  let active:
    | { kind: "game"; playId: string; gameId: string }
    | { kind: "retro"; playId: string; romId: string }
    | undefined;

  const settings = () => loadSettings(adultStore);

  async function record(m: Mode, entry: Omit<HistoryEntry, "at">): Promise<void> {
    if (m === "kid") await addHistory(adultStore, { at: clock.now(), ...entry });
  }

  async function timeStatus(): Promise<TimeStatus> {
    return tracker.status((await settings()).kidDailyMinutes);
  }

  async function requireTime(m: Mode): Promise<void> {
    if (m !== "kid") return;
    if ((await timeStatus()).remainingMinutes <= 0)
      throw new ShellError("time-limit", "Today's play time is used up. Ask a grown-up for more.");
  }

  async function approvedGames(): Promise<string[]> {
    return loadApprovals(adultStore, "games");
  }

  const approvedRoms = () => loadApprovals(adultStore, "roms");

  /** A ROM this mode may see, or a plain "not found" (kid mode can't tell a hidden ROM exists). */
  async function visibleRom(m: Mode, id: string): Promise<RomEntry> {
    const rom = await options.retro?.get(id);
    if (!rom || (m === "kid" && !(await approvedRoms()).includes(rom.id)))
      throw new ShellError("not-found", "No such game.");
    return rom;
  }

  const visible = (m: Mode, g: Game, approved: readonly string[]) =>
    m === "adult" || g.madeIn === "kid" || approved.includes(g.id);

  function summary(m: Mode, g: Game, approved: readonly string[]): GameSummary {
    const canRefine = m === "adult" || g.madeIn === "kid";
    return {
      id: g.id,
      title: g.title,
      madeIn: g.madeIn,
      approved: approved.includes(g.id),
      versions: g.versions,
      canRefine,
      canUndo: canRefine && g.head > 0,
      updatedAt: g.updatedAt,
    };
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

  async function stopPlay(): Promise<void> {
    if (active) {
      active = undefined;
      await tracker.pause((await settings()).kidDailyMinutes);
    }
  }

  async function setMode(next: Mode): Promise<void> {
    await stopPlay();
    plans.clear();
    mode = next;
    await systemStore.set("mode", next);
  }

  async function state(): Promise<ShellState> {
    return {
      mode,
      pinSet: (await pin.state()) !== "none",
      time: await timeStatus(),
      pinLockedSeconds: await pin.lockedSeconds(),
    };
  }

  function ai(): AiService {
    const c = accounts.choice();
    return options.createAi({
      main: { id: c.main },
      ...(c.fallback ? { fallback: { id: c.fallback } } : {}),
      keys: accounts.keySource(),
    });
  }

  async function aiCall<T>(m: Mode, request: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof Error && e.name === "AiError") {
        const kind = (e as Error & { kind?: string }).kind ?? "refused";
        if (kind === "blocked") await record(m, { kind: "blocked", text: request, ok: false });
        throw new ShellError("ai", accounts.scrub(e.message), kind);
      }
      throw e;
    }
  }

  // Each handler gets the mode captured when the request arrived.
  type Handlers = {
    [T in RequestType]: (m: Mode, req: Record<string, unknown>) => Promise<DataOf<T>>;
  };
  const handlers: Handlers = {
    state: () => state(),

    async "games.list"(m) {
      const approved = await approvedGames();
      const games = (await library.all()).filter((g) => visible(m, g, approved));
      return { games: games.map((g) => summary(m, g, approved)) };
    },

    async "game.play"(m, req) {
      const { game } = await visibleGame(m, gameId(req));
      await requireTime(m);
      await stopPlay();
      const playId = randomId();
      active = { kind: "game", playId, gameId: game.id };
      if (m === "kid") await tracker.tick((await settings()).kidDailyMinutes);
      await record(m, { kind: "played", text: game.title, gameId: game.id, ok: true });
      const saved = await readSave(m === "kid" ? kidStore : adultStore, game.id);
      return { playId, recipe: game.recipe, title: game.title, saved };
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
      await requireTime(m);
      await stopPlay();
      const playId = randomId();
      active = { kind: "retro", playId, romId: rom.id };
      if (m === "kid") await tracker.tick((await settings()).kidDailyMinutes);
      await record(m, { kind: "played", text: rom.title, ok: true });
      return { playId, title: rom.title };
    },

    async "play.check"(m, req) {
      const playId = text(req, "playId", 40);
      if (active?.playId !== playId) throw new ShellError("not-found", "That game isn't running.");
      const limit = (await settings()).kidDailyMinutes;
      if (m !== "kid") return { allowed: true, time: await tracker.status(limit) };
      const time = await tracker.tick(limit);
      if (time.remainingMinutes <= 0) {
        await stopPlay();
        return { allowed: false, time: await tracker.status(limit) };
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
      const out = await aiCall(m, request, () => ai().plan(request, m));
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
      const out = await aiCall(m, pending.plan.summary, () => ai().build(pending.plan, m));
      plans.delete(planId);
      const game = await library.create(m, pending.plan.title, out.result);
      await record(m, { kind: "made", text: game.title, gameId: game.id, ok: true });
      return { game: summary(m, game, await approvedGames()) };
    },

    async "game.refine"(m, req) {
      const id = gameId(req);
      const request = text(req, "request", 500);
      const { game } = await ownGame(m, id);
      await requireTime(m);
      await record(m, { kind: "request", text: request, gameId: id, ok: true });
      const out = await aiCall(m, request, () => ai().refine(game.recipe, request, m));
      const next = await library.addVersion(id, out.result.recipe);
      await record(m, { kind: "refined", text: request, gameId: id, ok: true });
      return { game: summary(m, next, await approvedGames()) };
    },

    async "game.undo"(m, req) {
      const id = gameId(req);
      await ownGame(m, id);
      const game = await library.undo(id);
      return { game: summary(m, game, await approvedGames()) };
    },

    async "game.delete"(_m, req) {
      const id = gameId(req);
      await library.remove(id);
      await adultStore.delete(saveKey(id));
      await kidStore.delete(saveKey(id));
      return {};
    },

    async "mode.enterKid"() {
      if ((await pin.state()) !== "set")
        throw new ShellError("pin", "Set a PIN first, so only you can leave kid mode.");
      await setMode("kid");
      return state();
    },

    async "mode.enterAdult"(m, req) {
      if (m === "adult") return state();
      const entered = req.pin;
      if (typeof entered !== "string") throw new ShellError("invalid", "Enter the PIN.");
      await pin.verify(entered);
      await setMode("adult");
      return state();
    },

    async "pin.set"(_m, req) {
      const next = req.pin;
      if (!isValidPin(next)) throw new ShellError("invalid", "A PIN is 4 to 8 digits.");
      const old = req.oldPin;
      await pin.set(next, typeof old === "string" ? old : undefined);
      return state();
    },

    "settings.get": () => settings(),

    async "settings.set"(_m, req) {
      const current = await settings();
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
      await saveSettings(adultStore, next);
      return next;
    },

    async "approvals.get"(_m, req) {
      return { ids: await loadApprovals(adultStore, approvalKind(req)) };
    },

    async "approvals.set"(_m, req) {
      const kind = approvalKind(req);
      const id = text(req, "id", 200);
      if (typeof req.approved !== "boolean")
        throw new ShellError("invalid", "Say approved or not.");
      if (kind === "games" && req.approved && !(await library.get(id)))
        throw new ShellError("not-found", "No such game.");
      if (kind === "roms" && req.approved && !(await options.retro?.get(id)))
        throw new ShellError("not-found", "No such game.");
      return { ids: await setApproval(adultStore, kind, id, req.approved) };
    },

    async "history.list"() {
      return { entries: (await loadHistory(adultStore)).slice().reverse() };
    },

    async "accounts.get"() {
      return accounts.view();
    },
    async "accounts.setKey"(_m, req) {
      await accounts.setKey(String(req.provider), String(req.key));
      return accounts.view();
    },
    async "accounts.clearKey"(_m, req) {
      await accounts.clearKey(String(req.provider));
      return accounts.view();
    },
    async "accounts.setChoice"(_m, req) {
      const fb = req.fallback;
      await accounts.setChoice(String(req.main), typeof fb === "string" ? fb : null);
      return accounts.view();
    },
    async "accounts.setOllamaHost"(_m, req) {
      await accounts.setOllamaHost(String(req.host));
      return accounts.view();
    },
  };

  function approvalKind(req: Record<string, unknown>): ApprovalKind {
    const k = req.kind;
    if (!APPROVAL_KINDS.includes(k as ApprovalKind))
      throw new ShellError("invalid", "Unknown list.");
    return k as ApprovalKind;
  }

  const isType = (t: string): t is RequestType => Object.hasOwn(handlers, t);

  return {
    mode: () => mode,
    async handle(request) {
      try {
        if (!isRecord(request) || typeof request.type !== "string")
          throw new ShellError("invalid", "Not a request.");
        const type = request.type;
        const m = mode; // The mode comes from here, never from the request.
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
        const clean = cleanSaveData(data);
        if (!clean) return false;
        const store = mode === "kid" ? kidStore : adultStore;
        await store.set(saveKey(active.gameId), JSON.stringify(clean));
        return true;
      } catch {
        return false;
      }
    },
    async retroLaunch(playId) {
      try {
        if (!active || active.kind !== "retro") return undefined;
        if (typeof playId !== "string" || playId !== active.playId) return undefined;
        // Look again: the ROM may be gone, and in kid mode the approval may have been removed.
        const rom = await visibleRom(mode, active.romId);
        return { rom, mode };
      } catch {
        return undefined;
      }
    },
  };
}
