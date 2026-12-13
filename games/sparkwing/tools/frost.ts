/**
 * Stage 4, Frostpeak Floes (challenge 4, signature `floes`). A snowfield and a glacier, a crag
 * pass hung with icicles, then the open sea full of drifting floes that block the craft and
 * carry snow tanks. Floes teach on their own (quiet riders), then with fire, then with icebats
 * diving between them. Set pieces: the crag pass and the floe field. Then Hailbeard, whose berg
 * splits into pieces that the core hops between.
 */
import { Plan } from "./plan.ts";
import { fbm, noise } from "./terrain.ts";

export function frost() {
  const p = new Plan("frost", 26, 282, "*");
  const g = p.grid;
  const H = p.height;
  const W = p.width;
  const R = (t: number) => p.row(t);
  // the snowfield: ice sheets, dark woods, a few crags
  g.where(0, H, (x, y) => fbm(x, y, 6, 31) > 0.64, "i");
  g.where(0, H, (x, y) => g.get(x, y) === "*" && fbm(x, y, 3, 32) > 0.68, "T");
  // the sea at the top end: everything above the shore is water
  const shore = R(150);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = shore + 8 + (noise(x, 0, 5, 33) - 0.5) * 6;
      if (y < s - 3) g.set(x, y, fbm(x, y, 5, 34) > 0.7 ? "-" : "~");
      else if (y < s) g.set(x, y, "i");
    }
  // crags along the edges of the snowfield
  for (let y = shore + 8; y < H; y++)
    for (let x = 0; x < W; x++) {
      const edge = Math.min(x, W - 1 - x);
      if (edge < 1 + Math.floor(noise(x, y, 4, 35) * 3)) g.set(x, y, "^");
    }
  // the crag pass: walls close in to a narrow pass with icicles overhead
  const pass0 = R(70);
  const pass1 = R(110);
  for (let y = pass1; y <= pass0 + 18; y++) {
    const k = Math.min(1, Math.min(y - pass1, pass0 + 18 - y) / 3);
    const cx = 13 + Math.sin(y / 9) * 3.5;
    const half = 12 - k * 6.5 + (noise(0, y, 3, 36) - 0.5) * 0.8;
    for (let x = 0; x < W; x++)
      if (Math.abs(x + 0.5 - cx) > half) g.set(x, y, "^");
      else if (k > 0.5 && g.get(x, y) === "T") g.set(x, y, "*");
  }
  const passX = (y: number) => 13 + Math.sin(y / 9) * 3.5;

  // icicles fall in the pass and again by the shore
  p.hazard({ kind: "fall", row: pass0 + 18, until: pass1, x: [9, 13, 17], period: 3.2, on: 1.2 });
  p.hazard({ kind: "fall", row: R(136) + 18, until: R(150), x: [6, 12, 20], period: 2.8, on: 1.2 });

  // ---- the timeline ----
  p.wave(5, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 3.5 },
  });
  p.wave(10, {
    formation: "line",
    enemy: "icebat",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 10], speed: 6.5 },
  });
  p.partAt(14, "snowtank", 6, 2).partAt(15, "snowtank", 19, 3);
  p.wave(18, {
    formation: "column",
    enemy: "sled",
    count: 4,
    from: 20,
    move: { kind: "line", angle: 100, speed: 3.5 },
  });
  p.wave(24, {
    formation: "pincer",
    enemy: "icebat",
    count: 6,
    move: { kind: "dive", speed: 8.5 },
  });
  p.wave(30, {
    enemy: "cache",
    from: 7,
    move: { kind: "hover", to: [7, 5], hold: 3, leave: "up" },
  });
  p.partAt(34, "snowtank", 10, 2).partAt(35, "snowtank", 16, 4);
  p.wave(38, {
    formation: "ring",
    enemy: "tumbletop",
    count: 5,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: 80, hold: 5, leave: "up" },
  });
  p.wave(46, {
    formation: "v",
    enemy: "redglider",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4 },
    mirror: true,
  });
  p.wave(52, {
    formation: "snake",
    enemy: "icebat",
    count: 6,
    from: 2,
    move: {
      kind: "path",
      points: [
        [2, -1],
        [8, 8],
        [18, 6],
        [22, 14],
        [26, 16],
      ],
      speed: 6,
    },
  });
  p.partAt(57, "snowtank", 5, 2).partAt(58, "snowtank", 21, 3);
  p.wave(62, {
    formation: "wall",
    enemy: "glider",
    count: 6,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.checkpoint(68);
  // the crag pass, with icicles
  p.setpiece("canyon", 70, 110);
  p.wave(78, {
    formation: "column",
    enemy: "sled",
    count: 4,
    from: passX(R(78)),
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(86, {
    formation: "column",
    enemy: "icebat",
    count: 4,
    from: passX(R(86)),
    move: { kind: "line", angle: 90, speed: 3.5 },
  });
  p.wave(94, {
    formation: "column",
    enemy: "redglider",
    count: 3,
    from: passX(R(94)),
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(102, {
    formation: "column",
    enemy: "sled",
    count: 3,
    from: passX(R(102)),
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(108, {
    formation: "line",
    enemy: "glider",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 9], speed: 6 },
  });
  // snow tanks dug in on the crags either side of the pass
  for (const [t, side] of [
    [82, -1],
    [90, 1],
    [98, -1],
  ] as const)
    p.part("snowtank", passX(R(t) + 2) + side * 4.6, R(t) + 2.5);
  p.checkpoint(112);
  p.wave(116, {
    formation: "v",
    enemy: "glider",
    count: 7,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.partAt(120, "snowtank", 6, 2).partAt(121, "snowtank", 20, 2);
  p.wave(126, {
    enemy: "cache",
    from: 19,
    move: { kind: "hover", to: [19, 5], hold: 3, leave: "up" },
  });
  p.wave(130, {
    formation: "box",
    enemy: "tumbletop",
    count: 4,
    from: 13,
    move: { kind: "hover", to: [13, 5], hold: 3, leave: "up" },
  });
  p.wave(138, {
    formation: "line",
    enemy: "icebat",
    count: 6,
    from: 25,
    move: { kind: "swoop", to: [10, 12], speed: 7 },
  });
  p.checkpoint(146);
  p.wave(141, {
    formation: "column",
    enemy: "sled",
    count: 3,
    from: 7,
    move: { kind: "line", angle: 80, speed: 3.5 },
  });
  // the floes: drifting slabs that block the craft and carry snow tanks
  const floe = (
    t: number,
    id: string,
    look: string,
    w: number,
    h: number,
    x0: number,
    x1: number,
    period: number,
    riders = 1,
  ) =>
    p.mover({
      id,
      look,
      rect: [w, h],
      solid: true,
      path: [
        [x0, R(t) + 4],
        [x1, R(t) + 6],
      ],
      period,
      row: R(t) + 18,
      carries: Array.from({ length: riders }, (_, i) => ({
        enemy: "snowtank",
        dx: (i - (riders - 1) / 2) * 1.6,
        dy: 0,
        fire: ["wave"],
      })),
    });
  p.setpiece("floes", 152, 196);
  floe(152, "floe-a", "floe-l", 5, 3, 6, 11, 10, 0);
  p.wave(153, {
    enemy: "snowtank",
    ride: "floe-a",
    move: { kind: "ride" },
    fire: [],
    beat: "teach",
  });
  floe(158, "floe-b", "floe-m", 4, 2.6, 19, 14, 9, 0);
  p.wave(159, { enemy: "snowtank", ride: "floe-b", move: { kind: "ride" } });
  floe(164, "floe-c", "floe-l", 5, 3, 8, 17, 11, 0);
  p.wave(165, { enemy: "snowtank", ride: "floe-c", move: { kind: "ride" }, beat: "danger" });
  p.wave(167, {
    formation: "v",
    enemy: "glider",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4 },
  });
  floe(172, "floe-d", "floe-m", 4, 2.6, 18, 9, 9, 2);
  floe(173, "floe-e", "floe-s", 3, 2, 5, 12, 8);
  p.wave(176, {
    formation: "pincer",
    enemy: "icebat",
    count: 6,
    move: { kind: "dive", speed: 8 },
    beat: "mix",
  });
  floe(182, "floe-f", "floe-l", 5, 3, 16, 8, 10, 0);
  p.wave(183, {
    formation: "line",
    enemy: "snowtank",
    count: 2,
    ride: "floe-f",
    move: { kind: "ride" },
  });
  p.wave(186, {
    formation: "ring",
    enemy: "icebat",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: -90, hold: 5, leave: "up" },
  });
  floe(190, "floe-g", "floe-m", 4, 2.6, 6, 15, 9);
  p.wave(194, {
    formation: "column",
    enemy: "sled",
    count: 4,
    from: 20,
    move: { kind: "line", angle: 100, speed: 3.5 },
  });

  return p.build({
    title: "stage.frost",
    goal: "stage.frost-goal",
    radio: "stage.frost-radio",
    theme: "frost",
    background: "frost",
    music: "sky-frost",
    bossMusic: "sky-boss",
    challenge: 4,
    signature: "floes",
    medal: { reveal: "bomb", at: [13, R(100) + 9], hint: "glint" },
    boss: "hailbeard",
    start: { power: 3, weapon: "spread", bombs: 3 },
    ranks: { s: 295000, a: 190000, b: 105000 },
    after: "after-frost",
  });
}
