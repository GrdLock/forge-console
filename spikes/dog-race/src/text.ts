/**
 * Every string a player can see, by key. In a real game package this is `text.json`, screened
 * by the kid-mode filter before play; code only ever names a key (docs/plans/session-10.md,
 * decision 5).
 */
export const TEXT = {
  title: "Bone Dash",
  "hud.lap": "Lap {0} of {1}",
  "hud.place": "Place {0} of {1}",
  "hud.bones": "Bones {0}",
  "hud.time": "{0:time}",
  "race.countdown": "{0}",
  "race.go": "Go!",
  "race.finished": "You finished in place {0}!",
  "results.title": "Results",
  "results.row": "{0}. {1}  {2:time}",
  "results.row.racing": "{0}. {1}  still running",
  "hint.restart": "Press Start to race again",
  "hint.controls": "Arrows or WASD to run and steer. Grab bones for a burst of speed!",
  "name.player": "You",
  "name.pepper": "Pepper",
  "name.biscuit": "Biscuit",
  "name.rocket": "Rocket",
  "name.car": "Red Car",
} as const;

export type TextKey = keyof typeof TEXT;
export type TextTable = Readonly<Record<string, string>>;

/** A number, or another key whose text is put in (a racer's name, say). */
export type TextArg = number | { readonly key: TextKey };

export const isTextKey = (table: TextTable, key: unknown): key is TextKey =>
  typeof key === "string" && Object.hasOwn(table, key);

/** Fills `{0}` with a number or a key's text, and `{0:time}` with seconds as m:ss.t. */
export function formatText(table: TextTable, key: string, args: readonly TextArg[] = []): string {
  const template = table[key] ?? "";
  return template.replace(/\{(\d+)(?::(time))?\}/g, (_, index: string, format?: string) => {
    const arg = args[Number(index)];
    if (arg === undefined) return "";
    if (typeof arg === "object") return table[arg.key] ?? "";
    if (format === "time") return formatTime(arg);
    return String(Math.round(arg * 100) / 100);
  });
}

function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const minutes = Math.floor(s / 60);
  const rest = s - minutes * 60;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}
