/** goto, menu, save and run: levels, menus, save data and scripts (format 2). */
import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { idSchema, scriptNameSchema } from "../schema-helpers.ts";

export const gotoAction = defineAction({
  schema: z.strictObject({
    action: z.literal("goto"),
    level: idSchema.describe('A level id ("main" is the top-level one)'),
  }),
  description: "Go to a level (at the end of this frame)",
  check: (a, view, at, err) => {
    if (!view.levelIds.includes(a.level))
      err(`${at}.level`, "unknown_level", `${at}.level "${a.level}" isn't a level`);
  },
  run: (a, ctx) => ctx.gotoLevel(a.level),
});

export const menuAction = defineAction({
  schema: z.strictObject({ action: z.literal("menu"), menu: idSchema.describe("A menu id") }),
  description: "Open a menu; the game pauses until an option is picked",
  check: (a, view, at, err) => {
    if (!view.menu(a.menu))
      err(`${at}.menu`, "unknown_menu", `${at}.menu "${a.menu}" isn't in menus`);
  },
  run: (a, ctx) => ctx.openMenu(a.menu),
});

export const saveAction = defineAction({
  schema: z.strictObject({ action: z.literal("save") }),
  description: "Save now (variables with save, and what `save` asks for)",
  run: (_, ctx) => ctx.save(),
});

export const runAction = defineAction({
  schema: z.strictObject({ action: z.literal("run"), script: scriptNameSchema }),
  description: "Run a script from `scripts`",
  check: (a, view, at, err) => {
    if (view.script(a.script) === undefined)
      err(`${at}.script`, "unknown_script", `${at}.script "${a.script}" isn't in scripts`);
  },
  run: (a, ctx) => ctx.runScript(a.script),
});
