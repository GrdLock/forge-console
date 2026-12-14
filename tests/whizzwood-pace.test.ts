/**
 * The rivals in Whizzwood Rally are a real contest. The game's pilot (a clean racing line, no
 * mistakes, no help) races every track in every class, and the result must sit in a band:
 * not a walkover, not hopeless, stepping up from cup to cup, with a pack that stays close and
 * places that change. `pnpm games:pace` prints the same table.
 */
import { resolve } from "node:path";
import type { Bundle } from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { beforeAll, describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";
import { type PaceRun, mean, racePilot } from "../scripts/race-pace.ts";

let bundle: Bundle;
beforeAll(async () => {
  const r = await buildBundle(readGameFolder(resolve("games/whizzwood")));
  if (!r.bundle) throw new Error(r.errors.join("\n"));
  bundle = r.bundle;
});

const CUPS: Record<string, readonly string[]> = {
  acorn: ["meadow", "farm", "hills"],
  splash: ["beach", "caves", "cliffs"],
  frost: ["snow", "town", "summit"],
};
const TRACKS = Object.values(CUPS).flat();
const SEEDS = [1, 2, 3, 4];

/** What the pilot should see in each class: shares are the lead as a percentage of race time. */
const BANDS: Record<
  string,
  {
    /** Mean lead share of every track. */
    track: readonly [number, number];
    /** Mean lead share over the whole class. */
    all: readonly [number, number];
    /** The share of races the pilot wins. */
    wins: readonly [number, number];
    /** Mean finishing place. */
    place: readonly [number, number];
    /** Mean rivals within two seconds, and place changes per race. */
    near: number;
    changes: number;
  }
> = {
  // the little ones' class: the pilot usually wins, but never by a mile
  breeze: {
    track: [-14, 16],
    all: [2, 10],
    wins: [0.55, 0.92],
    place: [1, 2.2],
    near: 0.7,
    changes: 1.2,
  },
  // the middle class: a good line is about level with the field and takes the odd win
  zoom: {
    track: [-8, 10],
    all: [-1.5, 5],
    wins: [0.25, 0.75],
    place: [1.3, 3],
    near: 1.3,
    changes: 1.5,
  },
  // the hard class: a clean line alone is not enough
  blaze: {
    track: [-16, 2],
    all: [-9, -3],
    wins: [0, 0.15],
    place: [2.4, 4.6],
    near: 1.5,
    changes: 1.5,
  },
};

const results: Record<string, PaceRun[]> = {};
const raceAll = (cls: string): PaceRun[] =>
  (results[cls] ??= TRACKS.flatMap((t) => SEEDS.map((s) => racePilot(bundle, t, cls, s))));
const share = (runs: readonly PaceRun[]): number => mean(runs.map((r) => r.leadShare)) * 100;

describe("Whizzwood Rally rivals", () => {
  for (const [cls, band] of Object.entries(BANDS)) {
    describe(cls, () => {
      it("a pilot on a good line neither wins nor loses any track by a mile", () => {
        const runs = raceAll(cls);
        for (const t of TRACKS) {
          const s = share(runs.filter((r) => r.track === t));
          expect(s, `${cls} ${t}: mean lead ${s.toFixed(1)} % of the race`).toBeGreaterThanOrEqual(
            band.track[0],
          );
          expect(s, `${cls} ${t}: mean lead ${s.toFixed(1)} % of the race`).toBeLessThanOrEqual(
            band.track[1],
          );
        }
        const all = share(runs);
        expect(all, `${cls}: mean lead ${all.toFixed(1)} %`).toBeGreaterThanOrEqual(band.all[0]);
        expect(all, `${cls}: mean lead ${all.toFixed(1)} %`).toBeLessThanOrEqual(band.all[1]);
      }, 300000);

      it("the pilot wins some races and loses some, in the class's own proportion", () => {
        const runs = raceAll(cls);
        const wins = runs.filter((r) => r.place === 1).length / runs.length;
        expect(wins, `${cls}: share of races won`).toBeGreaterThanOrEqual(band.wins[0]);
        expect(wins, `${cls}: share of races won`).toBeLessThanOrEqual(band.wins[1]);
        const place = mean(runs.map((r) => r.place));
        expect(place, `${cls}: mean place`).toBeGreaterThanOrEqual(band.place[0]);
        expect(place, `${cls}: mean place`).toBeLessThanOrEqual(band.place[1]);
      }, 300000);

      it("a pack stays near the pilot and places change during the race", () => {
        const runs = raceAll(cls);
        expect(mean(runs.map((r) => r.near)), `${cls}: rivals within 2 s`).toBeGreaterThanOrEqual(
          band.near,
        );
        expect(mean(runs.map((r) => r.changes)), `${cls}: place changes`).toBeGreaterThanOrEqual(
          band.changes,
        );
      }, 300000);

      it("each cup is harder than the one before", () => {
        const runs = raceAll(cls);
        const by = (c: string): number => share(runs.filter((r) => CUPS[c]!.includes(r.track)));
        const [acorn, splash, frost] = [by("acorn"), by("splash"), by("frost")];
        const said = `${cls}: acorn ${acorn.toFixed(1)} %, splash ${splash.toFixed(1)} %, frost ${frost.toFixed(1)} %`;
        expect(frost, said).toBeLessThanOrEqual(acorn - 3);
        expect(splash, said).toBeLessThanOrEqual(acorn + 2);
        expect(frost, said).toBeLessThanOrEqual(splash + 2);
      }, 300000);
    });
  }

  it("a harder class is harder: the pilot's lead falls from breeze to zoom to blaze", () => {
    const [b, z, h] = ["breeze", "zoom", "blaze"].map((c) => share(raceAll(c)));
    expect(b!).toBeGreaterThan(z! + 2);
    expect(z!).toBeGreaterThan(h! + 2);
  }, 300000);

  it("no single race is a walkover or a rout, and every race ends", () => {
    for (const cls of Object.keys(BANDS))
      for (const r of raceAll(cls)) {
        const said = `${cls} ${r.track} seed ${r.seed}: finished in ${r.time.toFixed(0)} s, lead ${r.lead.toFixed(1)} s`;
        expect(r.time, said).toBeLessThan(400);
        expect(Math.abs(r.leadShare), said).toBeLessThan(0.3);
      }
  }, 300000);
});
