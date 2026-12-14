/**
 * Sparkwing Squadron (session 13d): the WWII remake laid over the 13b game's data. The stages,
 * their waves, signatures, forks, set pieces and bosses keep the ideas 13b proved (and their
 * internal ids), and everything the player sees or hears is replaced here:
 *
 * - every look name the stages and the library use now draws painted art (`REMAP`): a plane, a
 *   ship, a gun, a crate. A hull or a boss body is fitted to the old look's outline, so the guns
 *   riding on it and the hit boxes still line up; a plane or a gun keeps its painted size;
 * - planes `wreck` and boats `sink`, and the bigger ones have crews who get away (`DEATHS`);
 * - bosses' crews leave by parachute, by boat or in a car (`CREWS`);
 * - the bursts are debris and smoke, and a strike is a flight of the squadron passing over;
 * - each stage gets its painted theme, sky and period music (`STAGE_LOOK`).
 *
 * The old vector looks that stay are small neutral marks (glints, beams, the map's pins).
 */
import { IMAGES, WW_LOOKS } from "./ww.ts";

type Look = Record<string, unknown>;
type Shape = Record<string, unknown>;

/** Old look name → painted look, and whether it is fitted to the old outline (`fit`). */
const REMAP: Record<string, [string, "fit" | "own"]> = {
  // the player's planes (the hangar's colours) and the wingmates
  sparkwing: ["ww-swift", "own"],
  "sparkwing-mint": ["ww-swift-olive", "own"],
  "sparkwing-sky": ["ww-swift-metal", "own"],
  "sparkwing-berry": ["ww-swift-desert", "own"],
  "sparkwing-plum": ["ww-swift-night", "own"],
  "sparkwing-lemon": ["ww-swift-gold", "own"],
  "sparkwing-snow": ["ww-swift-metal", "own"],
  "sparkwing-gold": ["ww-swift-silver", "own"],
  wingmate: ["ww-wingmate", "own"],
  // bullets: warm tracer streaks and dull flak orbs
  "b-small": ["ww-flak", "own"],
  "b-round": ["ww-flak", "own"],
  "b-big": ["ww-flak-big", "own"],
  "b-blue": ["ww-shell", "own"],
  "b-petal": ["ww-tracer", "own"],
  "b-star": ["ww-flak-big", "own"],
  "b-flake": ["ww-shell", "own"],
  "s-seed": ["ww-s-tracer", "own"],
  "s-lance": ["ww-shell", "own"],
  "s-bee": ["ww-rocket", "own"],
  "s-mate": ["ww-s-tracer", "own"],
  // pickups
  "cap-spread": ["ww-can-guns", "own"],
  "cap-lance": ["ww-can-cannon", "own"],
  "cap-bees": ["ww-can-rockets", "own"],
  pchip: ["ww-ammo", "own"],
  "bomb-item": ["ww-strike", "own"],
  "pip-item": ["ww-plate", "own"],
  "mate-item": ["ww-flare", "own"],
  star: ["ww-badge", "own"],
  feather: ["ww-goldwings", "own"],
  cache: ["ww-can-guns", "own"],
  // Gull Point: Hakes, patrol boats, flak barges, the convoy and the carrier Saltjaw
  glider: ["ww-hake", "own"],
  "glider-red": ["ww-skua", "own"],
  buoy: ["ww-flakbarge", "own"],
  duckboat: ["ww-patrol", "own"],
  tugpup: ["ww-hake", "own"],
  "barge-hull": ["ww-freighter", "fit"],
  "barge-turret": ["ww-turret-mid", "own"],
  "barge-crane": ["ww-turret-flak", "own"],
  "tug-hull": ["ww-carrier", "fit"],
  "tug-plate": ["ww-turret-small", "own"],
  "tug-core": ["ww-turret-big", "own"],
  "tug-claw": ["ww-turret-mid", "own"],
  "tug-stack": ["ww-funnel", "own"],
  // Kessel Fjord: cliff guns, Skuas, torpedo boats and the rail gun Thunderbore
  drillmole: ["ww-armourcar", "own"],
  tumbletop: ["ww-skua", "own"],
  hopkite: ["ww-skua", "own"],
  "nest-turret": ["ww-coastgun", "own"],
  rattlerock: ["ww-railgun", "fit"],
  // the fjord's closing walls: concrete gun blocks sliding out of the cliffs
  rockgate: ["ww-pillbox", "fit"],
  "rattle-core": ["ww-turret-big", "own"],
  // Saltreed Delta: armoured barges, Marlins, gunboats and the Bastion
  frogtank: ["ww-armourbarge", "own"],
  "frogtank-open": ["ww-armourbarge", "own"],
  moth: ["ww-marlin", "own"],
  lilyraft: ["ww-gunboat", "fit"],
  "lantern-barge": ["ww-gunboat", "fit"],
  bogwallow: ["ww-pillbox", "fit"],
  "bog-shell": ["ww-armourbarge", "fit"],
  "bog-shell-cracked": ["ww-armourbarge", "fit"],
  "bog-core": ["ww-turret-big", "own"],
  // Rimefast Shelf: flak on floes, Corvids, launches and the icebreaker Hailstrand
  snowtank: ["ww-turret-flak", "own"],
  icebat: ["ww-corvid", "own"],
  sled: ["ww-torpedo", "own"],
  hailbeard: ["ww-icebreaker", "fit"],
  "hail-core": ["ww-turret-big", "own"],
  // Ashmoor Docks: Nightjars, crane guns, flak towers, searchlights and the tower Watchfire
  rivet: ["ww-nightjar", "own"],
  "crane-arm": ["ww-cranegun", "own"],
  piston: ["ww-flakpit", "own"],
  searchtower: ["ww-searchlight", "own"],
  "dread-hull": ["ww-destroyer", "fit"],
  "dread-stack": ["ww-funnel", "own"],
  "dread-gun": ["ww-turret-mid", "own"],
  "dread-core": ["ww-turret-big", "own"],
  whirligig: ["ww-flakpit", "fit"],
  "whirl-core": ["ww-turret-big", "own"],
  "whirl-blade": ["ww-searchlight", "own"],
  // Corvane's Anchorage: Bulwarks, the Albatross and the dreadnought Ironcrown
  magnetbell: ["ww-bulwark", "own"],
  junk: ["ww-hake", "own"],
  starbell: ["ww-albatross", "own"],
  "magpie-engine": ["ww-dreadnought", "fit"],
  "engine-part": ["ww-turret-big", "own"],
  // the Moonlight Run's ace in the Black Kestrel
  "spare-engine": ["ww-nightjar", "fit"],
  // the story's pieces
  chime: ["ww-light-on", "own"],
  bolt: ["ww-chute", "own"],
  zuzu: ["ww-radio", "own"],
  nana: ["ww-radio", "own"],
  gristle: ["ww-radio", "own"],
  puffin: ["ww-radio", "own"],
  bunting: ["ww-light-on", "own"],
  tower: ["ww-light", "own"],
  // the HUD's marks
  "hud-life": ["ww-hud-life", "own"],
  "hud-pip": ["ww-hud-pip", "own"],
  "hud-pip-empty": ["ww-hud-pip-empty", "own"],
  "hud-bomb": ["ww-hud-bomb", "own"],
  "hud-feather": ["ww-goldwings", "own"],
  "hud-spread": ["ww-can-guns", "own"],
  "hud-lance": ["ww-can-cannon", "own"],
  "hud-bees": ["ww-can-rockets", "own"],
  "side-panel": ["ww-side-panel", "own"],
  "hud-box": ["ww-hud-box", "own"],
  "hud-box-tall": ["ww-hud-box-tall", "own"],
  "menu-panel": ["ww-menu-panel", "own"],
  "menu-wide": ["ww-menu-wide", "own"],
  "menu-small": ["ww-menu-small", "own"],
  "story-box": ["ww-story-box", "own"],
};

/** The outline of a vector look, in tiles: what a fitted picture is laid over. */
function bounds(look: Look): [number, number, number, number] | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const p of (look.parts as { shapes?: Shape[] }[] | undefined) ?? [])
    for (const s of p.shapes ?? []) {
      const n = (k: string) => (typeof s[k] === "number" ? (s[k] as number) : 0);
      if (s.t === "rect" || s.t === "image") {
        add(n("x"), n("y"));
        add(n("x") + n("w"), n("y") + n("h"));
      } else if (s.t === "circle") {
        add(n("x") - n("r"), n("y") - n("r"));
        add(n("x") + n("r"), n("y") + n("r"));
      } else if (s.t === "ellipse") {
        add(n("x") - n("rx"), n("y") - n("ry"));
        add(n("x") + n("rx"), n("y") + n("ry"));
      } else if (Array.isArray(s.pts))
        for (const q of s.pts as unknown[]) {
          if (Array.isArray(q)) add(Number(q[0]), Number(q[1]));
        }
    }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/** A painted look laid over the old outline: scaled to its length and centred on it. */
function fitted(painted: Look, old: Look): Look {
  const ob = bounds(old);
  const pb = bounds(painted);
  if (!ob || !pb) return painted;
  const k = Math.min((ob[2] - ob[0]) / (pb[2] - pb[0]), (ob[3] - ob[1]) / (pb[3] - pb[1])) * 1.08;
  const cx = (ob[0] + ob[2]) / 2;
  const cy = (ob[1] + ob[3]) / 2;
  const pcx = (pb[0] + pb[2]) / 2;
  const pcy = (pb[1] + pb[3]) / 2;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    ...painted,
    size: (painted.size as number[]).map((v) => r3(v * k)),
    parts: (painted.parts as { shapes: Shape[] }[]).map((p) => ({
      ...p,
      shapes: p.shapes.map((s) => ({
        ...s,
        x: r3(cx + ((s.x as number) - pcx) * k),
        y: r3(cy + ((s.y as number) - pcy) * k),
        w: r3((s.w as number) * k),
        h: r3((s.h as number) * k),
      })),
    })),
  };
}

/** The looks with the painted art in place of the old drawings, under the old names. */
export function remakeLooks(old: Record<string, Look>): Record<string, Look> {
  const out: Record<string, Look> = { ...old };
  for (const [name, [to, how]] of Object.entries(REMAP)) {
    const painted = WW_LOOKS[to];
    if (!painted) throw new Error(`remake: no painted look ${to} for ${name}`);
    out[name] = how === "fit" && old[name] ? fitted(painted, old[name]) : painted;
  }
  // period colours for the plain marks that stay vector: the menu cursor and the boss's bar
  const recolour = (look: Look | undefined, map: Record<string, string>): Look | undefined =>
    look
      ? (JSON.parse(
          JSON.stringify(look).replace(/#[0-9a-fA-F]{6}/g, (c) => map[c.toLowerCase()] ?? c),
        ) as Look)
      : undefined;
  const period = {
    "#ffd23f": "#c8a452",
    "#2a1f3d": "#1c1e16",
    "#3a2a6a": "#3e4430",
    "#c89a52": "#8a7a4a",
    "#ff5a8a": "#c8462e",
  };
  for (const name of ["cursor", "boss-bar", "boss-seg"]) {
    const done = recolour(old[name], period);
    if (done) out[name] = done;
  }
  // the painted title, the whole screen
  if (IMAGES.title)
    out["title-art"] = {
      size: [16, 18],
      parts: [{ shapes: [{ t: "image", img: "title", frame: 0, x: -16, y: -18, w: 32, h: 18 }] }],
    };
  // the marsh's fog: banks of painted mist (drawn four at a time, stretched 2.4 wide)
  if (IMAGES["fog-bank"])
    out.fog = {
      size: [4, 1.4],
      parts: [
        {
          shapes: [
            { t: "image", img: "fog-bank", frame: 0, x: -4.6, y: -1.5, w: 6.4, h: 2.4 },
            { t: "image", img: "fog-bank", frame: 1, x: -1.8, y: -1.9, w: 6.4, h: 2.4 },
            { t: "image", img: "fog-bank", frame: 2, x: -0.6, y: -0.9, w: 5.2, h: 2 },
          ],
          anim: { idle: { sx: [0.04, 0.3] } },
        },
      ],
    } as Look;
  // the Swift's guns: longer, brighter tracers, and a flash at each wing gun as it fires
  for (const name of ["s-seed", "s-mate"]) {
    const base = WW_LOOKS["ww-s-tracer"] as Look;
    out[name] = {
      ...base,
      size: [0.09, 0.3],
      parts: [
        {
          shapes: [
            { t: "image", img: "bullet-s-tracer", frame: 0, x: -0.16, y: -0.5, w: 0.32, h: 1 },
          ],
        },
      ],
    } as Look;
  }
  const flash = (x: number): Shape[] => [
    { t: "ellipse", x, y: -0.5, rx: 0.16, ry: 0.26, fill: "#e8873a" },
    { t: "ellipse", x, y: -0.48, rx: 0.09, ry: 0.17, fill: "#ffd27a" },
    { t: "ellipse", x, y: -0.44, rx: 0.045, ry: 0.08, fill: "#fff6dc" },
  ];
  out["muzzle"] = { size: [0.5, 0.3], parts: [{ shapes: [...flash(-0.36), ...flash(0.36)] }] };
  // the emblem sits above the title's lettering, not on it
  const emblem = WW_LOOKS["ww-emblem"] as { size: number[]; parts: { shapes: Shape[] }[] };
  out["logo-wings"] = {
    size: emblem.size,
    parts: emblem.parts.map((p) => ({
      ...p,
      shapes: p.shapes.map((sh) => ({ ...sh, y: (sh.y as number) - 2.9 })),
    })),
  };
  // the strike: three of the squadron passing over in a vic
  const mate = WW_LOOKS["ww-swift"] as { size: number[]; parts: { shapes: Shape[] }[] };
  out["strike-flight"] = {
    size: [mate.size[0]! * 3, mate.size[1]! * 2],
    parts: [-1, 0, 1].flatMap((k) =>
      mate.parts.map((p) => ({
        ...p,
        shapes: p.shapes.map((s) => ({
          ...s,
          x: (s.x as number) + k * 1.6,
          y: (s.y as number) + Math.abs(k) * 1.2,
        })),
      })),
    ),
  };
  return out;
}

/** How each enemy goes: planes fall away, boats go down; ground guns burst as before. */
const DEATHS: Record<string, { death: "wreck" | "sink"; crew?: boolean }> = {
  glider: { death: "wreck" },
  redglider: { death: "wreck", crew: true },
  tugpup: { death: "wreck" },
  tumbletop: { death: "wreck", crew: true },
  hopkite: { death: "wreck", crew: true },
  moth: { death: "wreck", crew: true },
  icebat: { death: "wreck", crew: true },
  rivet: { death: "wreck", crew: true },
  magnetbell: { death: "wreck", crew: true },
  junk: { death: "wreck" },
  starbell: { death: "wreck", crew: true },
  buoy: { death: "sink" },
  duckboat: { death: "sink", crew: true },
  sled: { death: "sink", crew: true },
  frogtank: { death: "sink", crew: true },
  lanternbarge: { death: "sink", crew: true },
};
export function remakeEnemies<T extends Record<string, Record<string, unknown>>>(old: T): T {
  return Object.fromEntries(
    Object.entries(old).map(([id, e]) => [id, { ...e, ...(DEATHS[id] ?? {}) }]),
  ) as T;
}

/** Who leaves each beaten boss, and how. */
const CREWS: Record<string, { look: string; leave: "chute" | "boat" | "float" }> = {
  tugtug: { look: "ww-boat", leave: "boat" },
  rattlerock: { look: "ww-armourcar", leave: "boat" },
  bogwallow: { look: "ww-boat", leave: "boat" },
  hailbeard: { look: "ww-boat", leave: "boat" },
  whirligig: { look: "ww-armourcar", leave: "boat" },
  magpie: { look: "ww-boat", leave: "boat" },
  spare: { look: "ww-chute", leave: "chute" },
};
export function remakeBosses<T extends Record<string, Record<string, unknown>>>(old: T): T {
  return Object.fromEntries(
    Object.entries(old).map(([id, b]) => {
      const { pilot: _pilot, ...rest } = b;
      void _pilot;
      return [id, { ...rest, crew: CREWS[id] ?? { look: "ww-chute", leave: "chute" } }];
    }),
  ) as T;
}

/** The library's bursts become period ones; a strike is the squadron passing over. */
export const TUNING_WW = {
  clear: "ww-clear",
  muzzle: "muzzle",
  fx: { plate: "debris", down: "smoke", lost: "debris" },
  flyover: { look: "strike-flight", time: 1.6 },
};

/** Each stage's painted theme, sky and music. */
export const STAGE_LOOK: Record<string, { theme: string; background: string; music: string }> = {
  harbour: { theme: "ww-coast", background: "ww-coast", music: "ww-coast" },
  canyon: { theme: "ww-fjord", background: "ww-fjord", music: "ww-fjord" },
  marsh: { theme: "ww-delta", background: "ww-delta", music: "ww-delta" },
  frost: { theme: "ww-ice", background: "ww-ice", music: "ww-ice" },
  gears: { theme: "ww-docks", background: "ww-docks", music: "ww-docks" },
  tower: { theme: "ww-storm", background: "ww-storm", music: "ww-storm" },
  starlight: { theme: "ww-moon", background: "ww-moon", music: "ww-moon" },
};
/**
 * Stage layouts re-cut for the period look: tile characters swapped where the old stage's ground
 * doesn't suit its new place. Corvane's Anchorage was a sky fortress on clouds; it is now the
 * Armada's anchorage, so its clouds and open sky are sea and its dirt is harbour shallows; Kessel Fjord's floor was dirt, which the
 * fjord paints as snow, so its narrows are fjord water between the cliffs. Neither tile blocks
 * anything, so the flying, the gaps and the forks are the same.
 */
const RECUT: Record<string, Record<string, string>> = {
  tower: { c: "~", " ": "~", ",": "-" },
  canyon: { ",": "~" },
};

export function remakeStage(id: string, stage: Record<string, unknown>): Record<string, unknown> {
  const look = STAGE_LOOK[id];
  const swap = RECUT[id];
  const rows =
    swap && Array.isArray(stage.rows)
      ? (stage.rows as string[]).map((r) => [...r].map((ch) => swap[ch] ?? ch).join(""))
      : stage.rows;
  return look ? { ...stage, ...look, rows, bossMusic: "ww-boss" } : stage;
}
