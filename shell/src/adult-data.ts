/**
 * Small adult-owned records: settings, approved lists and the kid-mode activity history. All of
 * them live in the adult store; shell main only reaches them for an adult (see handler.ts).
 * Damaged or missing data falls back to the strict defaults.
 */
import type { KeyValueStore } from "@forge/platform";
import { ShellError, isRecord, parseJson } from "./errors.ts";
import {
  APPROVAL_KINDS,
  type ApprovalKind,
  type HistoryEntry,
  type Settings,
  type SharingPolicy,
} from "./protocol.ts";

export const MAX_KID_MINUTES = 24 * 60;
export const DEFAULT_SETTINGS: Settings = {
  kidDailyMinutes: 60,
  sharing: "off",
  kidDrawingsToAi: false,
};

const SHARING: readonly SharingPolicy[] = ["off", "approved-devices"];

export function sanitizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return DEFAULT_SETTINGS;
  const m = raw.kidDailyMinutes;
  return {
    kidDailyMinutes:
      typeof m === "number" && Number.isInteger(m) && m >= 0 && m <= MAX_KID_MINUTES
        ? m
        : DEFAULT_SETTINGS.kidDailyMinutes,
    sharing: SHARING.includes(raw.sharing as SharingPolicy)
      ? (raw.sharing as SharingPolicy)
      : DEFAULT_SETTINGS.sharing,
    kidDrawingsToAi: raw.kidDrawingsToAi === true,
  };
}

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
  return { kidDailyMinutes: m, sharing: raw.sharing as SharingPolicy, kidDrawingsToAi: d };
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
