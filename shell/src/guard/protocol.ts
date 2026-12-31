/**
 * What crosses the socket between a session and the guard helper: plain JSON with a `type`,
 * checked on arrival. Who is asking is never in the message. It is the socket the message came
 * in on, and the operating system decides who can open that.
 */
import type {
  AccountsView,
  ApprovalKind,
  BuildBudget,
  ChildCurrent,
  ChildInput,
  ChildPick,
  ChildProfile,
  ErrorCode,
  HistoryEntry,
  KeyProvider,
  ProviderName,
  Settings,
  TimeStatus,
} from "../protocol.ts";
import type { UpdateStatus } from "../updates/record.ts";
import type { ArtStamp } from "./art.ts";
import type { AiAccess, GuardState } from "./types.ts";
import type { PairingView } from "@forge/home-link";

/** The three callers the helper knows: the adult session, the kid session and the AI service. */
export const ROLES = ["adult", "kid", "ai"] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (v: unknown): v is Role => (ROLES as readonly unknown[]).includes(v);

type Empty = Record<never, never>;

/** The longest piece of a stored game in one answer, in characters (a message may be 8 MB). */
export const GAME_PIECE = 1024 * 1024;

/** Request type -> [request fields, response data]. */
export interface GuardProtocol {
  hello: [Empty, { role: Role }];
  state: [Empty, GuardState];
  "mode.enterKid": [{ childId?: string }, Empty];
  "mode.enterAdult": [{ pin: string }, Empty];
  "pin.set": [{ pin: string; oldPin?: string }, Empty];
  "settings.get": [Empty, Settings];
  "settings.save": [{ settings: Settings }, Empty];
  /** The adult's profile and monthly cap, and this month's spend: both sessions, never a launcher. */
  "budget.get": [Empty, BuildBudget];
  "budget.spend": [{ usd: number }, Empty];
  /** A kid session names no child: it gets the active one's. */
  "approvals.get": [{ kind: ApprovalKind; childId?: string }, { ids: string[] }];
  "approvals.set": [
    { kind: ApprovalKind; id: string; approved: boolean; childId?: string },
    { ids: string[] },
  ];
  /** Off every child's list (session 20). Adults only. */
  "approvals.forget": [{ kind: ApprovalKind; id: string }, Empty];
  "history.add": [{ entry: Omit<HistoryEntry, "at"> }, Empty];
  "history.list": [{ childId?: string }, { entries: HistoryEntry[] }];
  /** Children (session 18). The full list is the adult session's; a kid session gets the picker. */
  "children.list": [Empty, { children: ChildProfile[] }];
  "children.pick": [Empty, { children: ChildPick[] }];
  "children.current": [Empty, { child: ChildCurrent }];
  "children.save": [{ child: ChildInput }, { children: ChildProfile[] }];
  "children.remove": [{ id: string }, { children: ChildProfile[] }];
  "children.setPin": [{ id: string; pin: string | null }, { children: ChildProfile[] }];
  "children.switch": [{ id: string; pin: string }, { child: ChildCurrent }];
  "time.status": [Empty, TimeStatus];
  "time.tick": [Empty, TimeStatus];
  "time.pause": [Empty, TimeStatus];
  "accounts.view": [Empty, AccountsView];
  "accounts.setKey": [{ provider: KeyProvider; key: string }, Empty];
  "accounts.clearKey": [{ provider: KeyProvider }, Empty];
  "accounts.setChoice": [{ main: ProviderName; fallback: ProviderName | null }, Empty];
  "accounts.setOllamaHost": [{ host: string }, Empty];
  /** Ids of the adult-made games approved for kids. */
  "games.approved": [Empty, { ids: string[] }];
  /**
   * One approved adult game as stored, or null (not approved and not there look the same). A game
   * may be bigger than one message: it comes in pieces, each from a place in it, and `size` is
   * the whole. `info` gives its small list entry instead, with
   * the mark of the game it belongs to.
   */
  "game.approved": [
    { id: string; from?: number; info?: boolean },
    { game: string | null; size?: number; tag?: string },
  ];
  /** Files the art check passed. Only the AI service's socket may leave a stamp. */
  "art.stamp": [{ stamp: ArtStamp }, Empty];
  /** One file an adult let in by hand. */
  "art.allow": [{ hash: string; allowed: boolean }, Empty];
  /** Whether a kid-made game may carry these files. */
  "art.covers": [{ assets: readonly string[] }, { ok: boolean }];
  /** The paired home PC (session 19): its name and address, never the token. Adults only. */
  "home.view": [Empty, { paired: PairingView | null }];
  /** An adult starts pairing: for 10 minutes the AI service may save one. */
  "home.arm": [Empty, Empty];
  "home.forget": [Empty, Empty];
  /** A new or moved pairing. Only the AI service's socket, only while armed in adult mode. */
  "home.save": [{ pairing: unknown }, Empty];
  /** An adult starts signing in to Claude: for 15 minutes the AI service may save the sign-in. */
  "signin.arm": [Empty, Empty];
  "signin.forget": [Empty, Empty];
  /** A new sign-in. Only the AI service's socket, only while armed in adult mode. */
  "signin.save": [{ credentials: string }, Empty];
  /** A refreshed or ended one (null). Only the AI service's socket; `was` must still match. */
  "signin.update": [{ was: string; next: string | null }, Empty];
  /**
   * Updating (session 21). Adults only, and none of them takes a field: what is installed is the
   * one file the adult's session downloaded, verified by root.
   */
  "update.status": [Empty, UpdateStatus];
  "update.install": [Empty, Empty];
  "update.restart": [Empty, Empty];
  /**
   * Factory reset and the recovery code (session 22). Adults only. `reset.factory` takes the PIN
   * (none when no PIN is set); the code comes back once, in the answer that made it.
   */
  "reset.factory": [{ pin?: string }, Empty];
  "recovery.code.make": [{ pin: string }, { code: string }];
  "recovery.code.state": [Empty, { made: boolean }];
  /** Providers and keys. Only the AI service's socket gets an answer. */
  "ai.access": [Empty, AiAccess];
}

export type GuardRequestType = keyof GuardProtocol;
export type GuardRequestOf<T extends GuardRequestType> = { type: T } & GuardProtocol[T][0];
export type GuardDataOf<T extends GuardRequestType> = GuardProtocol[T][1];

export type GuardResponse<T = unknown> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: ErrorCode; readonly message: string };

/** One request to the helper and whatever came back (the client checks it). */
export type GuardSend = (request: { type: string }) => Promise<unknown>;
