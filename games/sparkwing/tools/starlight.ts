/**
 * The Starlight Run (bonus, challenge 3, signature `chain`). A night sea under the stars with
 * cloud banks and little lit islands, opened once the story is done. Long flocks keep coming so a
 * chain can run on and on; whirls pull the craft gently. Set pieces: a gauntlet of flocks and a
 * convoy of star bells. Then Gristle's spare engine, a friendly race: wipe its flocks mid-chain.
 */
import { Plan } from "./plan.ts";
import { fbm } from "./terrain.ts";

export function starlight() {
  const p = new Plan("starlight", 26, 270, "~");
  const g = p.grid;
  const H = p.height;
  const R = (t: number) => p.row(t);
  g.where(0, H, (x, y) => fbm(x, y, 8, 61) > 0.63, "-");
  for (const [cx, cy, r] of [
    [6, 240, 3],
    [20, 196, 3.5],
    [7, 150, 2.5],
    [19, 100, 3],
    [6, 50, 3],
  ] as const) {
    g.blob(cx, cy, r + 1, r + 1, ":", cx + cy);
    g.blob(cx, cy, r, r, ".", cx + cy + 1);
    g.rect(Math.round(cx) - 1, Math.round(cy) - 1, 2, 2, "+");
  }
  g.where(0, H, (x, y) => fbm(x, y, 5, 62) > 0.7, "c");

  // whirls in the water that tug the craft
  p.hazard({ kind: "whirl", row: R(60) + 18, until: R(80), x: [9], y: R(66) + 9, strength: 2 });
  p.hazard({ kind: "whirl", row: R(140) + 18, until: R(160), x: [17], y: R(146) + 9, strength: 2 });

  const line = (angle = 90, speed = 4) => ({ kind: "line", angle, speed });
  // ---- the timeline ----
  p.wave(4, {
    formation: "v",
    enemy: "glider",
    count: 7,
    from: 13,
    move: line(90, 4),
    beat: "teach",
  });
  p.wave(9, {
    formation: "line",
    enemy: "glider",
    count: 7,
    from: -1,
    move: { kind: "swoop", to: [13, 10], speed: 6.5 },
  });
  p.wave(14, {
    formation: "line",
    enemy: "glider",
    count: 7,
    from: 25,
    move: { kind: "swoop", to: [13, 10], speed: 6.5 },
  });
  p.wave(19, {
    formation: "snake",
    enemy: "glider",
    count: 8,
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
  p.wave(25, {
    formation: "v",
    enemy: "redglider",
    count: 7,
    from: 13,
    move: line(90, 4),
    beat: "danger",
  });
  p.wave(31, {
    formation: "ring",
    enemy: "moth",
    count: 8,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3.5, spin: 90, hold: 4, leave: "up" },
    fire: ["wave"],
  });
  p.wave(37, {
    enemy: "cache",
    from: 18,
    move: { kind: "hover", to: [18, 5], hold: 3, leave: "up" },
  });
  p.wave(40, {
    formation: "single",
    enemy: "starbell",
    from: 7,
    move: { kind: "hover", to: [7, 5], hold: 4, leave: "up" },
  });
  p.wave(44, {
    formation: "pincer",
    enemy: "icebat",
    count: 8,
    move: { kind: "swoop", to: [13, 11], speed: 7 },
    beat: "mix",
  });
  p.wave(50, { formation: "wall", enemy: "glider", count: 8, from: 13, move: line(90, 4.5) });
  p.checkpoint(56);
  p.wave(60, {
    formation: "column",
    enemy: "rivet",
    count: 6,
    from: 13,
    move: { kind: "turn", speed: 5, turn: 70 },
  });
  p.wave(66, {
    formation: "v",
    enemy: "glider",
    count: 9,
    from: 13,
    leader: "starbell",
    move: line(90, 4),
  });
  p.wave(73, { formation: "stack", enemy: "hopkite", count: 6, from: 20, move: line(100, 4.5) });
  p.wave(80, {
    formation: "box",
    enemy: "tumbletop",
    count: 4,
    from: 13,
    move: { kind: "hover", to: [13, 5], hold: 3, leave: "up" },
  });
  // the gauntlet: flock after flock
  p.setpiece("gauntlet", 86, 100);
  p.wave(86, {
    id: "g1",
    formation: "v",
    enemy: "glider",
    count: 9,
    from: 13,
    move: line(90, 4.5),
  });
  p.after("g1", 0.3, {
    id: "g2",
    formation: "line",
    enemy: "glider",
    count: 8,
    from: -1,
    move: { kind: "swoop", to: [13, 10], speed: 7 },
  });
  p.after("g2", 0.3, {
    id: "g3",
    formation: "snake",
    enemy: "moth",
    count: 8,
    from: 24,
    move: {
      kind: "path",
      points: [
        [24, -1],
        [18, 6],
        [6, 8],
        [16, 14],
        [12, 20],
      ],
      speed: 6,
    },
  });
  p.after("g3", 0.3, {
    formation: "pincer",
    enemy: "glider",
    count: 8,
    move: { kind: "dive", speed: 8 },
  });
  p.checkpoint(108);
  // the convoy: star bells on rafts down a lane of light
  p.setpiece("convoy", 112, 132);
  for (let k = 0; k < 6; k++) p.part("starbell", 9 + (k % 2) * 8, R(114) - k * 4 + 2);
  p.wave(116, {
    formation: "line",
    enemy: "glider",
    count: 7,
    from: -1,
    move: { kind: "swoop", to: [6, 12], speed: 6 },
  });
  p.wave(124, {
    formation: "line",
    enemy: "glider",
    count: 7,
    from: 25,
    move: { kind: "swoop", to: [18, 12], speed: 6 },
  });
  p.wave(134, {
    enemy: "cache",
    from: 6,
    move: { kind: "hover", to: [6, 5], hold: 3, leave: "up" },
  });
  p.wave(138, {
    formation: "ring",
    enemy: "redglider",
    count: 8,
    from: 13,
    move: { kind: "orbit", to: [13, 6], r: 3.5, spin: -90, hold: 4, leave: "up" },
    fire: ["burst"],
  });
  p.checkpoint(146);
  p.wave(150, {
    formation: "v",
    enemy: "moth",
    count: 9,
    from: 13,
    leader: "starbell",
    move: line(90, 4.5),
    mirror: true,
  });
  p.wave(157, {
    formation: "column",
    enemy: "rivet",
    count: 6,
    from: 8,
    move: { kind: "turn", speed: 5.5, turn: 80 },
  });
  p.wave(163, {
    formation: "snake",
    enemy: "glider",
    count: 9,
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
      speed: 6.5,
    },
  });
  p.wave(170, {
    formation: "wall",
    enemy: "icebat",
    count: 8,
    from: 13,
    move: line(90, 5),
    fire: ["rain"],
  });
  p.wave(176, {
    formation: "single",
    enemy: "starbell",
    from: 13,
    move: { kind: "hover", to: [13, 5], hold: 4, leave: "up" },
  });
  p.wave(182, {
    formation: "pincer",
    enemy: "glider",
    count: 8,
    move: { kind: "swoop", to: [13, 11], speed: 7 },
  });

  return p.build({
    title: "stage.starlight",
    goal: "stage.starlight-goal",
    radio: "stage.starlight-radio",
    theme: "starlight",
    background: "starlight",
    music: "sky-title",
    bossMusic: "sky-boss",
    challenge: 3,
    signature: "chain",
    medal: { reveal: "bomb", at: [19, 104], hint: "bell" },
    boss: "spare",
    start: { power: 4, weapon: "spread", bombs: 3 },
    ranks: { s: 760000, a: 490000, b: 270000 },
  });
}
