/**
 * Text styles by role (session 13d, A4). With no style file, or a role the style file doesn't
 * name, a text is drawn exactly as before: system-ui 800 with a dark outline. A role's style picks
 * a font from the built-in set, which comes only from the library (a package can't bring a font).
 */
import type { FontName, Style2d, TextRole } from "@forge/game-lib";
import type { TextStyleOptions } from "pixi.js";

/**
 * Each built-in font as a CSS family list: the library's font first (served from 'self' once it
 * is in `assets/library/fonts/`), then the fallback the plan names, so a game still looks plain,
 * serif or mono without the files.
 */
export const FONT_FAMILIES: Readonly<Record<FontName, string>> = {
  rounded: "system-ui, 'Segoe UI', sans-serif",
  plain: "'Forge Plain', 'DejaVu Sans', 'Segoe UI', Arial, sans-serif",
  serif: "'Forge Serif', 'DejaVu Serif', Georgia, 'Times New Roman', serif",
  mono: "'Forge Mono', 'DejaVu Sans Mono', Consolas, 'Courier New', monospace",
  condensed:
    "'Forge Condensed', 'DejaVu Sans Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif",
  stencil:
    "'Forge Stencil', 'Forge Condensed', 'DejaVu Sans Condensed', 'Arial Narrow', sans-serif",
  typewriter: "'Forge Typewriter', 'Forge Mono', 'DejaVu Sans Mono', 'Courier New', monospace",
  pixel: "'Forge Pixel', 'Forge Mono', 'DejaVu Sans Mono', Consolas, monospace",
  display: "'Forge Display', 'Forge Serif', 'DejaVu Serif', Georgia, serif",
};

export interface TextLike {
  readonly role?: TextRole;
  readonly anchor: "l" | "c" | "r";
  readonly color?: string;
}

/** Today's text style, kept as it was. */
export function defaultTextStyle(
  size: number,
  color: string,
  anchor: "l" | "c" | "r",
  wrap: number,
): TextStyleOptions {
  return {
    fontFamily: "system-ui, 'Segoe UI', sans-serif",
    fontSize: size,
    fontWeight: "800",
    fill: color,
    align: anchor === "l" ? "left" : anchor === "r" ? "right" : "center",
    stroke: { color: "#2b2140", width: Math.max(3, size / 7), join: "round" },
    lineHeight: size * 1.2,
    wordWrap: true,
    wordWrapWidth: wrap,
  };
}

/** The style of one text: the role's, when the style file has one, else today's. */
export function textStyle(
  t: TextLike,
  size: number,
  wrap: number,
  style: Style2d | null,
): { style: TextStyleOptions; caps: boolean; size: number } {
  const role = style?.text?.[t.role ?? "body"];
  if (!role) {
    return {
      style: defaultTextStyle(size, t.color ?? "#ffffff", t.anchor, wrap),
      caps: false,
      size,
    };
  }
  const s = Math.max(6, Math.round(size * (role.size ?? 1)));
  const font = role.font ?? "rounded";
  const color = t.color ?? role.color ?? "#ffffff";
  const out: TextStyleOptions = {
    fontFamily: FONT_FAMILIES[font],
    fontSize: s,
    fontWeight: String(role.weight ?? (font === "rounded" ? 800 : 600)) as NonNullable<
      TextStyleOptions["fontWeight"]
    >,
    fill: color,
    align: t.anchor === "l" ? "left" : t.anchor === "r" ? "right" : "center",
    lineHeight: s * 1.2,
    wordWrap: true,
    wordWrapWidth: wrap,
    letterSpacing: role.spacing ?? 0,
  };
  const outline =
    role.outline === undefined ? { color: "#2b2140", width: Math.max(3, s / 7) } : role.outline;
  if (outline) out.stroke = { color: outline.color, width: outline.width, join: "round" };
  if (role.shadow) {
    out.dropShadow = {
      color: role.shadow.color,
      alpha: role.shadow.alpha ?? 0.8,
      angle: Math.atan2(role.shadow.y, role.shadow.x),
      distance: Math.hypot(role.shadow.x, role.shadow.y),
      blur: role.shadow.blur ?? 0,
    };
  }
  return { style: out, caps: role.caps === true, size: s };
}
