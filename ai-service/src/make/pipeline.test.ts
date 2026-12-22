import type { LooksFile } from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { paintOne } from "../art/core.ts";
import type { PainterPool } from "../art/runner.ts";
import { pictureStore } from "../art/store.ts";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import { testDesign } from "../testing/design.ts";
import { LEVEL_ROWS, foundationDraft, levelFile } from "../testing/platformer-draft.ts";
import { type Call, type TaskScript, scriptedDeps } from "../testing/scripted-tasks.ts";
import { AiError, type Mode } from "../types.ts";
import type { Design } from "./design.ts";
import type { MakeEvent } from "./events.ts";
import {
  type BuildCheckpoint,
  STUCK_AFTER,
  buildGame,
  designGame,
  factsProblems,
  planOf,
} from "./pipeline.ts";
import { PROFILES } from "./profiles.ts";
import { designTools, type DesignState } from "./design-tools.ts";

const profile = {
  ...PROFILES.quick,
  levels: [3, 4] as const,
  levelSeconds: 20,
  flatSubmits: 0,
  parallel: 1,
};

const ART = ["data/looks.json", "data/tiles.json", "data/backgrounds.json"];

/** The art task, which draws what the fixture's foundation has. */
const artScript: TaskScript = () => [
  ...ART.map((path): Call => ["write_data", { path, json: foundationDraft().files[path]!.value }]),
  ["submit_art", {}],
];

/** The foundation task: the fixture's words (its code and style are written by the skeleton). */
function foundationScript(
  mode: "adult" | "kid" = "adult",
  text?: Record<string, string>,
): TaskScript {
  return () => {
    const d = foundationDraft(mode);
    const calls: Call[] = [["write_text", { entries: { ...d.text, ...text } }]];
    for (const [path, f] of Object.entries(d.files))
      if (!ART.includes(path)) calls.push(["write_data", { path, json: f.value }]);
    calls.push(["submit_foundation", {}]);
    return calls;
  };
}

/** A level task: reads its path from the prompt and writes a level the bot can finish. */
function levelScript(bad: (id: string) => boolean = () => false): TaskScript {
  return (prompt) => {
    const path = /Write it to (data\/levels\/[a-z0-9.-]+\.json)/.exec(prompt)![1]!;
    const id = path.slice("data/levels/".length, -5);
    // a broken level: its theme isn't in tiles.json, so the scene check refuses what it draws
    const level = {
      ...levelFile(`level.${id}.title`, LEVEL_ROWS),
      ...(bad(id) ? { theme: "nowhere" } : {}),
    };
    return [
      ["write_text", { entries: { [`level.${id}.title`]: `Floor ${id}` } }],
      ["write_data", { path, json: level }],
      ["playtest_level", {}],
      ["submit_level", {}],
    ];
  };
}

const fixScript: TaskScript = () => [["submit_fix", {}]];

describe("building a game package", () => {
  it("builds foundation, then each level, then checks, with events and checkpoints", async () => {
    const deps = scriptedDeps(
      { art: artScript, foundation: foundationScript(), level: levelScript(), fix: fixScript },
      inProcessPlaytester(),
    );
    const events: MakeEvent[] = [];
    const checkpoints: BuildCheckpoint[] = [];
    const result = await buildGame(deps, {
      design: testDesign(),
      mode: "adult",
      profile,
      onEvent: (e) => events.push(e),
      onCheckpoint: (c) => checkpoints.push(structuredClone(c)),
    });
    expect(result.bundle.manifest.id).toBe("tower-knight");
    expect(Object.keys(result.bundle.data).filter((p) => p.startsWith("data/levels/"))).toEqual([
      "data/levels/01-gate.json",
      "data/levels/02-stairs.json",
      "data/levels/03-bell.json",
    ]);
    expect(result.report.levels.every((l) => l.won)).toBe(true);
    // previews are handed out beside the work, so only their number and order are fixed
    const early = ["first-level-playable", "preview"];
    expect(events.map((e) => e.kind).filter((k) => early.includes(k))[0]).toBe(
      "first-level-playable",
    );
    expect(events.filter((e) => e.kind === "preview").at(-1)).toMatchObject({
      levels: 3,
      ok: true,
    });
    expect(events.map((e) => e.kind).filter((k) => !early.includes(k))).toEqual([
      "foundation",
      "level",
      "level-ready",
      "level",
      "level-ready",
      "level",
      "level-ready",
      "checking",
      "ready",
    ]);
    expect(checkpoints.at(-1)?.stage).toBe("done");
    expect(deps.runs.map((r) => r.step).filter((x) => x !== "art")).toEqual([
      "foundation",
      "level",
      "level",
      "level",
    ]);
    expect(deps.runs.filter((r) => r.step === "art")).toHaveLength(1);
    expect(result.bundle.sources["src/main.ts"]).toContain(
      'definePlatformer({ player: "knight" })',
    );
    expect(JSON.stringify(result.bundle.data["data/tiles.json"])).toContain("#4a4a52");
    expect(result.report.warnings.filter((w) => /stand-in/.test(w))).toEqual([]);
  }, 120000);

  it("starts no fix round once a dollar cap is spent, and still finishes the game", async () => {
    const run = async (maxUsd?: number) => {
      const deps = scriptedDeps(
        { art: artScript, foundation: foundationScript(), level: levelScript(), fix: fixScript },
        inProcessPlaytester(),
      );
      const result = await buildGame(deps, {
        design: testDesign({ expect: [{ fact: "levels", op: ">=", value: 9 }] }),
        mode: "adult",
        profile,
        ...(maxUsd === undefined ? {} : { maxUsd }),
      });
      return { deps, result };
    };
    const free = await run();
    expect(free.deps.runs.filter((r) => r.step === "fix").length).toBeGreaterThan(0);
    // each scripted step costs $0.01: the cap is spent long before the fix rounds
    const capped = await run(0.02);
    expect(capped.deps.runs.filter((r) => r.step === "fix")).toHaveLength(0);
    expect(capped.result.bundle.manifest.id).toBe("tower-knight");
    expect(capped.result.report.levels).toHaveLength(3);
  }, 120000);

  it("on the local profile, a playtest that would pass submit_level is the submit", async () => {
    const neverSubmits: TaskScript = (prompt, stronger) =>
      levelScript()(prompt, stronger).filter(([name]) => name !== "submit_level");
    const run = (p: typeof profile) =>
      buildGame(
        scriptedDeps(
          { art: artScript, foundation: foundationScript(), level: neverSubmits, fix: fixScript },
          inProcessPlaytester(),
        ),
        { design: testDesign(), mode: "adult", profile: p },
      );
    const local = await run({ ...profile, id: "local" });
    expect(local.report.levels).toHaveLength(3);
    expect(local.report.levels.every((l) => l.won)).toBe(true);
    // a cloud model's playtest is only a playtest: the level is never accepted
    await expect(run(profile)).rejects.toThrow();
  }, 120000);

  it("keeps a game that plays but has less than its plan promised, once no fix round is left", async () => {
    const deps = scriptedDeps(
      { art: artScript, foundation: foundationScript(), level: levelScript(), fix: fixScript },
      inProcessPlaytester(),
    );
    const result = await buildGame(deps, {
      design: testDesign({ expect: [{ fact: "levels", op: ">=", value: 9 }] }),
      mode: "adult",
      profile,
    });
    // it was asked to mend it first
    expect(deps.runs.filter((r) => r.step === "fix")).toHaveLength(profile.fixRounds);
    expect(result.report.warnings.join()).toContain("the request implies levels >= 9");
    expect(result.report.levels).toHaveLength(3);
  }, 120000);

  it("has artists draw the cast beside the levels, and keeps their code for a resume", async () => {
    const here: PainterPool = {
      paint: async (jobs) =>
        jobs.map((j) =>
          paintOne(
            j,
            (source) => new Function("art", `${source}; paint(art);`) as never,
            (b) => new Uint8Array(deflateSync(b)),
          ),
        ),
    };
    const paint: TaskScript = (prompt) => {
      const parts = [...prompt.matchAll(/^- (p\d+):/gm)].map(
        ([, p]) =>
          `art.part("${p}", { pivot: [5, 5], z: 1 }, () => { art.shape(art.ellipse(art.width / 2, art.height / 2, 8, 8), { color: "#aa6633" }); });`,
      );
      const code = `function paint(art) { ${parts.join(" ")} }`;
      return [
        ["paint", { code }],
        ["paint", { code }],
        ["finish", {}],
      ];
    };
    const build = async (
      checkpoint?: BuildCheckpoint,
      fix: TaskScript = fixScript,
      design = testDesign(),
    ) => {
      const deps = {
        ...scriptedDeps(
          {
            art: artScript,
            foundation: foundationScript(),
            level: levelScript(),
            fix,
            paint,
          },
          inProcessPlaytester(),
        ),
        artist: { painter: here, store: pictureStore() },
      };
      const events: MakeEvent[] = [];
      const checkpoints: BuildCheckpoint[] = [];
      const result = await buildGame(deps, {
        design,
        mode: "adult",
        profile,
        ...(checkpoint ? { checkpoint } : {}),
        onEvent: (e) => events.push(e),
        onCheckpoint: (c) => checkpoints.push(structuredClone(c)),
      });
      return { deps, events, checkpoints, result };
    };
    const first = await build();
    const drawn = first.deps.runs.filter((r) => r.step === "paint").length;
    expect(drawn).toBeGreaterThan(0);
    expect(first.events.filter((e) => e.kind === "painted")).toHaveLength(drawn);
    expect(Object.keys(first.checkpoints.at(-1)!.drawings!)).toHaveLength(drawn);
    expect(Object.keys(first.result.bundle.assets).length).toBeGreaterThan(0);

    const again = await build({ ...first.checkpoints.at(-1)!, stage: "checks" });
    expect(again.deps.runs.filter((r) => r.step === "paint")).toHaveLength(0);
    expect(again.result.bundle.assets).toEqual(first.result.bundle.assets);

    // a fix round that makes the hero another shape gets it drawn again, and only it
    const wants = testDesign({ expect: [{ fact: "levels", op: ">=", value: 9 }] });
    const path = "data/looks.json";
    const looks = first.checkpoints.at(-1)!.draft!.files[path]!.value as LooksFile;
    const hero = Object.keys(first.checkpoints.at(-1)!.drawings!)[0]!;
    const changed =
      (how: (look: LooksFile[string]) => unknown): TaskScript =>
      () => [
        [
          "patch_data",
          {
            path,
            ops: [{ op: "replace", path: `/${hero}`, value: how(structuredClone(looks[hero]!)) }],
          },
        ],
        ["submit_fix", {}],
      ];
    const taller = await build(
      undefined,
      changed((l) => ({
        ...l,
        parts: [...l.parts, { shapes: [{ t: "circle", x: 0, y: -3, r: 0.5, fill: "#ff0000" }] }],
      })),
      wants,
    );
    expect(taller.deps.runs.filter((r) => r.step === "paint")).toHaveLength(drawn + 1);
    // another colour only, and the drawing still fits
    const red = await build(
      undefined,
      changed((l) =>
        JSON.parse(JSON.stringify(l).replace(/"fill":"#[0-9a-f]{6}"/g, '"fill":"#ff0000"')),
      ),
      wants,
    );
    expect(red.deps.runs.filter((r) => r.step === "paint")).toHaveLength(drawn);
  }, 120000);

  it("resumes from a checkpoint without redoing what was done", async () => {
    const first = scriptedDeps(
      { art: artScript, foundation: foundationScript(), level: levelScript(), fix: fixScript },
      inProcessPlaytester(),
    );
    const checkpoints: BuildCheckpoint[] = [];
    const whole = await buildGame(first, {
      design: testDesign(),
      mode: "adult",
      profile,
      onCheckpoint: (c) => checkpoints.push(structuredClone(c)),
    });
    const afterTwo = checkpoints.find((c) => c.stage === "levels" && c.level === 2)!;
    const second = scriptedDeps({ level: levelScript(), fix: fixScript }, inProcessPlaytester());
    const events: MakeEvent[] = [];
    const resumed = await buildGame(second, {
      design: testDesign(),
      mode: "adult",
      profile,
      checkpoint: afterTwo,
      onEvent: (e) => events.push(e),
    });
    expect(second.runs.map((r) => r.step)).toEqual(["level"]);
    expect(events[0]?.kind).toBe("resumed");
    expect(resumed.bundle.manifest.code).toBe(whole.bundle.manifest.code);
    expect(resumed.bundle.data).toEqual(whole.bundle.data);
  }, 120000);

  it("drops a level that never works and keeps the game when enough are left", async () => {
    const design = testDesign({
      levels: [
        ...testDesign().levels,
        { ...testDesign().levels[2]!, id: "roof", name: "The Roof", signature: "wind" },
      ],
    });
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: levelScript((id) => id === "02-stairs"),
        fix: fixScript,
      },
      inProcessPlaytester(),
    );
    const events: MakeEvent[] = [];
    const result = await buildGame(deps, {
      design,
      mode: "adult",
      profile,
      onEvent: (e) => events.push(e),
    });
    expect(result.report.dropped).toEqual(["stairs"]);
    expect(events.some((e) => e.kind === "level-dropped")).toBe(true);
    // the failed level was tried twice, the second time on the stronger model
    const stairs = deps.runs.filter((r) => r.prompt.includes("02-stairs.json"));
    expect(stairs.map((r) => r.stronger)).toEqual([false, true]);
  }, 180000);

  it("fails when too few levels work", async () => {
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: levelScript((id) => id !== "01-gate"),
        fix: fixScript,
      },
      inProcessPlaytester(),
    );
    await expect(buildGame(deps, { design: testDesign(), mode: "adult", profile })).rejects.toThrow(
      /needs 3/,
    );
  }, 180000);

  it("refuses a flat level on its early submits, then takes it with a warning", async () => {
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: (prompt) => [...levelScript()(prompt, false), ["submit_level", {}]],
        fix: fixScript,
      },
      inProcessPlaytester(),
    );
    const result = await buildGame(deps, {
      design: testDesign(),
      mode: "adult",
      profile: { ...profile, flatSubmits: 1 },
    });
    const first = deps.runs.find((r) => r.step === "level")!;
    expect(first.results.find((r) => r.startsWith("submit_level"))).toMatch(
      /ERROR Not accepted\. A flat level/,
    );
    expect(first.results.at(-1)).toMatch(/^submit_level: Accepted/);
    expect(result.report.warnings.some((w) => /flat/.test(w))).toBe(true);
  }, 120000);

  it("hands out the first level once the bot finishes it, while its task still makes it richer", async () => {
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: (prompt) => [...levelScript()(prompt, false), ["submit_level", {}]],
        fix: fixScript,
      },
      inProcessPlaytester(),
    );
    const events: MakeEvent[] = [];
    const levelsPlayed: number[] = [];
    await buildGame(deps, {
      design: testDesign(),
      mode: "adult",
      profile: { ...profile, flatSubmits: 1 },
      onEvent: (e) => events.push(e),
      onPreview: (p) => levelsPlayed.push(p.levels.length),
    });
    const first = deps.runs.find((r) => r.step === "level")!;
    // the first playtest already finds it finished: the model is told to submit, not to polish
    expect(first.results[first.results.findIndex((r) => r.startsWith("playtest_level"))]).toMatch(
      /only flat findings are left\. Fix what you can in a few edits, then submit/,
    );
    expect(first.results.find((r) => r.startsWith("submit_level"))).toMatch(/ERROR Not accepted/);
    // handed out twice with one level: the version the bot finished, then the accepted one
    expect(levelsPlayed.filter((n) => n === 1).length).toBe(2);
    expect(events.filter((e) => e.kind === "first-level-playable")).toHaveLength(1);
  }, 120000);

  it("gives the first level to the stronger model once its first try fails the bot three times in a row", async () => {
    // a pit too wide to jump: the bot can't reach the goal
    const pit = LEVEL_ROWS.map((r, y) =>
      y >= 5 ? `${r.slice(0, 12)}${" ".repeat(20)}${r.slice(32)}` : r,
    );
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: (prompt, stronger) => {
          const calls = levelScript()(prompt, stronger);
          if (stronger || !prompt.includes("01-gate")) return calls;
          const path = "data/levels/01-gate.json";
          return [
            ["write_text", { entries: { "level.01-gate.title": "Floor 01-gate" } }],
            ["write_data", { path, json: levelFile("level.01-gate.title", pit) }],
            ["playtest_level", {}],
            ["playtest_level", {}],
            ["playtest_level", {}],
            ["playtest_level", {}],
          ];
        },
        fix: fixScript,
      },
      inProcessPlaytester(),
    );
    const result = await buildGame(deps, { design: testDesign(), mode: "adult", profile });
    const [first, second] = deps.runs.filter((r) => r.step === "level");
    expect(first!.stronger).toBe(false);
    // the third playtest ends the try; the fourth is never made
    expect(first!.results.filter((r) => r.startsWith("playtest_level"))).toHaveLength(STUCK_AFTER);
    expect(first!.results.at(-1)).toMatch(/has not finished this level in 3 playtests in a row/);
    expect(second!.stronger).toBe(true);
    expect(second!.prompt).toContain("01-gate");
    expect(result.report.levels.find((l) => l.level === "01-gate")?.won).toBe(true);
  }, 120000);

  it("never throws away a first level the bot has finished, however often a later edit breaks it", async () => {
    const pit = LEVEL_ROWS.map((r, y) =>
      y >= 5 ? `${r.slice(0, 12)}${" ".repeat(20)}${r.slice(32)}` : r,
    );
    const path = "data/levels/01-gate.json";
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: (prompt, stronger) => {
          const calls = levelScript()(prompt, stronger);
          if (!prompt.includes(`Write it to ${path}`)) return calls;
          const broken: Call = [
            "write_data",
            { path, json: levelFile("level.01-gate.title", pit) },
          ];
          return [
            ...calls.slice(0, -1),
            broken,
            ["playtest_level", {}],
            ["playtest_level", {}],
            ["playtest_level", {}],
            ["write_data", { path, json: levelFile("level.01-gate.title") }],
            ["submit_level", {}],
          ];
        },
        fix: fixScript,
      },
      inProcessPlaytester(),
    );
    await buildGame(deps, { design: testDesign(), mode: "adult", profile });
    const gate = deps.runs.filter(
      (r) => r.step === "level" && r.prompt.includes(`Write it to ${path}`),
    );
    expect(gate).toHaveLength(1);
    expect(gate[0]!.results.some((r) => /in a row/.test(r))).toBe(false);
    expect(gate[0]!.results.at(-1)).toMatch(/^submit_level: Accepted/);
  }, 120000);

  it("plays again a level a fix round edits, so a fix for something else can't break it", async () => {
    const pit = LEVEL_ROWS.map((r, y) =>
      y >= 5 ? `${r.slice(0, 12)}${" ".repeat(20)}${r.slice(32)}` : r,
    );
    const path = "data/levels/01-gate.json";
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript(),
        level: levelScript(),
        // the problem is a fact no level is named for; the fix breaks the first level anyway
        fix: () => [
          ["write_data", { path, json: levelFile("level.01-gate.title", pit) }],
          ["submit_fix", {}],
        ],
      },
      inProcessPlaytester(),
    );
    const result = await buildGame(deps, {
      design: testDesign({ expect: [{ fact: "levels", op: ">=", value: 9 }] }),
      mode: "adult",
      profile,
    });
    const fix = deps.runs.find((r) => r.step === "fix")!;
    expect(fix.results.at(-1)).toMatch(
      /^submit_fix: ERROR Not accepted\.\nLevel 01-gate: the bot did not finish it/,
    );
    // the broken edit was never kept: the first level is still there and still won
    expect(result.report.levels.find((l) => l.level === "01-gate")?.won).toBe(true);
  }, 120000);

  it("a near copy of an earlier game goes to the fix rounds, and fails the build if it stays", async () => {
    const scripts = {
      art: artScript,
      foundation: foundationScript(),
      level: levelScript(),
      fix: fixScript,
    };
    const first = await buildGame(scriptedDeps(scripts, inProcessPlaytester()), {
      design: testDesign(),
      mode: "adult",
      profile,
    });
    const deps = scriptedDeps(scripts, inProcessPlaytester());
    await expect(
      buildGame(deps, {
        design: testDesign(),
        mode: "adult",
        profile,
        others: [{ ...first.report.fingerprint, id: "older" }],
      }),
    ).rejects.toThrow(/older/);
    expect(deps.runs.filter((r) => r.step === "fix").length).toBe(profile.fixRounds);
    expect(deps.runs.find((r) => r.step === "fix")!.prompt).toMatch(
      /same signatures in the same order as older/,
    );
  }, 180000);

  describe("the look check", () => {
    const pictures = {
      shots: 0,
      shoot: async (_b: unknown, s: readonly unknown[]) => (pictures.shots++, s.map(() => "AAAA")),
    };
    const verdict = (over: object = {}) => ({
      matchesRequest: "yes",
      missing: "",
      styleMatches: true,
      styleWhy: "",
      problems: [],
      unsuitable: [],
      ...over,
    });
    const run = (look: object, mode: "adult" | "kid" = "adult") => {
      const deps = {
        ...scriptedDeps(
          {
            art: artScript,
            foundation: foundationScript(mode),
            level: levelScript(),
            fix: fixScript,
            look: () => [["report_verdict", verdict(look)]],
          },
          inProcessPlaytester(),
        ),
        snapshotter: pictures,
      };
      return {
        deps,
        built: buildGame(deps, { design: testDesign(), mode, profile: { ...profile, shots: 2 } }),
      };
    };

    it("pictures go to a judge with the request; a good verdict is kept", async () => {
      const { deps, built } = run({});
      const result = await built;
      expect(result.report.look?.matchesRequest).toBe("yes");
      expect(result.pictures).toEqual(["AAAA", "AAAA"]);
      const look = deps.runs.find((r) => r.step === "look")!;
      expect(look.prompt).toMatch(/pictures are from the finished game/);
    }, 120000);

    it("a game that looks nothing like the request goes to a fix round, then stays as a warning", async () => {
      const { deps, built } = run({ matchesRequest: "no", missing: "no clock tower" });
      const result = await built;
      expect(deps.runs.filter((r) => r.step === "fix")).toHaveLength(profile.fixRounds);
      expect(deps.runs.find((r) => r.step === "fix")!.prompt).toMatch(/no clock tower/);
      expect(result.report.warnings.some((w) => /no clock tower/.test(w))).toBe(true);
    }, 180000);

    it("the look gets a fix round of its own when the others are used up", async () => {
      const deps = {
        ...scriptedDeps(
          {
            art: artScript,
            foundation: foundationScript(),
            level: levelScript(),
            fix: fixScript,
            look: () => [
              ["report_verdict", verdict({ matchesRequest: "no", missing: "no tower" })],
            ],
          },
          inProcessPlaytester(),
        ),
        snapshotter: pictures,
      };
      const result = await buildGame(deps, {
        design: testDesign(),
        mode: "adult",
        profile: { ...profile, shots: 2, fixRounds: 0 },
      });
      expect(deps.runs.filter((r) => r.step === "fix")).toHaveLength(1);
      expect(result.report.warnings.some((w) => /no tower/.test(w))).toBe(true);
    }, 180000);

    it("kid mode: a look that only misses the request is kept, with a warning", async () => {
      const { built } = run(
        { matchesRequest: "no", missing: "no tower", mismatches: ["Gate: no gate"] },
        "kid",
      );
      const result = await built;
      expect(result.report.warnings.some((w) => /no gate/.test(w))).toBe(true);
    }, 180000);

    it("a level that lacks what its name promises goes to a fix round", async () => {
      const { deps, built } = run({ mismatches: ["Conveyor Hall: no conveyors"] });
      const result = await built;
      expect(deps.runs.find((r) => r.step === "fix")!.prompt).toMatch(/no conveyors/);
      expect(result.report.warnings.some((w) => /no conveyors/.test(w))).toBe(true);
    }, 180000);

    it("kid mode: something unsuitable that stays after the fix rounds stops the game", async () => {
      const { built } = run({ unsuitable: ["a skull"] }, "kid");
      await expect(built).rejects.toThrow(/not suitable for a child/);
    }, 180000);

    it("pictures that can't be taken skip the look check with a warning", async () => {
      const deps = {
        ...scriptedDeps(
          { art: artScript, foundation: foundationScript(), level: levelScript(), fix: fixScript },
          inProcessPlaytester(),
        ),
        snapshotter: { shoot: () => Promise.reject(new Error("no window")) },
      };
      const result = await buildGame(deps, {
        design: testDesign(),
        mode: "adult",
        profile: { ...profile, shots: 2 },
      });
      expect(result.report.look).toBeNull();
      expect(result.report.warnings.some((w) => /look was not checked/.test(w))).toBe(true);
    }, 120000);

    it("with no snapshotter there is no look check, and the report says so", async () => {
      const deps = scriptedDeps(
        { art: artScript, foundation: foundationScript(), level: levelScript(), fix: fixScript },
        inProcessPlaytester(),
      );
      const result = await buildGame(deps, { design: testDesign(), mode: "adult", profile });
      expect(result.report.look).toBeNull();
      expect(deps.runs.some((r) => r.step === "look")).toBe(false);
    }, 120000);
  });

  it("stops when cancelled", async () => {
    const deps = scriptedDeps(
      { art: artScript, foundation: foundationScript() },
      inProcessPlaytester(),
    );
    const abort = new AbortController();
    abort.abort();
    await expect(
      buildGame(deps, { design: testDesign(), mode: "adult", profile, signal: abort.signal }),
    ).rejects.toThrow(/cancelled/);
  });

  it("kid mode: words the strict filter stops never reach the game, and the build fails", async () => {
    const deps = scriptedDeps(
      {
        art: artScript,
        foundation: foundationScript("kid", { "ui.start": "Load the rifle" }),
        level: levelScript(),
      },
      inProcessPlaytester(),
    );
    const err = await buildGame(deps, { design: testDesign(), mode: "kid", profile }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AiError);
    expect((err as AiError).kind).toBe("blocked");
    expect(deps.runs[0]!.results.join("\n")).toMatch(/not allowed in kid mode/);
  }, 60000);

  it("a checkpoint from one mode can't be resumed in the other", async () => {
    const cp = {
      v: 1,
      design: testDesign(),
      mode: "adult",
      profile: "quick",
      stage: "levels",
      level: 0,
      draft: foundationDraft("adult"),
      dropped: [],
      fixRound: 0,
      cost: { usd: 0, inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, turns: 0, seconds: 0 },
      steps: [],
    } satisfies BuildCheckpoint;
    const deps = scriptedDeps({ level: levelScript() }, inProcessPlaytester());
    await expect(
      buildGame(deps, { design: testDesign(), mode: "kid", profile, checkpoint: cp }),
    ).rejects.toThrow(/another mode/);
  });
});

describe("design", () => {
  const rules = {
    mode: "adult" as Mode,
    families: ["platformer"],
    signatures: () => ["slopes", "crumble", "springs", "wind", "boss"],
    levelRange: [3, 4] as const,
  };
  const propose = (design: unknown, over: Partial<typeof rules> = {}) => {
    const state: DesignState = {};
    const tool = designTools(state, { ...rules, ...over })[0]!;
    return { out: tool.run({ design }) as { content: string; isError?: boolean }, state };
  };

  it("accepts a complete design", () => {
    const { out, state } = propose(testDesign());
    expect(out.isError).toBeFalsy();
    expect(state.design?.title).toBe("Tower Knight");
  });

  it("refuses a design with no style, a short palette or a repeated signature in a row", () => {
    const noStyle = { ...testDesign(), style: undefined };
    expect(propose(noStyle).out.content).toMatch(/style/);
    const shortPalette = testDesign();
    (shortPalette.style as { palette: string[] }).palette = ["#000000", "#ffffff"];
    expect(propose(shortPalette).out.content).toMatch(/palette/);
    const repeat = testDesign();
    (repeat.levels[1] as { signature: string }).signature = "slopes";
    expect(propose(repeat).out.content).toMatch(/in a row/);
  });

  it("kid mode: no horror and gentle content only", () => {
    const horror = { ...testDesign(), family: "horror" } as Design;
    expect(
      propose(horror, { mode: "kid", families: ["platformer", "horror"] }).out.content,
    ).toMatch(/horror/);
    const scary = testDesign({
      content: {
        scary: 2,
        violence: 0,
        jumpScares: 0,
        cartoonViolence: 0,
        realisticViolence: 0,
        blood: 0,
        darkThemes: 0,
        language: 0,
      },
    });
    expect(propose(scary, { mode: "kid" }).out.content).toMatch(/content/);
  });

  it("a pixel-art 2D design must say its pixel size", () => {
    const d = testDesign();
    delete (d.style.look2d as { pixel?: number }).pixel;
    expect(propose(d).out.content).toMatch(/pixel/);
  });

  it("the design step runs on the stronger model after a failed try", async () => {
    let tries = 0;
    const deps = scriptedDeps(
      {
        design: (_p, stronger) => {
          tries++;
          return stronger ? [["propose_design", { design: testDesign() }]] : [];
        },
      },
      inProcessPlaytester(),
    );
    const out = await designGame(deps, {
      request: "A pixel-art platformer about a knight",
      mode: "adult",
      profile,
    });
    expect(out.design.title).toBe("Tower Knight");
    expect(tries).toBe(2);
    expect(deps.runs[0]!.prompt).toMatch(/pixel/);
  });

  it("the design prompt names no cartoon default and asks for a reason when no style is named", async () => {
    const deps = scriptedDeps(
      { design: () => [["propose_design", { design: testDesign() }]] },
      inProcessPlaytester(),
    );
    await designGame(deps, { request: "Make a cat platformer", mode: "adult", profile });
    const prompt = deps.runs[0]!.prompt;
    expect(prompt).toMatch(/choose one that suits the subject and say why/);
    expect(prompt).not.toMatch(/default.*cartoon|cartoon.*default/i);
  });

  it("the plan is screened again", () => {
    expect(planOf(testDesign(), "kid").title).toBe("Tower Knight");
    expect(() => planOf(testDesign({ title: "Rifle Range" }), "kid")).toThrow(/safety filter/);
  });
});

describe("facts", () => {
  const report = (facts: Record<string, number>) => ({
    level: "x",
    won: true,
    seconds: 1,
    findings: [],
    unassisted: { won: true, hurt: 0, seconds: 1 },
    depth: null,
    facts,
  });
  it("levels is counted from the game", () => {
    const d = testDesign({ expect: [{ fact: "levels", op: ">=", value: 3 }] });
    expect(factsProblems(d, [report({}), report({})]).problems).toHaveLength(1);
    expect(factsProblems(d, [report({}), report({}), report({})]).problems).toEqual([]);
    // one level dropped (a fix round can't bring it back): a warning, not a problem
    const short = factsProblems(d, [report({}), report({})], 1);
    expect(short.problems).toEqual([]);
    expect(short.warnings[0]).toMatch(/left out/);
  });
  it("a family's own word for its levels (nights, stages, tracks) counts the same way", () => {
    const d = testDesign({ expect: [{ fact: "nights", op: "==", value: 6 }] });
    // the game's own fact says 4 (two nights dropped): the levels made decide, with the allowance
    const four = Array.from({ length: 4 }, () => report({ nights: 4 }));
    const short = factsProblems(d, four, 2);
    expect(short.problems).toEqual([]);
    expect(short.warnings[0]).toMatch(/nights == 6, but the game has 4 \(2 left out/);
    expect(factsProblems(d, four).problems).toHaveLength(1);
  });
  it("a fact the request implies and the game lacks is a problem", () => {
    const d = testDesign({ expect: [{ fact: "rivals", op: ">=", value: 3 }] });
    expect(factsProblems(d, [report({ rivals: 0 })]).problems).toHaveLength(1);
    expect(factsProblems(d, [report({ rivals: 3 })]).problems).toEqual([]);
    expect(factsProblems(d, [report({})]).warnings).toHaveLength(1);
  });
});
