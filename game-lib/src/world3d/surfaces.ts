/** The surfaces the renderer can paint. The adapter paints each once, and every game shares it. */
export const SURFACE_KINDS = [
  "asphalt",
  "dirt",
  "grass",
  "sand",
  "snow",
  "rock",
  "wood",
  "brick",
  "metal",
  "painted",
  "fabric",
  "water",
  // session 13d: non-toy surfaces (appended, so the old kinds keep their ids)
  "concrete",
  "plaster",
  "tiles",
  "rust",
  "cobble",
  "gravel",
  "bark",
  "mud",
  "leather",
  "glass",
  // session 13c: interiors (appended, so the old kinds keep their ids)
  "parquet",
  "wallpaper",
  "marble",
  "carpet",
  "panelling",
  "ceiling",
] as const;
export type SurfaceKind = (typeof SURFACE_KINDS)[number];

/** What a level may change about its world's look (checked by `levelLookSchema` in `look.ts`). */
export interface LevelLook {
  /** 0 sunrise, 0.5 noon, 1 sunset. */
  readonly time?: number | undefined;
  readonly ground?: SurfaceKind | undefined;
}
