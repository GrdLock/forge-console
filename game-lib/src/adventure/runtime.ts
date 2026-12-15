/**
 * The adventure family: screens (title, story, play, talk, pause, items, shop, ending), the save,
 * the helper mode, the scene each step and the bot test interface. The world in motion is
 * `sim.ts`; the bot's autopilot is `pilot.ts`.
 */
import type { GameStatus, GameUnderTest, LevelDepth, StartOptions } from "../bot/interface.ts";
import { type PadState, NO_BUTTONS, createPadReader } from "../core/input.ts";
import type { GameInstance, RuntimeContext, RuntimeFactory, StepOutput } from "../core/runtime.ts";
import type { LookState } from "../looks/schema.ts";
import {
  EFFECT_NAMES,
  type EffectName,
  type FrameScene,
  type HudIcon,
  type LevelScene,
  type SceneEffect,
  type SceneSprite,
  type SceneText,
} from "../scene/protocol.ts";
import type { TextArg } from "../text/table.ts";
import { type Catalog, chapterAreas, loadCatalog } from "./catalog.ts";
import type { AdventureStory, Cond, DialogueNode } from "./data.ts";
import { adventureDepth, depthProblems } from "./depth.ts";
import { type Progress, applyEffects, evalCond, isOpened, newProgress } from "./logic.ts";
import { type Pilot, type TalkView, createPilot } from "./pilot.ts";
import { type AdventureSave, cleanSave, progressFromSave, saveFromProgress } from "./save.ts";
import { type Sim, type SimHost, createSim } from "./sim.ts";

export interface AdventureDefinition {
  readonly family: "adventure";
  /** The look id of the hero; `-up` and `-side` variants face the other ways. */
  readonly hero: string;
  readonly intro?: string;
  readonly ending?: string;
}

type Screen =
  "title" | "story" | "play" | "talk" | "pause" | "items" | "map" | "journal" | "shop" | "end";
const ID = /^[a-z0-9][a-z0-9._:-]{0,39}$/;
const isId = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const isEffectName = (n: string): n is EffectName =>
  (EFFECT_NAMES as readonly string[]).includes(n);

interface Talk {
  conv: string;
  node: string;
  npc: string | undefined;
  t: number;
  cursor: number;
  applied: boolean;
}

export const createAdventureRuntime: RuntimeFactory = (ctx: RuntimeContext): GameInstance => {
  const def = ctx.definition as AdventureDefinition;
  if (!def || def.family !== "adventure" || !isId(def.hero))
    throw new Error("not an adventure game");
  const cat: Catalog = loadCatalog(ctx);
  const tune = cat.tuning;
  const chapters = chapterAreas(cat);
  const save: AdventureSave = cleanSave(ctx.save, cat.world.start.area, cat.world.start.entry);
  if (!cat.areas.has(save.area)) {
    save.area = cat.world.start.area;
    save.entry = cat.world.start.entry;
  }
  let saveDirty = false;
  const changed = () => {
    saveDirty = true;
  };

  // ---- state -------------------------------------------------------------------------------
  const pad = createPadReader();
  let screen: Screen = "title";
  let cursor = 0;
  let tick = 0;
  let fade = 0.4;
  let progress: Progress = progressFromSave(save);
  let sim: Sim | null = null;
  let sounds: string[] = [];
  let effects: SceneEffect[] = [];
  let pendingLevel: LevelScene | null = null;
  let areaDirty = false;
  let talk: Talk | null = null;
  let storyPanels: AdventureStory["sequences"][string] = [];
  let storyIndex = 0;
  let storyNext: () => void = () => {};
  let shopId = "";
  let bannerKey = "";
  let bannerT = 0;
  let gotItem = "";
  let gotT = 0;
  let leave = false;
  let bot = false;
  let botAssist = true;
  let botChapter = "";
  let botHurt = 0;
  let botSeed = ctx.seed;
  let lastHp = 0;
  let pilot: Pilot | null = null;
  let lastFrame: FrameScene | null = null;
  let idleT = 0;
  let ticksPlayed = 0;
  let seedCounter = ctx.seed;
  let padNow: PadState = NO_BUTTONS;
  let helperOffer = false;
  let score = 0;
  let maxScore = 1;
  // what the run started with (a chapter begins with earlier chapters done): progress is the gain
  let scoreBase = 0;
  let timeAtStart = 0;
  let heroMoving = false;
  let pendingShop = false;
  /** Enemies beaten this run: a long fight is progress for the bot. */
  let kills = 0;
  let pendingStory = "";
  /** The area drawn behind the title, the story and the ending, and where the camera looks at it. */
  let menuArea = "";
  let menuCam = { x: 0, y: 0, zoom: 1 };
  /** A new game over a saved one asks first. */
  let confirmNew = false;
  /** The map screen: the area shown and the screen it goes back to. */
  let mapArea = "";
  let mapFrom: Screen = "play";
  /** The quest line the HUD shows for a while when the next step changes. */
  let questSeen = "";
  let questLine = "";
  let questLineT = 0;
  /** Whether this area's map page was already had, so finding it shows a banner once. */
  let pageHad = true;

  const sound = (n: string) => {
    if (!sounds.includes(n) && sounds.length < 12) sounds.push(n);
  };
  const banner = (key: string) => {
    if (ctx.textKeys.has(key)) {
      bannerKey = key;
      bannerT = 3.2;
    }
  };
  const lineLength = (key: string): number => ctx.textLengths?.[key] ?? 40;

  const host: SimHost = {
    sound,
    effect(name, x, y) {
      if (isEffectName(name) && effects.length < 24) effects.push({ name, x, y });
    },
    talk(conv, npc) {
      startTalk(conv, npc);
    },
    itemGet(item) {
      gotItem = item;
      gotT = 2.6;
      sound("win");
      if (sim) {
        sim.hero.mode = "hold";
        sim.hero.modeT = 0;
        sim.hero.holdItem = item;
      }
    },
    got(kind) {
      if (kind === "key") banner("ui.got-key");
      else if (kind === "petal") banner("ui.got-petal");
      else if (kind === "corner") banner("ui.got-corner");
      else if (kind === "kill") kills++;
      changed();
    },
    areaChanged(id) {
      areaDirty = true;
      save.area = id;
      changed();
      effects.length = 0;
    },
    story(id) {
      pendingStory = id;
    },
    shop(id) {
      shopId = id;
      pendingShop = true;
    },
    banner,
    dizzy(id) {
      save.dz[id] = (save.dz[id] ?? 0) + 1;
      if (!save.helper && (save.dz[id] ?? 0) >= 3 && !helperOffer) {
        helperOffer = true;
        banner("ui.helper-offer");
      }
      changed();
    },
    bossDown() {
      changed();
    },
    waystone() {
      saveGame();
      banner("ui.saved");
    },
  };

  const effectHost = () => ({
    area: sim?.area.id ?? save.area,
    open: (id: string) => sim?.openById(id),
    goto: (a: string, e: string) => sim?.go(a, e),
    heal: () => {
      if (sim) sim.hero.hp = sim.hero.maxHp;
    },
    shop: (id: string) => host.shop(id),
    story: (id: string) => host.story(id),
    gave: (item: string) => host.itemGet(item),
  });

  // ---- starting ----------------------------------------------------------------------------
  function saveGame(): void {
    if (!sim) return;
    saveFromProgress(save, progress);
    save.hp = sim.hero.hp;
    const r = sim.respawn;
    save.area = r.area;
    save.entry = `@${r.x},${r.y}`;
    changed();
  }

  function beginGame(): void {
    progress = progressFromSave(save);
    sim = createSim({
      catalog: cat,
      progress,
      host,
      seed: seedCounter++,
      invulnerable: ctx.assist.invulnerable,
      helper: save.helper,
      start: { area: save.area, entry: save.entry },
    });
    if (save.hp > 0) sim.hero.hp = Math.min(save.hp, sim.maxHp());
    pilot = null;
    screen = "play";
    cursor = 0;
    fade = 0.5;
    lastHp = sim.hero.hp;
    areaDirty = true;
  }

  function go(next: Screen, scene = true): void {
    screen = next;
    cursor = 0;
    fade = 0.3;
    if (scene && (next === "title" || next === "end")) showMenuArea(cat.world.start.area, 0, true);
    if (scene && next === "story") storyScene(true);
  }
  /** An area as the scene behind a menu or a story panel, the camera on one of its rooms. */
  function showMenuArea(id: string, roomIndex: number, force = false): void {
    const a = cat.areas.get(id) ?? cat.areas.get(cat.world.start.area);
    if (!a) return;
    const zoom = tune.zoom;
    const vw = 32 / zoom;
    const vh = 18 / zoom;
    const r = a.rooms[Math.max(0, Math.min(a.rooms.length - 1, roomIndex))];
    const cx = r ? r.x + r.w / 2 : a.width / 2;
    const cy = r ? r.y + r.h / 2 : a.height / 2;
    menuCam = {
      x: Math.max(0, Math.min(Math.max(0, a.width - vw), cx - vw / 2)),
      y: Math.max(0, Math.min(Math.max(0, a.height - vh), cy - vh / 2)),
      zoom,
    };
    if (force || menuArea !== a.id) {
      menuArea = a.id;
      pendingLevel = {
        type: "level",
        width: a.width,
        height: a.height,
        tiles: Array.from(a.tiles),
        theme: a.data.theme,
        background: a.data.background,
        music: a.data.music ?? null,
        dark: false,
        view: "top",
      };
    }
  }
  function storyScene(force = false): void {
    const p = storyPanels[Math.min(storyIndex, storyPanels.length - 1)];
    showMenuArea(p?.area ?? cat.world.start.area, p?.room ?? 0, force);
  }
  // the first title has the start area behind it too
  showMenuArea(cat.world.start.area, 0, true);

  function playStory(name: string | undefined, then: () => void): void {
    const seq = name ? cat.story.sequences[name] : undefined;
    if (!seq || !seq.length) return then();
    storyPanels = seq;
    storyIndex = 0;
    storyNext = then;
    go("story");
  }

  // ---- dialogue ----------------------------------------------------------------------------
  const nodeOf = (t: Talk): DialogueNode | undefined => cat.dialogue[t.conv]?.nodes[t.node];
  const choicesOf = (n: DialogueNode) => (n.choices ?? []).filter((c) => evalCond(progress, c.if));
  function startTalk(conv: string, npc?: string): void {
    const c = cat.dialogue[conv];
    if (!c) return;
    talk = { conv, node: c.start, npc, t: 0, cursor: 0, applied: false };
    go("talk", false);
    fade = 0;
    sound("blip");
  }
  function endTalk(): void {
    talk = null;
    go("play", false);
    fade = 0;
  }
  function talkStep(): void {
    const t = talk;
    if (!t) return go("play", false);
    const n = nodeOf(t);
    if (!n) return endTalk();
    if (!t.applied) {
      t.applied = true;
      applyEffects(progress, n.do, effectHost());
      changed();
    }
    const len = ctx.textKeys.has(n.say) ? lineLength(n.say) : 0;
    t.t += (tune.typeSpeed * 40) / 60;
    const typed = t.t >= len;
    const choices = choicesOf(n);
    if (typed && choices.length) {
      if (pad.pressed("up")) t.cursor = (t.cursor + choices.length - 1) % choices.length;
      if (pad.pressed("down")) t.cursor = (t.cursor + 1) % choices.length;
    }
    if (pad.pressed("a") || (pad.pressed("b") && !choices.length)) {
      if (!typed) {
        t.t = len;
        return;
      }
      sound("blip");
      let next: string | undefined = n.next;
      if (choices.length) {
        const ch = choices[Math.min(t.cursor, choices.length - 1)]!;
        applyEffects(progress, ch.do, effectHost());
        changed();
        next = ch.go;
      }
      if (next && cat.dialogue[t.conv]?.nodes[next]) {
        t.node = next;
        t.t = 0;
        t.cursor = 0;
        t.applied = false;
      } else endTalk();
    }
  }
  const talkView = (): TalkView | null => {
    if (screen !== "talk" || !talk) return null;
    const n = nodeOf(talk);
    if (!n) return null;
    const choices = choicesOf(n);
    const yes = choices.findIndex((ch) => ch.yes === true);
    const len = ctx.textKeys.has(n.say) ? lineLength(n.say) : 0;
    return {
      done: talk.t >= len,
      choices: choices.length,
      pick: yes >= 0 ? yes : 0,
      cursor: talk.cursor,
    };
  };

  // ---- drawing helpers ---------------------------------------------------------------------
  /** Where the screen is in the world this frame, so panels and portraits are placed in screen pixels. */
  let scr = { x: 0, y: 0, zoom: 1 };
  const wx = (px: number) => scr.x + px / (40 * scr.zoom);
  const wy = (py: number) => scr.y + py / (40 * scr.zoom);
  const ws = (v: number) => v / scr.zoom;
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
    extra?: { chars?: number; wrap?: number },
  ) => {
    if (!ctx.textKeys.has(key) || c.texts.length >= 60) return;
    c.texts.push({
      key,
      x,
      y,
      space: "screen",
      anchor,
      size,
      ...(args ? { args } : {}),
      ...(color ? { color } : {}),
      ...(alpha !== undefined ? { alpha } : {}),
      ...(extra?.chars !== undefined ? { chars: Math.max(0, Math.floor(extra.chars)) } : {}),
      ...(extra?.wrap !== undefined ? { wrap: extra.wrap } : {}),
    });
  };
  const hint = (c: Canvas, key: string, x: number, y: number, anchor: "l" | "c" | "r" = "c") =>
    text(c, key, x, y, 24, anchor, undefined, "#e6eef8", 0.9);
  const box = (
    c: Canvas,
    cx: number,
    cy: number,
    w: number,
    h: number,
    look = "panel",
    alpha = 1,
    z = 5,
  ) => {
    c.sprites.push({
      id: `${look}${c.sprites.length}`,
      look,
      x: wx(cx),
      y: wy(cy + h / 2),
      sx: ws(w / 40),
      sy: ws(h / 40),
      alpha,
      z,
    });
  };
  /** A menu over play: the world darkened behind the menu's panel (the overlay dim would darken the panel too). */
  const shadeBehind = (c: Canvas) => box(c, 640, 360, 1800, 1200, "panel", 0.6, 4.9);
  const heroLook = (face: number): { look: string; flip: boolean } =>
    face === 0
      ? { look: `${def.hero}-up`, flip: false }
      : face === 2
        ? { look: def.hero, flip: false }
        : { look: `${def.hero}-side`, flip: face === 3 };
  const shopEntry = (id: string) => {
    for (const sh of Object.values(cat.shop))
      for (const it of sh.items) if (it.id === id) return it;
    return undefined;
  };
  const zOf = (y: number, h: number): number => 2 + Math.min(2.9, y / Math.max(1, h));
  const t60 = () => tick / 60;

  // ---- the world as sprites ----------------------------------------------------------------
  interface Light {
    x: number;
    y: number;
    r: number;
    flicker?: number;
  }
  function worldSprites(c: Canvas, s: Sim): Light[] {
    const H = s.area.height;
    const lights: Light[] = [];
    const add = (sp: SceneSprite) => {
      if (c.sprites.length < 900) c.sprites.push(sp);
    };
    const h = s.hero;
    const gx = (x: number) => Math.round(x * 100) / 100;
    for (const rp of s.runParts) {
      const d = rp.part.def;
      if (!evalCond(progress, d.when)) continue;
      const px = rp.part.x + 0.5;
      const py = rp.part.y + 1;
      const done = isOpened(progress, s.area.id, rp.part.idx);
      const idn = `p${rp.part.idx}`;
      switch (d.kind) {
        case "chest":
          add({ id: idn, look: done ? "chest-open" : "chest", x: px, y: py, z: zOf(py, H) });
          break;
        case "key":
        case "petal":
        case "corner":
        case "berries":
        case "item":
          if (!done) {
            const look =
              d.kind === "item" && d.look ? d.look : d.kind === "berries" ? "berry" : d.kind;
            add({
              id: idn,
              look,
              x: px,
              y: py - 0.1 + Math.sin(t60() * 3 + rp.part.x) * 0.06,
              t: t60(),
              z: zOf(py, H),
            });
            if (s.area.data.dark) lights.push({ x: px, y: py - 0.5, r: 1.6, flicker: 0.2 });
          }
          break;
        case "plate":
          add({ id: idn, look: done ? "plate-down" : "plate", x: px, y: py, z: 1.8 });
          break;
        case "switch":
          add({
            id: idn,
            look: done || rp.n > 0 ? "switch-on" : "switch",
            x: px,
            y: py,
            z: zOf(py, H),
          });
          break;
        case "crystal":
          add({
            id: idn,
            look: s.crystal === 0 ? "crystal-a" : "crystal-b",
            x: px,
            y: py,
            t: t60(),
            z: zOf(py, H),
          });
          break;
        case "sequence":
          d.bells.forEach(([bx, by], k) =>
            add({
              id: `${idn}b${k}`,
              look: "bell",
              x: bx + 0.5,
              y: by + 1,
              state: rp.hit > 0 ? "hit" : "idle",
              t: t60(),
              z: zOf(by + 1, H),
            }),
          );
          break;
        case "pinwheel":
          add({
            id: idn,
            look: done ? "pinwheel-on" : "pinwheel",
            x: px,
            y: py,
            t: t60(),
            z: zOf(py, H),
          });
          break;
        case "sprout":
          if (!done) add({ id: idn, look: "sprout", x: px, y: py, t: t60(), z: 1.9 });
          break;
        case "post":
          add({ id: idn, look: "post", x: px, y: py, z: zOf(py, H) });
          break;
        case "torch":
          add({ id: idn, look: "torch", x: px, y: py, t: t60(), z: zOf(py, H) });
          lights.push({ x: px, y: py - 0.6, r: d.r ?? 3.2, flicker: 0.35 });
          break;
        case "waystone":
          add({
            id: idn,
            look: done ? "waystone-lit" : "waystone",
            x: px,
            y: py,
            t: t60(),
            z: zOf(py, H),
          });
          if (done) lights.push({ x: px, y: py - 0.6, r: 2.4, flicker: 0.1 });
          break;
        case "sign":
          add({ id: idn, look: "sign", x: px, y: py, z: zOf(py, H) });
          break;
        case "npc": {
          const n = cat.npcs[d.npc];
          if (!n) break;
          const dx = h.x - px;
          const near = Math.hypot(dx, h.y - (py - 0.5)) < 3;
          add({
            id: idn,
            look: n.look,
            x: px,
            y: py,
            flip: near ? dx < 0 : false,
            state: near ? "happy" : "idle",
            t: t60() + rp.part.x,
            z: zOf(py, H),
          });
          if (near && s.pending === null && n.talk.some((tk) => evalCond(progress, tk.if)))
            add({
              id: `${idn}-mark`,
              look: "talk-mark",
              x: px,
              y: py - 1.35 + Math.sin(t60() * 5) * 0.06,
              z: 4.5,
            });
          break;
        }
        case "scrap":
          if (!done)
            add({
              id: idn,
              look: d.look ?? "scrap",
              x: rp.x,
              y: rp.y + 0.3 + Math.sin(t60() * 6) * 0.1,
              t: t60(),
              z: 4,
            });
          break;
        case "roller":
          if (rp.x > -50)
            add({
              id: idn,
              look: d.look ?? "roller",
              x: rp.x,
              y: rp.y + 0.5,
              t: t60(),
              rot: (t60() * 6) % (Math.PI * 2),
              z: zOf(rp.y, H),
            });
          break;
        default:
          break;
      }
    }
    for (const b of s.blocks) {
      const f = b.slide > 0 ? 1 - b.slide / 0.2 : 1;
      add({
        id: `blk${b.idx}`,
        look: "block",
        x: gx(b.fromX + 0.5 + (b.x - b.fromX) * f),
        y: gx(b.fromY + 1 + (b.y - b.fromY) * f),
        z: zOf(b.y + 1, H),
      });
    }
    for (const e of s.enemies) {
      const ed = cat.enemies[e.kind];
      if (!ed || e.state === "under") continue;
      const state: LookState =
        e.state === "dead" || e.hurtT > 0
          ? "hurt"
          : e.state === "wind"
            ? "special"
            : e.state === "dash" || e.state === "hop"
              ? "run"
              : e.state === "stun"
                ? "sleep"
                : "idle";
      add({
        id: `e${e.uid}`,
        look: ed.look,
        x: gx(e.x),
        y: gx(e.y + 0.45),
        flip: e.face === 3,
        state,
        alpha: e.state === "dead" ? Math.max(0, e.t / 0.35) : 1,
        t: t60() + e.uid,
        z: zOf(e.y + 0.45, H),
      });
    }
    s.projectiles.forEach((pr, i) =>
      add({
        id: `pr${i}`,
        look:
          pr.kind === "gust" ? "shot-gust" : pr.kind === "hero-seed" ? "shot-seed" : "shot-puff",
        x: gx(pr.x),
        y: gx(pr.y + 0.3),
        t: t60(),
        z: 4.2,
      }),
    );
    s.pods.forEach((pod, i) =>
      add({
        id: `pod${i}`,
        look: "pod",
        x: gx(pod.x),
        y: gx(pod.y + 0.4),
        state: pod.t < 0.4 ? "special" : "idle",
        t: t60(),
        z: 3.5,
      }),
    );
    s.pickups.forEach((pk, i) =>
      add({
        id: `pk${i}`,
        look: pk.kind === "heart" ? "heart-pickup" : "berry",
        x: gx(pk.x),
        y: gx(pk.y + 0.3),
        t: t60(),
        alpha: pk.ttl < 3 ? 0.5 + 0.5 * Math.sin(pk.ttl * 12) : 1,
        z: 3,
      }),
    );
    const b = s.boss;
    const bd = s.area.data.boss;
    if (b && bd) {
      const state: LookState = b.defeated
        ? "happy"
        : b.mode === "hurt"
          ? "hurt"
          : b.mode === "open"
            ? "special"
            : b.mode === "warn"
              ? "attack"
              : "idle";
      add({
        id: "boss",
        look: bd.look,
        x: gx(b.x),
        y: gx(b.y + 1),
        state,
        t: t60(),
        z: zOf(b.y + 1, H),
      });
      if (!b.defeated) lights.push({ x: b.x, y: b.y, r: 2.5, flicker: 0.1 });
    }
    const { look, flip } = heroLook(h.face);
    const state: LookState =
      h.mode === "swing"
        ? "attack"
        : h.mode === "roll"
          ? "special"
          : h.mode === "hold"
            ? "happy"
            : h.mode === "dizzy"
              ? "hurt"
              : h.mode === "fall"
                ? "fall"
                : h.mode === "pulled"
                  ? "jump"
                  : h.mode === "slide" || heroMoving
                    ? "run"
                    : "idle";
    const flick = h.invuln > 0 && h.mode !== "roll" && Math.floor(h.invuln * 14) % 2 === 0;
    const shrink = h.mode === "fall" ? Math.max(0.1, 1 - h.modeT / 0.55) : 1;
    const tint = shopEntry(save.col)?.color;
    add({
      id: "hero",
      look,
      x: gx(h.x),
      y: gx(h.y + 0.45),
      flip,
      state,
      sx: shrink,
      sy: shrink,
      alpha: flick ? 0.45 : 1,
      t: t60(),
      z: zOf(h.y + 0.45, H) + 0.01,
      ...(tint ? { tint } : {}),
    });
    const hat = shopEntry(save.hat)?.look;
    if (hat)
      add({
        id: "hero-hat",
        look: hat,
        x: gx(h.x),
        y: gx(h.y - 0.1),
        flip,
        t: t60(),
        z: zOf(h.y + 0.45, H) + 0.02,
      });
    if (h.mode === "hold" && h.holdItem && cat.items[h.holdItem])
      add({
        id: "held",
        look: cat.items[h.holdItem]!.look,
        x: gx(h.x),
        y: gx(h.y - 0.9 + Math.sin(t60() * 8) * 0.05),
        t: t60(),
        z: 4.8,
        sx: 1.2,
        sy: 1.2,
      });
    if (h.mode === "swing") {
      const fx = [0, 1, 0, -1][h.face]!;
      const fy = [-1, 0, 1, 0][h.face]!;
      add({
        id: "swing",
        look: "swing",
        x: gx(h.x + fx * 0.9),
        y: gx(h.y + fy * 0.9 + 0.4),
        rot: (h.face * Math.PI) / 2,
        z: 4.6,
        alpha: 0.9,
      });
    }
    if (save.helper && idleT >= tune.hintSeconds) {
      pilot ??= createPilot(s, progress, talkView);
      const goal = pilot.objective();
      if (goal)
        add({
          id: "hint",
          look: "hint-star",
          x: goal.x + 0.5,
          y: goal.y + 0.7 + Math.sin(t60() * 4) * 0.12,
          t: t60(),
          z: 4.9,
        });
    }
    if (s.area.data.dark) lights.push({ x: h.x, y: h.y, r: 4.4, flicker: 0.05 });
    return lights;
  }

  // ---- HUD -----------------------------------------------------------------------------------
  function drawHud(c: Canvas, s: Sim): void {
    const maxH = Math.ceil(s.hero.maxHp / 2);
    for (let i = 0; i < maxH; i++) {
      const left = s.hero.hp - i * 2;
      c.hud.push({
        look: left >= 2 ? "heart" : left === 1 ? "heart-half" : "heart-empty",
        x: 36 + (i % 12) * 42,
        y: 36 + Math.floor(i / 12) * 42,
      });
    }
    c.hud.push({ look: "berry", x: 1240, y: 36 });
    text(c, "ui.count", 1212, 46, 30, "r", [progress.berries]);
    const keys = progress.keys[s.area.id] ?? 0;
    if (keys > 0 || s.area.data.kind === "dungeon") {
      c.hud.push({ look: "key", x: 1240, y: 80 });
      text(c, "ui.count", 1212, 90, 30, "r", [keys]);
    }
    if (progress.petals > 0) {
      c.hud.push({ look: "petal", x: 1240, y: 124 });
      text(c, "ui.count", 1212, 134, 30, "r", [progress.petals]);
    }
    const tool = s.tool;
    // not under the talk panel, where it would sit on the speaker's name
    if (tool && cat.items[tool] && !talk) {
      box(c, 70, 670, 76, 76, "panel", 0.75);
      c.hud.push({ look: cat.items[tool]!.look, x: 70, y: 670, scale: 1.1 });
      hint(c, "ui.tool-hint", 120, 680, "l");
    }
    const bd = s.area.data.boss;
    const [ax, ay, aw, ah] = bd?.arena ?? [0, 0, 0, 0];
    const inArena = s.hero.x > ax && s.hero.x < ax + aw && s.hero.y > ay && s.hero.y < ay + ah;
    if (
      s.boss &&
      bd &&
      !s.boss.defeated &&
      inArena &&
      (s.shutters.size > 0 || s.boss.hp < s.boss.maxHp)
    ) {
      // one name bar at the top: the name, then a heart for each part of a long fight
      const icons = s.boss.maxHp > 6 ? bd.phases.length : s.boss.maxHp;
      const per = s.boss.maxHp / icons;
      box(c, 640, 31, Math.max(280, icons * 34 + 60), 58, "panel", 0.85, 6);
      text(c, bd.name, 640, 24, 22, "c", undefined, "#ffe27a", 1);
      for (let i = 0; i < icons; i++)
        c.hud.push({
          look: s.boss.hp > i * per ? "boss-heart" : "heart-empty",
          x: 640 + (i - (icons - 1) / 2) * 34,
          y: 46,
          scale: 0.7,
        });
    }
    if (s.tideWarn)
      text(
        c,
        "ui.tide-warn",
        640,
        130,
        30,
        "c",
        undefined,
        "#9fd8ff",
        0.6 + 0.4 * Math.sin(tick / 6),
      );
    if (bannerT > 0)
      text(c, bannerKey, 640, 630, 34, "c", undefined, "#ffffff", Math.min(1, bannerT * 2));
    if (questLineT > 0 && questLine && s.areaTime >= 3.5) {
      // the next step, for a few seconds after it changes (the journal keeps it)
      const a = Math.min(1, questLineT * 1.5, (5 - questLineT) * 4);
      box(c, 640, 112, 760, 50, "panel", 0.8 * a, 6);
      c.hud.push({ look: "hint-star", x: 290, y: 112, scale: 0.55 });
      text(c, questLine, 660, 121, 24, "c", undefined, "#ffe9a8", a, { wrap: 680 });
    }
    if (save.helper) c.hud.push({ look: "helper-icon", x: 1240, y: 690, scale: 0.8 });
    if (s.areaTime < 3.5)
      text(
        c,
        s.area.data.title,
        640,
        190,
        54,
        "c",
        undefined,
        "#ffffff",
        Math.min(1, (3.5 - s.areaTime) * 1.2),
      );
    if (gotT > 0 && gotItem && cat.items[gotItem]) {
      box(c, 640, 540, 880, 150, "panel", 0.92);
      text(c, "ui.got-item", 640, 490, 28, "c", undefined, "#ffe27a");
      text(c, cat.items[gotItem]!.name, 640, 530, 42, "c");
      text(c, cat.items[gotItem]!.desc, 640, 590, 26, "c", undefined, "#dde8ff", 1, { wrap: 820 });
    }
  }

  // ---- screens -------------------------------------------------------------------------------
  function menu(c: Canvas, items: { key: string; args?: TextArg[] }[], title: string): void {
    const top = 360 - (items.length * 70) / 2;
    box(c, 640, 360, 640, 150 + items.length * 70, "panel", 0.95);
    text(c, title, 640, top - 30, 50, "c");
    items.forEach((it, i) => {
      const y = top + 50 + i * 70;
      if (i === cursor) box(c, 640, y - 12, 520, 56, "panel-hi", 0.9);
      text(c, it.key, 640, y, 34, "c", it.args);
    });
  }
  const pauseItems = () => [
    { id: "resume", key: "ui.resume" },
    { id: "map", key: "ui.map" },
    { id: "journal", key: "ui.journal" },
    { id: "items", key: "ui.items" },
    { id: "helper", key: save.helper ? "ui.helper-on" : "ui.helper-off" },
    { id: "title", key: "ui.back-title" },
  ];

  function talkCanvas(c: Canvas): void {
    const t = talk;
    const n = t ? nodeOf(t) : undefined;
    if (!t || !n) return;
    const speaker = n.speaker ?? t.npc;
    const npc = speaker && speaker !== "hero" ? cat.npcs[speaker] : undefined;
    box(c, 640, 590, 1180, 220, "panel", 0.95);
    if (npc) {
      box(c, 150, 575, 180, 180, "panel-hi", 0.9);
      c.sprites.push({
        id: "portrait",
        look: npc.portrait ?? npc.look,
        x: wx(150),
        y: wy(640),
        sx: ws(2.2),
        sy: ws(2.2),
        state: "happy",
        t: t60(),
        z: 6,
      });
      text(c, npc.name, 150, 700, 26, "c", undefined, "#ffe27a");
    } else if (speaker === "hero") {
      box(c, 150, 575, 180, 180, "panel-hi", 0.9);
      c.sprites.push({
        id: "portrait",
        look: def.hero,
        x: wx(150),
        y: wy(640),
        sx: ws(2.2),
        sy: ws(2.2),
        state: "happy",
        t: t60(),
        z: 6,
      });
    }
    const choices = choicesOf(n);
    const len = ctx.textKeys.has(n.say) ? lineLength(n.say) : 0;
    const typedAll = t.t >= len;
    text(c, n.say, 260, 520, 32, "l", undefined, "#ffffff", 1, { chars: t.t, wrap: 940 });
    if (typedAll && choices.length) {
      choices.forEach((ch, i) => {
        const y = 600 + i * 40 - (choices.length - 1) * 10;
        if (i === t.cursor) box(c, 700, y - 4, 780, 40, "panel-hi", 0.9);
        text(c, ch.text, 330, y, 28, "l");
      });
    } else if (typedAll)
      text(
        c,
        "ui.continue",
        1190,
        690,
        24,
        "r",
        undefined,
        "#ccddee",
        0.5 + 0.5 * Math.sin(tick / 15),
      );
  }

  const itemList = () => Object.keys(cat.items).filter((id) => progress.items.has(id));
  function itemsCanvas(c: Canvas): void {
    box(c, 640, 360, 1100, 620, "panel", 0.96);
    text(c, "ui.items", 640, 90, 50, "c");
    const list = itemList();
    list.forEach((id, i) => {
      const x = 180 + (i % 6) * 160;
      const y = 200 + Math.floor(i / 6) * 120;
      if (i === cursor) box(c, x, y, 140, 110, "panel-hi", 0.9);
      c.hud.push({ look: cat.items[id]!.look, x, y: y - 8, scale: 1.2 });
    });
    const sel = list[Math.min(cursor, list.length - 1)];
    if (sel && cat.items[sel]) {
      text(c, cat.items[sel]!.name, 640, 420, 36, "c");
      text(c, cat.items[sel]!.desc, 640, 470, 26, "c", undefined, "#dde8ff", 1, { wrap: 900 });
    }
    let row = 0;
    for (const [qid, st] of Object.entries(progress.quests)) {
      const q = cat.quests[qid];
      if (!q) continue;
      const step = q.steps.find((sp) => !evalCond(progress, sp.done));
      text(c, q.title, 140, 536 + row * 34, 26, "l", undefined, st === 2 ? "#8cf59a" : "#ffe27a");
      if (st === 1 && step) text(c, step.text, 640, 536 + row * 34, 24, "l", undefined, "#dde8ff");
      if (++row > 3) break;
    }
    text(c, "ui.petals", 140, 674, 26, "l", [progress.petals]);
    text(c, "ui.corners", 640, 674, 26, "l", [progress.corners, cat.world.corners ?? 12]);
    text(c, "ui.back", 1180, 684, 24, "r", undefined, "#ccddee");
  }

  const shopItems = () =>
    (cat.shop[shopId]?.items ?? []).filter((i) => evalCond(progress, i.needs));
  function shopCanvas(c: Canvas): void {
    const sh = cat.shop[shopId];
    if (!sh) return;
    box(c, 640, 360, 1000, 620, "panel", 0.95);
    text(c, sh.name, 640, 100, 50, "c");
    c.sprites.push({
      id: "keeper",
      look: sh.keeper,
      x: wx(1240),
      y: wy(480),
      sx: ws(2),
      sy: ws(2),
      state: "happy",
      t: t60(),
      z: 6,
    });
    c.hud.push({ look: "berry", x: 980, y: 82 });
    text(c, "ui.count", 1010, 92, 30, "l", [progress.berries]);
    const items = shopItems();
    items.forEach((it, i) => {
      const y = 190 + i * 56;
      if (i === cursor) box(c, 400, y - 4, 560, 50, "panel-hi", 0.9);
      text(c, it.name, 140, y + 6, 28, "l");
      const owned = it.kind !== "petal" && (save.own.includes(it.id) || it.price === 0);
      const on = save.col === it.id || save.hat === it.id;
      if (on) text(c, "ui.equipped", 660, y + 6, 24, "r", undefined, "#8cf59a");
      else if (owned) text(c, "ui.owned", 660, y + 6, 24, "r", undefined, "#ccddee");
      else
        text(
          c,
          "ui.price",
          660,
          y + 6,
          24,
          "r",
          [it.price],
          progress.berries >= it.price ? "#ffe27a" : "#ff9a9a",
        );
    });
    const backY = 190 + items.length * 56;
    if (cursor === items.length) box(c, 400, backY - 4, 560, 50, "panel-hi", 0.9);
    text(c, "ui.back-item", 140, backY + 6, 28, "l");
  }

  // ---- the map and the journal ---------------------------------------------------------------
  /** Areas the map can show: the ones visited, in the order the world lists its chapters. */
  function mapAreas(): string[] {
    const order = [...cat.world.chapters, ...(cat.world.bonus ? [cat.world.bonus] : [])];
    const rank = (id: string) => {
      const i = order.indexOf(id);
      return i < 0 ? order.length : i;
    };
    const here = sim?.area.id;
    return [...cat.areas.keys()]
      .filter((id) => progress.visited.has(id) || id === here)
      .sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  }
  function openMap(from: Screen): void {
    mapFrom = from;
    mapArea = sim?.area.id ?? save.area;
    go("map", false);
    sound("pop");
  }
  /** A dungeon's whole layout shows once its map page (the flag `map-<area>`) is found. */
  const hasMapPage = (id: string) => progress.flags.has(`map-${id}`);

  /** The next thing to do: the first open quest's first unfinished step (the world's goal quest first). */
  function currentStep(): { key: string; text: string } | null {
    const ids = Object.keys(progress.quests).filter((q) => progress.quests[q] === 1);
    const goalQuest = Object.entries(cat.quests).find(([, q]) => q.title === cat.world.goal)?.[0];
    ids.sort((a, b) => (a === goalQuest ? -1 : b === goalQuest ? 1 : 0));
    for (const qid of ids) {
      const q = cat.quests[qid];
      const i = q ? q.steps.findIndex((sp) => !evalCond(progress, sp.done)) : -1;
      if (q && i >= 0) return { key: `${qid}.${i}`, text: q.steps[i]!.text };
    }
    return null;
  }
  function journalRows(): { title: string; step?: string; done: boolean }[] {
    const rows: { title: string; step?: string; done: boolean }[] = [];
    for (const [qid, st] of Object.entries(progress.quests)) {
      const q = cat.quests[qid];
      if (!q || !st) continue;
      const step = q.steps.find((sp) => !evalCond(progress, sp.done));
      rows.push({
        title: q.title,
        ...(st === 1 && step ? { step: step.text } : {}),
        done: st === 2,
      });
    }
    // open quests first, then the finished ones
    return rows.sort((a, b) => Number(a.done) - Number(b.done));
  }

  /** Where the next chapter goal is, when the data says: a boss's arena, or the part that gives an item. */
  function goalPlace(): { area: string; x: number; y: number } | null {
    const goal = chapters.find((a) => !evalCond(progress, a.data.chapter!.goal))?.data.chapter
      ?.goal;
    const find = (c: Cond | undefined): { area: string; x: number; y: number } | null => {
      if (!c) return null;
      if ("all" in c) {
        for (const k of c.all) if (!evalCond(progress, k)) return find(k);
        return null;
      }
      if ("any" in c) return find(c.any[0]);
      if ("boss" in c) {
        for (const a of cat.areas.values()) {
          const b = a.data.boss;
          if (b && b.id === c.boss)
            return { area: a.id, x: b.arena[0] + b.arena[2] / 2, y: b.arena[1] + b.arena[3] / 2 };
        }
        return null;
      }
      if ("has" in c) {
        for (const a of cat.areas.values())
          for (const q of a.parts) {
            const give = "give" in q.def ? q.def.give : undefined;
            if (Array.isArray(give) && give.some((e) => "give" in e && e.give === c.has))
              return { area: a.id, x: q.x + 0.5, y: q.y + 0.5 };
          }
        return null;
      }
      if ("visited" in c) {
        const a = cat.areas.get(c.visited);
        const e = a ? Object.values(a.data.entries)[0] : undefined;
        return a && e ? { area: a.id, x: e[0] + 0.5, y: e[1] + 0.5 } : null;
      }
      return null;
    };
    return find(goal);
  }

  function mapCanvas(c: Canvas): void {
    const a = cat.areas.get(mapArea);
    box(c, 640, 360, 1180, 650, "panel", 1);
    if (!a) return;
    text(c, a.data.title, 640, 78, 44, "c", undefined, "#ffe27a");
    const seen = progress.seen[a.id];
    const whole = hasMapPage(a.id);
    const shown = a.rooms.filter((r) => whole || seen?.has(r.index));
    const all = a.rooms.length ? a.rooms : [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of all) {
      minX = Math.min(minX, r.x);
      minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w);
      maxY = Math.max(maxY, r.y + r.h);
    }
    if (!all.length) return;
    const left = 110;
    const top = 120;
    const W = 1060;
    const H = 450;
    const k = Math.min(W / (maxX - minX), H / (maxY - minY), 24);
    const ox = left + (W - (maxX - minX) * k) / 2;
    const oy = top + (H - (maxY - minY) * k) / 2;
    const px = (x: number) => ox + (x - minX) * k;
    const py = (y: number) => oy + (y - minY) * k;
    const tile = (cx: number, cy: number, w: number, h: number, tint: string, alpha: number) =>
      c.sprites.push({
        id: `mr${c.sprites.length}`,
        look: "map-room",
        x: wx(cx),
        y: wy(cy + h / 2),
        sx: ws(w / 40),
        sy: ws(h / 40),
        tint,
        alpha,
        z: 6,
      });
    for (const r of shown) {
      const visited = seen?.has(r.index) === true;
      tile(
        px(r.x + r.w / 2),
        py(r.y + r.h / 2),
        r.w * k - 6,
        r.h * k - 6,
        visited ? (a.data.kind === "dungeon" ? "#e9d9b0" : "#cfe8a8") : "#8c8a9e",
        visited ? 1 : 0.7,
      );
    }
    const here = sim && sim.area.id === a.id ? sim.hero : null;
    if (here)
      c.sprites.push({
        id: "map-here",
        look: def.hero,
        x: wx(px(here.x)),
        y: wy(py(here.y) + 18),
        sx: ws(0.9),
        sy: ws(0.9),
        state: "happy",
        t: t60(),
        z: 6.2,
      });
    const g = goalPlace();
    if (g && g.area === a.id)
      c.sprites.push({
        id: "map-goal",
        look: "hint-star",
        x: wx(px(g.x)),
        y: wy(py(g.y) + 14 + Math.sin(t60() * 4) * 3),
        sx: ws(1.2),
        sy: ws(1.2),
        t: t60(),
        z: 6.1,
      });
    const step = currentStep();
    if (step) text(c, step.text, 640, 606, 26, "c", undefined, "#dde8ff", 1, { wrap: 1000 });
    if (mapAreas().length > 1) hint(c, "ui.map-hint", 90, 668, "l");
    text(c, "ui.back", 1190, 668, 24, "r", undefined, "#ccddee");
  }

  function journalCanvas(c: Canvas): void {
    box(c, 640, 360, 1100, 640, "panel", 1);
    text(c, "ui.journal", 640, 82, 48, "c");
    const rows = journalRows().slice(0, 8);
    if (!rows.length) {
      if (cat.world.goal) text(c, cat.world.goal, 640, 240, 34, "c", undefined, "#ffe27a");
      text(c, "ui.journal-empty", 640, 300, 30, "c", undefined, "#dde8ff");
    }
    rows.forEach((r, i) => {
      const y = 150 + i * 58;
      c.hud.push({ look: r.done ? "petal" : "hint-star", x: 140, y: y - 2, scale: 0.6 });
      text(c, r.title, 175, y + 8, 28, "l", undefined, r.done ? "#8cf59a" : "#ffe27a");
      if (r.step) text(c, r.step, 560, y + 8, 24, "l", undefined, "#dde8ff", 1, { wrap: 600 });
      else if (r.done) text(c, "ui.quest-finished", 560, y + 8, 24, "l", undefined, "#8cf59a");
    });
    text(c, "ui.corners", 175, 640, 26, "l", [progress.corners, cat.world.corners ?? 12]);
    hint(c, "ui.back", 760, 642);
    box(c, 1060, 630, 180, 50, "panel-hi", 0.9);
    text(c, "ui.back-item", 1060, 642, 28, "c");
  }

  // ---- stepping ------------------------------------------------------------------------------
  const selectDir = () => ({
    dx: (pad.pressed("right") ? 1 : 0) - (pad.pressed("left") ? 1 : 0),
    dy: (pad.pressed("down") ? 1 : 0) - (pad.pressed("up") ? 1 : 0),
  });
  const finaleGoal = (): Cond => {
    const lastId = cat.world.chapters[cat.world.chapters.length - 1];
    return (lastId ? cat.areas.get(lastId)?.data.chapter?.goal : undefined) ?? { flag: "never" };
  };

  function playStep(): void {
    const s = sim;
    if (!s) return;
    if (pad.pressed("start") && !bot) {
      go("pause", false);
      return;
    }
    if (pad.pressed("y") && !bot) {
      openMap("play");
      return;
    }
    const dx = (padNow.right ? 1 : 0) - (padNow.left ? 1 : 0);
    const dy = (padNow.down ? 1 : 0) - (padNow.up ? 1 : 0);
    heroMoving = dx !== 0 || dy !== 0;
    if (heroMoving || pad.pressed("a") || pad.pressed("b") || pad.pressed("x")) idleT = 0;
    else idleT += 1 / 60;
    s.step({
      dx,
      dy,
      a: pad.pressed("a"),
      b: pad.pressed("b"),
      x: pad.pressed("x") || (bot && pad.pressed("y")),
      l: pad.pressed("l"),
      r: pad.pressed("r"),
    });
    ticksPlayed++;
    bannerT = Math.max(0, bannerT - 1 / 60);
    gotT = Math.max(0, gotT - 1 / 60);
    questLineT = Math.max(0, questLineT - 1 / 60);
    const page = hasMapPage(s.area.id);
    if (page && !pageHad) banner("ui.got-map");
    pageHad = page;
    const next = currentStep();
    if (next && next.key !== questSeen) {
      questSeen = next.key;
      questLine = next.text;
      questLineT = 5;
      if (!bot) sound("chime");
    } else if (!next) questSeen = "";
    if (s.hero.hp < lastHp) botHurt++;
    lastHp = s.hero.hp;
    for (const [qid, st] of Object.entries(progress.quests)) {
      const q = cat.quests[qid];
      if (st === 1 && q && q.steps.every((sp) => evalCond(progress, sp.done))) {
        progress.quests[qid] = 2;
        applyEffects(progress, q.reward, effectHost());
        banner("ui.quest-done");
        sound("chime");
        changed();
      }
    }
    if (pendingShop) {
      pendingShop = false;
      go("shop", false);
    }
    if (pendingStory) {
      const id = pendingStory;
      pendingStory = "";
      playStory(id, () => go("play", false));
    }
    if (!bot && !save.end && evalCond(progress, finaleGoal())) {
      save.end = true;
      saveGame();
      playStory(def.ending, () => go("end"));
    }
  }

  function newGame(): void {
    const helper = save.helper;
    Object.assign(save, cleanSave(null, cat.world.start.area, cat.world.start.entry));
    save.helper = helper;
    save.items = [...(cat.world.items ?? [])];
    save.vis = [];
    questSeen = "";
    changed();
    if (def.intro) playStory(def.intro, beginGame);
    else beginGame();
  }

  const titleItems = (): { key: string }[] => {
    const has = save.vis.length > 0;
    return has ? [{ key: "ui.continue-game" }, { key: "ui.new" }] : [{ key: "ui.new" }];
  };

  function updateScreen(): void {
    const d = selectDir();
    switch (screen) {
      case "title": {
        if (confirmNew) {
          if (d.dy) {
            cursor = 1 - cursor;
            sound("pop");
          } else if (pad.pressed("b") || (pad.pressed("a") && cursor === 1)) {
            sound("swoosh");
            confirmNew = false;
            cursor = 1;
          } else if (pad.pressed("a") || pad.pressed("start")) {
            confirmNew = false;
            newGame();
          }
          break;
        }
        const items = titleItems();
        if (pad.pressed("b")) {
          sound("swoosh");
          leave = true;
        } else if (d.dy) {
          cursor = (cursor + d.dy + items.length) % items.length;
          sound("pop");
        } else if (pad.pressed("a") || pad.pressed("start")) {
          sound("ding");
          if (items[cursor]?.key === "ui.new") {
            if (save.vis.length > 0) {
              // there is a game saved: ask before it is lost, with No first
              confirmNew = true;
              cursor = 1;
            } else newGame();
          } else beginGame();
        }
        break;
      }
      case "story":
        if (pad.pressed("start") || pad.pressed("b")) storyNext();
        else if (pad.pressed("a")) {
          sound("pop");
          if (++storyIndex >= storyPanels.length) storyNext();
          else storyScene();
        }
        break;
      case "play":
        playStep();
        break;
      case "talk":
        talkStep();
        break;
      case "pause": {
        const n = pauseItems().length;
        if (d.dy) {
          cursor = (cursor + d.dy + n) % n;
          sound("pop");
        }
        if (pad.pressed("start") || pad.pressed("b")) {
          go("play", false);
          fade = 0;
        } else if (pad.pressed("a")) {
          sound("ding");
          const pick = pauseItems()[cursor]?.id;
          if (pick === "resume") {
            go("play", false);
            fade = 0;
          } else if (pick === "map") openMap("pause");
          else if (pick === "journal") {
            go("journal", false);
          } else if (pick === "items") go("items", false);
          else if (pick === "helper") {
            save.helper = !save.helper;
            sim?.setHelper(save.helper);
            pilot = null;
            changed();
          } else {
            saveGame();
            sim = null;
            go("title");
          }
        }
        break;
      }
      case "items": {
        const list = itemList();
        if (d.dx || d.dy) {
          cursor = Math.max(0, Math.min(Math.max(0, list.length - 1), cursor + d.dx + d.dy * 6));
          sound("pop");
        }
        if (pad.pressed("b") || pad.pressed("start") || pad.pressed("a")) {
          go("pause", false);
          cursor = 3;
        }
        break;
      }
      case "map": {
        const list = mapAreas();
        const at = Math.max(0, list.indexOf(mapArea));
        if ((pad.pressed("l") || pad.pressed("r")) && list.length > 1) {
          const d = pad.pressed("r") ? 1 : -1;
          mapArea = list[(at + d + list.length) % list.length]!;
          sound("pop");
        }
        if (pad.pressed("b") || pad.pressed("start") || pad.pressed("y") || pad.pressed("a")) {
          sound("swoosh");
          const from = mapFrom;
          go(from, false);
          if (from === "pause") cursor = 1;
          else fade = 0;
        }
        break;
      }
      case "journal": {
        // the rows are read only; the cursor sits on Back, the one thing to choose
        if (pad.pressed("b") || pad.pressed("start") || pad.pressed("a")) {
          sound("swoosh");
          go("pause", false);
          cursor = 2;
        }
        break;
      }
      case "shop": {
        const items = shopItems();
        if (d.dy) {
          cursor = (cursor + d.dy + items.length + 1) % (items.length + 1);
          sound("pop");
        }
        if (pad.pressed("b") || (pad.pressed("a") && cursor === items.length)) {
          sound("swoosh");
          go("play", false);
          fade = 0;
          break;
        }
        const it = items[cursor];
        if (pad.pressed("a") && it) {
          const owned = it.kind !== "petal" && (save.own.includes(it.id) || it.price === 0);
          if (!owned) {
            if (progress.berries < it.price) {
              sound("hurt");
              break;
            }
            progress.berries -= it.price;
            if (it.kind === "petal") progress.petals++;
            else save.own.push(it.id);
            sound("sparkle");
          }
          if (it.kind === "scarf") save.col = it.id;
          else if (it.kind === "hat") save.hat = save.hat === it.id ? "" : it.id;
          sound("ding");
          changed();
        }
        break;
      }
      case "end":
        if (pad.pressed("a") || pad.pressed("start") || pad.pressed("b")) {
          sim = null;
          go("title");
        }
        break;
    }
  }

  const levelSceneOf = (s: Sim): LevelScene => ({
    type: "level",
    width: s.area.width,
    height: s.area.height,
    tiles: Array.from(s.tiles),
    theme: s.area.data.theme,
    background: s.area.data.background,
    music: s.area.data.music ?? null,
    dark: s.area.data.dark === true,
    view: "top",
  });

  function buildFrame(): FrameScene {
    const c: Canvas = { sprites: [], texts: [], hud: [] };
    let cam = { x: 0, y: 0 };
    let overlay: FrameScene["overlay"] = { fade, dim: 0 };
    let shake = 0;
    let zoom = 1;
    scr = { x: 0, y: 0, zoom: 1 };
    const inWorld =
      sim !== null && ["play", "talk", "pause", "items", "map", "journal", "shop"].includes(screen);
    if (inWorld && sim) {
      const lights = worldSprites(c, sim);
      cam = sim.cam;
      zoom = tune.zoom;
      scr = { x: cam.x, y: cam.y, zoom };
      shake = sim.shake > 0 ? sim.shake * 2.2 : 0;
      if (screen === "play" || screen === "talk") drawHud(c, sim);
      const dizzy = sim.hero.mode === "dizzy" ? Math.min(0.9, sim.hero.modeT / 1.4) : 0;
      overlay = {
        fade: Math.max(fade * 1.2, sim.fade, dizzy),
        dim: 0,
        ...(sim.area.data.dark && lights.length
          ? {
              lights: lights.slice(0, 16).map((l) => ({
                x: l.x,
                y: l.y,
                r: l.r,
                ...(l.flicker ? { flicker: l.flicker } : {}),
              })),
            }
          : {}),
      };
    }
    const menuScreen = screen === "title" || screen === "story" || screen === "end";
    if (menuScreen && !inWorld) {
      cam = { x: menuCam.x, y: menuCam.y };
      zoom = menuCam.zoom;
      scr = { x: cam.x, y: cam.y, zoom };
    }
    if (screen === "title") {
      // the start area behind, the hero on the left and a scrap of map drifting on the wind
      c.sprites.push({
        id: "titlehero",
        look: heroLook(2).look,
        x: wx(250),
        y: wy(560),
        state: "happy",
        sx: ws(2.6),
        sy: ws(2.6),
        t: t60(),
        z: 6,
      });
      const drift = t60() * 0.35;
      c.sprites.push({
        id: "titlescrap",
        look: "map-corner",
        x: wx(1000 + Math.sin(drift) * 120),
        y: wy(300 + Math.sin(drift * 2.3) * 40),
        rot: Math.sin(drift * 1.7) * 0.4,
        sx: ws(2),
        sy: ws(2),
        t: t60(),
        z: 6,
      });
      box(c, 640, 150, 900, 130, "panel", 0.75);
      text(c, "game.title", 640, 168, 70, "c");
      if (confirmNew) {
        box(c, 640, 500, 640, 230, "panel", 0.92);
        text(c, "ui.new-sure", 640, 430, 28, "c", undefined, "#ffe9a8", 1, { wrap: 580 });
        ["ui.yes", "ui.no"].forEach((key, i) => {
          const y = 500 + i * 60;
          if (i === cursor) box(c, 640, y - 12, 320, 52, "panel-hi", 0.95);
          text(c, key, 640, y, 32, "c");
        });
      } else {
        const items = titleItems();
        box(c, 640, 480 + (items.length - 1) * 32, 560, 40 + items.length * 64, "panel", 0.82);
        items.forEach((it, i) => {
          const y = 480 + i * 64;
          if (i === cursor) box(c, 640, y - 12, 500, 56, "panel-hi", 0.95);
          text(c, it.key, 640, y, 36, "c");
        });
      }
      box(c, 640, 680, 420, 44, "panel", 0.7);
      hint(c, "ui.leave", 640, 688);
    } else if (screen === "story") {
      const p = storyPanels[Math.min(storyIndex, storyPanels.length - 1)];
      if (p) {
        // the panel's place behind, its picture standing in it
        c.sprites.push({
          id: "storylook",
          look: p.look,
          x: wx(640),
          y: wy(400),
          sx: ws(3.2),
          sy: ws(3.2),
          t: t60(),
          state: "happy",
          z: 6,
        });
        box(c, 640, 600, 1100, 150, "panel", 0.92);
        text(c, p.text, 640, 570, 32, "c", undefined, undefined, 1, { wrap: 1000 });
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
    } else if (screen === "end") {
      box(c, 640, 260, 800, 230, "panel", 0.78);
      c.sprites.push({
        id: "endhero",
        look: heroLook(2).look,
        x: wx(640),
        y: wy(560),
        state: "happy",
        sx: ws(3),
        sy: ws(3),
        t: t60(),
        z: 6,
      });
      text(c, "ui.the-end", 640, 200, 84, "c");
      text(c, "ui.end-stats", 640, 330, 34, "c", [progress.petals, progress.corners]);
      text(
        c,
        "ui.continue",
        640,
        640,
        28,
        "c",
        undefined,
        "#ccddee",
        0.5 + 0.5 * Math.sin(tick / 15),
      );
    }
    if (screen === "talk") talkCanvas(c);
    if (screen === "pause") {
      shadeBehind(c);
      menu(c, pauseItems(), "ui.paused");
      hint(c, "ui.back", 640, 690);
    }
    if (screen === "items") {
      shadeBehind(c);
      itemsCanvas(c);
    }
    if (screen === "shop") {
      shadeBehind(c);
      shopCanvas(c);
    }
    if (screen === "map") {
      shadeBehind(c);
      mapCanvas(c);
    }
    if (screen === "journal") {
      shadeBehind(c);
      journalCanvas(c);
    }
    return {
      type: "frame",
      tick,
      camera: { x: cam.x, y: cam.y, zoom, shake },
      sprites: c.sprites,
      tileEdits: [],
      texts: c.texts,
      hud: c.hud,
      effects,
      sounds,
      overlay,
    };
  }

  // ---- the bot's view ------------------------------------------------------------------------
  const goalOf = (id: string): Cond | undefined => cat.areas.get(id)?.data.chapter?.goal;
  const botGoal = (): Cond =>
    botChapter === "game" ? finaleGoal() : (goalOf(botChapter) ?? { flag: "never" });

  // "collect:<area>": the bot starts with everything the finished game has and must pick up every
  // chest, petal, corner, key, item and berry patch the area holds (the "collect everything" run)
  const COLLECTIBLE = new Set(["chest", "petal", "corner", "berries", "key", "item"]);
  let collectArea: string | null = null;
  function collectLeft(): string[] {
    const a = collectArea ? cat.areas.get(collectArea) : undefined;
    if (!a) return [];
    return a.parts
      .filter(
        (q) =>
          COLLECTIBLE.has(q.def.kind) &&
          evalCond(progress, q.def.when) &&
          !isOpened(progress, a.id, q.idx),
      )
      .map((q) => `${q.def.kind}@${q.x},${q.y}`);
  }
  const botWon = (): boolean =>
    collectArea ? collectLeft().length === 0 : evalCond(progress, botGoal());

  function startRun(level: string): void {
    bannerT = 0;
    progress = newProgress();
    kills = 0;
    let area = cat.world.start.area;
    let entry = cat.world.start.entry;
    for (const it of cat.world.items ?? []) progress.items.add(it);
    collectArea = null;
    if (level.startsWith("collect:")) {
      const a = cat.areas.get(level.slice(8));
      if (!a) throw new Error("no such area");
      collectArea = a.id;
      area = a.id;
      entry = Object.keys(a.data.entries)[0]!;
      for (const ch of chapters) {
        const c = ch.data.chapter!;
        for (const it of c.start.items ?? []) progress.items.add(it);
        for (const f of c.start.flags ?? []) progress.flags.add(f);
        for (const b of c.done?.bosses ?? []) progress.bosses.add(b);
        progress.petals = Math.max(progress.petals, ((c.start.hearts ?? 3) - tune.hearts) * 4);
      }
      for (const ar of cat.areas.values()) {
        progress.visited.add(ar.id);
        if (ar.data.boss) progress.bosses.add(ar.data.boss.id);
      }
    } else if (level !== "game") {
      const a = cat.areas.get(level);
      const ch = a?.data.chapter;
      if (!a || !ch) throw new Error("no such chapter");
      area = ch.start.area;
      entry = ch.start.entry;
      for (const it of ch.start.items ?? []) progress.items.add(it);
      for (const f of ch.start.flags ?? []) progress.flags.add(f);
      if (ch.start.keys) progress.keys[area] = ch.start.keys;
      for (const b of ch.done?.bosses ?? []) progress.bosses.add(b);
      for (const v of ch.done?.visited ?? []) progress.visited.add(v);
      for (const o of ch.done?.opened ?? []) {
        const [ar, pid] = o.split(".");
        const part = ar && pid ? cat.areas.get(ar)?.partById.get(pid) : undefined;
        if (ar && part) (progress.opened[ar] ??= new Set()).add(part.idx);
      }
      if (ch.start.hearts) progress.petals = Math.max(0, (ch.start.hearts - tune.hearts) * 4);
    }
    botChapter = level;
    sim = createSim({
      catalog: cat,
      progress,
      host,
      seed: botSeed,
      invulnerable: botAssist,
      helper: false,
      start: { area, entry },
    });
    sim.hero.hp = sim.hero.maxHp;
    pilot = null;
    botHurt = 0;
    lastHp = sim.hero.hp;
    score = 0;
    // progress is measured over the areas this run can still reach: not the ones a chapter starts
    // with behind it, and not the bonus unless the run is the bonus
    const inPlay = [...cat.areas.values()].filter(
      (ar) =>
        (ar.id !== cat.world.bonus || level === ar.id || collectArea === ar.id) &&
        (collectArea !== null || !progress.visited.has(ar.id) || ar.id === area),
    );
    const rooms = inPlay.reduce((n, ar) => n + ar.rooms.length, 0);
    const partsN = inPlay.reduce(
      (n, ar) => n + ar.parts.filter((q) => q.def.kind !== "crack").length,
      0,
    );
    maxScore = Math.max(10, Math.floor((rooms + partsN) * 0.9));
    scoreBase = scoreNow();
    score = scoreBase;
    screen = "play";
    fade = 0;
    timeAtStart = ticksPlayed;
    pendingLevel = levelSceneOf(sim);
    areaDirty = false;
  }

  const scoreNow = (): number => {
    let sc = kills;
    for (const o of Object.values(progress.opened)) sc += o.size;
    for (const o of Object.values(progress.seen)) sc += o.size;
    sc +=
      progress.items.size * 2 +
      progress.bosses.size * 4 +
      progress.flags.size +
      Object.keys(progress.quests).length;
    if (sim?.boss) sc += (sim.boss.maxHp - sim.boss.hp) * 3;
    return sc;
  };

  const levelIds = [...chapters.map((a) => a.id), "game"];

  const test: GameUnderTest = {
    levels: () => levelIds,
    start(level: string, opts: StartOptions) {
      bot = true;
      botSeed = opts.seed;
      botAssist = opts.assist?.invulnerable === true;
      startRun(level);
    },
    step(p: PadState) {
      padNow = p;
      pad.update(p);
      tick++;
      sounds = [];
      effects.length = 0;
      if (screen === "talk") talkStep();
      else if (screen === "shop") go("play", false);
      else if (screen === "story") {
        storyNext();
      } else if (screen === "play") playStep();
    },
    status(): GameStatus {
      if (!sim) return { outcome: "playing", level: botChapter, time: 0, progress: 0, hurt: 0 };
      const won = botWon();
      score = Math.max(score, scoreNow());
      return {
        outcome: won ? "won" : "playing",
        level: botChapter,
        time: (ticksPlayed - timeAtStart) / 60,
        progress: won ? 1 : Math.min(0.99, Math.max(0, score - scoreBase) / maxScore),
        hurt: botHurt,
      };
    },
    pilot(): PadState {
      if (!sim) return NO_BUTTONS;
      pilot ??= createPilot(sim, progress, talkView);
      return pilot.pad();
    },
    facts() {
      const s = sim;
      return {
        level: botChapter,
        hearts: s ? s.hero.hp / 2 : 0,
        petals: progress.petals,
        corners: progress.corners,
        items: progress.items.size,
        berries: progress.berries,
        bosses: progress.bosses.size,
        rooms: Object.values(progress.seen).reduce((n, o) => n + o.size, 0),
        area: s?.area.id ?? "",
        x: s ? Math.round(s.hero.x * 10) / 10 : 0,
        y: s ? Math.round(s.hero.y * 10) / 10 : 0,
        helper: save.helper,
        screen,
        ...(screen === "map" ? { map: mapArea } : {}),
        doing: pilot?.describe() ?? "",
      };
    },
    scene() {
      return lastFrame ?? buildFrame();
    },
    depth(): LevelDepth | null {
      if (!sim) return null;
      const r = adventureDepth(cat, botChapter, progress, {
        seconds: (ticksPlayed - timeAtStart) / 60,
        hurt: botHurt,
        won: botWon(),
        tools: pilot?.toolsUsed() ?? [],
        stats: pilot?.stats() ?? {},
      });
      if (collectArea) return { measures: { ...r.measures, left: collectLeft() }, problems: [] };
      return { measures: r.measures, problems: depthProblems(r) };
    },
  };

  return {
    test,
    step(p: PadState): StepOutput {
      padNow = p;
      pad.update(p);
      tick++;
      fade = Math.max(0, fade - 1 / 60);
      sounds = [];
      effects = [];
      if (!bot) updateScreen();
      const scenes: StepOutput["scenes"] = [];
      if (sim && areaDirty) {
        areaDirty = false;
        pendingLevel = levelSceneOf(sim);
      }
      if (pendingLevel) {
        scenes.push(pendingLevel);
        pendingLevel = null;
        sim?.drainTileEdits();
      }
      const frame = buildFrame();
      const edits = sim && screen !== "title" ? sim.drainTileEdits() : [];
      lastFrame = { ...frame, tileEdits: edits };
      scenes.push(lastFrame);
      const out: { scenes: typeof scenes; save?: unknown; exit?: boolean } = { scenes };
      if (leave) out.exit = true;
      if (saveDirty && !bot) {
        saveDirty = false;
        if (sim) saveFromProgress(save, progress);
        out.save = save;
      }
      return out;
    },
  };
};
