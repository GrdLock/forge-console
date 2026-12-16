/**
 * Forge's painting kit (session 15): turns drawings written as code or data into pictures in any
 * medium, with no browser, canvas or graphics card. Plain TypeScript, seeded, no clock: the same
 * drawing gives the same pixels everywhere. Only the AI service and dev scripts use it.
 */
export * from "./core/color.ts";
export { blur } from "./core/field.ts";
export { cells, clamp, fbm, lerp, noise, rng, seedOf, smooth } from "./core/noise.ts";
export { Canvas } from "./paint/canvas.ts";
export { MATERIALS, SURFACES, texture, type Material } from "./paint/materials.ts";
export {
  createPainter,
  PAINT_LIMITS,
  type Art,
  type Paint,
  type Painting,
  type PainterOptions,
  type PartInfo,
  type Path,
} from "./paint/painter.ts";
export { DAY, type Light } from "./render/light.ts";
export { MEDIA, render, type Medium, type Picture, type RenderOptions } from "./render/media.ts";
export { fewerColours } from "./render/reduce.ts";
export * from "./picture.ts";
export * from "./sculpt/index.ts";
