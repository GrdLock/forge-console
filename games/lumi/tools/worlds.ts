/**
 * Lumi's levels, rebuilt for session 11b (docs/plans/session-11b.md, "Lumi"): longer, with
 * routes stacked at different heights, one signature idea per level used in four beats (shown
 * somewhere safe, used harder, twisted, then a last test), set pieces with a breather after
 * them, and three lanterns each: one on the way, one on the harder route, one hidden.
 *
 * Jump reach, for laying things out: a jump rises 3.2 tiles, a spring 6.1; a running jump with
 * a flutter clears about 6 tiles. Gaps for little kids stay at 2 to 4.
 */
import { Course } from "./course.ts";

export interface LevelOut {
  id: string;
  data: Record<string, unknown>;
}

interface Meta {
  id: string;
  theme: string;
  background: string;
  music: string;
  challenge: number;
  signature: string;
  signs: string[];
  dark?: boolean;
  deco: { ground: string[]; sky: string[]; seed: number };
}

const DECO_LOOKS: Record<string, string> = {
  T: "tree",
  B: "bush",
  Y: "flower",
  U: "mushroom",
  D: "fence",
  M: "lamp",
  Q: "palm",
  N: "pine",
  Z: "snowman",
  X: "crystal",
  V: "shell-d",
  J: "coral",
  A: "cloud-d",
  R: "star-d",
  I: "firefly",
};

function finish(c: Course, m: Meta, extra: Record<string, unknown> = {}): LevelOut {
  c.scatter(m.deco.seed, m.deco.ground, m.deco.sky);
  const layout = c.layout();
  const text = c.rows().join("\n");
  const signs: Record<string, string> = {};
  m.signs.forEach((k, i) => {
    if (text.includes(String(i + 1))) signs[String(i + 1)] = `sign.${k}`;
  });
  if (text.includes("9")) signs["9"] = "sign.secret";
  const deco: Record<string, string> = {};
  for (const [ch, look] of Object.entries(DECO_LOOKS)) if (text.includes(ch)) deco[ch] = look;
  return {
    id: m.id,
    data: {
      title: `level.${m.id}`,
      theme: m.theme,
      background: m.background,
      music: m.music,
      challenge: m.challenge,
      signature: m.signature,
      ...(m.dark ? { dark: true } : {}),
      layout,
      ...(Object.keys(signs).length ? { signs } : {}),
      deco,
      ...c.parts,
      ...extra,
      hint: "hint.generic",
    },
  };
}

const MEADOW = { ground: ["T", "B", "Y", "U", "D"], sky: ["A"] };

// ======== World 1: Mossy Meadows ==============================================================

/** 1-1 Meadow Morning. Challenge 1, springs: up to treats, up a cliff, across a gap. */
function meadowMorning(): LevelOut {
  const c = new Course(26, 20);
  c.begin("start").flat(20).above(2, 1, "P").above(6, 1, "1").above(10, 1, "* * *");
  // beat 1, somewhere safe: a spring under a ledge of dewdrops, flat ground all round
  c.begin("first-spring")
    .flat(18)
    .above(2, 1, "6")
    .above(8, 1, "S")
    .above(5, 5, "=======")
    .above(6, 6, "*****");
  c.begin("little-hill").flat(4).slopeUp(2).flat(10).slopeDown(2).flat(6).above(10, 1, "e");
  c.begin("stepping-gaps")
    .flat(4)
    .gap(2)
    .flat(5)
    .gap(3)
    .flat(6)
    .above(7, 3, "***")
    .above(15, 1, "*");
  c.begin("walkers")
    .flat(22)
    .above(5, 1, "2")
    .above(10, 1, "e")
    .above(16, 1, "e")
    .above(9, 4, "* *");
  // beat 2: a spring up a cliff to the high meadow (the way on)
  c.begin("spring-cliff").flat(10).above(6, 1, "S").above(1, 1, "3");
  c.cliff(-5);
  c.begin("high-meadow")
    .flat(30)
    .above(4, 1, "K")
    .above(12, 1, "e")
    .above(18, 3, "*  *  *")
    .above(26, 1, "Y");
  c.begin("down-hill").slopeDown(5).flat(8).above(3, 1, "*");
  // the lantern on the way: on a little tower of planks
  c.begin("plank-tower")
    .flat(16)
    .above(3, 3, "====")
    .above(8, 6, "====")
    .above(9, 7, "L")
    .above(12, 1, "e");
  c.begin("hopper-field").flat(6).gap(3).flat(16).above(4, 1, "h").above(11, 1, "4").gap(3).flat(6);
  // beat 3, a twist: a spring to the treetop route above a stretch of walkers
  c.begin("treetops")
    .flat(36)
    .above(3, 1, "S")
    .above(6, 5, "======")
    .above(15, 5, "=====")
    .above(23, 5, "======")
    .above(7, 6, "* * *")
    .above(24, 6, "L")
    .above(10, 1, "e")
    .above(18, 1, "e")
    .above(27, 1, "e");
  c.begin("checkpoint").flat(12).above(5, 1, "K").above(8, 1, "5");
  // the hidden lantern: a secret wall that is only pretend
  c.begin("secret")
    .flat(14)
    .above(2, 1, "9 ffLff#")
    .above(2, 2, "  fffff#")
    .above(2, 3, "  ######");
  c.begin("bridge-gaps").flat(4).gap(3).flat(4).above(1, 3, "*").gap(4).flat(4).gap(3).flat(8);
  // beat 4, a last test: springs over a wide gap, one after another
  c.begin("spring-jumps")
    .flat(8)
    .gap(7)
    .flat(6)
    .gap(8)
    .flat(10)
    .above(5, 1, "S")
    .above(18, 1, "S")
    .above(16, 4, "***")
    .above(30, 3, "* *");
  // the set piece: a spring chain up the branches of a giant tree to a lookout
  c.begin("giant-tree")
    .flat(22)
    .above(3, 1, "S")
    .above(5, 5, "======")
    .above(9, 6, "S")
    .above(11, 10, "======")
    .above(15, 11, "S")
    .above(2, 15, "=============")
    .above(3, 16, "* * * H * * *")
    .above(18, 1, "B");
  c.begin("goal").flat(24).above(6, 1, "e").above(16, 1, "G");
  return finish(c, {
    id: "1-1",
    theme: "meadow",
    background: "meadow",
    music: "happy-tune",
    challenge: 1,
    signature: "springs",
    signs: ["jump", "run", "stomp", "flutter", "check", "spring"],
    deco: { ...MEADOW, seed: 11 },
  });
}

/** 1-2 Rolling Hills. Challenge 2, slopes: a hilltop path over a burrow, and a downhill dash. */
function rollingHills(): LevelOut {
  const c = new Course(34, 26);
  c.begin("start").flat(16).above(2, 1, "P").above(7, 1, "1").above(11, 1, "* *");
  // beat 1, safe: one gentle hill, nothing to fall into
  c.begin("first-hill").flat(6).slopeUp(3).flat(8).slopeDown(3).flat(8).above(10, 4, "* * *");
  // beat 2: rolling hills, a walker in each dip
  c.begin("rolling");
  for (let i = 0; i < 3; i++) c.slopeUp(4).flat(3).slopeDown(4).flat(6);
  c.above(4, 3, "***")
    .above(21, 3, "***")
    .above(38, 3, "* L *")
    .above(13, 1, "e")
    .above(30, 1, "e");
  c.begin("checkpoint").flat(10).above(4, 1, "K").above(7, 1, "2");
  // two ways: up the big hill to the hilltop path, or down a hole to the burrow under it
  c.begin("big-hill").slopeUp(10).flat(4);
  const x0 = c.x;
  const top = c.gy;
  const n = 64;
  c.fill(x0, top, n, 3, "#");
  c.rock(x0, n, 26);
  // holes in the hilltop drop you to the burrow (a soft fall, never a pit)
  c.carve(x0 + 6, top, 2, 3);
  c.carve(x0 + 30, top, 3, 3);
  c.carve(x0 + 48, top, 3, 3);
  c.text(x0 + 12, top - 1, "b       * * *");
  c.text(x0 + 36, top - 1, "  b    L");
  c.text(x0 + 4, 25, "   e      *  *      e   9 ffLff#     e   * *    h");
  c.text(x0 + 4, 24, "                        fffffff#");
  c.text(x0 + 4, 23, "                        ########");
  c.begin("hilltop-and-burrow").skip(n, 26);
  c.begin("join").flat(10).above(5, 1, "3");
  // beat 3, the set piece: a long run up, a long dash down and a leap over the valley
  c.begin("downhill-dash")
    .slopeUp(6)
    .flat(5)
    .slopeDown(9)
    .flat(2)
    .gap(6)
    .flat(10)
    .above(9, 3, "* * *")
    .above(26, 5, "***");
  c.begin("climb-back").stairs(-3, 3).flat(6).above(3, 1, "K");
  // beat 4: hills with springs on top, a last test of speed
  c.begin("spring-hills")
    .slopeUp(4)
    .flat(4)
    .gap(4)
    .flat(4)
    .slopeDown(4)
    .flat(6)
    .slopeUp(3)
    .flat(5)
    .slopeDown(3)
    .above(5, 3, "*")
    .above(13, 1, "S")
    .above(12, 6, "* *");
  c.begin("goal").flat(26).above(6, 1, "e").above(12, 1, "h").above(20, 1, "G");
  return finish(c, {
    id: "1-2",
    theme: "meadow",
    background: "meadow",
    music: "happy-tune",
    challenge: 2,
    signature: "slopes",
    signs: ["slope", "two-ways", "run"],
    deco: { ...MEADOW, seed: 12 },
  });
}

/** 1-3 Burrow Deep. Challenge 2, crumbling floors: down two shafts, through the burrow, back up. */
function burrowDeep(): LevelOut {
  const H = 60;
  const c = new Course(H, 14);
  c.begin("start").flat(18).above(2, 1, "P").above(7, 1, "1").above(12, 1, "* *");
  // beat 1, safe: a crumbling patch over a dip one tile deep
  c.begin("first-crumble");
  c.flat(5);
  for (let i = 0; i < 6; i++) {
    c.column(c.x + i, c.gy + 1);
    c.set(c.x + i, c.gy, "c");
  }
  c.skip(6).flat(8).above(13, 1, "e");
  c.begin("meadow").flat(16).above(4, 3, "***").above(10, 1, "e");
  // two ways down: a straight drop, or a stair of ledges beside it
  c.begin("two-shafts");
  const s0 = c.x;
  c.rock(s0, 30, 14);
  c.carve(s0 + 2, 14, 3, 20); // the fast drop
  c.carve(s0 + 9, 14, 18, 20); // the ledge stair
  for (let k = 0; k < 4; k++) c.text(s0 + (k % 2 ? 19 : 9), 18 + k * 4, "========");
  c.text(s0 + 21, 21, "* *");
  // a pocket in the wall beside the second ledge, behind a pretend rock
  c.carve(s0 + 27, 20, 3, 2);
  c.block(s0 + 27, 20, ["fff", "fLf"]);
  c.set(s0 + 18, 21, "9");
  c.carve(s0, 30, 30, 4); // the cave they both open into
  c.text(s0 + 3, 33, "*  *");
  c.skip(30, 34);
  c.begin("cave").flat(12).above(4, 1, "K").above(8, 1, "2");
  c.fill(c.x - 12, 14, 12, 16, "#");
  // beat 2: crumbling bridges over pits
  c.begin("crumble-bridges");
  for (let k = 0; k < 3; k++) {
    c.flat(5);
    for (let i = 0; i < 5; i++) c.set(c.x + i, c.gy, "c");
    c.skip(5);
  }
  c.flat(6).above(7, 3, "***").above(17, 3, "***");
  c.fill(c.x - 36, 14, 36, 16, "#");
  // beat 3, the set piece: floors that give way one after another
  c.begin("crumble-descent");
  const d0 = c.x;
  c.rock(d0, 16, 14);
  c.carve(d0, 30, 16, 4);
  c.carve(d0 + 2, 34, 12, 18);
  for (let k = 0; k < 4; k++) c.text(d0 + 2, 34 + k * 4, "cccccccccccc");
  c.text(d0 + 5, 33 + 4, "* *");
  c.text(d0 + 5, 33 + 12, "* *");
  c.carve(d0 + 14, 48, 2, 4);
  c.skip(16, 52);
  // the deep gallery: a lower floor with walkers and an upper ledge route
  c.begin("deep-gallery");
  const g0 = c.x;
  c.rock(g0, 70, 52);
  c.carve(g0, 38, 70, 14);
  c.fill(g0, 30, 70, 8, "#");
  c.text(g0 + 6, 51, " e     *  *      e      L      e    * *   h      e");
  c.text(g0 + 6, 50, "##");
  c.text(g0 + 8, 49, "##");
  c.text(g0 + 10, 47, "==========    ============    ==========");
  c.text(g0 + 12, 46, "* * *            L               * *");
  c.text(g0 + 56, 51, "       ");
  c.skip(70, 52);
  // beat 4: crumbling steps on the way up, then springs back to the surface
  c.begin("way-up");
  const u0 = c.x;
  c.rock(u0, 26, 14);
  c.carve(u0, 15, 22, 37);
  // springs lift 6 tiles, so each block is 5 above the last
  c.text(u0 + 3, 51, "S    K");
  c.text(u0 + 6, 47, "cccc");
  c.text(u0 + 11, 45, "cccc");
  c.text(u0 + 16, 43, "#####");
  c.text(u0 + 18, 42, "S");
  c.text(u0 + 9, 38, "######");
  c.text(u0 + 10, 37, "S");
  c.text(u0 + 15, 33, "#######");
  c.text(u0 + 16, 32, "S *");
  c.text(u0 + 8, 28, "#######");
  c.text(u0 + 12, 27, "S");
  c.text(u0 + 3, 23, "#######");
  c.text(u0 + 5, 22, "S");
  c.text(u0 + 10, 18, "################");
  c.text(u0 + 12, 17, "* * *");
  c.carve(u0 + 22, 14, 4, 4);
  c.skip(26, 18);
  c.begin("goal").stairs(-4, 3).flat(22).above(5, 1, "e").above(15, 1, "G");
  return finish(c, {
    id: "1-3",
    theme: "meadow",
    background: "meadow",
    music: "happy-tune",
    challenge: 2,
    signature: "crumble",
    signs: ["crumble", "check", "spring"],
    deco: { ...MEADOW, seed: 13 },
  });
}

// ======== World 2: Sunny Coast ================================================================

const COAST = { ground: ["Q", "V", "J", "B"], sky: ["A"] };

/** 2-1 Tidepool Bay. Challenge 2, swimming: the pier above, the beach, and the reef below. */
function tidepoolBay(): LevelOut {
  const c = new Course(40, 22);
  c.begin("start").flat(16).above(2, 1, "P").above(11, 1, "* *");
  // beat 1, safe: a shallow pool with treats in it, sand all round
  c.begin("first-pool").flat(5).above(1, 1, "1").pool(10, 3).flat(6);
  c.text(c.col(7), 24, "* * *");
  // two ways: the pier above (bees) or the beach below (shell bugs)
  c.begin("pier-and-beach").flat(50);
  c.above(3, 1, "S").above(6, 5, "======================================");
  c.above(8, 6, "*  *  *         *  *  *");
  c.above(14, 8, "b").above(28, 9, "b").above(38, 7, "b");
  c.above(10, 1, "t").above(22, 1, "e").above(33, 1, "t").above(40, 1, "e");
  c.above(16, 1, "*  *").above(26, 1, "*  *");
  c.above(44, 6, "L");
  // beat 2: dive for treasure in the reef (the pier goes on above it)
  c.begin("reef").flat(3);
  const r0 = c.x;
  c.pool(36, 9).flat(3);
  c.fill(r0 + 7, 27, 4, 4, "#");
  c.fill(r0 + 20, 25, 3, 6, "#");
  c.fill(r0 + 28, 28, 5, 3, "#");
  c.text(r0 + 2, 29, "* *");
  c.text(r0 + 13, 30, "*  *  *");
  c.text(r0 + 24, 27, "*");
  c.text(r0 + 34, 30, "J");
  c.text(r0 + 25, 30, "L");
  c.text(r0 + 4, 17, "==========");
  c.text(r0 + 18, 17, "==========");
  c.text(r0 + 6, 16, "* * *");
  c.text(r0 + 21, 14, "b");
  c.begin("checkpoint").flat(12).above(5, 1, "K").above(9, 1, "Q");
  // beat 3, the set piece: swim into a sunken boat; under its stern, a hidden reef cave
  c.begin("sunken-boat").flat(3);
  const b0 = c.x;
  c.pool(46, 11).flat(4);
  // the hull: a deck with a hatch, sides with a way in at each end, a keel
  c.text(b0 + 6, 26, "###########   ##########");
  c.fill(b0 + 6, 27, 1, 2, "#");
  c.fill(b0 + 29, 27, 1, 2, "#");
  c.text(b0 + 7, 31, "######################");
  c.text(b0 + 10, 29, "*  *  *  *  *");
  // the mast and its lookout, above the water
  // (no mast below the lookout: a post in the water would wall off the surface)
  c.text(b0 + 7, 20, "=========");
  c.text(b0 + 8, 19, "* * * *");
  c.text(b0 + 14, 25, "S");
  // the secret: the boat's floor at the stern is only pretend, and the cave is under it
  c.text(b0 + 24, 31, "fff");
  c.fill(b0 + 21, 33, 14, 3, "w");
  c.text(b0 + 24, 32, "www");
  c.text(b0 + 31, 34, "L");
  c.text(b0 + 26, 34, "* *");
  c.text(b0 + 22, 30, "9");
  c.begin("shell-beach")
    .flat(32)
    .above(2, 1, "2")
    .above(9, 1, "t")
    .above(17, 1, "e")
    .above(25, 1, "t");
  c.above(12, 4, "* * *").above(20, 3, "===").above(21, 4, "*");
  // beat 4, a last test: tide channels and a swim under a rock
  c.begin("tide-channels").flat(4).pool(7, 4).flat(4).pool(7, 4).flat(4);
  const t0 = c.x;
  c.pool(20, 6);
  c.fill(t0 + 6, 22, 8, 3, "#");
  c.text(t0 + 7, 26, "* * *");
  c.flat(5).above(48, 1, "K");
  c.above(6, 3, "*").above(17, 3, "*");
  c.begin("goal").flat(24).above(4, 1, "t").above(12, 1, "Q").above(17, 1, "G");
  return finish(c, {
    id: "2-1",
    theme: "coast",
    background: "coast",
    music: "surf-rock",
    challenge: 2,
    signature: "water",
    signs: ["swim", "shell"],
    deco: { ...COAST, seed: 21 },
  });
}

/** 2-2 Shell Cliffs. Challenge 3, switches: the cliff top over a cove, and a timed race. */
function shellCliffs(): LevelOut {
  const c = new Course(42, 16);
  c.begin("start").flat(14).above(2, 1, "P").above(9, 1, "* *");
  // beat 1, safe: a red switch opens a red wall (flat ground, nothing to fall into)
  c.begin("first-switch").flat(22).above(2, 1, "1");
  c.add("switches", 7, 1, { color: "red", mode: "toggle" });
  c.above(13, 1, "[").above(13, 2, "[").above(13, 3, "[").above(13, 4, "[").above(13, 5, "[");
  c.above(16, 1, "* *");
  c.begin("cliff-walk")
    .flat(14)
    .above(6, 1, "t")
    .gap(3)
    .flat(12)
    .above(4, 3, "* *")
    .above(8, 1, "e");
  // beat 2: a blue switch makes a bridge over the cove (and its wall into the sea vanish)
  c.begin("blue-bridge").flat(10);
  c.add("switches", 4, 1, { color: "blue", mode: "toggle" });
  c.text(c.x, c.gy, "))))))))))");
  c.text(c.x + 1, c.gy - 2, "* * * *");
  c.gap(10).flat(8).above(4, 1, "K");
  // two ways: on along the cliff top, or down the steps to the cove and its sea cave
  c.begin("cliff-and-cove");
  const k0 = c.x;
  c.flat(70);
  c.rock(k0, 70, 16);
  c.carve(k0 + 4, 19, 62, 13);
  c.fill(k0 + 4, 32, 62, 10, "#");
  c.carve(k0 + 4, 16, 3, 3);
  c.text(k0 + 4, 31, "  e      *  *  *     t       *  *       e     2         ");
  c.fill(k0 + 22, 32, 10, 2, "w");
  c.fill(k0 + 40, 32, 8, 3, "w");
  c.text(k0 + 42, 34, "*");
  // the cove's way back up: red steps, gone since the first red switch; the cove's own red
  // switch brings them back, and a spring on the top one throws you out of the cove
  c.add("switches", 50, -15, { color: "red", mode: "toggle" });
  c.text(k0 + 56, 29, "[[[");
  c.text(k0 + 60, 26, "[[[");
  c.text(k0 + 56, 23, "[[[");
  c.text(k0 + 60, 20, "[[[");
  c.carve(k0 + 58, 16, 6, 3);
  c.text(k0 + 61, 19, "S");
  c.text(k0 + 57, 22, "L");
  // the cliff top above: shells and a roller, and a gap with a spring
  c.above(10, 1, "t").above(26, 1, "r").above(40, 3, "* * *").above(50, 1, "e");
  c.text(k0 + 33, 15, "  ");
  c.begin("join").flat(10).above(4, 1, "Q");
  // beat 3, a twist: the switch is up high, and it swaps the same colour back
  c.begin("high-switch").flat(26);
  c.above(3, 1, "S").above(5, 5, "=====");
  c.add("switches", 7, 6, { color: "green", mode: "toggle" });
  for (let h = 1; h <= 5; h++) c.above(16, h, "{");
  c.above(19, 1, "* *");
  c.begin("gap-steps").flat(4);
  c.text(c.x, c.gy - 1, "}}}");
  c.text(c.x + 5, c.gy - 2, "}}}");
  c.text(c.x + 10, c.gy - 1, "}}}");
  c.gap(14).flat(10).above(3, 1, "K");
  // beat 4, the set piece: a timed blue switch, then race along blocks before they blink away
  c.begin("timed-race").flat(8).above(1, 1, "3");
  c.add("switches", 5, 1, { color: "blue", mode: "timed", seconds: 6 });
  c.text(c.x, c.gy, "((((((((");
  c.text(c.x + 10, c.gy - 2, "((((((");
  c.text(c.x + 19, c.gy - 1, "((((((((");
  c.text(c.x + 2, c.gy - 2, "* *");
  c.text(c.x + 12, c.gy - 4, "*L*");
  c.text(c.x + 21, c.gy - 3, "* * *");
  c.gap(30).flat(6);
  // the hidden lantern: behind the lighthouse rocks at the end
  c.begin("secret")
    .flat(12)
    .above(2, 1, "9 ffLff#")
    .above(2, 2, "  fffff#")
    .above(2, 3, "  ######");
  c.begin("tide-hops").flat(4).gap(3).flat(6).gap(4).flat(10).above(18, 1, "r").above(8, 3, "* *");
  c.begin("goal").flat(30).above(5, 1, "t").above(12, 1, "e").above(17, 1, "t").above(24, 1, "G");
  return finish(c, {
    id: "2-2",
    theme: "coast",
    background: "coast",
    music: "surf-rock",
    challenge: 3,
    signature: "switches",
    signs: ["switch", "roller", "timed"],
    deco: { ...COAST, seed: 22 },
  });
}

/** 2-3 Lighthouse Climb. Challenge 3, lifts: up the cliff and the tower, inside or outside. */
function lighthouseClimb(): LevelOut {
  const H = 110;
  const c = new Course(H, 104);
  c.begin("tower").flat(64);
  const x0 = 0;
  // the cliff and the tower walls: the tower is columns 24 to 40, the outside ledges either side
  c.fill(x0, 0, 2, H, "#");
  c.fill(x0 + 62, 0, 2, H, "#");
  c.text(x0 + 4, 103, "P  1     * *");
  // floors of the tower every 12 rows, each with a gap to come up through
  const floors = [92, 80, 68, 56, 44, 32, 20];
  floors.forEach((y, i) => {
    const gapAt = i % 2 ? 26 : 34;
    for (let x = 22; x <= 42; x++) if (x < gapAt || x > gapAt + 3) c.set(x0 + x, y, "#");
    const top = Math.max(y - 11, 15);
    c.fill(x0 + 22, top, 1, y - top, "#");
    c.fill(x0 + 42, top, 1, y - 2 - top, "#");
  });
  // inside: lifts that ride up from floor to floor
  floors.forEach((y, i) => {
    const gapAt = i % 2 ? 26 : 34;
    const dy = i === floors.length - 1 ? -18 : -12;
    c.part("movers", { x: x0 + gapAt, y: y + 11, w: 4, path: "ride", dx: 0, dy, speed: 3 });
    c.text(x0 + (i % 2 ? 36 : 25), y - 1, "* *");
  });
  c.text(x0 + 30, 103, "2");
  c.text(x0 + 25, 91, "e");
  c.text(x0 + 37, 67, "e");
  c.text(x0 + 25, 43, "t");
  c.text(x0 + 31, 55, "K");
  // outside on the left: ledges with springs, in the sea wind (each spring clear of the ledge
  // above it, and 5 rows under the next)
  for (let k = 0; k <= 16; k++) {
    const y = 99 - 5 * k;
    const a = k % 2 === 0;
    c.text(x0 + (a ? 3 : 12), y, "#######");
    c.text(x0 + (a ? 9 : 12), y - 1, "S");
    if (k % 4 === 3) c.text(x0 + (a ? 4 : 14), y - 1, "* *");
  }
  c.text(x0 + 11, 103, "S");
  c.text(x0 + 15, 43, "L");
  c.part("wind", { x: x0 + 2, y: 20, w: 19, h: 80, force: 3 });
  // outside on the right: ledges every 12 rows with a wheel of a lift between each
  c.text(x0 + 47, 103, "S");
  for (let k = 0; k < 7; k++) {
    const y = 98 - 12 * k;
    c.text(x0 + 45, y, "#####");
    c.part("movers", {
      x: x0 + 53,
      y: y - 6,
      w: 3,
      path: "loop",
      r: 4,
      speed: 1.6,
      start: (k * 70) % 360,
    });
  }
  c.text(x0 + 46, 37, "L");
  c.part("formations", { kind: "flyer", x: x0 + 54, y: 62, count: 3, gap: 3, pattern: "circle" });
  c.part("formations", { kind: "flyer", x: x0 + 31, y: 8, count: 4, gap: 4, pattern: "circle" });
  // the lamp room at the top: all ways meet here
  c.fill(x0 + 2, 14, 60, 1, "#");
  for (const x of [8, 34, 51]) c.carve(x0 + x, 14, 5, 1);
  c.text(x0 + 4, 13, "   * * *        H   K     * * *          G      ");
  c.text(x0 + 56, 13, "9");
  c.fill(x0 + 58, 10, 4, 4, "f");
  c.text(x0 + 59, 12, "L");
  return finish(c, {
    id: "2-3",
    theme: "coast",
    background: "coast",
    music: "surf-rock",
    challenge: 3,
    signature: "lifts",
    signs: ["wind", "lift"],
    deco: { ...COAST, seed: 23 },
  });
}

export const WORLDS: LevelOut[] = [
  meadowMorning(),
  rollingHills(),
  burrowDeep(),
  tidepoolBay(),
  shellCliffs(),
  lighthouseClimb(),
];
