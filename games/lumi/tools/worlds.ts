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

// ======== World 3: Frosty Peaks ===============================================================

const FROSTY = { ground: ["N", "Z", "N", "X"], sky: ["A"] };

/** A pit `n` wide with spikes at the bottom, `depth` rows down. */
function spikePit(c: Course, n: number, depth = 2): void {
  for (let i = 0; i < n; i++) c.column(c.x + i, c.gy + depth, "^");
  c.skip(n);
}

/** 3-1 Icy Slopes. Challenge 3, ice: a ridge over an ice cave, and a sled run down the mountain. */
function icySlopes(): LevelOut {
  const c = new Course(40, 22);
  c.begin("start").flat(14).above(2, 1, "P").above(8, 1, "1").above(11, 1, "*");
  // beat 1, safe: a long patch of ice on flat ground, nothing to slide into
  c.begin("first-ice").flat(4).flat(16, "~").flat(4).above(7, 3, "* * * *");
  c.begin("hill").slopeUp(3).flat(6).slopeDown(3).flat(4).above(5, 1, "e");
  // beat 2: icy ledges over gaps; stop before you slide off
  c.begin("ice-hops")
    .flat(5, "~")
    .gap(3)
    .flat(6, "~")
    .gap(3)
    .flat(5, "~")
    .gap(4)
    .flat(8)
    .above(6, 3, "*")
    .above(15, 3, "*")
    .above(24, 3, "*");
  c.begin("checkpoint").flat(10).above(4, 1, "K").above(7, 1, "N");
  // two ways: along the ridge (walkers, a high ledge with a lantern) or down into the ice cave
  c.begin("up-to-ridge").slopeUp(6).flat(3);
  c.begin("ridge-and-cave");
  const k0 = c.x;
  const n = 74;
  c.rock(k0, n, c.gy);
  for (let i = 0; i < n; i++) if (i % 18 < 9) c.set(k0 + i, c.gy, "~");
  c.carve(k0 + 2, 20, n - 2, 12);
  c.carve(k0 + 8, 16, 2, 4);
  c.carve(k0 + 42, 16, 3, 4);
  c.carve(k0 + 64, 16, 3, 4);
  c.text(k0 + 13, 15, "e        S       e          * * *        e");
  c.text(k0 + 19, 11, "========");
  c.text(k0 + 20, 10, "* L *");
  c.text(k0 + 50, 15, "s");
  // the cave: ice floor, crystals, a pretend wall hiding the third lantern
  for (let i = 2; i < n; i++) if (i % 14 < 8) c.set(k0 + i, 32, "~");
  c.text(k0 + 3, 31, "9   X   *  *  *      e        X     *  *     t      X");
  c.block(k0 - 2, 29, ["ffff", "fLff", "ffff"]);
  c.skip(n, 32);
  c.begin("cave-mouth").flat(10).above(5, 1, "K");
  // the climb back up to the top of the sled run: springs up three cliffs
  c.begin("spring-climb").flat(7).cliff(-5).flat(7).cliff(-5).flat(7).cliff(-5).flat(8);
  c.above(3, 1, "S").above(10, 1, "S").above(17, 1, "S").above(22, 3, "* *");
  // beat 3, the set piece: the sled run, a long icy run downhill over gaps
  c.begin("sled-run")
    .flat(2, "~")
    .slopeDown(5)
    .flat(3, "~")
    .gap(4)
    .flat(3, "~")
    .slopeDown(4)
    .flat(2, "~")
    .gap(5)
    .flat(4, "~")
    .slopeDown(3)
    .flat(3, "~")
    .gap(4)
    .flat(12, "~")
    .above(8, 6, "* * *")
    .above(22, 5, "* * *")
    .above(35, 4, "* * *")
    .above(47, 1, "e");
  // beat 4, a last test: small icy ledges over spikes
  c.begin("spike-ice").flat(3, "~");
  spikePit(c, 3);
  c.flat(3, "~");
  spikePit(c, 3);
  c.flat(2, "~");
  spikePit(c, 4);
  c.flat(3, "~");
  spikePit(c, 3);
  c.flat(6).above(4, 4, "*").above(10, 4, "L").above(15, 4, "*");
  c.begin("frozen-pond").flat(4).flat(22, "~").flat(4).above(8, 1, "e").above(17, 1, "t");
  c.above(11, 3, "* * *");
  c.begin("snowman-hill").slopeUp(4).flat(6).slopeDown(4).flat(4).above(7, 1, "Z");
  c.begin("goal").flat(22).above(4, 1, "Z").above(9, 1, "e").above(16, 1, "G");
  return finish(c, {
    id: "3-1",
    theme: "frosty",
    background: "frosty",
    music: "forest-walk",
    challenge: 3,
    signature: "ice",
    signs: ["ice"],
    deco: { ...FROSTY, seed: 31 },
  });
}

/** 3-2 Snowball Chase. Challenge 3, a chase: a giant snowball rolls after you down the mountain. */
function snowballChase(): LevelOut {
  const c = new Course(40, 22);
  c.begin("start").flat(22).above(2, 1, "P").above(9, 1, "1").above(14, 1, "Z").above(17, 1, "* *");
  // beat 1: the snowball starts on flat ground with nothing in the way
  const chase1 = c.x;
  c.begin("chase-flat").flat(26).above(10, 2, "* * * *").above(20, 1, "e");
  // beat 2: two ways while it rolls: over the trees on planks, or through the drifts below
  c.begin("trees-and-drifts").flat(60);
  c.above(2, 1, "S").above(5, 5, "==========").above(19, 5, "==========").above(33, 5, "========");
  c.above(45, 5, "==========").above(7, 6, "* * *").above(37, 6, "L").above(48, 6, "* *");
  c.above(12, 1, "e").above(26, 1, "h").above(40, 1, "e").above(52, 1, "e");
  c.text(c.col(16), c.gy, "cccc");
  c.text(c.col(30), c.gy, "cccc");
  c.begin("drift-gaps")
    .flat(5)
    .gap(3)
    .flat(6)
    .gap(3)
    .flat(5)
    .gap(4)
    .flat(6)
    .above(4, 3, "*")
    .above(13, 3, "*");
  c.above(21, 4, "L");
  const end1 = c.x;
  c.part("scroll", { axis: "x", from: chase1, to: end1, speed: 4.5, chase: "snowball" });
  // a breather between the two runs
  c.begin("pine-hollow").flat(16).above(4, 1, "K").above(8, 1, "N").above(12, 1, "H");
  // beat 3, a twist: down the mountain, the snowball faster, over crumbling bridges
  const chase2 = c.x;
  c.begin("chase-downhill").flat(6).slopeDown(6).flat(6).gap(3).flat(4);
  for (let i = 0; i < 6; i++) c.set(c.x + i, c.gy, "c");
  c.skip(6).flat(4).slopeDown(5).flat(8).above(8, 1, "e").above(30, 4, "* * *");
  c.begin("ice-shelf")
    .flat(14, "~")
    .gap(4)
    .flat(10, "~")
    .gap(4)
    .flat(8)
    .above(16, 3, "*")
    .above(30, 3, "*");
  // beat 4, a last test: up and over, high path or low, with the snowball right behind
  c.begin("last-dash").flat(40);
  c.above(3, 1, "S").above(6, 5, "========").above(18, 5, "=======").above(29, 5, "========");
  c.above(9, 6, "* *").above(21, 6, "* *").above(32, 6, "* *");
  c.above(10, 1, "h").above(22, 1, "e").above(33, 1, "s");
  c.begin("chase-end").flat(6);
  c.part("scroll", { axis: "x", from: chase2, to: c.x, speed: 5, chase: "snowball" });
  // the lodge: calm, a checkpoint, a heart, and a pretend wall with the last lantern
  c.begin("lodge").flat(30).above(3, 1, "K").above(8, 1, "M").above(12, 1, "H").above(16, 1, "M");
  c.above(20, 1, "9 ffLff#").above(20, 2, "  fffff#").above(20, 3, "  ######");
  c.begin("goal").flat(16).above(4, 1, "Z").above(10, 1, "G");
  return finish(c, {
    id: "3-2",
    theme: "frosty",
    background: "frosty",
    music: "forest-walk",
    challenge: 3,
    signature: "chase",
    signs: ["chase"],
    deco: { ...FROSTY, ground: ["N", "N", "Z"], seed: 32 },
  });
}

/** 3-3 Crystal Caverns. Challenge 4, beat blocks in the dark: galleries, a hall and flooded rooms. */
function crystalCaverns(): LevelOut {
  const H = 50;
  const c = new Course(H, 26);
  // a cave: rock over everything, carved out as we go
  c.begin("start").flat(16).above(2, 1, "P").above(7, 1, "1").above(11, 1, "X");
  c.begin("first-beats").flat(26).above(3, 1, "2");
  // beat 1, safe: beat blocks as steps up to dewdrops, on flat ground
  c.above(9, 2, "[[").above(13, 4, "]]").above(17, 2, "[[").above(13, 5, "* *");
  c.begin("beat-bridge").flat(6);
  // beat 2: a bridge of beat blocks over a pit, red and see-through in turn
  c.text(c.x, c.gy, "[[[]]][[[]]][[[");
  c.gap(15).flat(8).above(24, 1, "K").above(9, 3, "* * *");
  // three ways: the upper galleries (beat blocks), the middle hall (walkers), the flooded rooms
  c.begin("three-ways");
  const k0 = c.x;
  const n = 90;
  c.flat(n);
  c.rock(k0, n, 14);
  c.carve(k0, 15, n, 11);
  // the galleries: planks and beat blocks, reached by a spring
  c.text(k0 + 2, 25, "S");
  c.text(k0 + 4, 20, "======   [[[   ]]]   ======   ]]]   [[[   =======    ]]]]   =======");
  c.text(k0 + 6, 19, "* *        L                      * *                     * *");
  // the middle hall
  c.text(k0 + 8, 25, "e        h        e     *  *  *       t        e          s");
  // the flooded rooms below, through holes in the floor; out at the far end up a bank and a
  // step (Lumi can't leap out of water onto anything higher than its surface)
  c.carve(k0 + 26, 27, 50, 12);
  c.fill(k0 + 26, 31, 44, 8, "w");
  c.fill(k0 + 70, 31, 6, 8, "#");
  c.fill(k0 + 73, 28, 3, 3, "#");
  for (const x of [30, 64, 72]) c.carve(k0 + x, 26, 3, 1);
  c.fill(k0 + 44, 33, 4, 6, "#");
  c.text(k0 + 34, 36, "*  *  *");
  // a secret in the pillar between the pools: swim into it from the side
  c.text(k0 + 41, 38, "9");
  c.block(k0 + 44, 35, ["ffff", "fLff", "ffff"]);
  c.text(k0 + 79, 25, "K");
  // beat 3, the set piece: the dark hall where the blocks flip with the music over a long drop
  c.begin("beat-hall").flat(4);
  const h0 = c.x;
  // a cold pool under the blocks: fall in and swim to the far side (slow, never a pit)
  c.rock(h0, 46, 27);
  c.fill(h0, 27, 42, 8, "w");
  c.text(h0, 26, "[[[   ]]]   [[[   ]]]   [[[   ]]]   [[[   ]]]");
  c.text(h0 + 1, 23, "*     *     *     *     *     *     *     *");
  c.text(h0 + 4, 31, "*     *     *     *     *     *     *");
  c.skip(46, 26);
  c.begin("hall-end").flat(10).above(5, 1, "K");
  // beat 4, a last test: two colours at once, up a shaft of blocks
  c.begin("two-colour-climb");
  const t0 = c.x;
  c.flat(30);
  c.text(t0 + 4, 23, "[[[");
  c.text(t0 + 8, 20, "(((");
  c.text(t0 + 12, 17, "]]]");
  c.text(t0 + 16, 14, ")))");
  c.text(t0 + 20, 11, "========");
  c.text(t0 + 22, 10, "*L*");
  // small planks to rest on halfway, so each step is one jump on the beat, not two at once
  c.text(t0 + 10, 17, "==");
  c.text(t0 + 14, 14, "==");
  c.text(t0 + 14, 25, "e");
  // spike pits bridged by beat blocks, red then blue in turn
  c.begin("crystal-steps").flat(6);
  for (let i = 0; i < 4; i++) {
    c.flat(3);
    const x = c.x;
    spikePit(c, 4);
    c.text(x, c.gy, i % 2 ? "((((" : "[[[[");
    c.text(x + 1, c.gy - 3, "**");
  }
  c.flat(8).above(4, 1, "K");
  // a dark tunnel: a line of walkers, crystals, a heart
  c.begin("dark-tunnel").flat(58).above(6, 1, "X").above(20, 1, "H").above(30, 1, "X");
  c.add("formations", 12, 1, { kind: "walker", count: 4, gap: 2.5, pattern: "row" });
  c.above(34, 3, "* * * *").above(40, 1, "h").above(50, 1, "e");
  c.begin("goal").flat(20).above(5, 1, "X").above(13, 1, "G");
  // a roof over all of it
  const W = c.x;
  for (let x = 0; x < W; x++) {
    let top = 0;
    while (top < H && c.at(x, top) === " ") top++;
    for (let y = 0; y < Math.min(top, 8); y++) c.set(x, y, "#");
  }
  return finish(
    c,
    {
      id: "3-3",
      theme: "frosty",
      background: "frosty",
      music: "forest-walk",
      challenge: 4,
      signature: "beat-blocks",
      signs: ["dark", "beat"],
      dark: true,
      deco: { ground: ["X", "X", "N"], sky: [], seed: 33 },
    },
    {
      beats: [
        { color: "red", seconds: 1.5 },
        { color: "blue", seconds: 2 },
      ],
    },
  );
}

// ======== World 4: Sky Kingdom =================================================================

const SKY = { ground: [], sky: ["A", "R"] };

/**
 * A climbing shaft for the sky levels, from `bottom` up to `top` between columns `x0` and `x1`:
 * clouds on the left (3 rows apart), wheels in the middle, planks with springs on the right.
 */
function skyClimb(c: Course, x0: number, x1: number, bottom: number, top: number): void {
  const w = x1 - x0;
  const third = Math.floor(w / 3);
  // left: clouds to bounce up, three rows apart, side to side and never one over the other
  const cw = Math.min(5, Math.floor((third - 1) / 2));
  for (let y = bottom - 3, k = 0; y > top; y -= 3, k++)
    c.text(x0 + (k % 2 ? 2 + cw : 1), y, "o".repeat(cw));
  // middle: wheels, one above the other, 12 rows apart, then a ladder of planks to the top
  const mid = x0 + third + Math.floor(third / 2);
  let last = bottom;
  for (let y = bottom - 6, k = 0; y > top + 4; y -= 12, k++) {
    c.part("movers", {
      x: mid - 1,
      y,
      w: 3,
      path: "loop",
      r: 4,
      speed: 1.5,
      start: (k * 90) % 360,
    });
    last = y;
  }
  for (let y = last - 7, k = 0; y > top; y -= 3, k++) c.text(mid - 3 + (k % 2) * 3, y, "====");
  // right: planks five rows apart, side to side, with a spring at the inner end of each (never
  // under the plank above it)
  const r = x0 + 2 * third;
  for (let y = bottom - 5, k = 0; y > top; y -= 5, k++) {
    const a = k % 2 === 0;
    c.text(r + (a ? 0 : 5), y, "=====");
    c.text(r + (a ? 4 : 5), y - 1, "S");
  }
  c.text(r + 2, bottom - 1, "S");
}

/**
 * 4-1 Cloud Hop. Challenge 4, wheels: the mist rises and you climb, by clouds, wheels or springs;
 * then across the top and down the far side, a staircase of clouds and planks.
 */
function cloudHop(): LevelOut {
  const H = 120;
  const c = new Course(H, 114);
  c.begin("sky").flat(102);
  c.fill(0, 0, 2, 114, "#");
  c.fill(64, 7, 2, 107, "#");
  c.fill(100, 0, 2, 114, "#");
  c.text(4, 113, "P  1        2               3");
  // beat 1, safe: the first wheel turns over flat ground, before the mist starts to rise
  skyClimb(c, 2, 64, 114, 8);
  c.text(30, 112, "* *");
  // ledges across the whole shaft: checkpoints, and a breather each
  for (const y of [66, 36]) {
    c.fill(2, y, 62, 1, "=");
    c.text(32, y - 1, "K");
  }
  // lanterns: one up each way
  c.text(7, 49, "L");
  c.text(33, 54, "L");
  c.text(55, 24, "===");
  c.text(56, 23, "L");
  c.text(10, 80, "* * *");
  c.text(44, 70, "* * *");
  // the top: a cloud field, its ends over the clouds and the planks, and on over the wall
  c.fill(13, 6, 29, 1, "o");
  c.fill(42, 6, 30, 1, "=");
  c.text(20, 5, "*  *  *  *  *");
  c.text(68, 5, "K");
  c.part("formations", { kind: "flyer", x: 33, y: 80, count: 3, gap: 3, pattern: "circle" });
  c.part("formations", { kind: "flyer", x: 33, y: 50, count: 3, gap: 3, pattern: "circle" });
  c.part("formations", { kind: "flyer", x: 33, y: 22, count: 4, gap: 3, pattern: "circle" });
  c.part("scroll", { axis: "up", from: 100, to: 0, speed: 1.4, chase: "rising-mist" });
  // beat 4: down the far side, floor by floor, each with its gap at the other end; wheels
  // turning in the gaps of some, bugs on others, crumbling clouds near the bottom
  for (let i = 0; i < 17; i++) {
    const y = 12 + 6 * i;
    const right = i % 2 === 0;
    const kind = i > 12 ? "c" : "=";
    for (let x = 66; x < 100; x++) if (right ? x < 94 : x > 71) c.set(x, y, kind);
    if (i % 4 === 1) c.text(80, y - 1, "e");
    if (i % 4 === 3) c.text(right ? 74 : 90, y - 1, "* * *");
    if (i % 5 === 2)
      c.part("movers", { x: right ? 95 : 67, y: y + 3, w: 3, path: "loop", r: 2, speed: 1.2 });
  }
  c.text(84, 59, "H");
  c.text(92, 113, "G");
  return finish(c, {
    id: "4-1",
    theme: "cloud",
    background: "sky",
    music: "happy-tune",
    challenge: 4,
    signature: "wheels",
    signs: ["cloud", "wheel", "spring"],
    deco: { ...SKY, seed: 41 },
  });
}

/** 4-2 Storm Front. Challenge 4, wind: clouds in the gusts, a bridge of spinners, the low road. */
function stormFront(): LevelOut {
  const c = new Course(44, 30);
  c.begin("start").flat(16).above(2, 1, "P").above(10, 1, "* *");
  // beat 1, safe: a gust over flat ground, pushing you along
  c.begin("first-gust").flat(30).above(2, 1, "1").above(10, 3, "* * * *");
  c.add("wind", 6, 8, { w: 22, h: 8, force: 5 });
  c.begin("gust-gaps").flat(6).gap(4).flat(6).gap(5).flat(8).above(8, 3, "*").above(18, 3, "*");
  c.part("wind", { x: c.col(0), y: 18, w: 29, h: 12, force: 5 });
  c.begin("checkpoint").flat(10).above(4, 1, "K");
  // three ways: storm clouds above (wind), the middle bridge (spinners), the low road (bees)
  c.begin("three-ways");
  const k0 = c.x;
  const n = 96;
  c.flat(n);
  c.rock(k0, n, 30);
  c.carve(k0, 31, n, 6);
  for (const x of [6, 50, 86]) c.carve(k0 + x, 30, 4, 1);
  // the middle: the bridge (the ground line), with spinners to time
  c.part("hazards", { kind: "spinner", x: k0 + 20.5, y: 26, balls: 4, speed: 0.4 });
  c.part("hazards", { kind: "spinner", x: k0 + 40.5, y: 26, balls: 4, speed: -0.45 });
  c.part("hazards", { kind: "spinner", x: k0 + 70.5, y: 26, balls: 5, speed: 0.5, double: true });
  c.text(k0 + 26, 28, "* * *");
  c.text(k0 + 56, 28, "* * *");
  // above: storm clouds in the wind, reached by a spring
  c.text(k0 + 2, 29, "S");
  c.text(k0 + 5, 25, "ooooo   ooooo   ooooo   ooooo   ooooo   ooooo   ooooo   ooooo   ooooo");
  c.text(k0 + 6, 24, "*       S           *         *");
  c.text(k0 + 10, 19, "=======");
  c.text(k0 + 12, 18, "*L*");
  c.part("wind", { x: k0 + 4, y: 15, w: n - 8, h: 10, force: -3 });
  // below: the low road, bees in waves
  c.text(k0 + 4, 36, "     *  *       e       *  *        e      9");
  c.add("formations", 24, -4, { kind: "flyer", count: 4, gap: 2, pattern: "wave" });
  c.add("formations", 62, -4, { kind: "flyer", count: 4, gap: 2, pattern: "wave" });
  // a secret in the floor, walked into from a dip beside it
  c.carve(k0 + 46, 37, 3, 2);
  c.block(k0 + 49, 37, ["ffff", "fLff"]);
  c.fill(k0 + n - 4, 34, 4, 3, "#");
  c.text(k0 + n - 3, 33, "S");
  c.carve(k0 + n - 4, 30, 4, 1);
  c.begin("bridge-end").flat(10).above(4, 1, "K").above(7, 1, "H");
  // beat 3, the set piece: the storm front, gusts, falling bridges and spinners together
  c.begin("storm-crossing").flat(4);
  const s0 = c.x;
  c.gap(60);
  for (let i = 0; i < 6; i++) c.part("movers", { x: s0 + 2 + i * 10, y: 30, w: 5, path: "fall" });
  c.part("hazards", { kind: "swing", x: s0 + 14.5, y: 21, len: 5, arc: 50, speed: 0.5 });
  c.part("hazards", { kind: "swing", x: s0 + 34.5, y: 21, len: 5, arc: 50, speed: 0.6 });
  c.part("hazards", { kind: "swing", x: s0 + 54.5, y: 21, len: 5, arc: 50, speed: 0.55 });
  c.part("wind", { x: s0, y: 18, w: 60, h: 12, force: 3 });
  c.text(s0 + 4, 27, "*         *         *         *         *");
  c.fill(s0, 38, 60, 1, "o");
  c.text(s0 + 30, 37, "*");
  c.flat(8);
  c.begin("cloud-climb").flat(10).above(4, 1, "S").above(7, 6, "======").above(8, 7, "*L*");
  c.begin("checkpoint-2").flat(10).above(4, 1, "K");
  // beat 4, a last test: the wind against you over gaps, with a saw on the way
  c.begin("headwind").flat(4).gap(4).flat(5).gap(4).flat(5).gap(5).flat(10);
  c.part("wind", { x: c.col(0), y: 16, w: 37, h: 14, force: -4 });
  c.add("hazards", 30, 3, { kind: "saw", dx: 0, dy: -4, speed: 2 });
  c.above(6, 3, "*").above(15, 3, "*").above(24, 3, "*");
  c.begin("spinner-walk").flat(58).above(6, 3, "* *").above(20, 1, "e").above(33, 3, "* *");
  c.add("hazards", 13, 3, { kind: "spinner", balls: 4, speed: 0.5 });
  c.add("hazards", 28, 7, { kind: "swing", len: 5, arc: 45, speed: 0.6 });
  c.add("hazards", 46, 3, { kind: "spinner", balls: 4, speed: -0.55 });
  c.above(52, 3, "* *");
  c.begin("goal").flat(22).above(5, 1, "e").above(15, 1, "G");
  return finish(c, {
    id: "4-2",
    theme: "cloud",
    background: "storm",
    music: "happy-tune",
    challenge: 4,
    signature: "wind",
    signs: ["wind"],
    deco: { ...SKY, seed: 42 },
  });
}

/** 4-3 The Grumblecloud. Challenge 5: climb the rising sky three ways, then the boss. */
function grumblecloud(): LevelOut {
  const H = 64;
  const c = new Course(H, 58);
  c.begin("climb").flat(32);
  c.fill(0, 0, 2, 58, "#");
  c.fill(30, 15, 2, 43, "#");
  c.text(4, 57, "P  1    K");
  skyClimb(c, 2, 30, 58, 16);
  c.part("formations", { kind: "flyer", x: 15, y: 46, count: 3, gap: 3, pattern: "circle" });
  c.text(10, 40, "L");
  c.fill(2, 36, 28, 1, "=");
  c.text(15, 35, "K");
  c.text(6, 23, "* * *");
  // the top of the climb: a ledge of planks across the shaft, one step below the arena floor
  c.fill(2, 15, 28, 1, "=");
  // the arena: as the Grumblecloud's lair has always been, up at the top
  c.begin("arena").flat(80);
  c.rock(30, 82, 14);
  c.carve(30, 0, 2, 14);
  c.text(33, 13, "K  2   *");
  c.text(44, 12, "====");
  c.text(59, 12, "==");
  c.text(75, 12, "==");
  c.text(45, 11, "L");
  c.part("scroll", { axis: "up", from: 56, to: 2, speed: 1.2, chase: "rising-mist" });
  return finish(
    c,
    {
      id: "4-3",
      theme: "cloud",
      background: "storm",
      music: "surf-rock",
      challenge: 5,
      signature: "boss",
      signs: ["rise", "boss"],
      deco: { ...SKY, seed: 43 },
    },
    {
      boss: {
        look: "grumblecloud",
        x: 75,
        y: 14,
        hearts: 3,
        left: 54,
        right: 96,
        name: "boss.name",
      },
    },
  );
}

// ======== The Night Garden (bonus) =============================================================

/**
 * One stretch of the garden with three ways through: the high way on planks (`hi` row), the
 * garden path (the ground), and the low way under it (`lo` row), with holes to drop down.
 */
function threeWays(c: Course, n: number, lo: number): number {
  const k0 = c.x;
  const top = c.gy;
  c.flat(n);
  c.rock(k0, n, top);
  c.carve(k0, top + 1, n, lo - top - 1);
  c.fill(k0, lo, n, 1, "#");
  for (const x of [4, Math.floor(n / 2), n - 8]) c.carve(k0 + x, top, 3, 1);
  // out of the low way: a step, then a spring up through a hole to the path
  c.fill(k0 + n - 6, lo - 3, 6, 3, "#");
  c.text(k0 + n - 3, lo - 4, "S");
  c.carve(k0 + n - 4, top, 4, 1);
  return k0;
}

/** Night Garden. Challenge 5: everything Lumi has learned, three ways at once, two challenge rooms. */
function nightGarden(): LevelOut {
  const H = 50;
  const c = new Course(H, 24);
  c.begin("start").flat(14).above(2, 1, "P").above(7, 1, "1").above(10, 1, "I");
  // beat 1: a first door, on flat ground: into a little room and straight back out
  c.begin("first-door").flat(17).above(3, 1, "2").above(12, 1, "* *");
  c.add("doors", 7, 1, { to: [c.col(14), c.gy - 1] });
  // three ways, first stretch: beat blocks above, walkers and a spinner on the path, water below
  c.begin("three-ways-1");
  const a0 = threeWays(c, 90, 32);
  c.text(a0 + 2, 23, "S");
  c.text(a0 + 5, 18, "=====  [[[  ]]]  =====  ]]]  [[[  =====  [[[  ]]]  =====  ]]]  [[[  =====");
  c.text(a0 + 6, 17, "* *          L          * *                      * *");
  c.text(a0 + 10, 23, "e         h         *  *  *          e          t         e        s");
  c.part("hazards", { kind: "spinner", x: a0 + 42.5, y: 21, balls: 4, speed: 0.5 });
  c.fill(a0 + 20, 28, 40, 4, "w");
  c.fill(a0 + 19, 28, 1, 4, "#");
  c.fill(a0 + 60, 28, 1, 4, "#");
  c.text(a0 + 30, 30, "*  *  *");
  c.text(a0 + 70, 31, "cccc");
  c.text(a0 + 76, 31, "e");
  // the door to the first challenge room, on the path
  c.part("doors", { x: a0 + 64, y: 23, to: [24, 46] });
  c.begin("checkpoint").flat(10).above(4, 1, "K");
  // remix: a falling bridge under swinging hazards
  c.begin("falling-bridge").flat(4);
  const f0 = c.x;
  c.gap(40);
  for (let i = 0; i < 5; i++) c.part("movers", { x: f0 + 2 + i * 8, y: 24, w: 4, path: "fall" });
  c.part("hazards", { kind: "swing", x: f0 + 12.5, y: 16, len: 5, arc: 55, speed: 0.6 });
  c.part("hazards", { kind: "swing", x: f0 + 28.5, y: 16, len: 5, arc: 55, speed: 0.7 });
  c.fill(f0, 34, 40, 1, "o");
  c.text(f0 + 8, 21, "*   *   *   *   *");
  c.flat(6);
  // three ways, second stretch: wheels above, a timed switch race on the path, crumble below
  c.begin("three-ways-2");
  const b0 = threeWays(c, 90, 32);
  for (let i = 0; i < 5; i++)
    c.part("movers", {
      x: b0 + 10 + i * 18,
      y: 17,
      w: 3,
      path: "loop",
      r: 3,
      speed: 1.6,
      start: i * 72,
    });
  c.add("switches", 18, 1, { color: "green", mode: "timed", seconds: 5 });
  c.text(b0 + 24, 24, "}}}}}}}}}}}}");
  c.carve(b0 + 24, 25, 12, 7);
  // the low way's lantern, under the green bridge
  c.text(b0 + 34, 31, "L");
  c.text(b0 + 38, 24, "####");
  c.text(b0 + 25, 21, "* * * * * *");
  for (let i = 0; i < 4; i++) c.text(b0 + 8 + i * 16, 31, "cccccc");
  c.text(b0 + 60, 23, "e          h");
  c.text(b0 + 2, 23, "K");
  c.part("doors", { x: b0 + 76, y: 23, to: [74, 46] });
  c.begin("checkpoint-2").flat(10).above(4, 1, "K");
  // remix finale: spinners and a crusher in a headwind
  c.begin("finale").flat(64);
  c.part("wind", { x: c.col(0), y: 10, w: 64, h: 14, force: -3 });
  c.add("hazards", 10, 3, { kind: "spinner", balls: 4, speed: 0.6 });
  c.add("hazards", 26, 6, { kind: "crusher", w: 2, drop: 5 });
  c.add("hazards", 38, 3, { kind: "spinner", balls: 5, speed: -0.6, double: true });
  c.above(18, 3, "* *").above(32, 3, "* *").above(44, 1, "H");
  c.add("hazards", 54, 7, { kind: "swing", len: 5, arc: 50, speed: 0.6 });
  c.above(59, 1, "e");
  c.begin("moon-steps")
    .flat(4)
    .gap(4)
    .flat(5)
    .gap(4)
    .flat(5)
    .gap(5)
    .flat(8)
    .above(6, 3, "*")
    .above(15, 3, "*");
  c.above(24, 3, "*");
  c.begin("goal").flat(20).above(6, 1, "I").above(12, 1, "G");
  // the challenge rooms, down under the garden: in by a door, a lantern at the end, out by a door
  const W = c.x;
  c.fill(0, 36, W, H - 36, "#");
  c.carve(22, 39, 46, 8);
  c.carve(72, 39, 46, 8);
  c.part("rooms", { x: 22, y: 36, w: 46, h: 13, kind: "challenge" });
  c.part("rooms", { x: 72, y: 36, w: 46, h: 13, kind: "challenge" });
  // room 1: springs over spike pits
  for (let i = 0; i < 4; i++) {
    c.carve(28 + i * 9, 47, 4, 2);
    for (let x = 28 + i * 9; x < 32 + i * 9; x++) c.set(x, 48, "^");
    c.set(26 + i * 9, 46, "S");
  }
  c.text(25, 45, "3");
  c.text(64, 46, "L");
  c.part("doors", { x: 66, y: 46, to: [a0 + 70, 23] });
  // room 2: crumbling floors and beat blocks over spikes
  for (let x = 76; x < 112; x++) c.set(x, 47, "^");
  c.text(76, 46, "cccc  [[[[  cccc  ]]]]  cccc  [[[[");
  c.text(112, 46, "L");
  c.fill(112, 47, 6, 1, "#");
  c.part("doors", { x: 116, y: 46, to: [b0 + 72, 23] });
  return finish(
    c,
    {
      id: "garden",
      theme: "garden",
      background: "night",
      music: "forest-walk",
      challenge: 5,
      signature: "doors",
      signs: ["dark", "door", "challenge"],
      dark: true,
      deco: { ground: ["I", "X"], sky: ["R"], seed: 51 },
    },
    { beats: [{ color: "red", seconds: 1.5 }] },
  );
}

export const WORLDS: LevelOut[] = [
  meadowMorning(),
  rollingHills(),
  burrowDeep(),
  tidepoolBay(),
  shellCliffs(),
  lighthouseClimb(),
  icySlopes(),
  snowballChase(),
  crystalCaverns(),
  cloudHop(),
  stormFront(),
  grumblecloud(),
  nightGarden(),
];
