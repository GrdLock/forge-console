/** set and add: change a game variable (format 2). */
import { z } from "zod";
import type { RecipeView, ReportError } from "../kit/context.ts";
import { defineAction } from "../kit/define.ts";
import { varNameSchema } from "../schema-helpers.ts";

const variable = varNameSchema.describe("A variable from `variables`");

const checkVariable = (name: string, view: RecipeView, at: string, err: ReportError) => {
  if (!view.variable(name))
    err(`${at}.var`, "unknown_variable", `${at}.var "${name}" isn't in variables`);
};

export const setAction = defineAction({
  schema: z.strictObject({
    action: z.literal("set"),
    var: variable,
    value: z.number().min(-1e6).max(1e6),
  }),
  description: "Set a variable to a number",
  check: (a, view, at, err) => checkVariable(a.var, view, at, err),
  run: (a, ctx) => ctx.setVar(a.var, a.value),
});

export const addAction = defineAction({
  schema: z.strictObject({
    action: z.literal("add"),
    var: variable,
    amount: z.number().min(-1e6).max(1e6).default(1).describe("Negative takes away"),
  }),
  description: "Add to a variable (it stays within its min and max)",
  check: (a, view, at, err) => checkVariable(a.var, view, at, err),
  run: (a, ctx) => ctx.setVar(a.var, ctx.getVar(a.var) + a.amount),
});
