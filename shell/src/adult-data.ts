/**
 * Small adult-owned records: settings, approved lists and the kid-mode activity history. All of
 * them live in the adult store; shell main only reaches them for an adult (see handler.ts).
 * Damaged or missing data falls back to the strict defaults.
 */
import type { KeyValueStore } from "@forge/platform";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import {
  APPROVAL_KINDS,
  BUILD_PROFILES,
  type ApprovalKind,
  type BuildProfile,
  MAX_GAMES_PER_MONTH,
  MAX_MONTHLY_CAP_USD,
  type HistoryEntry,
  type RouteSetting,
  type Settings,
  type SharingPolicy,
} from "./protocol.ts";

export const MAX_KID_MINUTES = 24 * 60;
export const DEFAULT_SETTINGS: Settings = {
  kidDailyMinutes: 60,
  buildProfile: "quick",
  monthlyCapUsd: 20,
  gamesPerMonth: 5,
  sharing: "off",
  kidDrawingsToAi: false,
  route: { cloud: true, homeBuilds: false },
};

/**
 * A route setting. The cloud is on unless turned off; building on the home PC is experimental and
 * off unless an adult turned it on (an old record's `home` and `kidsHomePc` count for nothing).
 */
export function routeOf(raw: unknown): RouteSetting {
  const r = isRecord(raw) ? raw : {};
  return { cloud: r.cloud !== false, homeBuilds: r.homeBuilds === true };
}

const SHARING: readonly SharingPolicy[] = ["off", "approved-devices"];

export function sanitizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;
  const m = raw.kidDailyMinutes;
  return {
    kidDailyMinutes:
      typeof m === "number" && Number.isInteger(m) && m >= 0 && m <= MAX_KID_MINUTES
        ? m
        : DEFAULT_SETTINGS.kidDailyMinutes,
    buildProfile: BUILD_PROFILES.includes(raw.buildProfile as BuildProfile)
      ? (raw.buildProfile as BuildProfile)
      : DEFAULT_SETTINGS.buildProfile,
    monthlyCapUsd: goodCap(raw.monthlyCapUsd) ? raw.monthlyCapUsd : DEFAULT_SETTINGS.monthlyCapUsd,
    gamesPerMonth: goodGames(raw.gamesPerMonth)
      ? raw.gamesPerMonth
      : DEFAULT_SETTINGS.gamesPerMonth,
    sharing: SHARING.includes(raw.sharing as SharingPolicy)
      ? (raw.sharing as SharingPolicy)
      : DEFAULT_SETTINGS.sharing,
    kidDrawingsToAi: raw.kidDrawingsToAi === true,
    route: routeOf(raw.route),
  };
}

export const goodCap = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_MONTHLY_CAP_USD;
export const goodGames = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_GAMES_PER_MONTH;

/** Settings exactly as given, or a refusal: used where a wrong value must not be quietly replaced. */
export function checkSettings(raw: unknown): Settings {
  if (!isRecord(raw)) throw new ShellError("invalid", "Those aren't settings.");
  const m = raw.kidDailyMinutes;
  if (typeof m !== "number" || !Number.isInteger(m) || m < 0 || m > MAX_KID_MINUTES)
    throw new ShellError("invalid", "Daily minutes must be a whole number from 0 to 1440.");
  if (!SHARING.includes(raw.sharing as SharingPolicy))
    throw new ShellError("invalid", "Sharing is off or approved devices only.");
  const d = raw.kidDrawingsToAi ?? false;
  if (typeof d !== "boolean") throw new ShellError("invalid", "Sending drawings is on or off.");
  const profile = raw.buildProfile ?? DEFAULT_SETTINGS.buildProfile;
  if (!BUILD_PROFILES.includes(profile as BuildProfile))
    throw new ShellError("invalid", "The build profile is quick, standard or deep.");
  const cap = raw.monthlyCapUsd ?? DEFAULT_SETTINGS.monthlyCapUsd;
  if (!goodCap(cap))
    throw new ShellError("invalid", `The monthly limit is from $0 to $${MAX_MONTHLY_CAP_USD}.`);
  const games = raw.gamesPerMonth ?? DEFAULT_SETTINGS.gamesPerMonth;
  if (!goodGames(games))
    throw new ShellError(
      "invalid",
      `Games a month is a whole number from 1 to ${MAX_GAMES_PER_MONTH}.`,
    );
  return {
    kidDailyMinutes: m,
    buildProfile: profile as BuildProfile,
    monthlyCapUsd: cap,
    gamesPerMonth: games,
    sharing: raw.sharing as SharingPolicy,
    kidDrawingsToAi: d,
    route: checkRoute(raw.route),
  };
}

function checkRoute(raw: unknown): RouteSetting {
  if (raw === undefined) return DEFAULT_SETTINGS.route;
  if (!isRecord(raw) || typeof raw.cloud !== "boolean" || typeof raw.homeBuilds !== "boolean")
    throw new ShellError("invalid", "Each way of making games is on or off.");
  return { cloud: raw.cloud, homeBuilds: raw.homeBuilds };
}

const SPEND_KEY = "spend";
export const monthOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7);

/** What builds cost in the month `now` is in; a record from an earlier month counts for nothing. */
export async function loadSpend(store: KeyValueStore, now: number): Promise<number> {
  const raw = parseJson(await store.get(SPEND_KEY));
  return isRecord(raw) &&
    raw.month === monthOf(now) &&
    typeof raw.usd === "number" &&
    Number.isFinite(raw.usd) &&
    raw.usd >= 0
    ? raw.usd
    : 0;
}

/** Adds a build's cost to this month's total (a new month starts again from nothing). */
export async function addSpend(store: KeyValueStore, now: number, usd: number): Promise<void> {
  if (!Number.isFinite(usd) || usd <= 0) return;
  const total = Math.round(((await loadSpend(store, now)) + Math.min(usd, 1000)) * 100) / 100;
  await store.set(SPEND_KEY, JSON.stringify({ month: monthOf(now), usd: total }));
}

export const loadSettings = async (store: KeyValueStore): Promise<Settings> =>
  sanitizeSettings(parseJson(await store.get("settings")));

export const saveSettings = (store: KeyValueStore, s: Settings) =>
  store.set("settings", JSON.stringify(s));

const approvalKey = (kind: ApprovalKind) => `approved/${kind}`;

/** Approved ids for one list. Damaged data means nothing is approved. */
export async function loadApprovals(store: KeyValueStore, kind: ApprovalKind): Promise<string[]> {
  if (!APPROVAL_KINDS.includes(kind)) return [];
  const raw = parseJson(await store.get(approvalKey(kind)));
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

export async function setApproval(
  store: KeyValueStore,
  kind: ApprovalKind,
  id: string,
  approved: boolean,
): Promise<string[]> {
  const ids = new Set(await loadApprovals(store, kind));
  if (approved) ids.add(id);
  else ids.delete(id);
  const next = [...ids].sort();
  await store.set(approvalKey(kind), JSON.stringify(next));
  return next;
}

const MAX_HISTORY = 500;
const MAX_TEXT = 300;

export async function loadHistory(store: KeyValueStore): Promise<HistoryEntry[]> {
  const raw = parseJson(await store.get("history"));
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is HistoryEntry =>
      isRecord(e) &&
      typeof e.at === "number" &&
      typeof e.kind === "string" &&
      typeof e.text === "string" &&
      typeof e.ok === "boolean",
  );
}

export async function addHistory(store: KeyValueStore, entry: HistoryEntry): Promise<void> {
  const all = await loadHistory(store);
  all.push({ ...entry, text: entry.text.slice(0, MAX_TEXT) });
  await store.set("history", JSON.stringify(all.slice(-MAX_HISTORY)));
}
