/** A place painted whole, behind a game that stays on one screen (session 15). */
import type { BackgroundsFile, ImagesFile, LooksFile } from "@forge/game-lib";
import { describe, expect, it } from "vitest";
import type { GameFolder } from "@forge/game-lib/build";
import { testDesign } from "../testing/design.ts";
import { QUICK_ART, planPictures } from "./dress.ts";
import { isPlace, onOneScreen, placesOf } from "./places.ts";
import { sheetOf } from "./style.ts";

const flat = { "main.ts": `world: () => ({ view: "flat" })` };
const bg = (color: string) =>
  ({
    sky: [color, color],
    layers: [
      { kind: "wall", color, factor: 0.1 },
      { kind: "rain", color, factor: 0.2 },
    ],
  }) as unknown as BackgroundsFile[string];
const backgrounds: BackgroundsFile = { attic: bg("#886644"), shop: bg("#ccaa88") };
const files = [
  { schema: "backgrounds", value: backgrounds },
  { schema: "custom.level", value: { background: "shop" } },
  { schema: "custom.level", value: { background: "attic" } },
];

describe("places", () => {
  it("are only for a game of its own that stays on one screen", () => {
    expect(onOneScreen("custom", flat)).toBe(true);
    expect(onOneScreen("platformer", flat)).toBe(false);
    expect(onOneScreen("custom", { a: `view: "side"` })).toBe(false);
    expect(onOneScreen("custom", { a: `view: "flat"; cam.follow(me)` })).toBe(false);
    expect(placesOf("racing", flat, files)).toEqual({});
  });

  it("come in the order they are played, and a changed one is another", () => {
    const places: LooksFile = placesOf("custom", flat, files);
    expect(Object.keys(places)).toEqual(["place.shop", "place.attic"]);
    expect(Object.values(places).every(isPlace)).toBe(true);
    const later = placesOf("custom", flat, [
      { schema: "backgrounds", value: { ...backgrounds, shop: bg("#000000") } },
      ...files.slice(1),
    ]);
    expect(later["place.shop"]).not.toEqual(places["place.shop"]);
    expect(later["place.attic"]).toEqual(places["place.attic"]);
  });

  it("leave an adventure's trees to the painter even when a theme doesn't mention them", () => {
    const style = { fill: "#6fbf5a", edge: "#5aa84a" };
    const folder = {
      manifest: { data: { "data/tiles.json": { schema: "tiles" } } },
      text: {},
      data: {
        "data/tiles.json": { glade: { styles: { 1: style } }, pond: { styles: { 1: style } } },
      },
      sources: {},
      assets: {},
    } as unknown as GameFolder;
    const of = (family: string) =>
      planPictures(folder, {
        sheet: sheetOf(testDesign()),
        family,
        limits: QUICK_ART,
        words: new Map(),
      });
    const plan = of("adventure");
    const things = plan.jobs.filter((j) => j.job.kind === "scenery");
    // a tree, a hedge, a bush and a boulder, once for both themes
    expect(things).toHaveLength(4);
    const on = plan.dress(folder, (id) => ({
      id,
      w: 10,
      h: 10,
      png: new Uint8Array([1]),
      parts: [],
    }));
    const tiles = on.folder.data["data/tiles.json"] as Record<
      string,
      { styles: Record<string, { image?: string }> }
    >;
    expect(tiles.pond!.styles[9]!.image).toBe(tiles.glade!.styles[9]!.image);
    expect(of("platformer").jobs.some((j) => j.job.kind === "scenery")).toBe(false);
  });

  it("take the place of everything but the weather, and the other places are painted by code", () => {
    const folder = {
      manifest: { data: { "data/backgrounds.json": { schema: "backgrounds" } } },
      text: {},
      data: { "data/backgrounds.json": backgrounds },
      sources: flat,
      assets: {},
    } as unknown as GameFolder;
    const plan = planPictures(folder, {
      sheet: sheetOf(testDesign()),
      family: "custom",
      limits: QUICK_ART,
      words: new Map(),
      painters: new Map([["place.shop", "function paint(art) {}"]]),
    });
    expect(plan.jobs.filter((j) => j.use === "backgrounds/shop")).toHaveLength(1);
    expect(plan.jobs.filter((j) => j.use === "backgrounds/attic").length).toBeGreaterThan(1);
    const on = plan.dress(folder, (id) => ({
      id,
      w: 10,
      h: 10,
      png: new Uint8Array([1]),
      parts: [{ name: "main", z: 0, pivot: [0, 0], box: [0, 0, 1, 1], cell: [0, 0, 10, 10] }],
    }));
    const after = on.folder.data["data/backgrounds.json"] as BackgroundsFile;
    expect(after.shop!.layers.map((l) => l.kind)).toEqual(["image", "rain"]);
    const images = Object.entries(on.folder.data).find(([p]) => p.includes("images"))?.[1];
    expect(Object.keys(images as ImagesFile)).toContain(
      (after.shop!.layers[0] as { image: string }).image,
    );
  });
});
