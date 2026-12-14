/**
 * `pnpm games:pace [game] [--classes breeze,zoom,blaze] [--seeds 1,2,3,4] [--tracks a,b]`
 *
 * Races the game's pilot (a clean line, no mistakes, no help) against the rivals on every track
 * of a racing game and prints, per track, the finishing places, the lead at the finish (seconds,
 * negative = behind) and how close the pack stayed; then per cup. A good-line pilot should neither
 * win every track by a mile nor lose every one: see tests/whizzwood-pace.test.ts for the bands.
 */
import { resolve } from "node:path";
import { buildBundle } from "@forge/game-lib/build";
import { readGameFolder } from "./game-folder.ts";
import { type PaceRun, mean, racePilot } from "./race-pace.ts";

const args = process.argv.slice(2);
const flag = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};
const game = args[0] && !args[0].startsWith("--") ? args[0] : "whizzwood";
const classes = flag("classes", "breeze,zoom,blaze").split(",");
const seeds = flag("seeds", "1,2,3,4").split(",").map(Number);

const built = await buildBundle(readGameFolder(resolve("games", game)));
if (!built.bundle) throw new Error(built.errors.join("\n"));
const bundle = built.bundle;
const cups = bundle.data["data/cups.json"] as {
  order: string[];
  cups: Record<string, { tracks: string[]; pace?: number }>;
};
const tracks = flag("tracks", cups.order.flatMap((c) => cups.cups[c]!.tracks).join(",")).split(",");

for (const cls of classes) {
  console.log(`\n== ${cls}  (pilot, seeds ${seeds.join(",")})`);
  console.log(
    "track     places      lead s (mean)  lead %   changes  within 2 s  two+ rivals near",
  );
  const all = new Map<string, PaceRun[]>();
  for (const track of tracks) {
    const runs = seeds.map((seed) => racePilot(bundle, track, cls, seed));
    all.set(track, runs);
    console.log(
      `${track.padEnd(9)} ${runs
        .map((r) => r.place)
        .join("")
        .padEnd(10)} ${mean(runs.map((r) => r.lead))
        .toFixed(1)
        .padStart(
          8,
        )}      ${(mean(runs.map((r) => r.leadShare)) * 100).toFixed(1).padStart(6)}  ${mean(
        runs.map((r) => r.changes),
      )
        .toFixed(1)
        .padStart(7)}  ${mean(runs.map((r) => r.near))
        .toFixed(1)
        .padStart(9)}  ${(mean(runs.map((r) => r.pack)) * 100).toFixed(0).padStart(10)}%`,
    );
  }
  for (const c of cups.order) {
    const runs = cups.cups[c]!.tracks.flatMap((t) => all.get(t) ?? []);
    console.log(
      `  cup ${c.padEnd(7)} mean place ${mean(runs.map((r) => r.place)).toFixed(2)}  lead ${mean(
        runs.map((r) => r.lead),
      ).toFixed(1)} s (${(mean(runs.map((r) => r.leadShare)) * 100).toFixed(1)} %)`,
    );
  }
}
