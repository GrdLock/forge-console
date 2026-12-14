/**
 * Builds Wexley's models: paints the textures in headless Chromium, builds every model and writes
 * `games/wexley/assets/<id>.glb`, plus `tools/models/built.json` (sizes, triangles, hashes).
 *
 *   node games/wexley/tools/models/build.ts            build everything
 *   node games/wexley/tools/models/build.ts --check    rebuild in memory, compare with the files
 *   node games/wexley/tools/models/build.ts lamplighter moth   only these
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { format, resolveConfig } from "prettier";
import { dirname, join, resolve } from "node:path";
import { type ModelSpec, stats, writeGlb } from "./glb.ts";
import { paint, type PaintJob } from "./paint.ts";
import { padClips } from "./rig.ts";
import { THREATS, THREAT_TEXTURES } from "./threats.ts";
import { PROPS, PROP_TEXTURES } from "./props.ts";

/** The limits a package model must keep (session 13d's GLB check). */
export const MODEL_LIMITS = { triangles: 30000, bytes: 4 * 1024 * 1024, texture: 1024 } as const;

const here = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const ASSETS = resolve(here, "../../assets");

export interface BuiltModel {
  id: string;
  bytes: number;
  sha256: string;
  triangles: number;
  nodes: number;
  clips: string[];
}

export async function buildModels(
  only: string[] = [],
): Promise<{ glb: Record<string, Uint8Array>; info: BuiltModel[] }> {
  const specs: ModelSpec[] = [...THREATS, ...PROPS]
    .map((f) => f())
    .filter((s) => !only.length || only.includes(s.id));
  const jobs = new Map<string, PaintJob>();
  for (const j of [...THREAT_TEXTURES, ...PROP_TEXTURES]) {
    if (jobs.has(j.id)) throw new Error(`two textures named ${j.id}`);
    if (j.size > MODEL_LIMITS.texture) throw new Error(`${j.id}: over ${MODEL_LIMITS.texture} px`);
    jobs.set(j.id, j);
  }
  const textures = await paint([...jobs.values()]);
  const glb: Record<string, Uint8Array> = {};
  const info: BuiltModel[] = [];
  for (const spec of specs) {
    if (spec.clips) padClips(spec.root, spec.clips);
    const s = stats(spec);
    if (s.triangles > MODEL_LIMITS.triangles)
      throw new Error(`${spec.id}: ${s.triangles} triangles`);
    const bytes = await writeGlb(spec, textures);
    if (bytes.length > MODEL_LIMITS.bytes) throw new Error(`${spec.id}: ${bytes.length} bytes`);
    glb[spec.id] = bytes;
    info.push({
      id: spec.id,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      triangles: s.triangles,
      nodes: s.nodes,
      clips: (spec.clips ?? []).map((c) => c.name),
    });
  }
  return { glb, info };
}

async function main() {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const only = args.filter((a) => !a.startsWith("--"));
  const t0 = Date.now();
  const { glb, info } = await buildModels(only);
  let bad = 0;
  mkdirSync(ASSETS, { recursive: true });
  for (const m of info) {
    const file = join(ASSETS, `${m.id}.glb`);
    if (check) {
      const same =
        existsSync(file) &&
        createHash("sha256").update(readFileSync(file)).digest("hex") === m.sha256;
      if (!same) {
        bad++;
        console.log(`differs: ${m.id}`);
      }
    } else writeFileSync(file, glb[m.id]!);
    console.log(
      `${m.id.padEnd(16)} ${(m.bytes / 1024).toFixed(0).padStart(6)} KB ${String(m.triangles).padStart(6)} tris  ${m.nodes} nodes  ${m.clips.join(" ")}`,
    );
  }
  const total = info.reduce((a, m) => a + m.bytes, 0);
  console.log(
    `${info.length} models, ${(total / 1024 / 1024).toFixed(2)} MB, ${Date.now() - t0} ms`,
  );
  if (!only.length) {
    // written in Prettier's own format, so the repo's format check passes
    const builtFile = join(here, "built.json");
    const text = await format(JSON.stringify(info), {
      ...(await resolveConfig(builtFile)),
      filepath: builtFile,
    });
    if (!check) writeFileSync(builtFile, text);
    else if (!existsSync(builtFile) || readFileSync(builtFile, "utf8") !== text) {
      bad++;
      console.log("differs: built.json");
    }
  }
  if (bad) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(here, "build.ts")) await main();
