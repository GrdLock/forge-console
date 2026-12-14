/**
 * The library guide (`game-lib/GUIDE.md`) as the AI's prompts use it: sections by heading, so a
 * change to the guide reaches the AI with no copy to keep in step.
 */
import { GUIDE_SECTIONS } from "./guide.generated.ts";

const find = (prefix: string) => {
  const i = GUIDE_SECTIONS.findIndex((s) => s.title.startsWith(prefix));
  if (i < 0) throw new Error(`the guide has no section "${prefix}"`);
  return i;
};

/** One section's text with its heading (no subsections). */
export function guideSection(prefix: string): string {
  const s = GUIDE_SECTIONS[find(prefix)]!;
  return `${"#".repeat(s.level)} ${s.title}\n\n${s.body}`.trim();
}

/** A section and every section under it, up to the next heading of its level or higher. */
export function guideTree(prefix: string): string {
  const start = find(prefix);
  const level = GUIDE_SECTIONS[start]!.level;
  const parts: string[] = [];
  for (let i = start; i < GUIDE_SECTIONS.length; i++) {
    const s = GUIDE_SECTIONS[i]!;
    if (i > start && s.level <= level) break;
    parts.push(`${"#".repeat(s.level)} ${s.title}\n\n${s.body}`.trim());
  }
  return parts.join("\n\n");
}

/** Every heading, for `read_guide`'s error message. */
export const guideTitles = (): string[] => GUIDE_SECTIONS.map((s) => s.title);

/** Looks a heading up loosely (case and punctuation ignored) for `read_guide`. */
export function guideLookup(query: string): string | null {
  const norm = (t: string) =>
    t
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const q = norm(query);
  if (!q) return null;
  const hit = GUIDE_SECTIONS.find((s) => norm(s.title).startsWith(q) || norm(s.title).includes(q));
  return hit ? guideTree(hit.title) : null;
}

/** Sections every family's prompt carries. */
export const GENERAL_SECTIONS = [
  "The Forge game library",
  "A package is a folder",
  "The manifest",
  "`text.json`",
  "The code",
  "What may reach the screen",
  "Art style",
  "Pictures",
  "The drawing style",
  "Strings in data files",
  "Saves",
  "How a game is tested",
  "Helper mode",
  "Checklist before",
] as const;
