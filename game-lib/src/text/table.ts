/**
 * Every string a player can see, by key (`text.json`). Code only ever names a key; the page
 * fills in numbers and other keys' text. docs/plans/session-10.md, decision 5.
 */
export type TextTable = Readonly<Record<string, string>>;

/** A number, or another key whose text is put in (a name, say). */
export type TextArg = number | { readonly key: string };

export const isTextKey = (table: TextTable, key: unknown): key is string =>
  typeof key === "string" && Object.hasOwn(table, key);

/** Fills `{0}` with a number or a key's text, `{0:time}` with seconds as m:ss, `{0:s}` as "s" if not 1. */
export function formatText(table: TextTable, key: string, args: readonly TextArg[] = []): string {
  const template = table[key] ?? "";
  return template.replace(/\{(\d+)(?::(time|s))?\}/g, (_, index: string, format?: string) => {
    const arg = args[Number(index)];
    if (arg === undefined) return "";
    if (typeof arg === "object") return table[arg.key] ?? "";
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
