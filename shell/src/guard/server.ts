/**
 * The helper's side of the guard: one request in, one answer out, checked against who is asking.
 * The role is the socket the request arrived on. Access is default-deny: a role gets only the
 * request types listed for it, and the kid session's list is short. Keys leave only for the AI
 * service.
 */
import type { KeyValueStore } from "@forge/platform";
import { checkSettings } from "../adult-data.ts";
import { fits, storedLevels } from "../content.ts";
import { ShellError, isRecord } from "../errors.ts";
import { isChildId } from "../children.ts";
import { isGameId } from "../game-id.ts";
import { APPROVAL_KINDS, type ApprovalKind, type HistoryEntry, type Mode } from "../protocol.ts";
import {
  GAME_PIECE,
  type GuardDataOf,
  type GuardRequestType,
  type GuardResponse,
  type Role,
  isRole,
} from "./protocol.ts";
import type { ArtStamp } from "./art.ts";
import type { ChildInput } from "../protocol.ts";
import type { Guard } from "./types.ts";

/**
 * Who may send each request type. Written as a complete record so adding a request without
 * deciding this is a compile error. A kid session gets what kid mode needs to run and nothing
 * that tells it about the adult's side: no settings, no history, no accounts, no keys.
 */
export const GUARD_ACCESS: Record<GuardRequestType, readonly Role[]> = {
  hello: ["adult", "kid", "ai"],
  state: ["adult", "kid"],
  "mode.enterAdult": ["adult", "kid"],
  "approvals.get": ["adult", "kid"],
  "time.status": ["adult", "kid"],
  "time.tick": ["adult", "kid"],
  "time.pause": ["adult", "kid"],
  "history.add": ["kid"],
  "games.approved": ["kid"],
  "game.approved": ["kid"],
  "mode.enterKid": ["adult"],
  "children.list": ["adult"],
  "children.pick": ["adult", "kid"],
  "children.current": ["adult", "kid"],
  "children.save": ["adult"],
  "children.remove": ["adult"],
  "children.setPin": ["adult"],
  "children.switch": ["kid"],
  "pin.set": ["adult"],
  "settings.get": ["adult"],
  "settings.save": ["adult"],
  "budget.get": ["adult", "kid"],
  "budget.spend": ["adult", "kid"],
  "approvals.set": ["adult"],
  "approvals.forget": ["adult"],
  "history.list": ["adult"],
  "accounts.view": ["adult"],
  "accounts.setKey": ["adult"],
  "accounts.clearKey": ["adult"],
  "accounts.setChoice": ["adult"],
  "accounts.setOllamaHost": ["adult"],
  "ai.access": ["ai"],
  "home.view": ["adult"],
  "home.arm": ["adult"],
  "home.forget": ["adult"],
  "home.save": ["ai"],
  "signin.arm": ["adult"],
  "signin.forget": ["adult"],
  "signin.save": ["ai"],
  "signin.update": ["ai"],
  "art.stamp": ["ai"],
  "art.allow": ["adult"],
  "art.covers": ["adult", "kid"],
  "update.status": ["adult"],
  "update.install": ["adult"],
  "update.restart": ["adult"],
  "reset.factory": ["adult"],
  "recovery.code.make": ["adult"],
  "recovery.code.state": ["adult"],
};

export interface GuardServerHooks {
  /** The adult's game store, read fresh each time (the helper can read it; a kid session can't). */
  readonly adultGames: Pick<KeyValueStore, "get" | "tag">;
  /** A mode change was accepted and saved: the host now restarts the app as the other user. */
  switchTo?(mode: Mode): void;
  /** An approved list changed (the host keeps the kid's ROM folder in step). */
  approvalsChanged?(kind: ApprovalKind): void | Promise<void>;
  /** Who is playing changed (the host keeps the kid's ROM folder in step). */
  childChanged?(): void | Promise<void>;
}

export type GuardServer = (role: unknown, request: unknown) => Promise<GuardResponse>;

const HISTORY_KINDS: readonly HistoryEntry["kind"][] = [
  "request",
  "made",
  "refined",
  "blocked",
  "played",
];

const invalid = (message = "Not a valid request."): never => {
  throw new ShellError("invalid", message);
};

function str(req: Record<string, unknown>, field: string, max: number): string {
  const v = req[field];
  return typeof v === "string" && v.length <= max ? v : invalid();
}

/**
 * The child a list request is about. Only the adult session names one; a kid session always gets
 * the active child's, and a request that names any is refused.
 */
function childOf(role: Role, req: Record<string, unknown>): string | undefined {
  const c = req.childId;
  if (c === undefined) return undefined;
  if (role !== "adult" || !isChildId(c)) return invalid();
  return c;
}

function approvalKind(req: Record<string, unknown>): ApprovalKind {
  const k = req.kind;
  return APPROVAL_KINDS.includes(k as ApprovalKind) ? (k as ApprovalKind) : invalid();
}

function historyEntry(raw: unknown): Omit<HistoryEntry, "at"> {
  if (!isRecord(raw)) return invalid();
  const { kind, text, gameId, ok } = raw;
  if (!HISTORY_KINDS.includes(kind as HistoryEntry["kind"])) return invalid();
  if (typeof text !== "string" || text.length > 2000 || typeof ok !== "boolean") return invalid();
  if (gameId !== undefined && !isGameId(gameId)) return invalid();
  return {
    kind: kind as HistoryEntry["kind"],
    text,
    ok,
    ...(gameId === undefined ? {} : { gameId }),
  };
}

export function createGuardServer(guard: Guard, hooks: GuardServerHooks): GuardServer {
  type Handlers = {
    [T in GuardRequestType]: (
      role: Role,
      req: Record<string, unknown>,
    ) => Promise<GuardDataOf<T>> | GuardDataOf<T>;
  };

  const switched = async (mode: Mode) => {
    // The old session is about to be stopped: close its time count here, not in its last words.
    await guard.time.pause();
    hooks.switchTo?.(mode);
    return {};
  };

  /**
   * Whether the active child's levels fit an adult game as kid mode would play it. A game that
   * can't be read, or has no usable content declaration, fits nobody.
   */
  async function mayHave(id: string): Promise<boolean> {
    const levels = storedLevels(await hooks.adultGames.get(`games/${id}`));
    if (!levels) return false;
    return fits((await guard.children.current()).levels, levels).ok;
  }

  const handlers: Handlers = {
    hello: (role) => ({ role }),
    state: () => guard.state(),

    async "mode.enterKid"(_role, req) {
      const c = req.childId;
      if (c !== undefined && !isChildId(c)) return invalid();
      await guard.enterKid(c);
      return switched("kid");
    },
    async "mode.enterAdult"(role, req) {
      // Only the session whose turn it is can ask: a PIN is checked against kid mode, never
      // waved through because the device already left it.
      if (role === "kid" && guard.mode() !== "kid")
        throw new ShellError("forbidden", "Not allowed.");
      if (role === "adult") return {};
      await guard.enterAdult(str(req, "pin", 64));
      return switched("adult");
    },
    async "pin.set"(_role, req) {
      const old = req.oldPin;
      await guard.setPin(str(req, "pin", 64), typeof old === "string" ? old : undefined);
      return {};
    },

    "settings.get": () => guard.settings(),
    async "settings.save"(_role, req) {
      await guard.saveSettings(checkSettings(req.settings));
      return {};
    },
    "budget.get": () => guard.budget.get(),
    async "budget.spend"(_role, req) {
      const usd = req.usd;
      if (typeof usd !== "number" || !Number.isFinite(usd) || usd < 0 || usd > 1000)
        return invalid();
      await guard.budget.spend(usd);
      return {};
    },
    async "approvals.get"(role, req) {
      return { ids: await guard.approvals(approvalKind(req), childOf(role, req)) };
    },
    async "approvals.forget"(_role, req) {
      const kind = approvalKind(req);
      const id = str(req, "id", 200);
      if (!id.trim()) return invalid();
      await guard.forgetApproval(kind, id);
      await hooks.approvalsChanged?.(kind);
      return {};
    },
    async "approvals.set"(role, req) {
      const kind = approvalKind(req);
      const child = childOf(role, req);
      const id = str(req, "id", 200);
      if (!id.trim() || typeof req.approved !== "boolean") return invalid();
      const ids = await guard.setApproval(kind, id, req.approved, child);
      await hooks.approvalsChanged?.(kind);
      return { ids };
    },
    async "history.add"(_role, req) {
      await guard.addHistory(historyEntry(req.entry));
      return {};
    },
    async "history.list"(role, req) {
      return { entries: await guard.history(childOf(role, req)) };
    },
    "children.list": async () => ({ children: await guard.children.list() }),
    "children.pick": async () => ({ children: await guard.children.pick() }),
    "children.current": async () => ({ child: await guard.children.current() }),
    async "children.save"(_role, req) {
      return { children: await guard.children.save(req.child as ChildInput) };
    },
    async "children.remove"(_role, req) {
      if (!isChildId(req.id)) return invalid();
      return { children: await guard.children.remove(req.id) };
    },
    async "children.setPin"(_role, req) {
      if (!isChildId(req.id)) return invalid();
      const pin = req.pin;
      if (pin !== null && typeof pin !== "string") return invalid();
      return { children: await guard.children.setPin(req.id, pin) };
    },
    async "children.switch"(_role, req) {
      if (!isChildId(req.id)) return invalid();
      const child = await guard.children.switch(req.id, str(req, "pin", 64));
      await hooks.childChanged?.();
      return { child };
    },

    "time.status": () => guard.time.status(),
    "time.tick": () => guard.time.tick(),
    "time.pause": () => guard.time.pause(),

    "accounts.view": () => guard.accounts.view(),
    async "accounts.setKey"(_role, req) {
      await guard.accounts.setKey(str(req, "provider", 40), str(req, "key", 1000));
      return {};
    },
    async "accounts.clearKey"(_role, req) {
      await guard.accounts.clearKey(str(req, "provider", 40));
      return {};
    },
    async "accounts.setChoice"(_role, req) {
      const fb = req.fallback;
      if (fb !== null && typeof fb !== "string") return invalid();
      await guard.accounts.setChoice(str(req, "main", 40), fb);
      return {};
    },
    async "accounts.setOllamaHost"(_role, req) {
      await guard.accounts.setOllamaHost(str(req, "host", 300));
      return {};
    },

    async "games.approved"() {
      const ids: string[] = [];
      for (const id of (await guard.approvals("games")).filter(isGameId))
        if (await mayHave(id)) ids.push(id);
      return { ids };
    },
    async "game.approved"(_role, req) {
      const id = req.id;
      // Not approved, not fitting the active child's levels and not there are the same answer,
      // so a kid session can't probe for games or read one its child may not play.
      if (!isGameId(id) || !(await guard.approvals("games")).includes(id) || !(await mayHave(id)))
        return { game: null };
      if (req.info === true) {
        const tag = await hooks.adultGames.tag?.(`games/${id}`);
        const game = (await hooks.adultGames.get(`gameinfo/${id}`)) ?? null;
        return { game, ...(tag ? { tag } : {}) };
      }
      const from = typeof req.from === "number" && Number.isInteger(req.from) ? req.from : 0;
      const game = await hooks.adultGames.get(`games/${id}`);
      if (game === undefined || from < 0 || from > game.length) return { game: null };
      return { game: game.slice(from, from + GAME_PIECE), size: game.length };
    },

    async "art.stamp"(_role, req) {
      await guard.art.stamp(req.stamp as ArtStamp);
      return {};
    },
    async "art.allow"(_role, req) {
      if (typeof req.allowed !== "boolean") return invalid();
      await guard.art.allow(str(req, "hash", 64), req.allowed);
      return {};
    },
    async "art.covers"(_role, req) {
      return { ok: await guard.art.covers(req.assets as string[]) };
    },

    "update.status": () => guard.update.status(),
    async "update.install"() {
      await guard.update.install();
      return {};
    },
    async "update.restart"() {
      await guard.update.restart();
      return {};
    },

    async "reset.factory"(_role, req) {
      const pin = req.pin === undefined ? undefined : str(req, "pin", 8);
      await guard.reset.factory(pin);
      return {};
    },
    async "recovery.code.make"(_role, req) {
      return { code: await guard.reset.makeCode(str(req, "pin", 8)) };
    },
    "recovery.code.state": () => guard.reset.codeState(),

    "ai.access": () => guard.aiAccess(),
    async "signin.arm"() {
      await guard.signIn.arm();
      return {};
    },
    async "signin.forget"() {
      await guard.signIn.forget();
      return {};
    },
    async "signin.save"(_role, req) {
      await guard.signIn.save(str(req, "credentials", 16_000));
      return {};
    },
    async "signin.update"(_role, req) {
      const next = req.next === null ? null : str(req, "next", 16_000);
      await guard.signIn.update(str(req, "was", 64), next);
      return {};
    },
    "home.view": async () => ({ paired: await guard.home.view() }),
    async "home.arm"() {
      await guard.home.arm();
      return {};
    },
    async "home.forget"() {
      await guard.home.forget();
      return {};
    },
    async "home.save"(_role, req) {
      await guard.home.save(req.pairing);
      return {};
    },
  };

  const isType = (t: string): t is GuardRequestType => Object.hasOwn(GUARD_ACCESS, t);

  return async (role, request) => {
    try {
      // An unknown caller, an unknown request and a request this caller may not make all get
      // the same refusal.
      if (!isRole(role) || !isRecord(request) || typeof request.type !== "string")
        throw new ShellError("forbidden", "Not allowed.");
      const type = request.type;
      if (!isType(type) || !GUARD_ACCESS[type].includes(role))
        throw new ShellError("forbidden", "Not allowed.");
      const run = handlers[type] as (r: Role, req: Record<string, unknown>) => Promise<unknown>;
      return { ok: true, data: await run(role, request) };
    } catch (e) {
      if (e instanceof ShellError) return { ok: false, code: e.code, message: e.message };
      return { ok: false, code: "internal", message: "Something went wrong." };
    }
  };
}
