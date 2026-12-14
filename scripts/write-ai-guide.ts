/**
 * Writes ai-service/src/prompts/guide.generated.ts from game-lib/GUIDE.md: the guide cut into
 * sections by heading, so the AI's prompts take the guide as it is (session 14) and the device's
 * AI service needs no Markdown file at run time. tests/ai-guide.test.ts fails when it is stale:
 * run `node scripts/write-ai-guide.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export const AI_GUIDE_FILE = resolve(
  import.meta.dirname,
  "../ai-service/src/prompts/guide.generated.ts",
);

export interface GuideSection {
  readonly level: number;
  readonly title: string;
  readonly body: string;
}

/** Each heading with the text under it, up to the next heading of any level. */
export function guideSections(markdown: string): GuideSection[] {
  const out: { level: number; title: string; lines: string[] }[] = [];
  let fence = false;
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("```")) fence = !fence;
    const m = fence ? null : /^(#{1,4}) (.+)$/.exec(line);
    if (m) out.push({ level: m[1]!.length, title: m[2]!.trim(), lines: [] });
    else out.at(-1)?.lines.push(line);
  }
  return out.map((s) => ({ level: s.level, title: s.title, body: s.lines.join("\n").trim() }));
}

export function aiGuideModule(): string {
  const md = readFileSync(resolve(import.meta.dirname, "../game-lib/GUIDE.md"), "utf8");
  return `/** Written by scripts/write-ai-guide.ts from game-lib/GUIDE.md. Don't edit by hand. */\nexport const GUIDE_SECTIONS: readonly { readonly level: number; readonly title: string; readonly body: string }[] = ${JSON.stringify(guideSections(md))};\n`;
}

if (import.meta.main) {
  writeFileSync(AI_GUIDE_FILE, aiGuideModule());
  console.log(`Wrote ${AI_GUIDE_FILE}`);
}
