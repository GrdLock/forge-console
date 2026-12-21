import { describe, expect, it } from "vitest";
import { inProcessPlaytester } from "../playtest/in-process.ts";
import { blockingFindings } from "../playtest/core.ts";
import { foundationDraft, platformerDraft } from "../testing/platformer-draft.ts";
import { testDesign } from "../testing/design.ts";
import { assemble, kidProblems, missingFor, withOrderFiles } from "./assemble.ts";
import { platformer } from "./families/platformer.ts";

describe("assembling a platformer", () => {
  it("writes the world map from the levels built so far", () => {
    const draft = withOrderFiles(platformerDraft(3), testDesign(), platformer);
    const map = draft.files["data/map.json"]!.value as {
      nodes: { level: string; requires?: string[] }[];
      finale: string;
    };
    expect(map.nodes.map((n) => n.level)).toEqual(["01-step-1", "02-step-2", "03-step-3"]);
    expect(map.nodes[1]!.requires).toEqual(["01-step-1"]);
    expect(map.finale).toBe("n3");
  });

  it("builds a bundle the bot can finish, level by level", async () => {
    const result = await assemble(platformerDraft(3), testDesign(), platformer);
    expect(result.problems).toEqual([]);
    const report = await inProcessPlaytester().run({ bundle: result.bundle! });
    expect(report.error).toBeUndefined();
    expect(report.levels).toEqual(["01-step-1", "02-step-2", "03-step-3"]);
    for (const level of report.reports) {
      expect(level.won, JSON.stringify(level)).toBe(true);
      expect(blockingFindings(level)).toEqual([]);
    }
  }, 60000);

  it("a package with one level is already playable (play the first level now)", async () => {
    const result = await assemble(platformerDraft(1), testDesign(), platformer);
    expect(result.problems).toEqual([]);
  });

  it("runs the family's whole-game check only once there is a level (the foundation has none)", async () => {
    // a family whose check needs the order file, as the shooter's and the adventure's do
    const strict = { ...platformer, familyProblems: () => ["no world"] };
    expect((await assemble(foundationDraft(), testDesign(), strict)).problems).not.toContain(
      "no world",
    );
    expect((await assemble(platformerDraft(1), testDesign(), strict)).problems).toContain(
      "no world",
    );
  });

  it("names the text keys and looks the runtime needs", () => {
    const draft = foundationDraft();
    delete draft.text["ui.start"];
    delete (draft.files["data/looks.json"]!.value as Record<string, unknown>)["goal"];
    const missing = missingFor(draft, platformer).join(" ");
    expect(missing).toContain("ui.start");
    expect(missing).toContain("goal");
    expect(missingFor(foundationDraft(), platformer)).toEqual([]);
  });

  it("refuses a type error with its line", async () => {
    const draft = platformerDraft(1);
    draft.sources["src/main.ts"] =
      'import { definePlatformer } from "forge:lib";\nexport default definePlatformer({ plyer: "knight" });\n';
    const result = await assemble(draft, testDesign(), platformer);
    expect(result.bundle).toBeUndefined();
    expect(result.problems.join(" ")).toMatch(/src\/main\.ts:2/);
  });

  it("kid mode: text the strict filter stops is blocked", async () => {
    const draft = platformerDraft(1, "kid");
    draft.text["ui.start"] = "Grab the gun";
    const result = await assemble(draft, testDesign(), platformer);
    expect(result.bundle).toBeUndefined();
    expect(result.blocked?.length).toBeGreaterThan(0);
    // the same words are fine in adult mode
    const adult = platformerDraft(1, "adult");
    adult.text["ui.start"] = "Grab the gun";
    expect((await assemble(adult, testDesign(), platformer)).problems).toEqual([]);
  });

  it("kid mode: no picture files, no scary content", async () => {
    const draft = platformerDraft(1, "kid");
    const built = await assemble(draft, testDesign(), platformer);
    const bundle = built.bundle!;
    expect(kidProblems(bundle)).toEqual([]);
    const withPicture = {
      ...bundle,
      manifest: {
        ...bundle.manifest,
        assets: { sheet: { kind: "image" as const, bytes: 10, sha256: "0".repeat(64) } },
      },
    };
    expect(kidProblems(withPicture).join(" ")).toMatch(/image file/);
    const scary = {
      ...bundle,
      manifest: {
        ...bundle.manifest,
        content: { ...bundle.manifest.content, scary: 2, violence: 0 },
      },
    };
    expect(kidProblems(scary).join(" ")).toMatch(/past this child/);
  });
});

describe("the runtime text's value slots", () => {
  it("a label that lost its value is a problem; a left-out total is not", async () => {
    const { slotProblems } = await import("./assemble.ts");
    expect(slotProblems({ "ui.time": "Time", "ui.place": "P{0}" }, "racing")).toEqual([
      'text.json "ui.time" needs {0:time} where the game puts its value (now "Time")',
    ]);
    expect(slotProblems({ "ui.time": "Time {0:time}" }, "racing")).toEqual([]);
  });
});
