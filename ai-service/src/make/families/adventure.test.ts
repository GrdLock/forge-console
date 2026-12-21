import { describe, expect, it } from "vitest";
import { DATA_SCHEMAS } from "@forge/game-lib";
import { testDesign } from "../../testing/design.ts";
import { newDraft } from "../draft.ts";
import { adventureFamily as family } from "./adventure.ts";

const draft = () => {
  const d = newDraft({
    id: "t",
    family: "adventure",
    dimension: "2d",
    library: family.library,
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
  d.sources["src/main.ts"] = 'export default defineAdventure({ hero: "fox" });';
  return d;
};

describe("the adventure family", () => {
  it("writes world.json from the areas: the first area's chapter entry, the chapters in order", () => {
    const d = draft();
    d.files[family.levelPath(0, "glade")] = {
      schema: "adventure.area",
      value: {
        entries: { gate: [1, 1, "s"], west: [0, 5, "e"] },
        chapter: { start: { entry: "west" } },
      },
    };
    d.files[family.levelPath(1, "caves")] = {
      schema: "adventure.area",
      value: { entries: { top: [1, 1, "s"] } },
    };
    const world = family.orderFiles(testDesign(), d)["data/world.json"]!.value;
    expect(DATA_SCHEMAS["adventure.world"]!.safeParse(world).success).toBe(true);
    expect(world).toEqual({
      start: { area: "01-glade", entry: "west" },
      chapters: ["01-glade", "02-caves"],
    });
  });

  it("needs the hero's three looks and the library's own", () => {
    const looks = family.requiredLooks(draft());
    expect(looks.slice(0, 3)).toEqual(["fox", "fox-up", "fox-side"]);
    expect(looks).toContain("map-room");
  });

  it("tells a level task how its doorways join the areas around it", () => {
    const text = family.levelLinks!("data/areas/01-glade.json", "data/areas/02-caves.json", null);
    expect(text).toMatch(/patch_data on data\/areas\/01-glade\.json/);
    expect(text).toMatch(/finale/);
    expect(family.linksPrevious).toBe(true);
  });
});
