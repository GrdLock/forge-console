/**
 * The general route's sample games (session 14b, `game-lib/samples/`): each builds, passes the
 * static and type checks, and the general playtest finds nothing that blocks on any level.
 */
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  checkFrameScene,
  checkFrameScene3d,
  checkLevelScene,
  checkLevelScene3d,
  playtestGeneral,
  textProblems,
} from "@forge/game-lib";
import { buildBundle } from "@forge/game-lib/build";
import { vocabularyFor } from "@forge/game-lib/host";
import { instanceForTest } from "@forge/game-lib/testing";
import { describe, expect, it } from "vitest";
import { readGameFolder } from "../scripts/game-folder.ts";

const root = resolve("game-lib/samples");
const samples = readdirSync(root).filter((d) => !d.startsWith("."));

describe.each(samples)("sample %s", (name) => {
  it("builds and plays every level without a blocking finding", { timeout: 300_000 }, async () => {
    const r = await buildBundle(readGameFolder(resolve(root, name)));
    expect(r.errors).toEqual([]);
    const bundle = r.bundle!;
    const vocab = vocabularyFor(bundle);
    const is3d = bundle.manifest.dimension === "3d";
    const faultsOf = (scene: unknown, level: boolean) =>
      is3d
        ? (level ? checkLevelScene3d : checkFrameScene3d)(scene, vocab).faults
        : (level ? checkLevelScene : checkFrameScene)(scene, vocab).faults;
    const report = playtestGeneral(instanceForTest(bundle)(false), {
      faultsOf,
      textOf: (scene) => textProblems(scene, bundle.text),
      now: () => performance.now(),
      slowMax: 200,
      slowP95: 4,
      maxSeconds: 240,
    });
    expect(report.error).toBeUndefined();
    const rows = report.reports.map((l) => ({
      level: l.level,
      won: l.won,
      s: l.seconds,
      score: l.score,
      loose: `${l.unassisted.won ? "won" : l.unassisted.lost ? "lost" : "-"} ${l.unassisted.seconds}s hurt ${l.unassisted.hurt}`,
      p95: l.stepMs.p95,
      notes: l.findings.map((f) => `${f.blocks ? "!" : ""}${f.kind}: ${f.detail}`).join(" | "),
    }));
    console.table(rows);
    const blocking = report.reports.flatMap((l) =>
      l.findings.filter((f) => f.blocks).map((f) => `${l.level} ${f.kind}: ${f.detail}`),
    );
    expect(blocking).toEqual([]);
  });
});
