/**
 * Writes ai-service/src/examples/fingerprints.json: the variety check's fingerprints of the
 * reference games (hashes only, session 14), so a made game is compared with them on the device
 * without shipping their data to the AI service. tests/ai-examples.test.ts fails when it is stale:
 * run `node scripts/write-ai-examples.ts`.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildBundle } from "@forge/game-lib/build";
import { fingerprint } from "../ai-service/src/make/variety.ts";
import { readGameFolder } from "./game-folder.ts";

export const FINGERPRINTS_FILE = resolve(
  import.meta.dirname,
  "../ai-service/src/examples/fingerprints.json",
);

/** Reference games compared with every made game. Sparkwing and Wexley join once 13c and 13d land. */
export const REFERENCE_GAMES = ["lumi", "whizzwood", "tansy"] as const;

export async function fingerprintsJson(): Promise<string> {
  const prints = [];
  for (const id of REFERENCE_GAMES) {
    const built = await buildBundle(readGameFolder(resolve(import.meta.dirname, "../games", id)));
    if (!built.bundle) throw new Error(`${id} does not build: ${built.errors.join("; ")}`);
    prints.push(fingerprint(built.bundle));
  }
  return `${JSON.stringify(prints)}\n`;
}

if (import.meta.main) {
  writeFileSync(FINGERPRINTS_FILE, await fingerprintsJson());
  console.log(`wrote ${FINGERPRINTS_FILE}`);
}
