/**
 * Every string a player can see, by key (`text.json`). Code only ever names a key; the page
 * fills in numbers and other keys' text. docs/plans/session-10.md, decision 5.
 */
export type TextTable = Readonly<Record<string, string>>;

import { BUTTON_NAMES, type HintButton, type InputKind, isHintButton } from "../core/buttons.ts";

/**
 * A number, another key whose text is put in (a name, say), or a button: the page puts in what
 * the button is called on the input in use ("J" on a keyboard, "B" on a pad).
 */
export type TextArg = number | { readonly key: string } | { readonly button: HintButton };

export const isTextKey = (table: TextTable, key: unknown): key is string =>
  typeof key === "string" && Object.hasOwn(table, key);

/** `{btn:a}` in a text (or `{btn:A}`): the name of a button on the input in use. */
export const BUTTON_TOKEN = /\{btn:([a-z]+)\}/gi;

/**
 * Fills `{0}` with a number, a key's text or a button's name, `{0:time}` with seconds as m:ss,
 * `{0:s}` as "s" if not 1, and `{btn:b}` with what that button is called on `input` ("J" on a
 * keyboard, "B" on a pad; a pad's names when not given).
 */
export function formatText(
  table: TextTable,
  key: string,
  args: readonly TextArg[] = [],
  input: InputKind = "gamepad",
): string {
  const names = BUTTON_NAMES[input];
  const template = (table[key] ?? "").replace(BUTTON_TOKEN, (_, raw: string) => {
    const b = raw.toLowerCase();
    return isHintButton(b) ? names[b] : "";
  });
  return template.replace(/\{(\d+)(?::(time|s))?\}/g, (_, index: string, format?: string) => {
    const arg = args[Number(index)];
    if (arg === undefined) return "";
    if (typeof arg === "object")
      return "button" in arg ? (names[arg.button] ?? "") : (table[arg.key] ?? "");
    if (format === "time") return formatTime(arg);
    if (format === "s") return arg === 1 ? "" : "s";
    return String(Math.round(arg * 100) / 100);
  });
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const minutes = Math.floor(s / 60);
  return `${minutes}:${(s - minutes * 60).toFixed(1).padStart(4, "0")}`;
}

const LITERAL_BUTTON =
  /\b(press|hold|tap|push|use)\s+(the\s+)?(a|b|x|y|l|r|j|k|q|e|w|s|d|start|select|space|enter|esc|escape|backspace|shift|up|down|left|right)\b(?!\s*\})/i;

/**
 * Hints must name buttons through `{btn:…}`, never by a fixed name ("Press B" is wrong on a
 * keyboard, where B is J), and every `{btn:…}` must be a real button. The package check runs
 * this over `text.json`.
 */
export function textButtonProblems(table: TextTable): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(table)) {
    for (const m of value.matchAll(BUTTON_TOKEN))
      if (!isHintButton(m[1]!.toLowerCase()))
        out.push(`text "${key}" names no button: {btn:${m[1]}}`);
    const bare = value.replace(BUTTON_TOKEN, "");
    const lit = LITERAL_BUTTON.exec(bare);
    if (lit)
      out.push(
        `text "${key}" names a button by a fixed name ("${lit[0]}"): write {btn:${lit[3]!.toLowerCase().length === 1 ? lit[3]!.toLowerCase() : "…"}} so it shows the key or button in use`,
      );
  }
  return out;
}
