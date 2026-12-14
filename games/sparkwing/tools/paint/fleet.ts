/**
 * The Iron Armada's ships and boats, ground targets and the pickups (session 13d): invented types
 * built from ships.ts's pieces. Sizes are native px (40 a tile).
 */
import {
  type Ctx,
  type Surface,
  bevel,
  castShadow,
  engrave,
  fbm,
  rng,
  shade,
  smoothPath,
} from "./kit.ts";
import { type ShipSpec, S_UNIT as S, block, gunTurret, paintPart, paintShip } from "./ships.ts";

const SLATE = "#5d666c";
const GREY = "#7b8286";
const DECK = "#8a8f90";
const PLANK = "#9c8462";

export const SHIPS: ShipSpec[] = [
  {
    id: "patrol",
    len: 46,
    beam: 11,
    bow: 0.32,
    stern: "square",
    hull: GREY,
    deck: "wood",
    deckColor: PLANK,
    houses: [[0.45, 0.2, 0.62, 2]],
    guns: [{ y: 0.2, r: 2.4, barrels: 1, len: 4 }],
    masts: [0.42],
    seed: 41,
    flag: true,
  },
  {
    id: "torpedo",
    len: 40,
    beam: 9,
    bow: 0.4,
    stern: "square",
    hull: "#6c7478",
    deck: "steel",
    deckColor: "#767d80",
    houses: [[0.4, 0.16, 0.6, 1]],
    guns: [{ y: 0.72, r: 1.8, barrels: 2, len: 3 }],
    seed: 42,
  },
  {
    id: "freighter",
    len: 110,
    beam: 20,
    bow: 0.18,
    stern: "round",
    hull: "#59524a",
    deck: "steel",
    deckColor: "#6e655a",
    hatches: [0.18, 0.32, 0.68, 0.82],
    houses: [[0.52, 0.14, 0.7, 3]],
    funnels: [[0.52, 3.2]],
    masts: [0.25, 0.75],
    guns: [
      { y: 0.07, r: 2.4, barrels: 1, len: 5 },
      { y: 0.93, r: 2.4, barrels: 1, len: 5, turn: Math.PI },
    ],
    boats: 2,
    rust: 0.9,
    seed: 43,
    flag: true,
  },
  {
    id: "flakbarge",
    len: 70,
    beam: 26,
    bow: 0.1,
    stern: "square",
    hull: "#555b5e",
    deck: "steel",
    deckColor: "#6a7072",
    houses: [[0.5, 0.18, 0.42, 1]],
    guns: [
      { y: 0.2, x: -6, r: 3, barrels: 4, len: 4.5 },
      { y: 0.2, x: 6, r: 3, barrels: 4, len: 4.5 },
      { y: 0.8, x: -6, r: 3, barrels: 4, len: 4.5 },
      { y: 0.8, x: 6, r: 3, barrels: 4, len: 4.5 },
    ],
    rust: 0.8,
    seed: 44,
  },
  {
    id: "gunboat",
    len: 64,
    beam: 15,
    bow: 0.22,
    stern: "round",
    hull: "#5e665a",
    deck: "wood",
    deckColor: "#8c7656",
    houses: [[0.5, 0.22, 0.62, 2]],
    funnels: [[0.56, 2.2]],
    guns: [
      { y: 0.18, r: 3.2, barrels: 1, len: 7 },
      { y: 0.84, r: 2.6, barrels: 1, len: 5, turn: Math.PI },
    ],
    masts: [0.38],
    seed: 45,
    flag: true,
  },
  {
    id: "armourbarge",
    len: 80,
    beam: 30,
    bow: 0.12,
    stern: "square",
    hull: "#4a4f52",
    deck: "steel",
    deckColor: "#585e61",
    houses: [[0.5, 0.5, 0.78, 2]],
    guns: [{ y: 0.5, r: 5, barrels: 2, len: 8 }],
    rust: 1,
    seed: 46,
  },
  {
    id: "destroyer",
    len: 150,
    beam: 18,
    bow: 0.3,
    stern: "round",
    hull: SLATE,
    deck: "steel",
    deckColor: DECK,
    houses: [
      [0.32, 0.12, 0.6, 3],
      [0.62, 0.1, 0.5, 1],
    ],
    funnels: [
      [0.44, 2.6],
      [0.54, 2.6],
    ],
    guns: [
      { y: 0.14, r: 3.2, barrels: 1, len: 6 },
      { y: 0.22, r: 3.2, barrels: 1, len: 6 },
      { y: 0.8, r: 3.2, barrels: 1, len: 6, turn: Math.PI },
      { y: 0.9, r: 3.2, barrels: 1, len: 6, turn: Math.PI },
    ],
    masts: [0.38],
    dazzle: "#3e464c",
    seed: 47,
    flag: true,
  },
  {
    id: "icebreaker",
    len: 170,
    beam: 30,
    bow: 0.26,
    stern: "round",
    hull: "#6a7276",
    deck: "steel",
    deckColor: "#9aa0a2",
    houses: [[0.42, 0.2, 0.62, 4]],
    funnels: [[0.56, 4]],
    guns: [
      { y: 0.14, r: 4.4, barrels: 2, len: 8 },
      { y: 0.84, r: 4.4, barrels: 2, len: 8, turn: Math.PI },
    ],
    masts: [0.3],
    boats: 4,
    seed: 48,
    flag: true,
  },
  {
    id: "carrier",
    len: 230,
    beam: 40,
    bow: 0.12,
    stern: "square",
    hull: SLATE,
    deck: "wood",
    deckColor: "#7a6a54",
    flight: true,
    seed: 49,
  },
  {
    id: "dreadnought",
    len: 300,
    beam: 52,
    bow: 0.24,
    stern: "round",
    hull: "#4f585e",
    deck: "wood",
    deckColor: "#8a7658",
    houses: [
      [0.38, 0.12, 0.5, 5],
      [0.62, 0.08, 0.38, 2],
    ],
    funnels: [
      [0.48, 5],
      [0.54, 5],
    ],
    masts: [0.35, 0.66],
    boats: 6,
    rust: 0.6,
    seed: 50,
    flag: true,
  },
];

/** The dreadnought's and carrier's moving parts, and the deck guns other bosses carry. */
export const PARTS: { id: string; size: number; paint: (g: Ctx) => void; seed: number }[] = [
  {
    id: "turret-big",
    size: 56,
    seed: 61,
    paint: (g) => gunTurret(g, { y: 3, r: 9, barrels: 3, len: 18 }, "#5c656b"),
  },
  {
    id: "turret-mid",
    size: 40,
    seed: 62,
    paint: (g) => gunTurret(g, { y: 2, r: 6, barrels: 2, len: 12 }, "#5c656b"),
  },
  {
    id: "turret-flak",
    size: 24,
    seed: 63,
    paint: (g) => gunTurret(g, { y: 1, r: 4.4, barrels: 4, len: 6 }, "#5a6062"),
  },
  {
    id: "turret-small",
    size: 24,
    seed: 64,
    paint: (g) => gunTurret(g, { y: 1, r: 3.4, barrels: 1, len: 7 }, "#61686c"),
  },
  {
    id: "funnel",
    size: 24,
    seed: 65,
    paint: (g) => {
      const p = (gg: Ctx) => gg.ellipse(0, 0, 6 * S, 8 * S, 0, 0, Math.PI * 2);
      castShadow(g, p, 4 * S, 6 * S, 2 * S, 0.5);
      g.beginPath();
      p(g);
      g.fillStyle = "#59626a";
      g.fill();
      bevel(g, p, 2 * S, 0.5, 0.4);
      g.fillStyle = "#151617";
      g.beginPath();
      g.ellipse(0, 0, 4.4 * S, 6 * S, 0, 0, Math.PI * 2);
      g.fill();
    },
  },
];

// ---- ground targets ----------------------------------------------------------------------

function concrete(g: Ctx, path: (g: Ctx) => void, seed: number, color = "#9c9a90"): void {
  castShadow(g, path, 2 * S, 3 * S, 1.6 * S, 0.5);
  g.beginPath();
  path(g);
  g.fillStyle = color;
  g.fill();
  g.save();
  g.clip();
  const r = rng(seed);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? "255,255,255" : "0,0,0"},${0.04 + r() * 0.06})`;
    g.beginPath();
    g.arc((r() - 0.5) * 40 * S, (r() - 0.5) * 40 * S, (1 + r() * 3) * S, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  bevel(g, path, 2 * S, 0.5, 0.35);
}

function sandbags(g: Ctx, r: number, seed: number, gap = 0): void {
  const rnd = rng(seed);
  for (let ring = 0; ring < 2; ring++) {
    const rr = r - ring * 1.6;
    const n = Math.round((Math.PI * 2 * rr) / 2.6);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + ring * 0.3;
      if (
        gap &&
        Math.abs(((a + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)) - Math.PI) > Math.PI - gap
      )
        continue;
      const x = Math.cos(a) * rr * S;
      const y = Math.sin(a) * rr * S;
      const p = (gg: Ctx) => gg.ellipse(x, y, 1.5 * S, 0.95 * S, a + Math.PI / 2, 0, Math.PI * 2);
      castShadow(g, p, 0.5 * S, 0.8 * S, 0.4 * S, 0.4);
      g.beginPath();
      p(g);
      g.fillStyle = shade("#9a8a66", (rnd() - 0.5) * 0.2);
      g.fill();
      bevel(g, p, 0.5 * S, 0.45, 0.35);
    }
  }
}

export const GROUND: { id: string; size: number; paint: (g: Ctx) => void; seed: number }[] = [
  {
    id: "pillbox",
    size: 40,
    seed: 71,
    paint: (g) => {
      const p = (gg: Ctx) =>
        smoothPath(
          gg,
          Array.from(
            { length: 6 },
            (_, i) =>
              [
                Math.cos((i / 6) * Math.PI * 2) * 13 * S,
                Math.sin((i / 6) * Math.PI * 2) * 13 * S,
              ] as const,
          ),
          true,
          0.15,
        );
      concrete(g, p, 71);
      g.fillStyle = "#121212";
      g.fillRect(-6 * S, 9 * S, 12 * S, 1.6 * S);
      engrave(g, (gg) => gg.arc(0, 0, 7 * S, 0, Math.PI * 2), 0.5 * S, 0.3, 0.1);
    },
  },
  {
    id: "flakpit",
    size: 40,
    seed: 72,
    paint: (g) => {
      g.fillStyle = "rgba(60,52,40,0.55)";
      g.beginPath();
      g.arc(0, 0, 15 * S, 0, Math.PI * 2);
      g.fill();
      sandbags(g, 15, 72);
      gunTurret(g, { y: 1, r: 4.4, barrels: 4, len: 7 }, "#5d6458");
    },
  },
  {
    id: "coastgun",
    size: 56,
    seed: 73,
    paint: (g) => {
      const p = (gg: Ctx) => gg.arc(0, 0, 22 * S, 0, Math.PI * 2);
      concrete(g, p, 73, "#8e8c84");
      g.fillStyle = "rgba(30,30,28,0.5)";
      g.beginPath();
      g.arc(0, 0, 15 * S, 0, Math.PI * 2);
      g.fill();
      gunTurret(g, { y: 2, r: 9, barrels: 1, len: 18 }, "#626a62");
    },
  },
  {
    id: "searchlight",
    size: 32,
    seed: 74,
    paint: (g) => {
      sandbags(g, 11, 74);
      const p = (gg: Ctx) => gg.arc(0, 0, 5 * S, 0, Math.PI * 2);
      castShadow(g, p, S, 1.6 * S, S, 0.5);
      g.beginPath();
      p(g);
      g.fillStyle = "#585e5a";
      g.fill();
      bevel(g, p, 1.4 * S, 0.5, 0.4);
      const lens = g.createRadialGradient(0, -1 * S, 0, 0, -1 * S, 3.6 * S);
      lens.addColorStop(0, "#fffbe0");
      lens.addColorStop(1, "#c9c09a");
      g.fillStyle = lens;
      g.beginPath();
      g.ellipse(0, -1 * S, 3.6 * S, 2.4 * S, 0, 0, Math.PI * 2);
      g.fill();
    },
  },
  {
    id: "armourcar",
    size: 32,
    seed: 75,
    paint: (g) => {
      for (const sx of [-1, 1])
        for (const y of [-7, 0, 7]) {
          g.fillStyle = "#1c1c1c";
          g.fillRect((sx * 6.2 - 1.2) * S, (y - 2) * S, 2.4 * S, 4 * S);
        }
      block(g, 0, 0, 11, 24, 1.6, "#5b6048", 1.4);
      gunTurret(g, { y: -1, r: 4, barrels: 1, len: 7 }, "#666c52");
      engrave(
        g,
        (gg) => {
          gg.moveTo(-5 * S, 8 * S);
          gg.lineTo(5 * S, 8 * S);
        },
        0.4 * S,
        0.35,
        0.1,
      );
    },
  },
  {
    id: "railgun",
    size: 64,
    seed: 76,
    paint: (g) => {
      for (const y of [-20, -8, 8, 20]) {
        g.fillStyle = "#1e1d1c";
        g.fillRect(-7 * S, (y - 2) * S, 14 * S, 4 * S);
      }
      block(g, 0, 4, 12, 50, 1.2, "#545a52", 1.6);
      gunTurret(g, { y: 8, r: 6, barrels: 1, len: 30 }, "#5f665c");
    },
  },
  {
    id: "cranegun",
    size: 56,
    seed: 77,
    paint: (g) => {
      // a dockside crane's girder arm with a gun on its cab
      g.save();
      g.rotate(-0.5);
      block(g, 0, -10, 5, 36, 0.5, "#7a5a3a", 3);
      g.strokeStyle = "rgba(30,20,10,0.6)";
      g.lineWidth = 0.4 * S;
      for (let y = -27; y < 6; y += 3) {
        g.beginPath();
        g.moveTo(-2.5 * S, y * S);
        g.lineTo(2.5 * S, (y + 3) * S);
        g.stroke();
      }
      g.restore();
      block(g, 0, 4, 14, 14, 1, "#6a6458", 2);
      gunTurret(g, { y: 4, r: 4, barrels: 2, len: 8 }, "#5f665c");
    },
  },
];

// ---- pickups ------------------------------------------------------------------------------

function canister(color: string): (g: Ctx) => void {
  return (g) => {
    // a parachute canopy seen from above, cords to a painted canister
    const cp = (gg: Ctx) => gg.arc(0, -3 * S, 7 * S, 0, Math.PI * 2);
    castShadow(g, cp, 1.5 * S, 2.5 * S, 1.6 * S, 0.3);
    g.beginPath();
    cp(g);
    g.fillStyle = "#d8d2bc";
    g.fill();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.fillStyle = i % 2 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.12)";
      g.beginPath();
      g.moveTo(0, -3 * S);
      g.arc(0, -3 * S, 7 * S, a, a + Math.PI / 4);
      g.fill();
    }
    bevel(g, cp, 1.6 * S, 0.35, 0.35);
    const body = (gg: Ctx) => gg.roundRect(-2.2 * S, 1 * S, 4.4 * S, 7 * S, 1.2 * S);
    castShadow(g, body, 0.6 * S, S, 0.5 * S, 0.5);
    g.beginPath();
    body(g);
    g.fillStyle = color;
    g.fill();
    bevel(g, body, 0.8 * S, 0.45, 0.45);
    g.fillStyle = "rgba(240,236,220,0.85)";
    g.fillRect(-2.2 * S, 3.6 * S, 4.4 * S, 0.8 * S);
  };
}

export const PICKUPS: { id: string; size: number; paint: (g: Ctx) => void; seed: number }[] = [
  { id: "can-guns", size: 20, seed: 81, paint: canister("#b2962e") },
  { id: "can-rockets", size: 20, seed: 82, paint: canister("#9a3a2a") },
  { id: "can-cannon", size: 20, seed: 83, paint: canister("#3e6a8a") },
  {
    id: "ammo",
    size: 12,
    seed: 84,
    paint: (g) => {
      for (let i = -1; i <= 1; i++) {
        const p = (gg: Ctx) => gg.roundRect((i * 2.4 - 0.9) * S, -3.6 * S, 1.8 * S, 7 * S, 0.9 * S);
        castShadow(g, p, 0.4 * S, 0.6 * S, 0.3 * S, 0.5);
        g.beginPath();
        p(g);
        const gr = g.createLinearGradient((i * 2.4 - 0.9) * S, 0, (i * 2.4 + 0.9) * S, 0);
        gr.addColorStop(0, "#7a5a1c");
        gr.addColorStop(0.4, "#e8c46a");
        gr.addColorStop(1, "#6a4a14");
        g.fillStyle = gr;
        g.fill();
        g.fillStyle = "#8a8e90";
        g.fillRect((i * 2.4 - 0.9) * S, -3.6 * S, 1.8 * S, 2 * S);
      }
    },
  },
  {
    id: "badge",
    size: 14,
    seed: 85,
    paint: (g) => {
      const p = (gg: Ctx) => gg.arc(0, 0, 5.4 * S, 0, Math.PI * 2);
      castShadow(g, p, 0.6 * S, 0.9 * S, 0.5 * S, 0.5);
      g.beginPath();
      p(g);
      const gr = g.createRadialGradient(-2 * S, -2 * S, 0, 0, 0, 5.4 * S);
      gr.addColorStop(0, "#f4e2a0");
      gr.addColorStop(1, "#8a6a22");
      g.fillStyle = gr;
      g.fill();
      g.fillStyle = "#22324f";
      g.beginPath();
      g.arc(0, 0, 3.6 * S, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#e2e0d2";
      g.beginPath();
      g.moveTo(0, -2 * S);
      g.lineTo(2.8 * S, 0.6 * S);
      g.lineTo(0, -0.2 * S);
      g.lineTo(-2.8 * S, 0.6 * S);
      g.closePath();
      g.fill();
    },
  },
  {
    id: "strike",
    size: 16,
    seed: 86,
    paint: (g) => {
      // a bomb with fins, nose up
      const p = (gg: Ctx) => gg.ellipse(0, -0.5 * S, 2.6 * S, 5 * S, 0, 0, Math.PI * 2);
      castShadow(g, p, 0.6 * S, S, 0.5 * S, 0.5);
      for (const sx of [-1, 1]) {
        g.fillStyle = "#3e4438";
        g.fillRect(sx > 0 ? 0 : -3 * S, 3 * S, 3 * S, 3.4 * S);
      }
      g.beginPath();
      p(g);
      g.fillStyle = "#55603e";
      g.fill();
      bevel(g, p, 1 * S, 0.5, 0.45);
      g.fillStyle = "#c9a640";
      g.fillRect(-2.5 * S, -3 * S, 5 * S, 0.8 * S);
    },
  },
  {
    id: "flare",
    size: 14,
    seed: 87,
    paint: (g) => {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 6.5 * S);
      gr.addColorStop(0, "rgba(255,250,220,1)");
      gr.addColorStop(0.25, "rgba(255,210,120,0.9)");
      gr.addColorStop(0.6, "rgba(230,90,40,0.35)");
      gr.addColorStop(1, "rgba(230,90,40,0)");
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, 6.5 * S, 0, Math.PI * 2);
      g.fill();
    },
  },
  {
    id: "plate",
    size: 14,
    seed: 88,
    paint: (g) => {
      const p = (gg: Ctx) => {
        gg.moveTo(-4.4 * S, -4.6 * S);
        gg.lineTo(4.4 * S, -4.6 * S);
        gg.lineTo(4.4 * S, 0.6 * S);
        gg.quadraticCurveTo(4 * S, 4 * S, 0, 5.4 * S);
        gg.quadraticCurveTo(-4 * S, 4 * S, -4.4 * S, 0.6 * S);
        gg.closePath();
      };
      castShadow(g, p, 0.6 * S, S, 0.5 * S, 0.5);
      g.beginPath();
      p(g);
      g.fillStyle = "#8b9294";
      g.fill();
      bevel(g, p, 1.1 * S, 0.5, 0.55);
      for (const [x, y] of [
        [-3.2, -3.4],
        [3.2, -3.4],
        [0, 3.6],
      ] as const) {
        g.fillStyle = "#4a4e50";
        g.beginPath();
        g.arc(x * S, y * S, 0.5 * S, 0, Math.PI * 2);
        g.fill();
      }
    },
  },
  {
    id: "goldwings",
    size: 18,
    seed: 89,
    paint: (g) => {
      const p = (gg: Ctx) => {
        gg.moveTo(0, -1.5 * S);
        for (const sx of [1, -1]) {
          gg.moveTo(0, -1 * S);
          gg.bezierCurveTo(sx * 3 * S, -4 * S, sx * 7 * S, -3 * S, sx * 8 * S, -2.2 * S);
          gg.bezierCurveTo(sx * 6 * S, -0.4 * S, sx * 4 * S, 1.4 * S, 0, 1.6 * S);
          gg.closePath();
        }
        gg.moveTo(2.2 * S, 0);
        gg.arc(0, 0, 2.2 * S, 0, Math.PI * 2);
      };
      castShadow(g, p, 0.6 * S, S, 0.6 * S, 0.5);
      g.beginPath();
      p(g);
      const gr = g.createLinearGradient(0, -4 * S, 0, 2 * S);
      gr.addColorStop(0, "#fff1b0");
      gr.addColorStop(0.5, "#d8a838");
      gr.addColorStop(1, "#7a5212");
      g.fillStyle = gr;
      g.fill();
      bevel(g, p, 0.6 * S, 0.5, 0.6);
      g.strokeStyle = "rgba(90,60,10,0.6)";
      g.lineWidth = 0.25 * S;
      for (const sx of [1, -1])
        for (let k = 1; k < 4; k++) {
          g.beginPath();
          g.moveTo(sx * (1.6 + k * 1.4) * S, (-2.6 + k * 0.4) * S);
          g.lineTo(sx * (1.2 + k * 1.2) * S, (0.4 + k * 0.1) * S);
          g.stroke();
        }
    },
  },
];

export function paintShips(): [string, Surface][] {
  return SHIPS.map((sp) => [`ship-${sp.id}`, paintShip(sp)]);
}
export function paintSmall(list: typeof GROUND): [string, Surface][] {
  return list.map((p) => [p.id, paintPart(p.size, p.paint, p.seed)]);
}
export { fbm };
