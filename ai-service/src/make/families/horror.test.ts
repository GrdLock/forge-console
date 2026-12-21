import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DATA_SCHEMAS } from "@forge/game-lib";
import { testDesign } from "../../testing/design.ts";
import { newDraft } from "../draft.ts";
import { HORROR_TEXT, horrorFamily } from "./horror.ts";

const draft = () => {
  const d = newDraft({
    id: "t",
    family: "horror",
    dimension: "3d",
    library: horrorFamily.library,
    mode: "adult",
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
  const story = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../../../games/wexley/data/story.json"), "utf8"),
  );
  d.files["data/story.json"] = { schema: "horror.story", value: story };
  for (let i = 0; i < 3; i++)
    d.files[horrorFamily.levelPath(i, `n${i}`)] = { schema: "horror.night", value: {} };
  return d;
};

describe("the horror family", () => {
  it("sets the story's night order from the night files and keeps the rest", () => {
    const d = draft();
    const out = horrorFamily.orderFiles(testDesign(), d)["data/story.json"]!.value as {
      nights: string[];
      sequences: unknown;
    };
    expect(out.nights).toEqual(["01-n0", "02-n1", "03-n2"]);
    expect(out.sequences).toEqual(
      (d.files["data/story.json"]!.value as { sequences: unknown }).sequences,
    );
    expect(() =>
      (DATA_SCHEMAS["horror.story"] as { parse(v: unknown): unknown }).parse(out),
    ).not.toThrow();
  });

  it("asks for every text key the runtime shows", () => {
    const src = readFileSync(
      join(import.meta.dirname, "../../../../game-lib/src/horror/runtime.ts"),
      "utf8",
    );
    const used = new Set(src.match(/"ui\.[a-z0-9.-]*[a-z0-9]"/g)?.map((k) => k.slice(1, -1)));
    expect([...used].filter((k) => !(HORROR_TEXT as readonly string[]).includes(k))).toEqual([]);
  });

  it("gives a night its band", () => {
    expect(horrorFamily.depthTargets(3)).toMatch(/8 rooms/);
  });
});
