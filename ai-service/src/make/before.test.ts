import { describe, expect, it } from "vitest";
import { envKeys } from "../keys.ts";
import type { Runner } from "../loop/runner.ts";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import { testDesign } from "../testing/design.ts";
import { callTool } from "../tools.ts";
import { NO_COST } from "../types.ts";
import {
  type MadeBefore,
  madeBeforeFromUnknown,
  madeBeforeNote,
  madeBeforeOf,
  madeBeforeProblems,
  screenedBefore,
} from "./before.ts";
import { designProblems } from "./design.ts";
import { createMaker } from "./maker.ts";
import { referenceEntries } from "./references.ts";

const earlier = (o: Partial<MadeBefore> = {}): MadeBefore => ({
  title: "Starlance Drift",
  family: "platformer",
  hero: "Mara Voss",
  setting: "a debris belt around a dead sun",
  style: "pixel",
  signatures: ["a", "b", "c"],
  ...o,
});

describe("the built-in examples as never-copy entries", () => {
  it("lists every reference game, wexley with the order the variety check holds", () => {
    const refs = referenceEntries();
    expect(refs.map((r) => r.family)).toEqual(
      expect.arrayContaining(["platformer", "racing", "adventure", "shooter", "horror", "custom"]),
    );
    const w = refs.find((r) => r.title.includes("Wexley"))!;
    expect(w.signatures).toEqual(["watch", "quiet", "dark", "hide", "power", "remix"]);
    expect(refs.every((r) => r.reference)).toBe(true);
    // screening in kid mode keeps them clean and never drops the schema
    expect(screenedBefore(refs, "kid").length).toBeGreaterThan(0);
  });

  it("sends a horror design that repeats wexley's order back at the design stage", () => {
    const d = testDesign();
    const w = referenceEntries().find((r) => r.family === "horror")!;
    const horror = {
      ...d,
      family: "horror" as const,
      levels: w.signatures.map((signature, i) => ({ ...d.levels[0]!, id: `n${i}`, signature })),
    };
    const out = madeBeforeProblems(horror, [w]).join(" ");
    expect(out).toMatch(/built-in example "The Keeper of Wexley Hall"/);
    // the same run of three, shifted along, is a copy too (the variety check looks for runs)
    const shifted = {
      ...horror,
      levels: ["x", "watch", "quiet", "dark", "y"].map((signature, i) => ({
        ...d.levels[0]!,
        id: `s${i}`,
        signature,
      })),
    };
    expect(madeBeforeProblems(shifted, [w]).join(" ")).toMatch(/3 levels in a row/);
    // its own order, or a different family, is let through; sharing a title word is too
    const own = { ...horror, levels: horror.levels.map((l) => ({ ...l, signature: "other" })) };
    expect(madeBeforeProblems(own, [w])).toEqual([]);
    expect(madeBeforeProblems({ ...horror, family: "platformer" as const }, [w])).toEqual([]);
    expect(
      madeBeforeProblems({ ...horror, title: "The Keeper of Wexley Hall 2" }, [w]),
    ).toHaveLength(1);
  });
});

describe("what you made before", () => {
  it("keeps a design's title, hero, setting, style and signature order, and nothing else", () => {
    const d = testDesign();
    const b = madeBeforeOf(d);
    expect(b).toMatchObject({ title: d.title, family: d.family, style: d.style.style });
    expect(b.signatures).toEqual(d.levels.map((l) => l.signature));
    expect(Object.keys(b).sort()).toEqual(
      ["family", "hero", "setting", "signatures", "style", "title"].sort(),
    );
    expect(madeBeforeFromUnknown(JSON.parse(JSON.stringify(d)))).toEqual(b);
    expect(madeBeforeFromUnknown({ nonsense: true })).toBeNull();
  });

  it("sends a second design back when it repeats an earlier game", () => {
    const d = testDesign();
    const sameTitle = earlier({ title: `${d.title} Again`, family: "none" });
    expect(madeBeforeProblems(d, [sameTitle]).join(" ")).toMatch(/title shares/);
    const sameHero = earlier({ hero: d.cast[0]!.name, title: "Unrelated Words" });
    expect(madeBeforeProblems(d, [sameHero]).join(" ")).toMatch(/hero/);
    const sameArc = earlier({
      title: "Quite Other",
      hero: "Nobody",
      setting: "somewhere else entirely",
      family: d.family,
      signatures: d.levels.map((l) => l.signature),
    });
    expect(madeBeforeProblems(d, [sameArc]).join(" ")).toMatch(/same ideas in the same order/);
  });

  it("lets a game of its own through, and designProblems carries the check", () => {
    const d = testDesign();
    const other = earlier({ family: "shooter", signatures: ["x", "y", "z"] });
    expect(madeBeforeProblems(d, [other])).toEqual([]);
    const rules = {
      mode: "adult" as const,
      families: [d.family],
      signatures: d.levels.map((l) => l.signature),
      levelRange: [1, 9] as const,
    };
    const repeat = earlier({ title: d.title });
    expect(designProblems(d, { ...rules, madeBefore: [repeat] }).join(" ")).toMatch(/title shares/);
    expect(designProblems(d, rules).join(" ")).not.toMatch(/title shares/);
  });

  it("names each earlier game in the prompt note, and says nothing when there are none", () => {
    expect(madeBeforeNote([])).toBe("");
    expect(madeBeforeNote([earlier()])).toMatch(/"Starlance Drift": platformer, pixel/);
  });
});

describe("kid mode's list", () => {
  it("is screened again in the mode: an entry that fails the kid filter never reaches a model", () => {
    const fine = earlier({ title: "Bramble Finds Home", hero: "Bramble", setting: "a green wood" });
    const rude = earlier({ title: "what the fuck", hero: "Nobody", setting: "a pit" });
    expect(screenedBefore([fine, rude], "kid")).toEqual([fine]);
  });

  it("keeps only the latest twelve", () => {
    const many = Array.from({ length: 20 }, (_, i) => earlier({ title: `Game ${i}` }));
    const kept = screenedBefore(many, "adult");
    expect(kept).toHaveLength(12);
    expect(kept.at(-1)?.title).toBe("Game 19");
  });

  it("the maker shows a model the screened list, in the prompt, and only that", async () => {
    const prompts: string[] = [];
    const maker = createMaker({
      main: { id: "claude" },
      keys: envKeys({}),
      playtester: inProcessPlaytester(),
      createRunner: (): Runner => ({
        label: "x",
        async run(req) {
          prompts.push(req.prompt);
          const out = await callTool(req.tools, "propose_design", { design: testDesign() });
          return { end: out.done ? "done" : "stopped", cost: NO_COST, log: [] };
        },
      }),
    });
    const fine = earlier({ title: "Bramble Finds Home", hero: "Bramble", setting: "a green wood" });
    const rude = earlier({ title: "what the fuck", hero: "Nobody", setting: "a pit" });
    await maker.design("A cat platformer", "kid", { madeBefore: [fine, rude] });
    expect(prompts[0]).toMatch(/Bramble Finds Home/);
    expect(prompts[0]).not.toMatch(/what the fuck/);
    // with nothing made here, only the built-in examples are listed
    await maker.design("A cat platformer", "kid", {});
    expect(prompts[1]).not.toMatch(/Bramble/);
    expect(prompts[1]).toMatch(/Lumi and the Lost Lanterns/);

    // a horror museum request is told about Wexley, with its ideas in order
    await maker.design("A horror game in a museum at night", "adult", {});
    expect(prompts[2]).toMatch(/The Keeper of Wexley Hall/);
    expect(prompts[2]).toMatch(/watch, quiet, dark, hide, power, remix/);
  });
});
