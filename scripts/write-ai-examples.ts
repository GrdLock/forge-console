/**
 * Writes ai-service/src/examples/: excerpts.json (short neutral pieces of the reference games for
 * `get_example`) and fingerprints.json, the variety check's fingerprints of the
 * reference games (hashes only, session 14), so a made game is compared with them on the device
 * without shipping their data to the AI service. tests/ai-examples.test.ts fails when it is stale:
 * run `node scripts/write-ai-examples.ts`.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildBundle } from "@forge/game-lib/build";
import { fingerprint } from "../ai-service/src/make/variety.ts";
import { type Excerpt, excerptsOf } from "./ai-excerpts.ts";
import { readGameFolder } from "./game-folder.ts";

export const FINGERPRINTS_FILE = resolve(
  import.meta.dirname,
  "../ai-service/src/examples/fingerprints.json",
);

/** Reference games compared with every made game, and the source of the examples. */
export const REFERENCE_GAMES = ["lumi", "whizzwood", "tansy", "sparkwing", "wexley"] as const;

export const EXCERPTS_FILE = resolve(
  import.meta.dirname,
  "../ai-service/src/examples/excerpts.json",
);

/** The general route's samples (session 14b): never shown to the AI, only guarded against copies. */
export const SAMPLE_GAMES = ["ember-ring", "frost-slide", "glass-run", "moss-and-stone"] as const;

async function bundles(ids: readonly string[] = REFERENCE_GAMES, folder = "../games") {
  const out = [];
  for (const id of ids) {
    const built = await buildBundle(readGameFolder(resolve(import.meta.dirname, folder, id)));
    if (!built.bundle) throw new Error(`${id} does not build: ${built.errors.join("; ")}`);
    out.push(built.bundle);
  }
  return out;
}

export async function fingerprintsJson(): Promise<string> {
  const all = [...(await bundles()), ...(await bundles(SAMPLE_GAMES, "../game-lib/samples"))];
  return `${JSON.stringify(all.map(fingerprint))}\n`;
}

/** Excerpts by family, then system. */
export async function excerptsJson(): Promise<string> {
  const byFamily: Record<string, Excerpt[]> = {};
  for (const b of await bundles()) (byFamily[b.manifest.family] ??= []).push(...excerptsOf(b));
  return `${JSON.stringify(byFamily, null, 1)}\n`;
}

export const SLOTS_FILE = resolve(import.meta.dirname, "../ai-service/src/examples/slots.json");

/**
 * The value slots of the runtime's own text, by family: each `ui.` key a reference game writes
 * with `{0}`, `{0:time}`… A made game must keep them, or its HUD shows "Time" with no time.
 */
export async function slotsJson(): Promise<string> {
  const byFamily: Record<string, Record<string, string[]>> = {};
  for (const b of await bundles()) {
    const family = (byFamily[b.manifest.family] ??= {});
    for (const [key, text] of Object.entries(b.text).sort(([x], [y]) => x.localeCompare(y))) {
      if (!key.startsWith("ui.") || family[key]) continue;
      const slots = [...new Set(text.match(/\{\d+(?::[a-z]+)?\}/g) ?? [])].sort();
      if (slots.length) family[key] = slots;
    }
  }
  return `${JSON.stringify(byFamily, null, 1)}\n`;
}

if (import.meta.main) {
  writeFileSync(FINGERPRINTS_FILE, await fingerprintsJson());
  writeFileSync(EXCERPTS_FILE, await excerptsJson());
  writeFileSync(SLOTS_FILE, await slotsJson());
  console.log(`wrote ${FINGERPRINTS_FILE}, ${EXCERPTS_FILE} and ${SLOTS_FILE}`);
}
