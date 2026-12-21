import { describe, expect, it } from "vitest";
import { DATA_SCHEMAS } from "@forge/game-lib";
import { guideSection } from "../../prompts/guide.ts";
import { testDesign } from "../../testing/design.ts";
import { newDraft } from "../draft.ts";
import { RACING_TEXT, racing } from "./racing.ts";

const cups = DATA_SCHEMAS["racing.cups"]! as {
  parse(v: unknown): { order: string[]; cups: Record<string, { tracks: string[] }> };
};

const draftWith = (n: number) => {
  const d = newDraft({
    id: "t",
    family: "racing",
    dimension: "3d",
    library: racing.library,
    mode: "adult",
    content: {
      scary: 0,
      violence: 0,
      jumpScares: 0,
      cartoonViolence: 0,
      realisticViolence: 0,
      blood: 0,
      darkThemes: 0,
      language: 0,
    },
  });
  for (let i = 0; i < n; i++)
    d.files[racing.levelPath(i, `t${i}`)] = { schema: "racing.track", value: {} };
  return d;
};

describe("the racing family", () => {
  it("writes one cup of up to six tracks, two for more, in a cups file the schema takes", () => {
    const one = racing.orderFiles(testDesign(), draftWith(5))["data/cups.json"]!.value;
    const parsed = cups.parse(one);
    expect(parsed.order).toEqual(["cup-1"]);
    expect(parsed.cups["cup-1"]!.tracks).toEqual(["01-t0", "02-t1", "03-t2", "04-t3", "05-t4"]);
    const two = cups.parse(racing.orderFiles(testDesign(), draftWith(8))["data/cups.json"]!.value);
    expect(two.order).toEqual(["cup-1", "cup-2"]);
    expect(two.cups["cup-2"]!.tracks).toHaveLength(4);
    expect(racing.orderFiles(testDesign(), draftWith(0))).toEqual({});
  });

  it("asks for every text key the guide says the runtime needs", () => {
    const guide = guideSection("Text keys the racing runtime needs");
    const keys = new Set(guide.match(/\bui\.[a-z0-9.-]*[a-z0-9]/g) ?? []);
    for (let i = 1; i <= 4; i++) keys.add(`ui.medal.${i}`);
    expect([...keys].filter((k) => !(RACING_TEXT as readonly string[]).includes(k))).toEqual([]);
  });

  it("gives a level task its band", () => {
    expect(racing.depthTargets(3)).toMatch(/800 m/);
  });
});
