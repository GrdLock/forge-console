/**
 * What code writes of a family game before any task starts (session 14b): the one line of code,
 * the drawing style from the design, and a stand-in for everything the family's runtime draws
 * itself and everything in the design's sheet, so the rules and the first level can be made and
 * played while the art is being drawn.
 */
import { addSheet, addStandIn } from "../art.ts";
import type { Design } from "../design.ts";
import { type Draft, ENTRY } from "../draft.ts";
import type { FamilyAdapter } from "./types.ts";

/** `style.json` from the design's style. */
export function styleFile(design: Design): Record<string, unknown> {
  const look = design.style.look2d;
  return {
    ...(look
      ? {
          tiles: {
            outline: look.outline,
            highlight: look.highlight,
            ...(look.pixel ? { rounding: 0 } : {}),
          },
          eye: look.eye,
          fx: look.fx,
          ...(look.pixel ? { pixel: { size: look.pixel } } : {}),
        }
      : {}),
    text: {
      title: { font: design.style.lettering.title },
      heading: { font: design.style.lettering.title },
      ...Object.fromEntries(
        ["body", "menu", "hud", "story", "small"].map((r) => [
          r,
          { font: design.style.lettering.body },
        ]),
      ),
    },
  };
}

/** The look id of the game's hero: its first cast member. */
export const heroOf = (design: Design): string => design.cast[0]?.id ?? "hero";

export function mainFor(family: FamilyAdapter, design: Design): string {
  const options = [
    ...(family.heroOption ? [`${family.heroOption}: "${heroOf(design)}"`] : []),
    ...(family.defineOptions ? [family.defineOptions] : []),
  ].join(", ");
  return `import { ${family.define} } from "forge:lib";\n\nexport default ${family.define}({ ${options} });\n`;
}

export function familySkeleton(family: FamilyAdapter, design: Design, draft: Draft): void {
  draft.text["game.description"] = design.premise;
  draft.sources[ENTRY] = mainFor(family, design);
  if (family.foundation.some((f) => f.schema === "style2d"))
    draft.files["data/style.json"] = { schema: "style2d", value: styleFile(design) };
  const wanted = { ...design, sheet: design.sheet && onlyArt(design.sheet, family) };
  addSheet(draft, wanted);
  const who = new Map(design.cast.map((c) => [c.id, `${c.name}, ${c.role}: ${c.look}`]));
  for (const id of family.requiredLooks(draft))
    addStandIn(
      draft,
      {
        kind: "looks",
        id,
        what: who.get(id) ?? "drawn by the game itself, as the guide's list of its own looks says",
      },
      design.style.palette,
    );
  if (family.family === "platformer")
    for (const kind of ["themes", "backgrounds"] as const)
      addStandIn(
        draft,
        { kind, id: "map", what: "the world map behind the levels" },
        design.style.palette,
      );
}

/** The parts of a sheet this family's art task draws (the rest belongs to its rules). */
function onlyArt(
  sheet: NonNullable<Design["sheet"]>,
  family: FamilyAdapter,
): NonNullable<Design["sheet"]> {
  return Object.fromEntries(
    Object.entries(sheet).map(([kind, list]) => [
      kind,
      (family.art as readonly string[]).includes(kind) ? list : [],
    ]),
  ) as NonNullable<Design["sheet"]>;
}
