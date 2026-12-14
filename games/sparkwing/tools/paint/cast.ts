/**
 * The small pieces of the story and the fight that aren't planes or ships, on one sheet of 128 px
 * frames (one image asset, since a package may hold at most 128): a crewman under his parachute,
 * the crew's boat rowing away, a lighthouse seen from above (one of the six lights), the squadron's
 * emblem, a field radio for whoever is speaking, and the Swift's rocket. In CAST order.
 */
import {
  type Ctx,
  type Surface,
  bevel,
  castShadow,
  grime,
  shrink,
  sunlight,
  surface,
} from "./kit.ts";

/** The frames on the sheet, in order. */
export const CAST = ["chute", "boat", "light", "light-on", "emblem", "radio", "rocket"] as const;
const F = 128;
const K = 4;

function frame(draw: (g: Ctx, r: number) => void, seed: number): Surface {
  const big = surface(F * K, F * K);
  big.g.translate((F * K) / 2, (F * K) / 2);
  draw(big.g, (F * K) / 2);
  big.g.setTransform(1, 0, 0, 1, 0, 0);
  grime(big, seed, 0.12, 40);
  sunlight(big, 0.12);
  return shrink(big.c, F, F);
}

const disc = (r: number) => (g: Ctx) => g.arc(0, 0, r, 0, Math.PI * 2);

/** A parachute from above: eight gores, khaki silk, the vent in the middle, a man under it. */
function chute(g: Ctx, R: number): void {
  const r = R * 0.62;
  castShadow(g, disc(r), R * 0.18, R * 0.24, R * 0.06, 0.35);
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2;
    const a1 = ((k + 1) / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, r, a0, a1);
    g.closePath();
    const lit = 0.5 + 0.5 * Math.cos(a0 + Math.PI / 8 + Math.PI * 0.75);
    g.fillStyle = k % 2 ? `hsl(45,22%,${58 + lit * 18}%)` : `hsl(44,18%,${66 + lit * 16}%)`;
    g.fill();
  }
  bevel(g, disc(r), R * 0.1, 0.4, 0.25);
  g.strokeStyle = "rgba(60,54,40,0.5)";
  g.lineWidth = R * 0.012;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    g.stroke();
  }
  g.fillStyle = "#3a3628";
  g.beginPath();
  g.arc(0, 0, r * 0.12, 0, Math.PI * 2);
  g.fill();
}

/** A ship's boat from above, the crew at the oars and a wake behind. */
function boat(g: Ctx, R: number): void {
  const hull = (gg: Ctx) => {
    gg.moveTo(0, -R * 0.62);
    gg.quadraticCurveTo(R * 0.3, -R * 0.3, R * 0.26, R * 0.4);
    gg.lineTo(-R * 0.26, R * 0.4);
    gg.quadraticCurveTo(-R * 0.3, -R * 0.3, 0, -R * 0.62);
  };
  // the wake
  g.save();
  g.filter = `blur(${R * 0.04}px)`;
  g.strokeStyle = "rgba(235,240,236,0.55)";
  g.lineWidth = R * 0.05;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * R * 0.22, R * 0.36);
    g.quadraticCurveTo(s * R * 0.4, R * 0.7, s * R * 0.55, R * 0.95);
    g.stroke();
  }
  g.restore();
  castShadow(g, hull, R * 0.04, R * 0.05, R * 0.03, 0.45);
  g.beginPath();
  hull(g);
  g.fillStyle = "#6e5a3e";
  g.fill();
  bevel(g, hull, R * 0.05, 0.5, 0.3);
  // thwarts, oars and the crew
  g.fillStyle = "#4a3c28";
  for (const y of [-0.25, 0, 0.22]) g.fillRect(-R * 0.24, y * R, R * 0.48, R * 0.05);
  g.strokeStyle = "#8a7656";
  g.lineWidth = R * 0.025;
  for (const y of [-0.22, 0.03])
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * R * 0.2, y * R);
      g.lineTo(s * R * 0.7, y * R + R * 0.12);
      g.stroke();
    }
  for (const [x, y] of [
    [0, -0.18],
    [0, 0.08],
    [0, 0.3],
  ] as const) {
    g.fillStyle = "#43502f";
    g.beginPath();
    g.ellipse(x * R, y * R, R * 0.1, R * 0.07, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#b89a7a";
    g.beginPath();
    g.arc(x * R, y * R - R * 0.02, R * 0.045, 0, Math.PI * 2);
    g.fill();
  }
}

/** A lighthouse from above: the white tower, its gallery rail, the lantern dark or burning. */
function lighthouse(on: boolean) {
  return (g: Ctx, R: number) => {
    if (on) {
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, R);
      glow.addColorStop(0, "rgba(255,236,170,0.95)");
      glow.addColorStop(0.3, "rgba(255,220,140,0.45)");
      glow.addColorStop(1, "rgba(255,210,120,0)");
      g.fillStyle = glow;
      g.fillRect(-R, -R, R * 2, R * 2);
    }
    castShadow(g, disc(R * 0.5), R * 0.3, R * 0.4, R * 0.08, 0.4);
    g.beginPath();
    disc(R * 0.5)(g);
    g.fillStyle = "#e4e0d4";
    g.fill();
    bevel(g, disc(R * 0.5), R * 0.08, 0.45, 0.3);
    // the red band of the gallery and its rail
    g.lineWidth = R * 0.07;
    g.strokeStyle = "#8a3a2e";
    g.beginPath();
    g.arc(0, 0, R * 0.42, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = R * 0.015;
    g.strokeStyle = "#2a2622";
    g.beginPath();
    g.arc(0, 0, R * 0.47, 0, Math.PI * 2);
    g.stroke();
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      g.fillStyle = "#2a2622";
      g.fillRect(Math.cos(a) * R * 0.47 - 2, Math.sin(a) * R * 0.47 - 2, 4, 4);
    }
    // the lantern's dome
    const dome = g.createRadialGradient(-R * 0.08, -R * 0.08, R * 0.02, 0, 0, R * 0.26);
    dome.addColorStop(0, on ? "#fff6d0" : "#8a9298");
    dome.addColorStop(1, on ? "#f2c060" : "#2e3438");
    g.fillStyle = dome;
    g.beginPath();
    g.arc(0, 0, R * 0.26, 0, Math.PI * 2);
    g.fill();
  };
}

/** The Halcyra swift with a spark for a tail on a dark-blue disc: the squadron's emblem. */
function emblem(g: Ctx, R: number): void {
  const k = R * 0.9;
  castShadow(g, disc(k * 0.86), R * 0.04, R * 0.06, R * 0.04, 0.45);
  g.fillStyle = "#d8d6c6";
  g.beginPath();
  g.arc(0, 0, k * 0.86, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#22324f";
  g.beginPath();
  g.arc(0, 0, k * 0.74, 0, Math.PI * 2);
  g.fill();
  bevel(g, disc(k * 0.86), R * 0.05, 0.4, 0.3);
  g.fillStyle = "#e6e2d2";
  g.beginPath();
  g.moveTo(0, -k * 0.42);
  g.quadraticCurveTo(k * 0.26, -k * 0.2, k * 0.62, k * 0.06);
  g.quadraticCurveTo(k * 0.3, 0, k * 0.1, k * 0.08);
  g.lineTo(0, k * 0.22);
  g.lineTo(-k * 0.1, k * 0.08);
  g.quadraticCurveTo(-k * 0.3, 0, -k * 0.62, k * 0.06);
  g.quadraticCurveTo(-k * 0.26, -k * 0.2, 0, -k * 0.42);
  g.fill();
  // the spark tail
  g.fillStyle = "#e8b848";
  g.beginPath();
  g.moveTo(0, k * 0.18);
  g.lineTo(k * 0.14, k * 0.34);
  g.lineTo(k * 0.03, k * 0.36);
  g.lineTo(k * 0.1, k * 0.58);
  g.lineTo(-k * 0.12, k * 0.3);
  g.lineTo(-k * 0.02, k * 0.29);
  g.closePath();
  g.fill();
}

/** A field radio set: an olive steel case, a dial, two knobs and the handset. */
function radio(g: Ctx, R: number): void {
  const box = (gg: Ctx) => gg.roundRect(-R * 0.62, -R * 0.42, R * 1.24, R * 0.84, R * 0.06);
  castShadow(g, box, R * 0.05, R * 0.07, R * 0.04, 0.5);
  g.beginPath();
  box(g);
  g.fillStyle = "#4e5236";
  g.fill();
  bevel(g, box, R * 0.05, 0.5, 0.3);
  // the dial
  g.fillStyle = "#d8cfae";
  g.beginPath();
  g.arc(-R * 0.22, -R * 0.04, R * 0.22, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#3a3424";
  g.lineWidth = R * 0.012;
  for (let k = 0; k < 9; k++) {
    const a = Math.PI * (0.8 + (k / 8) * 1.4);
    g.beginPath();
    g.moveTo(-R * 0.22 + Math.cos(a) * R * 0.15, -R * 0.04 + Math.sin(a) * R * 0.15);
    g.lineTo(-R * 0.22 + Math.cos(a) * R * 0.2, -R * 0.04 + Math.sin(a) * R * 0.2);
    g.stroke();
  }
  g.strokeStyle = "#8a2a1e";
  g.lineWidth = R * 0.02;
  g.beginPath();
  g.moveTo(-R * 0.22, -R * 0.04);
  g.lineTo(-R * 0.22 + R * 0.12, -R * 0.04 - R * 0.12);
  g.stroke();
  for (const y of [-0.16, 0.14]) {
    g.fillStyle = "#1e1e1a";
    g.beginPath();
    g.arc(R * 0.3, y * R, R * 0.08, 0, Math.PI * 2);
    g.fill();
  }
  // the handset on its cord
  g.strokeStyle = "#1a1a16";
  g.lineWidth = R * 0.025;
  g.beginPath();
  g.moveTo(R * 0.5, R * 0.3);
  g.bezierCurveTo(R * 0.8, R * 0.5, R * 0.7, R * 0.75, R * 0.35, R * 0.7);
  g.stroke();
  g.fillStyle = "#24241e";
  g.beginPath();
  g.roundRect(-R * 0.1, R * 0.56, R * 0.5, R * 0.14, R * 0.06);
  g.fill();
}

/** The Swift's rocket: a slim body, fins and a short flame. */
function rocket(g: Ctx, R: number): void {
  const flame = g.createLinearGradient(0, R * 0.2, 0, R * 0.8);
  flame.addColorStop(0, "rgba(255,230,160,0.95)");
  flame.addColorStop(0.4, "rgba(255,150,60,0.7)");
  flame.addColorStop(1, "rgba(120,110,100,0)");
  g.fillStyle = flame;
  g.beginPath();
  g.ellipse(0, R * 0.5, R * 0.08, R * 0.32, 0, 0, Math.PI * 2);
  g.fill();
  const body = (gg: Ctx) => {
    gg.moveTo(0, -R * 0.55);
    gg.quadraticCurveTo(R * 0.07, -R * 0.4, R * 0.07, -R * 0.25);
    gg.lineTo(R * 0.07, R * 0.25);
    gg.lineTo(-R * 0.07, R * 0.25);
    gg.lineTo(-R * 0.07, -R * 0.25);
    gg.quadraticCurveTo(-R * 0.07, -R * 0.4, 0, -R * 0.55);
  };
  g.fillStyle = "#565a4a";
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * R * 0.06, R * 0.1);
    g.lineTo(s * R * 0.18, R * 0.28);
    g.lineTo(s * R * 0.06, R * 0.25);
    g.fill();
  }
  g.beginPath();
  body(g);
  g.fillStyle = "#8a8c7c";
  g.fill();
  bevel(g, body, R * 0.03, 0.5, 0.35);
  g.fillStyle = "#b03a28";
  g.fillRect(-R * 0.07, -R * 0.3, R * 0.14, R * 0.05);
}

export function paintCast(): Surface[] {
  return [
    frame(chute, 501),
    frame(boat, 502),
    frame(lighthouse(false), 503),
    frame(lighthouse(true), 504),
    frame(emblem, 505),
    frame(radio, 506),
    frame(rocket, 507),
  ];
}
