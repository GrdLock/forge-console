/**
 * Level layouts for Lumi, built from short "chunks" of ASCII. Every chunk is 18 rows tall and
 * starts and ends on the same ground line (row 14), so any chunks join up. The result is
 * written to `data/levels/*.json` as plain ASCII rows, which can then be edited by hand.
 *
 * Characters: # ground, = thin platform, ~ ice, ^ spikes, w water, c crumbling floor, o cloud
 * (bouncy), f fake wall, P start, G goal, * dewdrop, L lantern, K flag, S spring, H heart,
 * 1-9 signs, e walker, h hopper, b flyer, t shell bug, r rolling rock, s spiny.
 */

export const ROWS = 18;
export const GROUND = 14;

export interface MoverSpec {
  x: number;
  y: number;
  w: number;
  dx: number;
  dy: number;
  speed: number;
}
export interface Chunk {
  w: number;
  rows: string[];
  movers: MoverSpec[];
}

const GROUND_ROWS: Record<string, string[]> = {
  "#": ["#", "#", "#", "#"],
  "~": ["~", "#", "#", "#"],
  ".": [" ", " ", " ", " "],
  c: ["c", " ", " ", " "],
  w: ["w", "w", "#", "#"],
  o: ["o", " ", " ", " "],
  "=": ["=", " ", " ", " "],
};

/** `ground` is one character per column; `up` are rows going up from the ground (row 13 first). */
export function ch(ground: string, ...up: string[]): Chunk {
  const w = ground.length;
  const rows: string[] = [];
  for (let r = 0; r < ROWS; r++) rows.push(" ".repeat(w));
  for (let x = 0; x < w; x++) {
    const g = GROUND_ROWS[ground[x]!];
    if (!g) throw new Error(`bad ground char ${ground[x]}`);
    for (let i = 0; i < 4; i++) rows[GROUND + i] = set(rows[GROUND + i]!, x, g[i]!);
  }
  up.forEach((line, i) => {
    const r = GROUND - 1 - i;
    if (r < 0) throw new Error("chunk too tall");
    for (let x = 0; x < Math.min(w, line.length); x++) {
      if (line[x] !== " ") rows[r] = set(rows[r]!, x, line[x]!);
    }
  });
  return { w, rows, movers: [] };
}
function set(s: string, i: number, c: string): string {
  return s.slice(0, i) + c + s.slice(i + 1);
}
const rep = (c: string, n: number) => c.repeat(n);

export const F = (n: number, ...up: string[]) => ch(rep("#", n), ...up);
export const G = (n: number, ...up: string[]) => ch(rep(".", n), ...up);
export const I = (n: number, ...up: string[]) => ch(rep("~", n), ...up);
export const C = (n: number, ...up: string[]) => ch(rep("c", n), ...up);
export const W = (n: number, ...up: string[]) => ch(rep("w", n), ...up);
export const O = (n: number, ...up: string[]) => ch(rep("o", n), ...up);
/** A gap with a moving platform that travels across it, `y` rows above the ground. */
export function M(n: number, y: number, ...up: string[]): Chunk {
  const c = ch(rep(".", n), ...up);
  c.movers.push({ x: -1, y: GROUND - y, w: 3, dx: n - 2, dy: 0, speed: 2.6 });
  return c;
}
/** A gap with a platform that rises and falls. */
export function V(n: number, ...up: string[]): Chunk {
  const c = ch(rep(".", n), ...up);
  c.movers.push({ x: Math.floor(n / 2) - 1, y: GROUND - 1, w: 3, dx: 0, dy: -6, speed: 2.2 });
  return c;
}
/** A lagoon: a pool sunk into the ground, up to 3 rows deep, with solid ground under it. */
export function lagoon(n: number, depth: number, ...up: string[]): Chunk {
  const body = ch(rep("#", n), ...up);
  for (let d = 0; d < Math.min(3, depth); d++) body.rows[GROUND + d] = rep("w", n);
  return body;
}

export type Gadget = "tower" | "ledge" | "secret" | "gap";
/** Places where a Star Lantern hides, each built so the pilot can always reach it. */
export function gadget(kind: Gadget): Chunk {
  switch (kind) {
    case "ledge":
      return F(9, "", "  ====", "   L");
    case "tower":
      return F(15, "", "  ===", "", "      ===", "", "          ===", "           L");
    case "secret":
      return F(11, "9 ffLff#", "  fffff#", "  ######");
    case "gap":
      return ch("##.......##", "", "    ===", "     L");
  }
}

export interface LevelDef {
  id: string;
  title: string;
  theme: string;
  background: string;
  music: string;
  chunks: Chunk[];
  /** Where the three lanterns hide, as extra chunks spread through the level. */
  lanterns?: Gadget[];
  signs?: Record<string, string>;
  dark?: boolean;
  hint?: string;
  deco: string[];
  seed: number;
  boss?: { look: string; hearts: number; name: string; arena: [number, number] };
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

/** A seeded random number, so regenerating gives the same scenery. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function assemble(def: LevelDef) {
  const rows: string[] = Array.from({ length: ROWS }, () => "");
  const movers: MoverSpec[] = [];
  let x = 0;
  const base = def.chunks.map((c) => ({ ...c, rows: c.rows.map((r) => r.replaceAll("L", " ")) }));
  const extra = (def.lanterns ?? []).map(gadget);
  const chunks: Chunk[] = [];
  const solid = (c: string | undefined) => c === "#" || c === "~" || c === "o" || c === "w";
  const ends = (c: Chunk) => solid(c.rows[GROUND]!.at(-1)) || c.rows[GROUND]!.at(-1) === "c";
  const starts = (c: Chunk) => solid(c.rows[GROUND]![0]);
  const queue = [...extra];
  // A gadget goes where ground meets ground, spread out through the level.
  const want = extra.map((_, i) =>
    Math.max(1, Math.round(((i + 1) * base.length) / (extra.length + 1))),
  );
  base.forEach((c, i) => {
    chunks.push(c);
    const next = base[i + 1];
    const due = want.length > 0 && i + 1 >= want[0]!;
    if (due && queue.length && ends(c) && next && starts(next)) {
      chunks.push(queue.shift()!);
      want.shift();
    }
  });
  // Leftovers: any other place where ground meets ground.
  for (let i = 1; i < chunks.length && queue.length; i++) {
    const prev = chunks[i - 1]!;
    if (extra.includes(prev) || extra.includes(chunks[i]!)) continue;
    if (ends(prev) && starts(chunks[i]!)) chunks.splice(i, 0, queue.shift()!);
  }
  if (queue.length) throw new Error(`${def.id}: no room for ${queue.length} lantern gadget(s)`);
  for (const c of chunks) {
    for (let r = 0; r < ROWS; r++) rows[r] += c.rows[r];
    for (const m of c.movers) movers.push({ ...m, x: m.x + x });
    x += c.w;
  }
  const width = x;
  const arenaStart = width - (chunks[chunks.length - 1]?.w ?? 0);
  const rand = rng(def.seed);
  // scenery behind: on solid ground with free air above
  const decoChars = def.deco.filter((d) => d in DECO_LOOKS);
  const ground = decoChars.filter((d) => !["A", "R", "I"].includes(d));
  const sky = decoChars.filter((d) => ["A", "R", "I"].includes(d));
  const out = rows.map((r) => r.split(""));
  // a pool's edge beside a gap gets a bank of ground, so the water is held in
  for (let r = GROUND; r < ROWS; r++)
    for (let col = 0; col < width; col++)
      if (out[r]![col] === "w")
        for (const n of [col - 1, col + 1])
          if (out[r]![n] === " ") for (let k = r; k < ROWS; k++) out[k]![n] = "#";
  if (ground.length) {
    for (let col = 3; col < width - 3; col++) {
      if (out[GROUND]![col] !== "#" && out[GROUND]![col] !== "~") continue;
      if (out[GROUND - 1]![col] !== " ") continue;
      if (rand() < 0.16) out[GROUND - 1]![col] = ground[Math.floor(rand() * ground.length)]!;
    }
  }
  if (sky.length) {
    for (let col = 2; col < width; col += 5 + Math.floor(rand() * 8)) {
      const row = 1 + Math.floor(rand() * 7);
      if (out[row]![col] === " ") out[row]![col] = sky[Math.floor(rand() * sky.length)]!;
    }
  }
  const finalRows = out.map((r) => r.join("").replaceAll("@", "L"));
  const deco: Record<string, string> = {};
  for (const [c, look] of Object.entries(DECO_LOOKS)) {
    if (finalRows.some((r) => r.includes(c))) deco[c] = look;
  }
  return { rows: finalRows, width, movers, deco, arenaStart };
}

// ---- the levels ------------------------------------------------------------------------------

const SIGNS = (keys: string[]): Record<string, string> =>
  Object.fromEntries(keys.map((k, i) => [String(i + 1), `sign.${k}`]));

export const LEVELS: LevelDef[] = [
  // ======== World 1: Mossy Meadows ========
  {
    id: "1-1",
    title: "level.1-1",
    theme: "meadow",
    background: "meadow",
    music: "happy-tune",
    seed: 11,
    lanterns: ["ledge", "secret", "tower"],
    deco: ["T", "B", "Y", "U", "D", "A"],
    signs: SIGNS(["jump", "flutter", "run", "stomp", "lantern", "check"]),
    chunks: [
      F(14, "  P   *", " ", " ", "          "),
      F(8, " 1   ***"),
      G(3, " * * "),
      F(9, " 2  *  *"),
      G(4, "  ***", " *   *"),
      F(10, " 3   ", "", "  ***"),
      F(12, "   e       *", "", "", "      L"),
      F(10, "4  e  ", " "),
      F(8, " 6 K  *"),
      G(4, "  *  "),
      F(6, "   H", "   ="),
      F(14, "5     *  ", "      =", "", "", "  ===L"),
      G(5, " ***", "   ***"),
      F(12, "   e  ", "  ***", "", " "),
      F(8, "  *", "", "     L"),
      G(3),
      F(14, "  *  e   *", "", "", ""),
      F(12, "      G"),
    ],
  },
  {
    id: "1-2",
    title: "level.1-2",
    theme: "meadow",
    background: "meadow",
    music: "happy-tune",
    seed: 12,
    lanterns: ["ledge", "secret", "tower"],
    deco: ["T", "B", "Y", "U", "A"],
    signs: SIGNS(["oneway", "spring", "secret"]),
    chunks: [
      F(12, "  P   *", ""),
      F(10, " 1 ", "", "   ===", "", "       ===", "", "  *      *  "),
      G(4),
      F(8, " e  e", "", " ===", "", "*"),
      F(6, "  S", "", "", "  ", "", "   ", "", " ==L=="),
      G(3, "*  *"),
      F(10, "  h", "  *", "", "  ", "      *"),
      F(8, " K  *"),
      G(5, " *", "  =", "", "    =", "", "       =", "   "),
      F(9, "2 *    h", "", "", "", "    L"),
      F(10, "  e e  e", "", "  ===", "", "    ***"),
      G(4, "  ", "  ***"),
      F(8, " 3   ", "", "", "======"),
      F(14, "   b", "  *", "", "", "       b", "", "", "", ""),
      F(6, "  *", " ==="),
      F(10, "  h   h", "", "", "", "  *   L"),
      G(4, "***"),
      F(8, "  e", "", "", "", ""),
      F(12, "      G"),
    ],
  },
  {
    id: "1-3",
    title: "level.1-3",
    theme: "meadow",
    background: "meadow",
    music: "happy-tune",
    seed: 13,
    lanterns: ["secret", "tower", "ledge"],
    deco: ["T", "B", "Y", "U", "D", "A"],
    signs: SIGNS(["shell", "run"]),
    chunks: [
      F(12, "  P   *"),
      F(12, " 2 ", " ", " ", "          t"),
      F(10, "  ", "  ###", "  ###"),
      F(10, "     t  "),
      G(6, "  *  *", " ", "   *"),
      F(7, " K ", "", "", "", "  =="),
      F(5, "", "", "  ####", "  ####"),
      F(10, " e  e  ", " *  *", "", "     L"),
      G(5, "", "***"),
      F(8, " h  ", "", "  ===", "", "", "   "),
      F(6, "  ", "", "  S", "", "", "", "", "", "  L"),
      F(9, "   b   ", "", "", "   "),
      F(10, " t   e   *"),
      F(6, "", "  #", "  ##"),
      G(4, "  *"),
      F(7, " K  *", "", "", "", "", "  "),
      G(5, "  ", "   *  ", " *  *"),
      F(8, "  e", "", "", "", "   =", "", "", "L"),
      F(10, "  h  e  h"),
      F(12, "        G"),
    ],
  },

  // ======== World 2: Coral Coast ========
  {
    id: "2-1",
    title: "level.2-1",
    theme: "coast",
    background: "coast",
    music: "surf-rock",
    seed: 21,
    lanterns: ["secret", "ledge", "gap"],
    deco: ["Q", "V", "J", "B", "A"],
    signs: SIGNS(["swim", "shell"]),
    chunks: [
      F(12, "  P   *"),
      F(8, " 1  "),
      W(6, "", "   ***"),
      F(10, "  e  *"),
      W(5, "  *", "  *"),
      F(9, " t      ", "", "", "", ""),
      W(7, "   *", "  ***", ""),
      F(7, " K  ", "  =", "", "    =", "", "", "L"),
      F(10, "2  t  e"),
      G(4, "  *"),
      lagoon(10, 3, "   *   *"),
      F(8, "   h", "  ==="),
      W(6, "  ", "  *"),
      F(10, "  e  t", "", "  ***"),
      F(6, "   ", "", "", "", "  ", "   L"),
      G(5, "   "),
      F(8, "  e  K"),
      F(14, "  h    *", "", "", "", "", "      L"),
      F(12, "      G"),
    ],
  },
  {
    id: "2-2",
    title: "level.2-2",
    theme: "coast",
    background: "coast",
    music: "surf-rock",
    seed: 22,
    lanterns: ["ledge", "gap", "tower"],
    deco: ["Q", "V", "J", "A"],
    signs: SIGNS(["roller", "crumble"]),
    chunks: [
      F(12, "  P   *"),
      F(10, " 1   r"),
      G(4, " *"),
      F(12, "     r      ", "", "  ", "  ===    ", "", " L"),
      C(6, "  *  *", "", "  *"),
      F(7, " 2 K"),
      F(12, "     r  ", "      "),
      G(5, "  *"),
      F(8, "  e   h"),
      C(5, "  ***"),
      F(10, "   e  r  ", "", "", "", "      L"),
      F(6, "  ", "   =", "", "   =", "", "   ="),
      G(6, "  ", "  ***"),
      F(7, " K"),
      F(12, "  b   r   *", "", "", "", ""),
      G(3),
      F(10, "   t   r"),
      F(8, "  e", "", "", "", "", "", "   L"),
      F(12, "      G"),
    ],
  },
  {
    id: "2-3",
    title: "level.2-3",
    theme: "coast",
    background: "coast",
    music: "surf-rock",
    seed: 23,
    lanterns: ["ledge", "secret", "tower"],
    deco: ["Q", "V", "J", "A"],
    signs: SIGNS(["swim"]),
    chunks: [
      F(12, "  P   *"),
      F(8, " 1  e"),
      lagoon(12, 6, "   *     *", "", "   ", "    ", ""),
      F(6, "  K", "", "   =", "", "  L"),
      lagoon(10, 5, "  *  *  *"),
      F(7, " t   ", ""),
      G(4, "", "  *"),
      lagoon(14, 7, "        L", "  *", "      *"),
      F(8, "  e  h"),
      V(5, "  *"),
      F(7, " K  "),
      lagoon(9, 4, "   ***"),
      F(8, "  b", "", "", "", "", "", "  L"),
      G(5, "", "  ***"),
      F(10, "  e  t   *"),
      F(12, "      G"),
    ],
  },

  // ======== World 3: Frosty Peaks ========
  {
    id: "3-1",
    title: "level.3-1",
    theme: "frosty",
    background: "frosty",
    music: "forest-walk",
    seed: 31,
    lanterns: ["gap", "tower", "ledge"],
    deco: ["N", "Z", "X", "A"],
    signs: SIGNS(["ice", "roller"]),
    chunks: [
      F(10, "  P  *"),
      I(10, " 1   *  *"),
      F(6, "   ^^"),
      I(12, "    e", "", "  ===", "", "", "  L"),
      G(4, "  *"),
      I(8, " K"),
      F(8, "  ^^^  ", "", "", "", ""),
      I(10, "  s   s  ", "  *  *"),
      G(5, "  *", "***"),
      F(10, "  r", "", " ===", "", "", "", "     L"),
      I(14, "   b  ", "", "", "  *  *  *"),
      F(6, " K "),
      C(6, "  ***", ""),
      F(8, "  s  ^^"),
      I(8, "  ", "", "  ", "", "", "", " L"),
      G(5, "   *"),
      I(10, "  e  s"),
      F(12, "      G"),
    ],
  },
  {
    id: "3-2",
    title: "level.3-2",
    theme: "frosty",
    background: "frosty",
    music: "forest-walk",
    seed: 32,
    lanterns: ["ledge", "tower", "gap"],
    deco: ["N", "Z", "X", "A"],
    signs: SIGNS(["crumble", "spring"]),
    chunks: [
      F(10, "  P  *"),
      C(8, " 1  ***"),
      F(6, "", "", "  ====", "", "", "", "  L"),
      C(10, "  *   *"),
      F(5, "  K"),
      G(6, "", "   S"),
      F(8, " 2 S", "", "", "", "", "", "", "===", "", "", "  L"),
      C(7, "  ***", "", "   =="),
      I(8, "  s  ^"),
      G(4, "  *"),
      C(10, "   e", "", "", "  ==="),
      F(6, " K"),
      F(8, "  S ^^", "", "", "", "", "", "", "", "    ===L"),
      C(9, "  *", "  ***"),
      I(6, "  s"),
      G(5, "***"),
      F(8, "  e  b"),
      F(12, "      G"),
    ],
  },
  {
    id: "3-3",
    title: "level.3-3",
    theme: "frosty",
    background: "frosty",
    music: "forest-walk",
    seed: 33,
    lanterns: ["gap", "tower", "ledge"],
    deco: ["N", "Z", "X", "A"],
    signs: SIGNS(["spring"]),
    chunks: [
      F(10, "  P  *"),
      F(8, " 1 S", "", "", "", "", "", "", "   ", "", "  L"),
      G(6, "  ", "   *"),
      I(8, "  s   ", "", "  ==="),
      F(6, "  S", "", "", "", "", "", "", "", "", "  ==="),
      G(5, "   ***"),
      F(8, "  K  e"),
      C(8, "  *  *", "", "   ==", "", "", "  L"),
      F(8, "  ^^ r"),
      G(4),
      I(10, "  s  b", "", "  ***"),
      F(6, " K", "", " ==", "", " ==", "", " =="),
      G(7, "", "", "   ***"),
      F(8, "  e  h", "", "", "", "", "   L"),
      C(10, "  ***", "", "  ="),
      F(8, "  s ^^  "),
      I(8, "  *  *  "),
      F(14, "        G"),
    ],
  },

  // ======== World 4: Cloud Kingdom ========
  {
    id: "4-1",
    title: "level.4-1",
    theme: "cloud",
    background: "sky",
    music: "happy-tune",
    seed: 41,
    lanterns: ["tower", "gap", "tower"],
    deco: ["A", "R"],
    signs: SIGNS(["cloud"]),
    chunks: [
      F(10, "  P  *"),
      O(6, " 1  ", "", "", "", "", "  ***"),
      F(5, "  *"),
      G(5, "", "***", "", "   "),
      F(8, "  b", "", "", "", "", "", "", "  L"),
      O(8, "  *"),
      M(8, 0, "  *"),
      F(6, " K "),
      G(6, "", "  ====", "", "", "", "L"),
      F(8, "  b  h"),
      O(10, "", "", "  ", "  ***"),
      V(6, "  *"),
      F(8, "  e  K"),
      M(10, 1, "   *"),
      F(6, "", "", "", "", "", "  L"),
      G(5, "***"),
      F(8, "  b  e"),
      F(12, "      G"),
    ],
  },
  {
    id: "4-2",
    title: "level.4-2",
    theme: "cloud",
    background: "storm",
    music: "happy-tune",
    seed: 42,
    lanterns: ["tower", "gap", "ledge"],
    deco: ["A", "R"],
    chunks: [
      F(10, "  P  *"),
      M(10, 0, "   *"),
      F(5, " b  "),
      O(8, "", "  ", "  ***"),
      F(7, " K  h"),
      V(7, "   ", "  *"),
      F(6, "  e", "", "", "", "", "", "  L"),
      M(12, 2, "     *"),
      F(5, "  b"),
      O(6, "", "", "  *", "", "", "", ""),
      G(5, "  ***"),
      F(8, " K  r"),
      V(6, "  *"),
      M(9, 0, "  ***"),
      F(6, "  s", "", "", "", "", "", "", "  L"),
      O(10, "", "  ***"),
      F(7, "  h  b"),
      F(12, "      G"),
    ],
  },
  {
    id: "4-3",
    title: "level.4-3",
    theme: "cloud",
    background: "storm",
    music: "surf-rock",
    seed: 43,
    lanterns: ["ledge"],
    deco: ["A"],
    signs: SIGNS(["boss"]),
    boss: { look: "grumblecloud", hearts: 3, name: "boss.name", arena: [14, 62] },
    chunks: [
      F(14, "  P   1  *"),
      F(6, "", "", "  ="),
      F(
        50,
        "       *               *       ",
        "      ==              ==",
        "      @               @",
      ),
    ],
  },
  {
    id: "garden",
    title: "level.garden",
    theme: "garden",
    background: "night",
    music: "forest-walk",
    seed: 77,
    lanterns: ["gap", "tower", "secret"],
    dark: true,
    deco: ["X", "I", "R"],
    signs: SIGNS(["dark"]),
    chunks: [
      F(10, "  P  *1"),
      G(5, "", "  ===", "", "  *"),
      F(5, " K "),
      F(4, "  *"),
      G(7, "", "", "  ==  ==", "   L"),
      F(6, "  *"),
      O(8, "  *", "", "  ", "", "   L"),
      M(11, 0, "   ***"),
      F(6, " K"),
      F(4, "  *"),
      G(6, "  *", "", "  =", "", "   =", "", "    =", "", "     L"),
      C(10, "  ***", ""),
      V(7, "***"),
      F(8, "  s  b"),
      F(4, "  *"),
      G(9, "", "  =  =  =", "", "  *  *  *"),
      F(6, " K"),
      O(9, "", "", "  ***", "", "", "", "    L"),
      M(12, 1, "     *"),
      F(12, "      G"),
    ],
  },
];

export { DECO_LOOKS };
