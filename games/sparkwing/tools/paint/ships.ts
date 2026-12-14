/**
 * Plan-view ships and boats, bow up (session 13d), all invented: a hull from a few numbers, a
 * steel or plank deck with seams, deckhouses in stepped levels with their shadows, funnels with
 * soot, masts, boats, guns and turrets, a foam line where the hull meets the water, rust and grime.
 * Painted at four times size and shrunk, like the planes. Also the separate parts a boss moves
 * (turrets, funnels), and the ground targets (pillboxes, flak pits, guns, cars, cranes).
 */
import {
  type Ctx,
  type Pt,
  type Surface,
  bevel,
  castShadow,
  chips,
  edgeLine,
  engrave,
  fbm,
  grain,
  grime,
  lerp,
  mask,
  paintThrough,
  rivets,
  rng,
  shade,
  shrink,
  smooth,
  smoothPath,
  sunlight,
  surface,
  within,
} from "./kit.ts";

/** Output px per unit (twice native: a tile is 40 native px, so 80 here). */
export const SOUT = 2;
const S = 4 * SOUT;

export interface Gun {
  readonly y: number;
  readonly x?: number;
  readonly r: number;
  readonly barrels: number;
  readonly len: number;
  /** Turned to face this way (radians, 0 = bow). */
  readonly turn?: number;
}

export interface ShipSpec {
  readonly id: string;
  /** Hull length and beam, native px. */
  readonly len: number;
  readonly beam: number;
  /** How much of the length the bow taper takes (0..1). */
  readonly bow: number;
  readonly stern: "round" | "square" | "pointed";
  readonly hull: string;
  readonly deck: "steel" | "wood" | "ice";
  readonly deckColor: string;
  /** Deckhouses: centre y (fraction of length, 0 bow), length and width (fractions), levels. */
  readonly houses?: readonly [number, number, number, number][];
  readonly funnels?: readonly [number, number][];
  readonly guns?: readonly Gun[];
  readonly masts?: readonly number[];
  readonly boats?: number;
  /** A flight deck the whole length (the carrier). */
  readonly flight?: boolean;
  /** Cargo hatches (freighters, barges). */
  readonly hatches?: readonly number[];
  readonly dazzle?: string;
  readonly rust?: number;
  readonly seed: number;
  /** Stand-off of foam round the hull (px), 0 for none (a part drawn on a deck). */
  readonly foam?: number;
  readonly flag?: boolean;
}

// ---- pieces --------------------------------------------------------------------------------

function hullPts(sp: ShipSpec): Pt[] {
  const L = sp.len;
  const B = sp.beam / 2;
  const top = -L / 2;
  const pts: Pt[] = [];
  const n = 24;
  // starboard side, bow to stern
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = top + t * L;
    let w: number;
    if (t < sp.bow) {
      const k = t / sp.bow;
      w = B * Math.sin((k * Math.PI) / 2) ** 0.8;
    } else if (t > 0.86) {
      const k = (t - 0.86) / 0.14;
      w =
        sp.stern === "square"
          ? B * (1 - k * 0.12)
          : sp.stern === "pointed"
            ? B * (1 - k * 0.8)
            : B * Math.sqrt(Math.max(0, 1 - k * k * 0.75));
    } else w = B;
    pts.push([w, y]);
  }
  const left = pts.map(([x, y]) => [-x, y] as Pt).reverse();
  return [...pts, ...left].map(([x, y]) => [x * S, y * S] as Pt);
}

function block(
  g: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
  height: number,
): void {
  const path = (gg: Ctx) => gg.roundRect((x - w / 2) * S, (y - h / 2) * S, w * S, h * S, r * S);
  castShadow(g, path, height * S * 0.8, height * S * 1.1, height * S * 0.35, 0.5);
  g.beginPath();
  path(g);
  g.fillStyle = color;
  g.fill();
  bevel(g, path, Math.max(1, Math.min(w, h) * 0.18) * S, 0.4, 0.35);
}

export function gunTurret(g: Ctx, gun: Gun, color: string, cx = 0, cy = 0): void {
  const x = (gun.x ?? 0) + cx;
  const y = gun.y + cy;
  g.save();
  g.translate(x * S, y * S);
  g.rotate(gun.turn ?? 0);
  // barrels first, so the house sits over their roots
  const gap = gun.r * 0.42;
  for (let b = 0; b < gun.barrels; b++) {
    const bx = (b - (gun.barrels - 1) / 2) * gap;
    const path = (gg: Ctx) =>
      gg.roundRect(
        (bx - gun.r * 0.1) * S,
        -(gun.r * 0.5 + gun.len) * S,
        gun.r * 0.2 * S,
        (gun.len + gun.r * 0.4) * S,
        gun.r * 0.06 * S,
      );
    castShadow(g, path, S * 0.8, S * 1.2, S * 0.4, 0.45);
    g.beginPath();
    path(g);
    g.fillStyle = shade(color, -0.25);
    g.fill();
    bevel(g, path, gun.r * 0.06 * S, 0.5, 0.35);
  }
  const house = (gg: Ctx) => {
    gg.moveTo(-gun.r * S, gun.r * 0.6 * S);
    gg.lineTo(-gun.r * S, -gun.r * 0.1 * S);
    gg.quadraticCurveTo(-gun.r * S, -gun.r * 0.75 * S, 0, -gun.r * 0.8 * S);
    gg.quadraticCurveTo(gun.r * S, -gun.r * 0.75 * S, gun.r * S, -gun.r * 0.1 * S);
    gg.lineTo(gun.r * S, gun.r * 0.6 * S);
    gg.quadraticCurveTo(0, gun.r * 1.05 * S, -gun.r * S, gun.r * 0.6 * S);
  };
  castShadow(g, house, gun.r * 0.25 * S, gun.r * 0.35 * S, gun.r * 0.15 * S, 0.5);
  g.beginPath();
  house(g);
  g.fillStyle = color;
  g.fill();
  bevel(g, house, gun.r * 0.25 * S, 0.45, 0.35);
  engrave(
    g,
    (gg) => {
      gg.moveTo(-gun.r * 0.6 * S, gun.r * 0.2 * S);
      gg.lineTo(gun.r * 0.6 * S, gun.r * 0.2 * S);
    },
    gun.r * 0.06 * S,
    0.35,
    0.1,
  );
  g.fillStyle = shade(color, -0.35);
  g.beginPath();
  g.arc(gun.r * 0.4 * S, gun.r * 0.45 * S, gun.r * 0.14 * S, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function funnel(g: Ctx, y: number, r: number, color: string): void {
  const path = (gg: Ctx) => gg.ellipse(0, y * S, r * 0.8 * S, r * S, 0, 0, Math.PI * 2);
  castShadow(g, path, r * 0.9 * S, r * 1.4 * S, r * 0.4 * S, 0.5);
  g.beginPath();
  path(g);
  g.fillStyle = color;
  g.fill();
  bevel(g, path, r * 0.3 * S, 0.5, 0.4);
  // the black cap and the dark mouth
  g.fillStyle = "#1d1e20";
  g.beginPath();
  g.ellipse(0, y * S, r * 0.62 * S, r * 0.8 * S, 0, 0, Math.PI * 2);
  g.fill();
  const grad = g.createRadialGradient(0, y * S, 0, 0, y * S, r * 0.6 * S);
  grad.addColorStop(0, "#050505");
  grad.addColorStop(1, "#2a2826");
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(0, y * S, r * 0.48 * S, r * 0.64 * S, 0, 0, Math.PI * 2);
  g.fill();
}

// ---- the whole ship ------------------------------------------------------------------------

export function paintShip(sp: ShipSpec): Surface {
  const foam = sp.foam ?? 6;
  const W = Math.ceil(sp.beam + foam * 2 + 8);
  const H = Math.ceil(sp.len + foam * 2 + 8);
  const s = surface(W * S, H * S);
  const g = s.g;
  g.translate((W / 2) * S, (H / 2) * S);
  const hp = hullPts(sp);
  const hull = (gg: Ctx) => smoothPath(gg, hp, true, 0.3);
  const L = sp.len;
  const top = -L / 2;
  const at = (f: number) => top + f * L;

  // a thin foam line along the hull, spray at the bow and wash at the stern
  if (foam > 0) {
    g.save();
    g.filter = `blur(${S * 1.1}px)`;
    g.lineWidth = foam * 0.45 * S;
    g.strokeStyle = "rgba(232,240,238,0.35)";
    g.beginPath();
    hull(g);
    g.stroke();
    g.fillStyle = "rgba(240,246,244,0.75)";
    g.beginPath();
    g.ellipse(0, (top + 1.5) * S, sp.beam * 0.22 * S, 2.6 * S, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(236,244,242,0.45)";
    g.beginPath();
    g.ellipse(0, (-top + foam * 0.5) * S, sp.beam * 0.42 * S, foam * 0.7 * S, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    // the hull's shadow on the water
    castShadow(g, hull, S * 2, S * 3, S * 1.5, 0.35);
  }
  // hull sides (the strip of side seen beyond the deck edge) and the deck
  g.beginPath();
  hull(g);
  g.fillStyle = shade(sp.hull, -0.2);
  g.fill();
  const inset = Math.max(1, sp.beam * 0.06);
  const deckPts = hullPts({ ...sp, len: sp.len - inset * 2, beam: sp.beam - inset * 2 });
  const deck = (gg: Ctx) => smoothPath(gg, deckPts, true, 0.3);
  g.beginPath();
  deck(g);
  g.fillStyle = sp.deckColor;
  g.fill();
  within(g, deck, () => {
    if (sp.deck === "wood") {
      for (let x = -sp.beam / 2; x < sp.beam / 2; x += 1.1) {
        g.fillStyle = `rgba(40,24,10,${0.12 + 0.1 * fbm(x * 3, 0, sp.seed, 1)})`;
        g.fillRect(x * S, top * S, 0.18 * S, L * S);
        // plank butts
        const r = rng(sp.seed + Math.round(x * 10));
        for (let y = top + r() * 9; y < -top; y += 9 + r() * 3)
          g.fillRect(x * S, y * S, 1.1 * S, 0.14 * S);
      }
    } else {
      for (let y = top + 6; y < -top; y += 6)
        engrave(
          g,
          (gg) => {
            gg.moveTo(-sp.beam * S, y * S);
            gg.lineTo(sp.beam * S, y * S);
          },
          0.25 * S,
          0.2,
          0.06,
        );
      engrave(
        g,
        (gg) => {
          gg.moveTo(0, top * S);
          gg.lineTo(0, -top * S);
        },
        0.25 * S,
        0.14,
        0.05,
      );
    }
    if (sp.flight) {
      g.fillStyle = "rgba(230,226,210,0.75)";
      g.fillRect(-0.3 * S, (top + 8) * S, 0.6 * S, (L - 16) * S);
      for (let y = top + 10; y < -top - 10; y += 6) g.fillRect(-0.3 * S, y * S, 0.6 * S, 2.6 * S);
      g.fillStyle = "rgba(230,226,210,0.6)";
      g.fillRect(-sp.beam * 0.42 * S, (top + 6) * S, 0.4 * S, (L - 12) * S);
      g.fillRect(sp.beam * 0.42 * S - 0.4 * S, (top + 6) * S, 0.4 * S, (L - 12) * S);
      // lifts
      for (const f of [0.28, 0.7]) {
        g.strokeStyle = "rgba(20,20,20,0.4)";
        g.lineWidth = 0.4 * S;
        g.strokeRect(-sp.beam * 0.22 * S, (at(f) - 6) * S, sp.beam * 0.44 * S, 12 * S);
      }
    }
    if (sp.dazzle) {
      g.save();
      g.setTransform(1, 0, 0, 1, 0, 0);
      paintThrough(
        g,
        mask(s.w, s.h, (x, y) => {
          const v = Math.sin(
            (x * 0.6 + y * 1.4) / (7 * S) + fbm(x / (20 * S), y / (20 * S), sp.seed, 2) * 4,
          );
          return v > 0.35 ? 0.55 : 0;
        }),
        sp.dazzle,
      );
      g.restore();
    }
  });
  bevel(g, deck, 1.2 * S, 0.35, 0.25);
  // gunwale line
  g.strokeStyle = shade(sp.hull, 0.15);
  g.lineWidth = 0.5 * S;
  g.beginPath();
  deck(g);
  g.stroke();
  // anchor chains and bollards at the bow
  g.strokeStyle = "rgba(30,28,26,0.8)";
  g.lineWidth = 0.4 * S;
  for (const sx of [-1, 1]) {
    g.beginPath();
    g.moveTo(sx * sp.beam * 0.16 * S, (top + 4) * S);
    g.lineTo(sx * sp.beam * 0.08 * S, (top + 10) * S);
    g.stroke();
  }
  // hatches
  for (const f of sp.hatches ?? []) {
    const w = sp.beam * 0.5;
    const h = Math.min(L * 0.08, 14);
    block(g, 0, at(f), w, h, 0.4, shade(sp.deckColor, -0.18), 0.8);
    within(
      g,
      (gg) => gg.rect((-w / 2) * S, (at(f) - h / 2) * S, w * S, h * S),
      () => {
        for (let k = 1; k < 4; k++)
          engrave(
            g,
            (gg) => {
              gg.moveTo((-w / 2) * S, (at(f) - h / 2 + (h * k) / 4) * S);
              gg.lineTo((w / 2) * S, (at(f) - h / 2 + (h * k) / 4) * S);
            },
            0.3 * S,
            0.3,
            0.08,
          );
      },
    );
  }
  // deckhouses, lowest level first
  for (const [f, lf, wf, levels] of sp.houses ?? []) {
    for (let lv = 0; lv < levels; lv++) {
      const k = 1 - lv * 0.2;
      const w = sp.beam * wf * (1 - lv * 0.12);
      const h = L * lf * k;
      const yy = at(f) - (L * lf - h) * 0.45;
      block(g, 0, yy, w, h, Math.min(w, h) * 0.08, shade(sp.hull, 0.1 + lv * 0.05), 1.2 + lv * 0.5);
      // portholes and windows on the top level's front
      if (lv === levels - 1) {
        g.fillStyle = "rgba(20,26,30,0.85)";
        for (let i = 0; i < 4; i++)
          g.fillRect(
            (-w * 0.36 + (i * w * 0.72) / 3 - 0.4) * S,
            (yy - h / 2 + 0.6) * S,
            0.8 * S,
            0.6 * S,
          );
      }
    }
  }
  for (const f of sp.masts ?? []) {
    g.strokeStyle = "rgba(24,24,24,0.85)";
    g.lineWidth = 0.4 * S;
    g.beginPath();
    g.moveTo(-sp.beam * 0.3 * S, at(f) * S);
    g.lineTo(sp.beam * 0.3 * S, at(f) * S);
    g.stroke();
    g.fillStyle = "#2a2a2a";
    g.beginPath();
    g.arc(0, at(f) * S, 0.7 * S, 0, Math.PI * 2);
    g.fill();
    // the mast's long shadow on the deck
    g.strokeStyle = "rgba(0,0,0,0.25)";
    g.beginPath();
    g.moveTo(0, at(f) * S);
    g.lineTo(5 * S, (at(f) + 7) * S);
    g.stroke();
  }
  for (let b = 0; b < (sp.boats ?? 0); b++) {
    const side = b % 2 ? 1 : -1;
    const y = at(0.48) + Math.floor(b / 2) * 6;
    block(g, side * sp.beam * 0.3, y, 1.8, 4.5, 0.9, "#c8c4b4", 0.8);
  }
  for (const [f, r] of sp.funnels ?? []) funnel(g, at(f), r, shade(sp.hull, 0.05));
  for (const gun of sp.guns ?? []) gunTurret(g, { ...gun, y: at(gun.y) }, shade(sp.hull, 0.08));
  if (sp.flag) {
    g.fillStyle = "#4a525a";
    g.fillRect(-1 * S, (-top - 3) * S, 2.6 * S, 1.8 * S);
    g.fillStyle = "#ecebe4";
    g.fillRect(0, (-top - 2.8) * S, 0.3 * S, 1.4 * S);
  }
  // rust, grime and the light
  g.setTransform(1, 0, 0, 1, 0, 0);
  const rust = sp.rust ?? 0.5;
  paintThrough(
    g,
    mask(
      s.w,
      s.h,
      (x, y) => smooth(0.62, 0.82, fbm(x / (1.2 * S), y / (6 * S), sp.seed + 5, 3)) * 0.35 * rust,
    ),
    "#6e3a1e",
  );
  grime(s, sp.seed + 6, 0.12, 8 * S);
  chips(s, sp.seed + 7, Math.round((W * H) / 6), () => 0.4, 0.3 * S);
  sunlight(s, 0.14);
  grain(s, sp.seed + 8, 0.03);
  return edgeLine(shrink(s.c, W * SOUT, H * SOUT), 0.45, 1.2);
}

/** A turret or a part on its own (a boss's moving parts), centred in a square frame. */
export function paintPart(size: number, draw: (g: Ctx) => void, seed: number): Surface {
  const s = surface(size * S, size * S);
  s.g.translate((size / 2) * S, (size / 2) * S);
  draw(s.g);
  s.g.setTransform(1, 0, 0, 1, 0, 0);
  grime(s, seed, 0.2, 4 * S);
  sunlight(s, 0.12);
  grain(s, seed + 1, 0.03);
  return edgeLine(shrink(s.c, size * SOUT, size * SOUT), 0.45, 1.2);
}

export const S_UNIT = S;
export { block, funnel, rivets, lerp };
