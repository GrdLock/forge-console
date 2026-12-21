/** Session 18: the child's levels in the AI service (design, checks, look, prompts, jobs). */
import type { Bundle } from "@forge/game-lib";
import { AXES, AXIS_NAMES, PRESETS, STRICT, type Levels } from "@forge/game-lib/content";
import { describe, expect, it } from "vitest";
import { kidNote } from "../prompts/make.ts";
import { audienceOf } from "../remote/server.ts";
import { testDesign } from "../testing/design.ts";
import { platformerDraft } from "../testing/platformer-draft.ts";
import { assemble, kidProblems } from "./assemble.ts";
import { designProblems, familyAllowed } from "./design.ts";
import { platformer } from "./families/platformer.ts";
import { kidMayPreview } from "./pipeline.ts";
import { raisedBySeen, type Verdict, verdictFindings } from "./look.ts";
import { createJobs } from "./jobs.ts";

const preset = (id: string): Levels => PRESETS.find((p) => p.id === id)!.levels;
const verdict = (over: Partial<Verdict> = {}): Verdict => ({
  matchesRequest: "yes",
  missing: "",
  styleMatches: true,
  styleWhy: "",
  problems: [],
  unsuitable: [],
  ...over,
});
const withContent = (over: Record<string, number>) =>
  testDesign({ content: { ...testDesign().content, ...over } });
const opts = (levels?: Levels) => ({
  mode: "kid" as const,
  families: ["platformer", "horror"],
  signatures: ["slopes", "boss", "wind", "coins"],
  levelRange: [3, 8] as const,
  ...(levels ? { levels } : {}),
});

describe("design against a child's levels", () => {
  it("a design inside Strict passes and one past it is sent back", () => {
    expect(designProblems(testDesign(), opts()).filter((p) => /kid mode/.test(p))).toEqual([]);
    const loud = designProblems(withContent({ cartoonViolence: 2 }), opts());
    expect(loud.join(" ")).toMatch(/settings don't allow/);
    // the same design fits a child who was given cartoon 2
    expect(
      designProblems(withContent({ cartoonViolence: 2 }), opts(preset("age7"))).filter((p) =>
        /kid mode/.test(p),
      ),
    ).toEqual([]);
  });

  it("blood is never allowed, whatever the child's levels", () => {
    expect(designProblems(withContent({ blood: 1 }), opts(preset("age13"))).join(" ")).toMatch(
      /blood/,
    );
  });

  it("horror needs scary 2 or more", () => {
    expect(familyAllowed("horror", "kid", ["horror"])).toBe(false);
    expect(familyAllowed("horror", "kid", ["horror"], preset("age7"))).toBe(false);
    expect(familyAllowed("horror", "kid", ["horror"], preset("age10"))).toBe(true);
    expect(familyAllowed("horror", "adult", ["horror"])).toBe(true);
  });
});

describe("kidProblems and the whole-game check", () => {
  it("fits by axis, and refuses a bundle that leaves an axis out in any mode", async () => {
    const built = await assemble(platformerDraft(1, "kid"), testDesign(), platformer);
    const bundle = built.bundle!;
    expect(kidProblems(bundle, STRICT)).toEqual([]);
    const lax = (content: Bundle["manifest"]["content"]) => ({
      ...bundle,
      manifest: { ...bundle.manifest, content },
    });
    expect(kidProblems(lax({ ...bundle.manifest.content, language: 1 }), STRICT).join()).toMatch(
      /language 1/,
    );
    expect(kidProblems(lax({ ...bundle.manifest.content, language: 1 }), preset("age10"))).toEqual(
      [],
    );
    const draft = platformerDraft(1, "adult");
    const { language: _l, ...partial } = draft.content;
    void _l;
    draft.content = partial as typeof draft.content;
    const refused = await assemble(draft, testDesign(), platformer);
    expect(refused.bundle).toBeUndefined();
    expect(refused.problems.join()).toMatch(/declare every axis/);
  });
});

describe("the look check and the higher reading", () => {
  it("raises what the game declares, never lowers it", () => {
    const declared = {
      scary: 1,
      violence: 1,
      jumpScares: 0,
      cartoonViolence: 1,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 1,
      language: 0,
    };
    const up = raisedBySeen(declared, { scary: 2, darkThemes: 0, realisticViolence: 2 });
    expect(up).toMatchObject({ scary: 2, darkThemes: 1, realisticViolence: 2, violence: 2 });
    expect(raisedBySeen(declared, undefined)).toBe(declared);
    expect(raisedBySeen(declared, { scary: 9 as number })).toMatchObject({ scary: 1 });
  });

  it("a reading past the child's levels is not for a child; one inside is fine", () => {
    const seen = verdict({ seen: { scary: 2 } });
    expect(verdictFindings(seen, "kid", false, STRICT).problems.join()).toMatch(/scary 2/);
    expect(verdictFindings(seen, "kid", false, preset("age10")).problems).toEqual([]);
    expect(kidMayPreview(seen, STRICT)).toBe(false);
    expect(kidMayPreview(seen, preset("age10"))).toBe(true);
    // no reading at all behaves as before
    expect(kidMayPreview(verdict(), STRICT)).toBe(true);
    expect(kidMayPreview(verdict({ unsuitable: ["x"] }), preset("age13"))).toBe(false);
    expect(
      verdictFindings(
        verdict({ seen: { blood: 1 } }),
        "kid",
        false,
        preset("age13"),
      ).problems.join(),
    ).toMatch(/blood/);
  });
});

describe("what the model is told", () => {
  it("strict reads as before, with the band; other levels are written out; no name appears", () => {
    const strict = kidNote({ levels: STRICT, band: "about 4 to 6" });
    expect(strict).toContain("(about 4 to 6)");
    expect(strict).toContain("no blood, gore, weapons that look real");
    const older = kidNote({ levels: preset("age10"), band: "about 10 to 12" });
    for (const a of AXES) expect(older).toContain(AXIS_NAMES[a]);
    expect(older).toContain("mild words");
    expect(older).toContain("Never any blood");
  });

  it("audienceOf holds a message to the hard maximum and reads damage as Strict", () => {
    expect(audienceOf(undefined).levels).toEqual(STRICT);
    expect(audienceOf({ levels: { ...STRICT, blood: 2 }, band: "x" }).levels).toEqual(STRICT);
    expect(audienceOf({ levels: preset("age10"), band: "about 10 to 12" })).toEqual({
      levels: preset("age10"),
      band: "about 10 to 12",
    });
    expect(audienceOf({ levels: preset("age10"), band: "Sam <script>" }).band).toBe("a child");
  });
});

describe("a running job's audience only goes down", () => {
  it("a poll with lower levels lowers it and a higher one doesn't raise it", async () => {
    const seen: { audience?: { levels: Levels } }[] = [];
    const maker = {
      build: (_d: unknown, _m: unknown, o: { audience?: { levels: Levels } }) => {
        seen.push(o);
        return new Promise(() => {});
      },
    };
    const jobs = createJobs();
    const id = jobs.start(maker as never, "kid", { design: testDesign() }, undefined, {
      levels: preset("age10"),
      band: "about 10 to 12",
    });
    jobs.poll(id, "kid", 0, { levels: preset("age13"), band: "x" });
    expect(seen[0]!.audience!.levels.jumpScares).toBe(1); // age10's, not age13's 2
    jobs.poll(id, "kid", 0, { levels: STRICT, band: "x" });
    expect(seen[0]!.audience!.levels).toEqual(STRICT);
  });
});
