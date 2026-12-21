/**
 * Generated covers (session 17b): the mockup's illustrated tile (sky, sun or moon, two hills, a
 * ground, a round hero with eyes) drawn as inline SVG from a `CoverSpec`, for games with no
 * picture of their own. One scene per kind of game; nothing here animates.
 */
import type { CoverSpec } from "../src/ui-logic.ts";

const EYES = `<circle cx="70" cy="155" r="3.5" fill="#0e1220"/><circle cx="86" cy="155" r="3.5" fill="#0e1220"/>`;

function scene(c: CoverSpec): string {
  const sun = `<circle cx="176" cy="60" r="28" fill="${c.sun}"/>`;
  const hills = `<path d="M0 150 Q60 104 118 142 T236 132 V236 H0Z" fill="${c.hill}"/>`;
  switch (c.scene) {
    case "road":
      return `${sun}${hills}<path d="M-20 236 L96 150 L140 150 L256 236Z" fill="#4b4f63"/><path d="M118 152 L118 236" stroke="#f4f6fb" stroke-width="3" stroke-dasharray="10 8"/>`;
    case "sky":
      return `<ellipse cx="60" cy="50" rx="34" ry="12" fill="#fff" opacity=".35"/><ellipse cx="170" cy="92" rx="40" ry="13" fill="#fff" opacity=".3"/><path d="M0 196 Q60 176 118 196 T236 190 V236 H0Z" fill="${c.hill}"/><path d="M118 70 L132 128 L118 120 L104 128Z" fill="#f4f6fb"/><path d="M92 112 L144 112 L118 100Z" fill="#f4f6fb"/>`;
    case "path":
      return `${sun}${hills}<path d="M0 184 Q78 156 156 184 T236 178 V236 H0Z" fill="${c.ground}"/><path d="M96 236 Q120 196 150 170 T196 150" stroke="#e8d8a8" stroke-width="16" fill="none" stroke-linecap="round"/>`;
    case "night":
      return `<circle cx="176" cy="56" r="26" fill="${c.sun}"/><circle cx="188" cy="48" r="22" fill="${c.sky}"/>${hills}<path d="M150 176 V132 L176 112 L202 132 V176Z" fill="#0e1220"/><rect x="170" y="146" width="12" height="14" fill="#ffd36a"/>`;
    default:
      return `${sun}${hills}<path d="M0 184 Q78 156 156 184 T236 178 V236 H0Z" fill="${c.ground}"/>`;
  }
}

/** The cover as an SVG string (236 x 236). */
export function coverSvg(c: CoverSpec): string {
  const hero = c.scene === "sky" ? "" : `<circle cx="78" cy="160" r="22" fill="${c.hero}"/>${EYES}`;
  return `<svg viewBox="0 0 236 236" aria-hidden="true"><rect width="236" height="236" fill="${c.sky}"/>${scene(c)}${hero}</svg>`;
}

/** A console's cover: a game pad on a sky of the system's colour. */
export function padSvg(hue: number): string {
  return `<svg viewBox="0 0 236 236" aria-hidden="true"><rect width="236" height="236" fill="hsl(${hue} 45% 28%)"/><rect x="38" y="80" width="160" height="82" rx="38" fill="#232a44" stroke="#f4f6fb" stroke-width="4"/><path d="M80 105v32M64 121h32" stroke="#f4f6fb" stroke-width="9" stroke-linecap="round"/><circle cx="152" cy="112" r="8" fill="#fb8328"/><circle cx="172" cy="132" r="8" fill="#5be3a1"/></svg>`;
}

/** A face for a cast member of a plan: a round head, eyes and a smile in a colour from the name. */
export function faceSvg(name: string, size = 70): string {
  let h = 5;
  for (const ch of name) h = (h * 33 + ch.charCodeAt(0)) % 360;
  return `<svg width="${size}" height="${size}" viewBox="0 0 70 70" role="img" aria-label="${name.replace(/[<>&"]/g, "")}"><circle cx="35" cy="36" r="22" fill="hsl(${h} 70% 70%)"/><path d="M14 30 q21 -28 42 0" fill="hsl(${(h + 150) % 360} 45% 38%)"/><circle cx="28" cy="37" r="3" fill="#0e1220"/><circle cx="42" cy="37" r="3" fill="#0e1220"/><path d="M28 46 q7 6 14 0" stroke="#0e1220" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M22 60 h26 l-4 9 h-18z" fill="hsl(${(h + 200) % 360} 60% 55%)"/></svg>`;
}
