/**
 * The general route's library as the AI reads it (session 14b): the same declarations a made
 * game is type checked against, with the plumbing taken out, so the reference can't drift from
 * the library.
 */
import { FORGE_LIB_FILES } from "@forge/game-lib/build";

/** Files in reading order; the 2D or 3D only ones are left out of the other kind's reference. */
const FILES: readonly {
  readonly file: string;
  readonly as?: string;
  readonly only?: "2d" | "3d";
}[] = [
  { file: "general/runtime.d.ts" },
  { file: "general/draw.d.ts" },
  { file: "general/board.d.ts", as: "board" },
  { file: "general/body2d.d.ts", as: "body2d", only: "2d" },
  { file: "general/body3d.d.ts", as: "body3d", only: "3d" },
  { file: "general/move.d.ts", as: "move" },
  { file: "general/brain.d.ts", as: "brain" },
  { file: "general/turns.d.ts", as: "turns" },
  { file: "general/waves.d.ts", as: "waves" },
  { file: "general/beat.d.ts", as: "beat" },
  { file: "general/score.d.ts", as: "score" },
  { file: "general/menu.d.ts", as: "menu" },
  { file: "general/camera.d.ts", as: "camera" },
  { file: "general/clock.d.ts", as: "clock" },
];

/** Declarations a game never uses itself. */
const HIDDEN =
  /^export (?:declare )?(?:interface|type|const|function) (?:GeneralUnderTest|GeneralSave|CustomDefinition|Builder2D|Builder3D|Drawn2D|builder2d|builder3d|cleanGeneralSave|createCustomRuntime|tickTimers)\b/;

function tidy(text: string, dimension: "2d" | "3d"): string {
  const blocks: string[] = [];
  let block: string[] = [];
  const flush = () => {
    const body = block.filter((l) => !/^\s*(?:\/\*\*|\*|\*\/)/.test(l)).join("\n");
    const hide =
      !body.trim() ||
      HIDDEN.test(body.trimStart()) ||
      /^export \{\};?$/.test(body.trim()) ||
      (dimension === "2d" &&
        /^export interface (?:World3D|Block3D|Draw3D|ObjectOptions|Camera3D)\b/.test(
          body.trimStart(),
        )) ||
      (dimension === "3d" &&
        /^export interface (?:World2D|Draw2D|SpriteOptions|Camera2D)\b/.test(body.trimStart()));
    if (!hide) blocks.push(block.join("\n"));
    block = [];
  };
  let depth = 0;
  let comment = false;
  for (const line of text.split("\n")) {
    if (/^import .*;$/.test(line)) continue;
    block.push(line);
    if (line.startsWith("/**")) comment = true;
    if (line.trimEnd().endsWith("*/")) {
      const ended = comment;
      comment = false;
      if (ended) continue;
    }
    if (comment) continue;
    for (const c of line) depth += c === "{" ? 1 : c === "}" ? -1 : 0;
    if (depth === 0 && /[;}]$/.test(line.trimEnd())) flush();
  }
  flush();
  return blocks
    .join("\n")
    .replace(/export declare /g, "")
    .replace(/^export /gm, "")
    .replace(/ {4}/g, "  ");
}

const cache = new Map<string, string>();

export function libraryReference(dimension: "2d" | "3d"): string {
  const hit = cache.get(dimension);
  if (hit) return hit;
  const parts = FILES.filter((f) => !f.only || f.only === dimension).map(({ file, as }) => {
    const text = FORGE_LIB_FILES[file];
    if (text === undefined) throw new Error(`no declarations for ${file}`);
    const head = as
      ? `// ---- ${as}: use as ${as}.name (types: import { type Name } from "forge:lib")`
      : "";
    return `${head}\n${tidy(text, dimension)}`.trim();
  });
  const out = `\`\`\`ts\n${parts.join("\n\n")}\n\`\`\``;
  cache.set(dimension, out);
  return out;
}
