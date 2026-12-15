/**
 * A game of its own through the whole pipeline (session 14b) with a scripted model: the slice
 * side by side, levels side by side, code asked for by a level, previews, resuming, and kid
 * mode's rule for previews. The game is the guide's own example.
 */
import { describe, expect, it } from "vitest";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import {
  artCalls,
  coreCalls,
  guideExample,
  levelCalls,
  plumDesign,
} from "../testing/custom-game.ts";
import { type TaskScript, scriptedDeps } from "../testing/scripted-tasks.ts";
import type { Mode } from "../types.ts";
import { artLeft } from "./art.ts";
import { designProblems, designSchema } from "./design.ts";
import type { MakeEvent } from "./events.ts";
import { adapterFor } from "./families/index.ts";
import { joinDrafts } from "./join.ts";
import {
  type BuildCheckpoint,
  type Preview,
  buildGame,
  designGame,
  firstDraft,
  kidMayPreview,
} from "./pipeline.ts";
import { PROFILES } from "./profiles.ts";
import { type BuildContext, artTools, buildTools, coreTools } from "./tools.ts";
import { callTool } from "../tools.ts";

const profile = { ...PROFILES.quick, levelSeconds: 60 };
const scripts = (
  over: Partial<Record<"core" | "art" | "level" | "fix" | "look", TaskScript>> = {},
) => ({
  core: () => coreCalls(),
  art: () => artCalls(),
  level: ((p) => levelCalls(p)) as TaskScript,
  fix: (() => [["submit_fix", {}]]) as TaskScript,
  ...over,
});
const verdict =
  (over: object = {}): TaskScript =>
  () => [
    [
      "report_verdict",
      {
        matchesRequest: "yes",
        missing: "",
        styleMatches: true,
        styleWhy: "",
        problems: [],
        unsuitable: [],
        ...over,
      },
    ],
  ];
const snapshotter = { shoot: async (_b: unknown, s: readonly unknown[]) => s.map(() => "AAAA") };

async function run(
  options: {
    mode?: Mode;
    scripts?: ReturnType<typeof scripts>;
    look?: boolean;
    checkpoint?: BuildCheckpoint;
    parallel?: number;
  } = {},
) {
  const deps = {
    ...scriptedDeps(options.scripts ?? scripts(), inProcessPlaytester()),
    ...(options.look ? { snapshotter } : {}),
  };
  const events: MakeEvent[] = [];
  const previews: Preview[] = [];
  const checkpoints: BuildCheckpoint[] = [];
  const built = buildGame(deps, {
    design: plumDesign(),
    mode: options.mode ?? "adult",
    profile: { ...profile, ...(options.parallel ? { parallel: options.parallel } : {}) },
    ...(options.checkpoint ? { checkpoint: options.checkpoint } : {}),
    onEvent: (e) => events.push(e),
    onPreview: (p) => previews.push(p),
    onCheckpoint: (c) => checkpoints.push(structuredClone(c)),
  });
  const result = await built.then(
    (value) => ({ value }),
    (error: Error) => ({ error }),
  );
  return { deps, events, previews, checkpoints, ...result } as {
    deps: typeof deps;
    events: MakeEvent[];
    previews: Preview[];
    checkpoints: BuildCheckpoint[];
    value?: Awaited<ReturnType<typeof buildGame>>;
    error?: Error;
  };
}

function contextFor(mode: Mode = "adult"): BuildContext {
  const design = plumDesign();
  const family = adapterFor(design)!;
  return {
    draft: firstDraft(design, mode, family),
    design,
    family,
    mode,
    playtester: inProcessPlaytester(),
    writable: () => true,
    flatBlocks: false,
    levelSeconds: 60,
    flatSubmits: 0,
    reports: new Map(),
  };
}

describe("the design of a game of its own", () => {
  it("is valid with its rules and sheet, and says what is missing without them", () => {
    const options = {
      signatures: [],
      families: ["custom"],
      levelRange: [3, 4] as const,
      mode: "kid" as const,
    };
    expect(designSchema.safeParse(plumDesign()).success).toBe(true);
    expect(designProblems(plumDesign(), options)).toEqual([]);
    const { custom: _c, ...bare } = plumDesign();
    void _c;
    expect(designProblems(bare, options).join(" ")).toMatch(/needs "custom"/);
  });

  it("is screened like any design: every rule and control is read in kid mode", async () => {
    const d = plumDesign();
    const bad = { ...d, custom: { ...d.custom!, rules: [...d.custom!.rules, "Blood and gore."] } };
    const deps = scriptedDeps(
      { design: () => [["propose_design", bad as unknown as Record<string, unknown>]] },
      inProcessPlaytester(),
    );
    await expect(
      designGame(deps, { request: "catch plums", mode: "kid", profile }),
    ).rejects.toThrow();
    expect(deps.runs[0]!.results[0]).toMatch(/ERROR/);
  });
});

describe("building a game of its own", () => {
  it("makes the rules and the art side by side, then the levels, and hands out previews", async () => {
    const { value, events, previews, deps } = await run();
    expect(value!.report.levels.map((l) => [l.level, l.won])).toEqual([
      ["01-orchard", true],
      ["02-windy-hill", true],
      ["03-storm", true],
    ]);
    expect(value!.bundle.manifest.family).toBe("custom");
    expect(deps.runs.map((r) => r.step).sort()).toEqual(["art", "core", "level", "level"]);
    const kinds = events.map((e) => e.kind);
    expect(kinds.indexOf("first-level-playable")).toBeLessThan(kinds.indexOf("checking"));
    expect(previews[0]!.levels).toEqual(["01-orchard"]);
    expect(previews.at(-1)!.levels).toHaveLength(3);
    // what was drawn is in the game, not the stand-ins
    expect(JSON.stringify(value!.bundle.data["data/looks.json"])).toContain("#7a2e6e");
    expect(value!.report.warnings.filter((w) => /stand-in/.test(w))).toEqual([]);
  }, 120000);

  it("a second try at the rules carries on from what the first one left", async () => {
    const { value, deps } = await run({
      scripts: scripts({
        core: (_p, stronger) => (stronger ? [["submit_core", {}]] : coreCalls().slice(0, 3)),
      }),
    });
    expect(value).toBeDefined();
    const second = deps.runs.find((r) => r.step === "core" && r.stronger)!;
    expect(second.prompt).toMatch(/An earlier try at this stopped/);
  }, 120000);

  it("what the art task leaves undone is drawn beside the levels", async () => {
    let n = 0;
    const { value, deps } = await run({
      scripts: scripts({ art: () => (n++ ? artCalls() : artCalls().slice(1, 2)) }),
    });
    expect(deps.runs.filter((r) => r.step === "art")).toHaveLength(2);
    expect(value!.report.warnings.filter((w) => /stand-in/.test(w))).toEqual([]);
  }, 120000);

  it("a level that needs the code changed gets one change, then is made", async () => {
    let asked = false;
    const { value, events, deps } = await run({
      scripts: scripts({
        level: (p) => {
          if (p.includes("03-storm.json (schema") && !asked) {
            asked = true;
            return [["needs_code", { change: "gusts that push the picker sideways" }]];
          }
          return levelCalls(p);
        },
      }),
    });
    expect(events.filter((e) => e.kind === "code")).toHaveLength(1);
    expect(deps.runs.find((r) => r.step === "fix")!.prompt).toContain("gusts that push");
    expect(value!.report.dropped).toEqual([]);
    expect(value!.report.levels).toHaveLength(3);
  }, 120000);

  it("resumes from the middle of the levels with the same game", async () => {
    const whole = await run({ parallel: 1 });
    const middle = whole.checkpoints.find((c) => c.stage === "levels" && c.built?.length === 2)!;
    const again = await run({ parallel: 1, checkpoint: middle });
    expect(again.deps.runs.map((r) => r.step)).toEqual(["level"]);
    expect(again.value!.bundle).toEqual(whole.value!.bundle);
  }, 120000);

  it("a task that fails for good stops the ones beside it", async () => {
    const { error, deps } = await run({ scripts: scripts({ core: () => [] }) });
    expect(error!.message).toMatch(/first level did not come together/);
    expect(deps.runs.some((r) => r.step === "level")).toBe(false);
  }, 60000);
});

describe("kid mode's previews", () => {
  it("with a verdict that found nothing unsuitable a kid may play", async () => {
    const { previews, events, deps } = await run({
      mode: "kid",
      look: true,
      scripts: scripts({ look: verdict() }),
    });
    expect(previews.every((p) => kidMayPreview(p.look))).toBe(true);
    expect(events.some((e) => e.kind === "first-level-playable")).toBe(true);
    // the pictures didn't change after the first look, so it was asked once, then for the whole game
    expect(deps.runs.filter((r) => r.step === "look")).toHaveLength(2);
  }, 120000);

  it("with no vision provider the preview waits for a grown-up", async () => {
    const { previews, events } = await run({ mode: "kid" });
    expect(previews.length).toBeGreaterThan(0);
    expect(previews.every((p) => p.look === null && !kidMayPreview(p.look))).toBe(true);
    expect(events.some((e) => e.kind === "first-level-playable")).toBe(false);
    expect(events.filter((e) => e.kind === "preview").every((e) => "ok" in e && !e.ok)).toBe(true);
  }, 120000);

  it("with something unsuitable in it the preview is held", async () => {
    const { previews, events } = await run({
      mode: "kid",
      look: true,
      scripts: scripts({ look: verdict({ unsuitable: ["a skull"] }) }),
    });
    expect(previews.every((p) => !kidMayPreview(p.look))).toBe(true);
    expect(events.some((e) => e.kind === "first-level-playable")).toBe(false);
  }, 120000);

  it("pictures that changed after the look are looked at again", async () => {
    let n = 0;
    const { deps } = await run({
      mode: "kid",
      look: true,
      parallel: 1,
      scripts: scripts({
        look: verdict(),
        art: () => (n++ ? artCalls() : artCalls().slice(1, 2)),
      }),
    });
    expect(deps.runs.filter((r) => r.step === "look")).toHaveLength(3);
  }, 120000);

  it("an unreadable verdict is not a yes", () => {
    expect(kidMayPreview(null)).toBe(false);
    expect(kidMayPreview({} as never)).toBe(false);
  });
});

describe("the tools of a game of its own", () => {
  it("every stand-in is valid, and the rules can be tried with only those", async () => {
    const ctx = contextFor();
    expect(artLeft(ctx.draft)).toHaveLength(6);
    const tools = [...buildTools(ctx), ...coreTools(ctx, "data/levels/01-orchard.json")];
    for (const [name, args] of coreCalls()) {
      const out = await callTool(tools, name, args);
      expect(out.isError ? out.content : "").toBe("");
    }
    expect(ctx.accepted).toBe(true);
  }, 60000);

  it("patch_code changes exact pieces, and refuses a piece that isn't there once", async () => {
    const ctx = contextFor();
    const tools = buildTools(ctx);
    for (const [name, args] of coreCalls().slice(0, 2)) await callTool(tools, name, args);
    const patch = (find: string, replace: string) =>
      callTool(tools, "patch_code", { path: "src/main.ts", edits: [{ find, replace }] });
    expect((await patch("hearts: 3,", "hearts: 5,")).isError).toBeFalsy();
    expect(ctx.draft.sources["src/main.ts"]).toContain("hearts: 5,");
    expect((await patch("nothing like this", "")).content).toMatch(/appears 0 times/);
  });

  it("code with a sentence in it, or that reaches out, is refused and can't be submitted", async () => {
    const ctx = contextFor("kid");
    const tools = [...buildTools(ctx), ...coreTools(ctx, "data/levels/01-orchard.json")];
    for (const bad of ['const words = "Hello there, friend!";', "const f = globalThis;"]) {
      for (const [name, args] of coreCalls(`${guideExample()}\n${bad}\n`)) {
        const out = await callTool(tools, name, args);
        if (name === "write_code" || name === "submit_core") expect(out.isError).toBe(true);
      }
      expect(ctx.accepted).toBeFalsy();
    }
  }, 60000);

  it("kid mode refuses a word or an art request that isn't suitable", async () => {
    const ctx = contextFor("kid");
    const tools = buildTools(ctx);
    const text = await callTool(tools, "write_text", { entries: { "hud.bad": "blood and gore" } });
    expect(text.isError).toBe(true);
    const art = await callTool(tools, "need_art", {
      kind: "looks",
      id: "bad",
      what: "a corpse covered in blood and gore",
      w: 1,
      h: 1,
    });
    expect(art.isError).toBe(true);
  });

  it("good art entries are kept when a bad one comes back", async () => {
    const ctx = contextFor();
    const out = await callTool(artTools(ctx), "write_art", {
      kind: "looks",
      entries: {
        plum: (artCalls()[0]![1].entries as Record<string, unknown>).plum,
        rock: { size: "big" },
      },
    });
    expect(out.isError).toBe(true);
    expect(artLeft(ctx.draft).map((i) => i.id)).not.toContain("plum");
    expect(artLeft(ctx.draft).map((i) => i.id)).toContain("rock");
  });

  it("joining keeps both sides' entries, and a drawing over a stand-in", () => {
    const base = contextFor().draft;
    const a = structuredClone(base);
    const b = structuredClone(base);
    const looks = (d: typeof base) => d.files["data/looks.json"]!.value as Record<string, unknown>;
    looks(a).plum = { drawn: true };
    delete a.art!["looks/plum"];
    looks(b).extra = { stand: "in" };
    b.art!["looks/extra"] = { kind: "looks", id: "extra", what: "more" };
    b.text["hud.new"] = "New";
    const joined = joinDrafts(base, [a, b]);
    expect(looks(joined)).toMatchObject({ plum: { drawn: true }, extra: { stand: "in" } });
    expect(Object.keys(joined.art!)).toContain("looks/extra");
    expect(Object.keys(joined.art!)).not.toContain("looks/plum");
    expect(joined.text["hud.new"]).toBe("New");
  });
});
