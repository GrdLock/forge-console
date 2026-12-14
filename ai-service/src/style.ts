/**
 * The art style of a game comes from the request (session 13d, C2). Cartoon is one choice, never
 * the default. `styleHint` is a small keyword table: it tells the plan step what the request
 * suggests, and fills the plan's style when a provider leaves it out.
 */

export const PLAN_STYLES = [
  "cartoon",
  "realistic",
  "gritty",
  "pixel",
  "painterly",
  "dark",
  "minimal",
  "custom",
] as const;
export type PlanStyle = (typeof PLAN_STYLES)[number];

export interface StyleHint {
  readonly style: Exclude<PlanStyle, "custom">;
  /** A few words on what in the request pointed there (an era, a named look). */
  readonly note: string;
}

/** Most specific first: the first row that matches wins. */
const TABLE: readonly { re: RegExp; style: StyleHint["style"]; note: (m: string) => string }[] = [
  {
    re: /\b(8|16)[- ]?bit\b|\bpixel(ated| art|y)?\b|\bretro\b|\bchiptune\b/i,
    style: "pixel",
    note: () => "pixel art",
  },
  {
    re: /\b(ww ?(i|ii|1|2)|world war( one| two| i| ii| 1| 2)?|19[0-9]0s|19[0-9][0-9]\b|victorian|medieval|wild west|roman)\b/i,
    style: "realistic",
    note: (m) => `${m} period`,
  },
  {
    re: /\b(noir|horror|haunted|creepy|spooky|gothic|eerie)\b/i,
    style: "dark",
    note: (m) => m.toLowerCase(),
  },
  {
    re: /\b(gritty|grimy|rust(y|-belt)?|industrial|post-?apocalyptic|dystopian)\b/i,
    style: "gritty",
    note: (m) => m.toLowerCase(),
  },
  {
    re: /\b(realistic|photo-?real|lifelike|real-looking|simulation|sim)\b/i,
    style: "realistic",
    note: () => "realistic",
  },
  {
    re: /\b(painted|painterly|watercolou?r|storybook|hand-?drawn|oil painting)\b/i,
    style: "painterly",
    note: (m) => m.toLowerCase(),
  },
  {
    re: /\b(minimal(ist)?|flat|simple shapes|geometric)\b/i,
    style: "minimal",
    note: () => "minimal",
  },
  { re: /\b(cartoon(y)?|cute|kawaii|silly|goofy)\b/i, style: "cartoon", note: () => "cartoon" },
];

/** What the request suggests about its look, or null when it says nothing about it. */
export function styleHint(request: string): StyleHint | null {
  for (const row of TABLE) {
    const m = row.re.exec(request);
    if (m) return { style: row.style, note: row.note(m[0]).slice(0, 40) };
  }
  return null;
}
