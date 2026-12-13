/**
 * Stage 6, Gristle's Sky Tower (challenge 5, signature `remix`). A tower of junk and girders
 * standing up out of the clouds in a thunderstorm. Everything comes back: frog tanks, snow tanks
 * and drill moles bolted to the decks, rivets and moths, and magnet bells that bloom. Lightning
 * strikes down marked lanes. Set pieces: the climb up the girder scaffold, and a last gauntlet.
 * Then the Magpie Engine, whose five phases each ask for an earlier stage's trick.
 */
import { Plan } from "./plan.ts";
import { fbm, noise } from "./terrain.ts";

export function tower() {
  const p = new Plan("tower", 26, 300, " ");
  const g = p.grid;
  const H = p.height;
  const W = p.width;
  const R = (t: number) => p.row(t);
  // clouds all round, thicker low down
  g.where(0, H, (x, y) => fbm(x, y, 6, 51) > 0.56 - (y / H) * 0.08, "c");
  // the tower: a broad deck up the middle, roofs and junk on it, getting narrower as it climbs
  for (let y = 0; y < H; y++) {
    const half = 5 + (y / H) * 4 + (noise(0, y, 6, 52) - 0.5) * 1.5;
    for (let x = 0; x < W; x++) {
      const d = Math.abs(x + 0.5 - 13);
      if (d < half)
        g.set(x, y, fbm(x, y, 3, 53) > 0.62 ? "+" : fbm(x, y, 4, 54) > 0.66 ? "," : "_");
    }
  }
  // the climb: girder scaffolds either side, crossbeams with gaps, for a long stretch
  const c0 = R(92);
  const c1 = R(128);
  for (let y = c1; y <= c0 + 18; y++) {
    const gapAt = 9 + Math.round(Math.sin(y / 7) * 4);
    for (let x = 0; x < W; x++) {
      const edge = x <= 3 || x >= W - 4;
      const cross = y % 9 === 0 && (x < gapAt || x > gapAt + 5);
      if (edge || cross) g.set(x, y, "H");
    }
  }
  // lightning down lanes in two stretches
  p.hazard({ kind: "lightning", row: R(40) + 18, until: R(64), period: 3.4, strength: 1 });
  p.hazard({ kind: "lightning", row: R(150) + 18, until: R(186), period: 3, strength: 2 });

  // ---- the timeline ----
  // teach: the tower's own junk, drifting down quietly
  p.wave(4, {
    formation: "v",
    enemy: "junk",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 3.5 },
    beat: "teach",
  });
  p.wave(9, {
    formation: "line",
    enemy: "moth",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 10], speed: 6.5 },
    fire: [],
  });
  p.wave(14, {
    formation: "line",
    enemy: "junk",
    count: 5,
    from: 25,
    move: { kind: "swoop", to: [13, 10], speed: 6.5 },
  });
  // danger: magnet bells bloom, decks bristle with old friends
  p.wave(20, {
    formation: "single",
    enemy: "magnetbell",
    from: 8,
    move: { kind: "hover", to: [8, 5], hold: 4, leave: "up" },
    beat: "danger",
  });
  p.partAt(22, "drillmole", 10, 2, { fire: ["wall"] }).partAt(23, "drillmole", 16, 3);
  p.wave(26, {
    formation: "pincer",
    enemy: "rivet",
    count: 6,
    move: { kind: "turn", speed: 5, turn: 70 },
  });
  p.wave(32, {
    enemy: "cache",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 3, leave: "up" },
  });
  p.partAt(36, "snowtank", 9, 2, { fire: ["rain", "ring10"] }).partAt(37, "snowtank", 17, 2);
  // mix: lightning, bells and frogs
  p.wave(42, {
    formation: "v",
    enemy: "moth",
    count: 7,
    from: 13,
    leader: "magnetbell",
    move: { kind: "line", angle: 90, speed: 4 },
    beat: "mix",
  });
  p.partAt(46, "frogtank", 13, 2);
  p.wave(50, {
    formation: "snake",
    enemy: "junk",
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
    fire: ["wave"],
  });
  p.wave(56, {
    formation: "column",
    enemy: "rivet",
    count: 5,
    from: 20,
    move: { kind: "turn", speed: 5, turn: 80 },
  });
  p.partAt(60, "drillmole", 9, 2, { fire: ["wall"] }).partAt(61, "frogtank", 16, 3);
  p.wave(66, {
    formation: "ring",
    enemy: "junk",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: 90, hold: 5, leave: "up" },
  });
  p.checkpoint(72);
  p.wave(76, {
    formation: "wall",
    enemy: "glider",
    count: 6,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.wave(82, {
    formation: "single",
    enemy: "magnetbell",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 4, leave: "up" },
  });
  p.partAt(84, "snowtank", 11, 2, { fire: ["rain", "ring10"] });
  p.wave(86, {
    formation: "line",
    enemy: "moth",
    count: 5,
    from: -1,
    move: { kind: "swoop", to: [13, 9], speed: 6 },
  });
  p.checkpoint(88);
  // the climb up the scaffold
  p.setpiece("climb", 92, 128);
  p.wave(96, {
    formation: "column",
    enemy: "junk",
    count: 4,
    from: 13,
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(102, {
    formation: "line",
    enemy: "moth",
    count: 4,
    from: 13,
    move: { kind: "sine", amp: 3, freq: 0.4, speed: 3 },
  });
  p.wave(108, {
    formation: "column",
    enemy: "rivet",
    count: 4,
    from: 12,
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.partAt(112, "drillmole", 10, 2, { fire: ["wall"] }).partAt(113, "drillmole", 16, 2);
  p.wave(118, {
    formation: "column",
    enemy: "junk",
    count: 4,
    from: 14,
    move: { kind: "line", angle: 90, speed: 3 },
  });
  p.wave(124, {
    formation: "box",
    enemy: "moth",
    count: 4,
    from: 13,
    move: { kind: "hover", to: [13, 5], hold: 3, leave: "up" },
    fire: ["spiral-short"],
  });
  p.checkpoint(132);
  p.wave(130, {
    formation: "v",
    enemy: "junk",
    count: 5,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4 },
    fire: [],
  });
  p.wave(136, {
    enemy: "cache",
    from: 7,
    move: { kind: "hover", to: [7, 5], hold: 3, leave: "up" },
  });
  p.partAt(140, "frogtank", 9, 2).partAt(141, "frogtank", 17, 2);
  p.wave(144, { formation: "pincer", enemy: "junk", count: 6, move: { kind: "dive", speed: 8 } });
  // the last gauntlet, in the second storm
  p.setpiece("gauntlet", 152, 168);
  p.wave(152, {
    id: "g1",
    formation: "v",
    enemy: "moth",
    count: 7,
    from: 13,
    leader: "magnetbell",
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.after("g1", 0.5, {
    id: "g2",
    formation: "wall",
    enemy: "junk",
    count: 6,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
  });
  p.after("g2", 0.5, {
    id: "g3",
    formation: "pincer",
    enemy: "rivet",
    count: 6,
    move: { kind: "turn", speed: 5.5, turn: 90 },
  });
  p.after("g3", 0.5, {
    formation: "stack",
    enemy: "moth",
    count: 4,
    from: 8,
    move: { kind: "line", angle: 95, speed: 4.5 },
  });
  p.partAt(172, "snowtank", 9, 2, { fire: ["rain", "ring10"] }).partAt(173, "drillmole", 16, 3);
  p.wave(176, {
    formation: "single",
    enemy: "magnetbell",
    from: 13,
    move: { kind: "hover", to: [13, 5], hold: 4, leave: "up" },
  });
  p.wave(182, {
    enemy: "cache",
    from: 19,
    move: { kind: "hover", to: [19, 5], hold: 3, leave: "up" },
  });
  p.wave(186, {
    formation: "line",
    enemy: "junk",
    count: 6,
    from: 8,
    move: { kind: "sine", amp: 2, freq: 0.4, speed: 4 },
  });
  p.wave(197, {
    formation: "ring",
    enemy: "moth",
    count: 6,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3, spin: -90, hold: 4, leave: "up" },
    fire: ["spiral-short"],
  });
  p.wave(192, {
    formation: "v",
    enemy: "glider",
    count: 7,
    from: 13,
    move: { kind: "line", angle: 90, speed: 4.5 },
    mirror: true,
  });

  // guns bolted along the climb and the last decks, so the finale never goes quiet for long
  p.partAt(104, "frogtank", 12, 2);
  p.partAt(117, "snowtank", 9, 2, { fire: ["aim5", "ring10"] });
  p.partAt(129, "magnetbell", 15, 2);
  p.partAt(171, "snowtank", 15, 2, { fire: ["aim5", "ring10"] });
  p.partAt(186, "frogtank", 11, 2);
  p.partAt(200, "magnetbell", 14, 2);
  p.partAt(212, "frogtank", 9, 2).partAt(213, "drillmole", 17, 2, { fire: ["wall"] });

  // the golden feather: inside a magnet bell bolted to the deck
  p.part("magnetbell", 13.5, R(60) + 4.5, { feather: true });

  return p.build({
    title: "stage.tower",
    goal: "stage.tower-goal",
    radio: "stage.tower-radio",
    theme: "tower",
    background: "tower",
    music: "sky-storm",
    bossMusic: "sky-boss",
    challenge: 5,
    signature: "remix",
    medal: { reveal: "shoot", at: [13.5, R(60) + 4.5], hint: "glint" },
    boss: "magpie",
    start: { power: 4, weapon: "spread", bombs: 3 },
    ranks: { s: 535000, a: 345000, b: 190000 },
  });
}
