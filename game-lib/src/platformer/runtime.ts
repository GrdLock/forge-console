/**
 * The platformer family: everything between "the game's data" and "a scene each step". Screens
 * (title, story, map, level, results, stall, pause), the save, the helper mode and the bot
 * test interface live here; the level itself is `sim.ts`. A game supplies data, a few looks
 * and a tiny `defineGame` module (see GUIDE.md).
 */
import type { GameStatus, GameUnderTest, LevelDepth, StartOptions } from "../bot/interface.ts";
import { type PadState, NO_BUTTONS, createPadReader } from "../core/input.ts";
import type { GameInstance, RuntimeContext, RuntimeFactory, StepOutput } from "../core/runtime.ts";
import type {
  FrameScene,
  HudIcon,
  LevelScene,
  SceneEffect,
  SceneSprite,
  SceneText,
} from "../scene/protocol.ts";
import type { TextArg } from "../text/table.ts";
import type { LookState } from "../looks/schema.ts";
import type { TextRole } from "../looks/style.ts";
import {
  DEFAULT_TUNING,
  type LevelData,
  type Shop,
  type Story,
  type Tuning,
  type WorldMap,
  tuningSchema,
} from "./data.ts";
import { depthProblems, platformerDepth } from "./depth.ts";
import { type Pilot, createPilot } from "./pilot.ts";
import { type Reach, buildReach, cellAt, distances } from "./reach.ts";
import { type Sim, createSim } from "./sim.ts";
import { SWITCH_COLORS, type SwitchColor } from "./tiles.ts";

const TIMER_COLORS: Readonly<Record<SwitchColor, string>> = {
  red: "#ff8a7e",
  blue: "#8ab8ff",
  green: "#86e08f",
};

export interface PlatformerDefinition {
  readonly family: "platformer";
  /** The look id of the player character. */
  readonly player: string;
  /** Story sequences played at the right moments: the first start and the finale. */
  readonly intro?: string;
  readonly ending?: string;
}

// ---- the save --------------------------------------------------------------------------------
interface Save {
  v: 1;
  /** Per level: lantern bits (1, 2, 4), done (8) and the best dewdrop count times 16. */
  lv: Record<string, number>;
  spent: number;
  own: string[];
  col: string;
  hat: string;
  helper: boolean;
  node: string;
  seen: string[];
  end: boolean;
}

const ID = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

export function cleanSave(raw: unknown, startNode: string): Save {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const lv: Record<string, number> = {};
  if (typeof o.lv === "object" && o.lv !== null) {
    for (const [k, v] of Object.entries(o.lv as Record<string, unknown>).slice(0, 60)) {
      if (isId(k) && typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 100000)
        lv[k] = v;
    }
  }
  const list = (v: unknown, max: number): string[] =>
    Array.isArray(v) ? v.filter(isId).slice(0, max) : [];
  return {
    v: 1,
    lv,
    spent:
      typeof o.spent === "number" && Number.isInteger(o.spent) && o.spent >= 0 && o.spent < 1e6
        ? o.spent
        : 0,
    own: list(o.own, 40),
    col: isId(o.col) ? o.col : "",
    hat: isId(o.hat) ? o.hat : "",
    helper: o.helper === true,
    node: isId(o.node) ? o.node : startNode,
    seen: list(o.seen, 12),
    end: o.end === true,
  };
}

// ---- helpers -----------------------------------------------------------------------------------
const lanternBits = (v: number | undefined) => (v ?? 0) & 7;
const isDone = (v: number | undefined) => ((v ?? 0) & 8) !== 0;
const bestCoins = (v: number | undefined) => Math.floor((v ?? 0) / 16);
const bitCount = (n: number) => (n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1);
const stem = (path: string): string => {
  const file = path.split("/").pop() ?? path;
  return file.replace(/\.json$/, "");
};

type Screen = "title" | "story" | "map" | "level" | "done" | "stall" | "pause";

export const createPlatformerRuntime: RuntimeFactory = (ctx: RuntimeContext): GameInstance => {
  const def = ctx.definition as PlatformerDefinition;
  if (!def || def.family !== "platformer" || !isId(def.player))
    throw new Error("not a platformer game");

  // ---- data ----------------------------------------------------------------------------------
  const levels = new Map<string, LevelData>();
  let tuning: Tuning = { ...DEFAULT_TUNING };
  let map: WorldMap | null = null;
  let shop: Shop = { keeper: "keeper", items: [] };
  let story: Story = { sequences: {} };
  for (const [path, schema] of Object.entries(ctx.schemas)) {
    const data = ctx.data[path];
    if (schema === "platformer.level") levels.set(stem(path), data as LevelData);
    else if (schema === "platformer.tuning") {
      const t = tuningSchema.safeParse(data);
      if (t.success) tuning = { ...DEFAULT_TUNING, ...(t.data as Partial<Tuning>) };
    } else if (schema === "platformer.world-map") map = data as WorldMap;
    else if (schema === "platformer.shop") shop = data as Shop;
    else if (schema === "platformer.story") story = data as Story;
  }
  if (!map) throw new Error("no world map");
  const worldMap: WorldMap = map;
  const nodeById = new Map(worldMap.nodes.map((n) => [n.id, n]));
  const levelIds = [...levels.keys()].sort();

  const save = cleanSave(ctx.save, worldMap.start);
  if (!nodeById.has(save.node)) save.node = worldMap.start;
  let saveDirty = false;

  // ---- state ---------------------------------------------------------------------------------
  const pad = createPadReader();
  let screen: Screen = "title";
  let screenT = 0;
  let fade = 0.4;
  let cursor = 0;
  let tick = 0;
  let sim: Sim | null = null;
  let levelId = "";
  let nodeId = save.node;
  let bot = false;
  let botSeed = ctx.seed;
  let botAssist = ctx.assist.invulnerable;
  let pilot: Pilot | null = null;
  /** What the bot's run of the level measured, for the depth report. */
  let botRun = { checkpointTimes: [] as number[], topY: Infinity, bottomY: -Infinity };
  /** Distances to the goal, for the bot's progress (so a climb counts as much as a run). */
  let progressField: { dist: Float64Array; reach: Reach; start: number } | null = null;
  let lastProgress = 0;
  let pendingLevelScene: LevelScene | null = null;
  let sounds: string[] = [];
  let effects: SceneEffect[] = [];
  let storyPanels: Story["sequences"][string] = [];
  let storyIndex = 0;
  let storyNext: () => void = () => {};
  let pausedFrom: Screen = "level";
  let resultInfo = { lanterns: 0, total: 0, coins: 0, newLanterns: 0, firstTime: false };
  let lastDyn: Record<number, number> = {};
  let lastFrame: FrameScene | null = null;
  let seedCounter = ctx.seed;
  let padNow: PadState = NO_BUTTONS;
  /** The game asked to end (B on the title screen). */
  let leave = false;

  const totalLanterns = (): number =>
    Object.values(save.lv).reduce((n, v) => n + bitCount(lanternBits(v)), 0);
  const wallet = (): number =>
    Object.values(save.lv).reduce((n, v) => n + bestCoins(v), 0) - save.spent;
  const nodeLocked = (id: string): boolean => {
    const n = nodeById.get(id);
    if (!n) return true;
    if (
      n.requires?.some(
        (r) => !isDone(save.lv[nodeLevel(r)]) && !(nodeById.get(r)?.kind === "stall"),
      )
    )
      return true;
    if ((n.requiresStars ?? 0) > totalLanterns()) return true;
    return false;
  };
  function nodeLevel(id: string): string {
    const n = nodeById.get(id);
    return n?.level ?? id;
  }
  const sound = (name: string) => {
    if (!sounds.includes(name) && sounds.length < 12) sounds.push(name);
  };
  const changed = () => {
    saveDirty = true;
  };

  const emptyLevelScene = (
    theme: string,
    background: string,
    music: string | null | undefined,
  ): LevelScene => ({
    type: "level",
    width: 32,
    height: 18,
    tiles: new Array<number>(32 * 18).fill(0),
    theme,
    background,
    music: music ?? null,
    dark: false,
  });
  const menuScene = () => emptyLevelScene(worldMap.theme, worldMap.background, worldMap.music);

  function go(next: Screen, scene = true): void {
    screen = next;
    screenT = 0;
    cursor = 0;
    fade = 0.35;
    if (scene && (next === "title" || next === "map" || next === "stall" || next === "story")) {
      pendingLevelScene = menuScene();
    }
  }

  function startLevel(id: string, opts: { helper: boolean; assist: boolean; seed: number }): void {
    const data = levels.get(id);
    if (!data) throw new Error("no such level");
    levelId = id;
    sim = createSim(data, {
      tuning,
      assist: { invulnerable: opts.assist },
      helper: opts.helper,
      oldLanterns: lanternBits(save.lv[id]),
      seed: opts.seed,
    });
    lastDyn = {};
    pilot = null;
    botRun = { checkpointTimes: [], topY: Infinity, bottomY: -Infinity };
    progressField = null;
    lastProgress = 0;
    const s = sim.level;
    pendingLevelScene = {
      type: "level",
      width: s.width,
      height: s.height,
      tiles: Array.from(s.tiles),
      theme: data.theme,
      background: data.background,
      music: data.music ?? null,
      dark: data.dark === true,
    };
    screen = "level";
    screenT = 0;
    fade = 0.5;
  }

  function finishLevel(): void {
    if (!sim) return;
    const old = save.lv[levelId] ?? 0;
    const got = sim.state.lanterns & 7;
    const merged = lanternBits(old) | got;
    const coins = Math.max(bestCoins(old), sim.state.coins);
    const first = !isDone(old);
    const nodeFor = worldMap.nodes.find((n) => n.level === levelId);
    save.lv[levelId] = merged | 8 | (coins * 16);
    resultInfo = {
      lanterns: bitCount(got),
      total: sim.level.lanternCount,
      coins: sim.state.coins,
      newLanterns: bitCount(merged) - bitCount(lanternBits(old)),
      firstTime: first,
    };
    if (nodeFor) {
      save.node = nodeFor.id;
      nodeId = nodeFor.id;
    }
    changed();
    go("done", false);
  }

  function setHelper(on: boolean): void {
    save.helper = on;
    changed();
  }

  // ---- text and drawing helpers ------------------------------------------------------------------
  interface Canvas {
    sprites: SceneSprite[];
    texts: SceneText[];
    hud: HudIcon[];
  }
  const text = (
    c: Canvas,
    key: string,
    x: number,
    y: number,
    size: number,
    anchor: "l" | "c" | "r" = "c",
    args?: TextArg[],
    color?: string,
    alpha?: number,
    role: TextRole = roleOf(key, size, anchor, y),
  ) => {
    const t: SceneText = {
      key,
      x,
      y,
      space: "screen",
      anchor,
      size,
      role,
      ...(args ? { args } : {}),
      ...(color ? { color } : {}),
      ...(alpha !== undefined ? { alpha } : {}),
    };
    c.texts.push(t);
  };
  /**
   * What a text is for, so a game's style file can dress each kind (session 14): the game's
   * title, headings, the counters in the corners, small hints, and body text for the rest. A game
   * with no style file looks the same whatever the role.
   */
  function roleOf(key: string, size: number, anchor: "l" | "c" | "r", y: number): TextRole {
    if (key === "game.title") return "title";
    if (key === "ui.timer" || (anchor === "l" && y < 200)) return "hud";
    if (size >= 50) return "heading";
    if (size <= 26) return "small";
    return "body";
  }
  /** A small line naming buttons (`{btn:b}` in its text); left out if the game has no such key. */
  const hint = (c: Canvas, key: string, x: number, y: number, anchor: "l" | "c" | "r" = "c") => {
    if (ctx.textKeys.has(key)) text(c, key, x, y, 24, anchor, undefined, "#e6eef8", 0.9);
  };
  /** A world-space rectangle sprite from the screen's pixel box (the camera sits at 0,0). */
  const box = (
    c: Canvas,
    cx: number,
    cy: number,
    w: number,
    h: number,
    look = "panel",
    alpha = 1,
  ) => {
    c.sprites.push({
      id: `${look}${c.sprites.length}`,
      look,
      x: cx / 40,
      y: cy / 40 + h / 80,
      sx: w / 40,
      sy: h / 40,
      alpha,
      z: 5,
    });
  };
  const playerLook = (
    c: Canvas,
    id: string,
    x: number,
    y: number,
    state: LookState,
    scale = 1,
    flip = false,
  ) => {
    const tint = shop.items.find((i) => i.id === save.col)?.color;
    c.sprites.push({
      id,
      look: def.player,
      x,
      y,
      state,
      sx: scale,
      sy: scale,
      flip,
      t: tick / 60,
      z: 6,
      ...(tint ? { tint } : {}),
    });
    const hat = shop.items.find((i) => i.id === save.hat);
    if (hat?.look) {
      c.sprites.push({
        id: `${id}-hat`,
        look: hat.look,
        x,
        y: y - 0.85 * scale,
        sx: scale,
        sy: scale,
        flip,
        t: tick / 60,
        z: 7,
      });
    }
  };

  // ---- screens ---------------------------------------------------------------------------------
  function drawHud(c: Canvas): void {
    if (!sim) return;
    const have = sim.state.lanterns;
    for (let i = 0; i < sim.maxHearts; i++) {
      c.hud.push({ look: i < sim.hearts ? "heart" : "heart-empty", x: 40 + i * 46, y: 40 });
    }
    for (let i = 0; i < sim.level.lanternCount; i++) {
      c.hud.push({ look: (have >> i) & 1 ? "lantern" : "lantern-dim", x: 40 + i * 46, y: 96 });
    }
    c.hud.push({ look: "coin", x: 40, y: 150 });
    text(c, "ui.coins", 70, 160, 28, "l", [sim.state.coins]);
    const b = sim.state.boss;
    if (b) {
      for (let i = 0; i < b.maxHp; i++)
        c.hud.push({ look: i < b.hp ? "boss-heart" : "heart-empty", x: 1240 - i * 46, y: 40 });
      if (screenT < 4 && sim.data.boss)
        text(
          c,
          sim.data.boss.name,
          640,
          90,
          36,
          "c",
          undefined,
          "#ffffff",
          Math.min(1, 4 - screenT),
        );
    }
    if (save.helper) c.hud.push({ look: "helper-icon", x: 1240, y: 690, scale: 0.8 });
    // a timed switch's seconds left, in its colour, at the top of the screen
    if (ctx.textKeys.has("ui.timer")) {
      let row = 0;
      for (const color of SWITCH_COLORS) {
        const left = sim.state.timers[color];
        if (left <= 0) continue;
        text(c, "ui.timer", 640, 48 + row * 44, 34, "c", [Math.ceil(left)], TIMER_COLORS[color]);
        row++;
      }
    }
  }

  function levelCanvas(c: Canvas): {
    cam: { x: number; y: number };
    overlay: FrameScene["overlay"];
  } {
    const s = sim!;
    const cam = s.camera();
    const dying = s.state.p.fainted > 0;
    c.sprites.push(...s.sprites());
    // the player and hat: swap the placeholder for the real look and colour
    const idx = c.sprites.findIndex((sp) => sp.look === "$player");
    if (idx >= 0) {
      const sp = c.sprites[idx]!;
      const tint = shop.items.find((i) => i.id === save.col)?.color;
      c.sprites[idx] = { ...sp, look: def.player, ...(tint ? { tint } : {}) };
      const hat = shop.items.find((i) => i.id === save.hat);
      if (hat?.look) {
        c.sprites.push({
          id: "player-hat",
          look: hat.look,
          x: sp.x,
          y: sp.y - 0.85 * (sp.sy ?? 1),
          flip: sp.flip ?? false,
          sx: sp.sx ?? 1,
          sy: sp.sy ?? 1,
          z: 4,
          t: sp.t ?? 0,
          ...(sp.alpha !== undefined ? { alpha: sp.alpha } : {}),
        });
      }
    }
    drawHud(c);
    const sign = s.showSign();
    if (sign) {
      c.sprites.push({
        id: "signbar",
        look: "panel",
        x: cam.x + 16,
        y: cam.y + 17.4,
        sx: 26,
        sy: 2,
        alpha: 0.85,
        z: 8,
      });
      text(c, sign, 640, 650, 30, "c");
    } else if (s.data.hint && s.state.idleT > 25) {
      c.sprites.push({
        id: "signbar",
        look: "panel",
        x: cam.x + 16,
        y: cam.y + 17.4,
        sx: 26,
        sy: 2,
        alpha: 0.85,
        z: 8,
      });
      text(c, s.data.hint, 640, 650, 30, "c");
    }
    if (screenT < 3 && screen === "level")
      text(c, s.data.title, 640, 170, 54, "c", undefined, "#ffffff", Math.min(1, 3 - screenT));
    if (screenT < 5 && screen === "level" && !sign) hint(c, "ui.menu-hint", 1240, 690, "r");
    const light = s.data.dark ? s.light() : undefined;
    const done = s.state.outcome === "won" ? Math.min(1, s.state.wonT / 1.2) : 0;
    return {
      cam,
      overlay: {
        fade: Math.max(fade * 1.5, dying ? 0.6 : 0, done * 0.0),
        dim: 0,
        ...(light ? { light } : {}),
      },
    };
  }

  function mapCanvas(c: Canvas): void {
    // paths
    for (const [a, b] of worldMap.edges) {
      const na = nodeById.get(a);
      const nb = nodeById.get(b);
      if (!na || !nb) continue;
      const len = Math.hypot(nb.x - na.x, nb.y - na.y);
      const count = Math.max(2, Math.round(len / 0.7));
      const dim = nodeLocked(a) || nodeLocked(b);
      for (let i = 1; i < count; i++) {
        const f = i / count;
        c.sprites.push({
          id: `pd${a}${b}${i}`,
          look: dim ? "path-dot-dim" : "path-dot",
          x: na.x + (nb.x - na.x) * f,
          y: na.y + (nb.y - na.y) * f,
          z: 1,
        });
      }
    }
    for (const n of worldMap.nodes) {
      const locked = nodeLocked(n.id);
      const done = n.level ? isDone(save.lv[n.level]) : false;
      const look = locked
        ? "node-locked"
        : n.kind === "stall"
          ? "node-stall"
          : n.kind === "bonus"
            ? "node-bonus"
            : done
              ? "node-done"
              : "node-level";
      c.sprites.push({
        id: `n${n.id}`,
        look,
        x: n.x,
        y: n.y,
        t: tick / 60,
        z: 2,
        sx: n.id === nodeId ? 1.2 : 1,
        sy: n.id === nodeId ? 1.2 : 1,
      });
      if (n.level && !locked) {
        const bits = lanternBits(save.lv[n.level]);
        for (let i = 0; i < 3; i++) {
          c.sprites.push({
            id: `nl${n.id}${i}`,
            look: (bits >> i) & 1 ? "star-on" : "star-off",
            x: n.x + (i - 1) * 0.5,
            y: n.y + 0.85,
            sx: 0.5,
            sy: 0.5,
            z: 2,
          });
        }
      }
    }
    hint(c, "ui.map-hint", 1240, 40, "r");
    const cur = nodeById.get(nodeId)!;
    playerLook(c, "mapplayer", cur.x, cur.y - 0.4 + Math.sin(tick / 12) * 0.08, "idle", 0.9, false);
    c.hud.push({ look: "lantern", x: 40, y: 40 });
    text(c, "ui.lanterns-total", 70, 50, 30, "l", [totalLanterns()]);
    c.hud.push({ look: "coin", x: 40, y: 96 });
    text(c, "ui.coins", 70, 106, 30, "l", [wallet()]);
    box(c, 640, 640, 760, 70, "panel", 0.8);
    text(c, cur.name, 640, 652, 38, "c");
    if (nodeLocked(cur.id)) {
      const need = (cur.requiresStars ?? 0) - totalLanterns();
      if (need > 0) text(c, "ui.needs-lanterns", 640, 696, 24, "c", [need], "#ffd36e");
      else text(c, "ui.locked", 640, 696, 24, "c", undefined, "#ffd36e");
    }
  }

  const SPECIAL_ITEMS = (): {
    id: string;
    kind: string;
    name: string;
    price: number;
    item: Shop["items"][number];
  }[] =>
    shop.items
      .filter((i) => !i.needs || (i.needs === "end" && save.end))
      .map((i) => ({ id: i.id, kind: i.kind, name: i.name, price: i.price, item: i }));

  function stallCanvas(c: Canvas): void {
    box(c, 640, 360, 1000, 600, "panel", 0.92);
    text(c, "ui.stall-title", 640, 110, 52, "c");
    c.hud.push({ look: "coin", x: 980, y: 80 });
    text(c, "ui.coins", 1010, 90, 30, "l", [wallet()]);
    c.sprites.push({
      id: "keeper",
      look: shop.keeper,
      x: 27,
      y: 12,
      sx: 2,
      sy: 2,
      t: tick / 60,
      state: "happy",
      z: 6,
    });
    const items = SPECIAL_ITEMS();
    items.forEach((it, i) => {
      const y = 190 + i * 58;
      const sel = i === cursor;
      if (sel) box(c, 400, y, 560, 52, "panel-hi", 0.9);
      text(c, it.name, 140, y + 10, 30, "l", undefined, undefined, undefined, "menu");
      const owned = save.own.includes(it.id) || it.price === 0;
      const on = save.col === it.id || save.hat === it.id;
      if (on) text(c, "ui.equipped", 660, y + 10, 26, "r", undefined, "#8cf59a");
      else if (owned) text(c, "ui.owned", 660, y + 10, 26, "r", undefined, "#ccddee");
      else
        text(
          c,
          "ui.price",
          660,
          y + 10,
          26,
          "r",
          [it.price],
          wallet() >= it.price ? "#ffe27a" : "#ff9a9a",
        );
      if (it.item.color)
        c.sprites.push({
          id: `sw${i}`,
          look: "swatch",
          x: 3.2,
          y: y / 40 + 0.35,
          tint: it.item.color,
          z: 6,
        });
      if (it.item.look)
        c.sprites.push({
          id: `hv${i}`,
          look: it.item.look,
          x: 3.2,
          y: y / 40 + 0.55,
          sx: 0.7,
          sy: 0.7,
          z: 6,
        });
    });
    const backY = 190 + items.length * 58;
    if (cursor === items.length) box(c, 400, backY, 560, 52, "panel-hi", 0.9);
    text(
      c,
      ctx.textKeys.has("ui.back-item") ? "ui.back-item" : "ui.back",
      140,
      backY + 10,
      30,
      "l",
    );
    playerLook(c, "stallplayer", 27, 16.5, "idle", 2.4);
    text(c, "ui.back", 640, 650, 26, "c", undefined, "#ccddee");
  }

  function menu(c: Canvas, items: { key: string; args?: TextArg[] }[], title: string): void {
    box(c, 640, 360, 640, 120 + items.length * 70, "panel", 0.95);
    text(c, title, 640, 260 - (items.length - 3) * 20, 50, "c");
    items.forEach((it, i) => {
      const y = 340 + i * 70 - (items.length - 3) * 20;
      if (i === cursor) box(c, 640, y - 12, 520, 56, "panel-hi", 0.9);
      text(c, it.key, 640, y, 34, "c", it.args, undefined, undefined, "menu");
    });
  }
  const pauseItems = () => [
    { key: "ui.resume" },
    { key: save.helper ? "ui.helper-on" : "ui.helper-off" },
    { key: pausedFrom === "level" ? "ui.quit-map" : "ui.back-title" },
  ];

  // ---- stepping ----------------------------------------------------------------------------------
  function selectDir(): { dx: number; dy: number } {
    return {
      dx: (pad.pressed("right") ? 1 : 0) - (pad.pressed("left") ? 1 : 0),
      dy: (pad.pressed("down") ? 1 : 0) - (pad.pressed("up") ? 1 : 0),
    };
  }

  function playStory(name: string | undefined, then: () => void): void {
    const seq = name ? story.sequences[name] : undefined;
    if (!seq || seq.length === 0) return then();
    storyPanels = seq;
    storyIndex = 0;
    storyNext = then;
    go("story", false);
    if (name && !save.seen.includes(name)) {
      save.seen.push(name);
      changed();
    }
  }

  function updateScreen(): void {
    const d = selectDir();
    switch (screen) {
      case "title":
        if (pad.pressed("b")) {
          sound("swoosh");
          leave = true;
          break;
        }
        if (pad.pressed("a") || pad.pressed("start")) {
          sound("ding");
          if (def.intro && !save.seen.includes(def.intro)) playStory(def.intro, () => go("map"));
          else go("map");
        }
        break;
      case "story":
        if (pad.pressed("start") || pad.pressed("b")) {
          storyNext();
        } else if (pad.pressed("a")) {
          sound("pop");
          storyIndex++;
          if (storyIndex >= storyPanels.length) storyNext();
        }
        break;
      case "map": {
        const cur = nodeById.get(nodeId)!;
        if (d.dx || d.dy) {
          let best: string | null = null;
          let bestDot = 0.5;
          for (const [a, b] of worldMap.edges) {
            const other = a === nodeId ? b : b === nodeId ? a : null;
            if (!other) continue;
            const n = nodeById.get(other);
            if (!n) continue;
            const len = Math.hypot(n.x - cur.x, n.y - cur.y) || 1;
            const dot =
              ((n.x - cur.x) * d.dx + (n.y - cur.y) * d.dy) / len / Math.hypot(d.dx, d.dy);
            if (dot > bestDot) {
              bestDot = dot;
              best = other;
            }
          }
          if (best && (!nodeLocked(nodeId) || !nodeLocked(best))) {
            nodeId = best;
            save.node = best;
            sound("pop");
          }
        }
        if (pad.pressed("a")) {
          if (nodeLocked(nodeId)) sound("hurt");
          else if (cur.kind === "stall") {
            sound("ding");
            go("stall", true);
          } else if (cur.level) {
            sound("go");
            startLevel(cur.level, {
              helper: save.helper,
              assist: ctx.assist.invulnerable,
              seed: seedCounter++,
            });
          }
        }
        if (pad.pressed("start")) {
          pausedFrom = "map";
          go("pause", false);
        } else if (pad.pressed("b")) {
          sound("swoosh");
          go("title");
        }
        break;
      }
      case "level": {
        if (!sim) return;
        if (pad.pressed("start") && !bot) {
          pausedFrom = "level";
          go("pause", false);
          break;
        }
        sim.step(padNow);
        const out = sim.drain();
        sounds.push(...out.sounds.filter((s) => !sounds.includes(s)));
        effects.push(...out.effects);
        if (sim.state.outcome === "won" && sim.state.wonT > 1.3 && !bot) finishLevel();
        break;
      }
      case "done":
        if (pad.pressed("a") || pad.pressed("start") || pad.pressed("b")) {
          sound("ding");
          const node = nodeById.get(nodeId);
          const finale = worldMap.finale && node?.id === worldMap.finale && !save.end;
          const back = () => {
            sim = null;
            go("map");
          };
          if (finale) {
            save.end = true;
            changed();
            playStory(def.ending, back);
          } else back();
        }
        break;
      case "stall": {
        const items = SPECIAL_ITEMS();
        // the list ends with "Back", so A leaves too
        if (d.dy) {
          cursor = (cursor + d.dy + items.length + 1) % (items.length + 1);
          sound("pop");
        }
        if (pad.pressed("b") || (pad.pressed("a") && cursor === items.length)) {
          sound("swoosh");
          go("map");
          break;
        }
        if (pad.pressed("a") && items[cursor]) {
          const it = items[cursor]!;
          const owned = save.own.includes(it.id) || it.price === 0;
          if (!owned) {
            if (wallet() >= it.price) {
              save.spent += it.price;
              save.own.push(it.id);
              sound("sparkle");
            } else {
              sound("hurt");
              break;
            }
          }
          if (it.kind === "color") save.col = it.id;
          else save.hat = save.hat === it.id ? "" : it.id;
          sound("ding");
          changed();
        }
        break;
      }
      case "pause": {
        if (d.dy) {
          cursor = (cursor + d.dy + 3) % 3;
          sound("pop");
        }
        if (pad.pressed("start") || pad.pressed("b")) {
          go(pausedFrom, false);
          fade = 0;
          break;
        }
        if (pad.pressed("a")) {
          sound("ding");
          if (cursor === 0) {
            go(pausedFrom, false);
            fade = 0;
          } else if (cursor === 1) {
            setHelper(!save.helper);
          } else if (pausedFrom === "level") {
            sim = null;
            go("map");
          } else go("title");
        }
        break;
      }
    }
  }

  function buildFrame(): FrameScene {
    const c: Canvas = { sprites: [], texts: [], hud: [] };
    let cam = { x: 0, y: 0 };
    let overlay: FrameScene["overlay"] = { fade, dim: 0 };
    let shake = 0;
    const scr = screen === "pause" ? pausedFrom : screen;
    const inLevel = (scr === "level" || screen === "done") && sim !== null;
    if ((scr === "level" || screen === "done") && sim) {
      const r = levelCanvas(c);
      cam = r.cam;
      overlay = { ...r.overlay, fade: Math.max(r.overlay.fade, fade) };
      shake = sim.camera().shake;
      if (screen === "done") {
        overlay = { ...overlay, dim: 0.55 };
        box(c, 640, 360, 760, 420, "panel", 0.95);
        text(c, "ui.complete", 640, 200, 60, "c");
        for (let i = 0; i < resultInfo.total; i++) {
          const got = (sim.state.lanterns >> i) & 1;
          c.sprites.push({
            id: `rl${i}`,
            look: got ? "lantern" : "lantern-dim",
            x: cam.x + 16 + (i - (resultInfo.total - 1) / 2) * 2,
            y: cam.y + 9,
            sx: 1.8,
            sy: 1.8,
            t: tick / 60 + i,
            z: 9,
          });
        }
        text(c, "ui.lanterns", 640, 420, 40, "c", [resultInfo.lanterns, resultInfo.total]);
        text(c, "ui.coins", 640, 480, 36, "c", [resultInfo.coins]);
        if (resultInfo.newLanterns > 0)
          text(c, "ui.new-lanterns", 640, 535, 30, "c", [resultInfo.newLanterns], "#ffe27a");
        text(
          c,
          "ui.continue",
          640,
          580,
          28,
          "c",
          undefined,
          "#ccddee",
          0.5 + 0.5 * Math.sin(tick / 15),
        );
      }
    } else if (screen === "title") {
      playerLook(c, "titleplayer", 16, 13, "happy", 3.2);
      text(c, "game.title", 640, 190, 88, "c");
      hint(c, "ui.leave", 640, 680);
      text(
        c,
        "ui.start",
        640,
        580,
        36,
        "c",
        undefined,
        "#ffffff",
        0.55 + 0.45 * Math.sin(tick / 18),
      );
    } else if (screen === "story") {
      const p = storyPanels[Math.min(storyIndex, storyPanels.length - 1)];
      if (p) {
        box(c, 640, 330, 960, 400, "panel", 0.9);
        c.sprites.push({
          id: "storylook",
          look: p.look,
          x: 16,
          y: 12.4,
          sx: 3.6,
          sy: 3.6,
          t: tick / 60,
          state: "happy",
          z: 6,
        });
        box(c, 640, 600, 1100, 150, "panel", 0.92);
        text(c, p.text, 640, 590, 34, "c", undefined, undefined, undefined, "story");
        hint(c, "ui.skip", 80, 680, "l");
        text(
          c,
          "ui.continue",
          1200,
          680,
          24,
          "r",
          undefined,
          "#ccddee",
          0.5 + 0.5 * Math.sin(tick / 15),
        );
      }
    } else if (screen === "map") {
      mapCanvas(c);
    } else if (screen === "stall") {
      stallCanvas(c);
    }
    if (screen === "pause") {
      overlay = { ...overlay, dim: 0.6 };
      menu(c, pauseItems(), "ui.paused");
      text(c, "ui.back", 640, 650, 26, "c", undefined, "#ccddee");
    }
    const frame: FrameScene = {
      type: "frame",
      tick,
      camera: { x: cam.x, y: cam.y, zoom: inLevel ? tuning.zoom : 1, shake },
      sprites: c.sprites,
      tileEdits: [],
      texts: c.texts,
      hud: c.hud,
      effects,
      sounds,
      overlay,
    };
    return frame;
  }

  function tileEdits(): FrameScene["tileEdits"] {
    if (!sim) return [];
    const out: { x: number; y: number; code: number }[] = [];
    const dyn = sim.state.dyn;
    const W = sim.level.width;
    for (const k of Object.keys(dyn)) {
      const i = Number(k);
      if (lastDyn[i] !== dyn[i]) out.push({ x: i % W, y: Math.floor(i / W), code: dyn[i]! });
    }
    for (const k of Object.keys(lastDyn))
      if (!(k in dyn))
        out.push({
          x: Number(k) % W,
          y: Math.floor(Number(k) / W),
          code: sim.level.tiles[Number(k)]!,
        });
    lastDyn = { ...dyn };
    return out;
  }

  // ---- the bot's view --------------------------------------------------------------------------
  const test: GameUnderTest = {
    levels: () => levelIds,
    start(level: string, opts: StartOptions) {
      bot = true;
      botSeed = opts.seed;
      botAssist = opts.assist?.invulnerable === true;
      startLevel(level, { helper: false, assist: botAssist, seed: botSeed });
      fade = 0;
      pilot = null;
    },
    step(p: PadState) {
      padNow = p;
      pad.update(p);
      tick++;
      screenT += 1 / 60;
      if (screen === "level" && sim) {
        sim.step(p);
        const out = sim.drain();
        sounds = out.sounds;
        effects = out.effects;
        const st = sim.state;
        if (out.events.includes("checkpoint")) botRun.checkpointTimes.push(st.time);
        if (st.p.grounded) {
          botRun.topY = Math.min(botRun.topY, st.p.y);
          botRun.bottomY = Math.max(botRun.bottomY, st.p.y);
        }
      }
    },
    status(): GameStatus {
      const s = sim;
      if (!s) return { outcome: "playing", level: levelId, time: 0, progress: 0, hurt: 0 };
      const b = s.state.boss;
      const way = wayProgress(s);
      // a boss level: getting there is the first half, the fight the second
      const progress = b
        ? b.hp < b.maxHp || b.mode !== "enter"
          ? 0.5 + 0.5 * (1 - b.hp / b.maxHp)
          : 0.5 * way
        : way;
      return {
        outcome: s.state.outcome === "won" ? "won" : "playing",
        level: levelId,
        time: s.state.time,
        progress,
        hurt: s.state.hurt,
      };
    },
    pilot(): PadState {
      if (!sim) return NO_BUTTONS;
      pilot ??= createPilot(sim);
      return pilot.pad();
    },
    facts() {
      const s = sim?.state;
      return {
        level: levelId,
        hearts: sim?.hearts ?? 0,
        lanterns: s ? bitCount(s.lanterns) : 0,
        lanternsInLevel: sim?.level.lanternCount ?? 0,
        coins: s?.coins ?? 0,
        enemies: s ? s.enemies.filter((e) => e.mode !== "dead").length : 0,
        x: s ? Math.round(s.p.x * 10) / 10 : 0,
        y: s ? Math.round(s.p.y * 10) / 10 : 0,
        bossHearts: s?.boss?.hp ?? 0,
        helper: save.helper,
        screen,
      };
    },
    scene() {
      return lastFrame ?? buildFrame();
    },
    depth(): LevelDepth | null {
      if (!sim) return null;
      const st = sim.state;
      const r = platformerDepth(sim.level, sim.data, {
        won: st.outcome === "won",
        seconds: st.time,
        checkpointTimes: botRun.checkpointTimes,
        met: st.met,
        topY: Number.isFinite(botRun.topY) ? botRun.topY : 0,
        bottomY: Number.isFinite(botRun.bottomY) ? botRun.bottomY : 0,
      });
      return {
        measures: { ...r, challenge: r.challenge ?? 0, signature: r.signature ?? "" },
        problems: depthProblems(r),
      };
    },
  };

  /** 0 at the start to 1 at the goal, by the level's reach graph; holds still where it's unknown. */
  function wayProgress(s: Sim): number {
    if (!progressField) {
      const reach = buildReach(s.level, s.data, undefined, true);
      const g = s.level.goal ?? (s.data.boss ? { x: s.data.boss.x, y: s.data.boss.y } : null);
      const goal = g ? cellAt(reach, g.x, g.y) : -1;
      const dist = goal >= 0 ? distances(reach, [goal], true) : new Float64Array(0);
      const at = cellAt(reach, s.level.start.x, s.level.start.y);
      progressField = { dist, reach, start: at >= 0 ? (dist[at] ?? Infinity) : Infinity };
    }
    const f = progressField;
    if (!Number.isFinite(f.start) || f.start <= 0)
      return Math.max(0, Math.min(1, s.state.p.x / s.level.width));
    const c = cellAt(f.reach, s.state.p.x, s.state.p.y);
    const d = c >= 0 ? f.dist[c]! : Infinity;
    if (Number.isFinite(d)) lastProgress = Math.max(0, Math.min(1, 1 - d / f.start));
    return lastProgress;
  }

  return {
    test,
    step(p: PadState): StepOutput {
      padNow = p;
      pad.update(p);
      tick++;
      screenT += 1 / 60;
      fade = Math.max(0, fade - 1 / 60);
      sounds = [];
      effects = [];
      updateScreen();
      const scenes: StepOutput["scenes"] = [];
      if (pendingLevelScene) {
        scenes.push(pendingLevelScene);
        pendingLevelScene = null;
        lastDyn = {};
      }
      const frame = buildFrame();
      lastFrame = { ...frame, tileEdits: tileEdits() };
      scenes.push(lastFrame);
      const out: { scenes: typeof scenes; save?: unknown; exit?: boolean } = { scenes };
      if (leave) out.exit = true;
      if (saveDirty) {
        saveDirty = false;
        out.save = save;
      }
      return out;
    },
  };
};
