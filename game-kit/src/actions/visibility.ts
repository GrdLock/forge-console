/** show, hide and despawn: act on level objects and entities by id or tag. */
import { z } from "zod";
import { defineAction } from "../kit/define.ts";
import { idSchema } from "../schema-helpers.ts";

const target = idSchema.describe("Id or tag of the level objects or entities");

export const showAction = defineAction({
  schema: z.strictObject({ action: z.literal("show"), target }),
  description: "Show hidden things (they also start to collide and act)",
  targets: ["target"],
  changes: "show",
  run: (a, ctx) => ctx.find(a.target).forEach((t) => ctx.setVisible(t, true)),
});

export const hideAction = defineAction({
  schema: z.strictObject({ action: z.literal("hide"), target }),
  description: "Hide things (they stop colliding and acting until shown)",
  targets: ["target"],
  changes: "hide",
  run: (a, ctx) => ctx.find(a.target).forEach((t) => ctx.setVisible(t, false)),
});

export const despawnAction = defineAction({
  schema: z.strictObject({ action: z.literal("despawn"), target }),
  description: "Remove things for good (open a gate)",
  targets: ["target"],
  changes: "remove",
  run: (a, ctx) => ctx.find(a.target).forEach((t) => ctx.remove(t)),
});
