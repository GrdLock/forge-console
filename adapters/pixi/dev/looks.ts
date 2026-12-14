/**
 * The look page: draws a game's sample strips (`tools/strips.json`) with its own looks, themes and
 * skies through the real renderer, with bullets, shadows and effects, so a theme can be judged
 * before any game logic exists. `looks.html?game=sparkwing&strip=harbour`. `&strips=paint` shows
 * the painted strips (`tools/paint/strips.json`) with the game's whole built bundle, so its
 * images and style are drawn too. Dev only.
 */
import type { Bundle, LevelScene, RenderFrame, SceneSprite } from "@forge/game-lib";
import { createPixiRenderer } from "../src/renderer.ts";

const params = new URLSearchParams(location.search);
const stage = document.querySelector<HTMLElement>("#stage")!;
const fit = () => {
  const k = Math.min(innerWidth / 1280, innerHeight / 720);
  stage.style.transform = `translate(-50%, -50%) scale(${k})`;
};
addEventListener("resize", fit);
fit();

const game = params.get("game") ?? "sparkwing";
const raw = async (path: string): Promise<unknown> =>
  (await fetch(`/api/raw/${game}/${path}`)).json();
const painted = params.get("strips") === "paint";
const [looks, tiles, backgrounds, strips] = await Promise.all([
  raw("data/looks.json"),
  raw("data/tiles.json"),
  raw("data/backgrounds.json"),
  raw(painted ? "tools/paint/strips.json" : "tools/strips.json"),
]);
type Strip = {
  theme: string;
  background: string;
  rows: string[];
  show: [string, number, number, number?][];
  bullets: [string, number][];
  craft?: string;
};
const strip = (strips as Record<string, Strip>)[params.get("strip") ?? "harbour"]!;

// the aerial characters, as the shooter's tile table names them
const CHARS: Record<string, number> = {
  " ": 0,
  "~": 1,
  "-": 2,
  ":": 3,
  ".": 4,
  '"': 5,
  T: 6,
  "=": 7,
  ",": 8,
  r: 9,
  w: 10,
  "#": 11,
  M: 12,
  "^": 13,
  "*": 14,
  i: 15,
  "%": 16,
  o: 17,
  _: 18,
  "+": 19,
  H: 20,
  c: 21,
};
const bundle = painted
  ? ((await (await fetch(`/api/games/${game}`)).json()) as Bundle)
  : ({
      manifest: {
        data: {
          "data/looks.json": { schema: "looks" },
          "data/tiles.json": { schema: "tiles" },
          "data/backgrounds.json": { schema: "backgrounds" },
        },
      },
      data: {
        "data/looks.json": looks,
        "data/tiles.json": tiles,
        "data/backgrounds.json": backgrounds,
      },
    } as unknown as Bundle);

/** The painted strips use the game's painted panels. */
const hud = (name: string) => (painted ? `ww-${name}` : name);
const renderer = await createPixiRenderer({
  host: stage,
  bundle,
  audio: { url: () => undefined, volume: () => 0 },
});
const width = strip.rows[0]!.length;
const height = strip.rows.length;
const level: LevelScene = {
  type: "level",
  view: "aerial",
  width,
  height,
  tiles: strip.rows.flatMap((r) => [...r].map((c) => CHARS[c] ?? 0)),
  theme: strip.theme,
  background: strip.background,
  music: null,
  dark: false,
};
renderer.showLevel(level);

// the playfield is 24 tiles between two panels; the camera starts at the strip's bottom and rises
const camX = (width - 32) / 2;
let camY = height - 18;
let tick = 0;
const t0 = performance.now();
function frame(): void {
  tick++;
  const t = (performance.now() - t0) / 1000;
  // `&at=0.5` holds the view half way up the strip (for screenshots)
  const at = params.get("at");
  camY = at ? (height - 18) * (1 - Number(at)) : Math.max(0, height - 18 - t * 0.6);
  const sprites: SceneSprite[] = strip.show.map(([look, x, y, lift], i) => ({
    id: `s${i}`,
    look,
    x: x,
    // the sample things ride with the view, as a stage's enemies do
    y: camY + y + Math.sin(t * 2 + i) * 0.1,
    ...(lift ? { lift } : {}),
    z: lift ? 1 : -2,
    state: "idle" as const,
    ...(i === 0 && Math.floor(t * 4) % 6 === 0 ? { flash: 0.8 } : {}),
  }));
  const cx = camX + 16;
  const cy = camY + 12;
  sprites.push({
    id: "craft",
    look: strip.craft ?? "sparkwing",
    x: cx,
    y: cy + 3,
    lift: 3,
    z: 2,
    state: "run",
  });
  const bullets = strip.bullets.map(([look, n], g) => {
    const xy: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + t * (g ? -0.8 : 0.6);
      const r = 2 + g * 1.6 + ((t * 2) % 3);
      xy.push(cx + Math.cos(a) * r, camY + 6 + Math.sin(a) * r);
    }
    return {
      look,
      xy,
      ang: Array.from({ length: n }, (_, i) => (i / n) * Math.PI * 2 + Math.PI / 2),
    };
  });
  bullets.push({
    look: painted ? "ww-s-tracer" : "s-seed",
    xy: [cx - 0.5, cy + 1, cx + 0.5, cy + 1, cx, cy - 1, cx - 1, cy],
    ang: [0, 0, 0, 0],
  });
  const effects = painted
    ? tick % 70 === 10
      ? [{ name: "flak" as const, x: cx - 4, y: camY + 8 }]
      : tick % 70 === 45
        ? [
            { name: "debris" as const, x: cx + 4, y: camY + 7 },
            { name: "smoke-trail" as const, x: cx + 4, y: camY + 7 },
          ]
        : tick % 210 === 100
          ? [{ name: "water-column" as const, x: cx, y: camY + 5 }]
          : []
    : tick % 70 === 10
      ? [{ name: "boom" as const, x: cx - 4, y: camY + 8 }]
      : tick % 70 === 45
        ? [
            { name: "gears" as const, x: cx + 4, y: camY + 7 },
            { name: "spark" as const, x: cx + 4, y: camY + 7 },
          ]
        : tick % 210 === 100
          ? [{ name: "boom-big" as const, x: cx, y: camY + 5 }]
          : [];
  const f: RenderFrame = {
    type: "frame",
    tick,
    camera: { x: camX, y: camY, zoom: 1, shake: tick % 210 > 100 && tick % 210 < 115 ? 0.6 : 0 },
    sprites,
    bullets,
    tileEdits: [],
    texts: [],
    hud: [
      { look: hud("side-panel"), x: 80, y: 360 },
      { look: hud("side-panel"), x: 1200, y: 360 },
      { look: hud("hud-box"), x: 80, y: 80 },
      { look: hud("hud-box-tall"), x: 1200, y: 140 },
      ...[0, 1, 2].map((i) => ({ look: hud("hud-pip"), x: 1150 + i * 30, y: 70 })),
      ...[0, 1].map((i) => ({ look: hud("hud-life"), x: 1160 + i * 40, y: 120 })),
      ...[0, 1, 2].map((i) => ({ look: hud("hud-bomb"), x: 1150 + i * 30, y: 170 })),
    ],
    effects,
    sounds: [],
    overlay: { fade: 0, dim: 0 },
  };
  renderer.showFrame(f);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { looksReady: boolean }).looksReady = true;
